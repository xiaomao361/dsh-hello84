// Hello '84 OS Unified Virtual File System (VFS)
// Primary backend: OPFS (Origin Private File System, verified OK on dsh-app://app)
// Fallback backend: in-memory tree (with optional localStorage persistence for small data)

const OPFS_ROOT_DIR = 'hello84-os-v1'
const FALLBACK_KEY = 'hello84.os.vfs.v1'
const MAX_FILE_BYTES = 8 * 1024 * 1024 // 8 MB per file guard (supports .wasm binaries)

export function normalizeVfsPath(rawPath, base = '/') {
  let str = String(rawPath || '').trim().replace(/\\/g, '/')
  if (!str) return '/'
  if (!str.startsWith('/')) {
    const cleanBase = String(base || '/').replace(/\/+$/, '')
    str = `${cleanBase}/${str}`
  }
  const parts = []
  for (const seg of str.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return '/' + parts.join('/')
}

function splitSegments(absPath) {
  const norm = normalizeVfsPath(absPath)
  return norm === '/' ? [] : norm.slice(1).split('/')
}

function createMemoryBackend(win) {
  let tree = { type: 'dir', children: {} }

  // Hydrate small fallback snapshot from localStorage if available
  try {
    const raw = win?.localStorage?.getItem?.(FALLBACK_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && parsed.type === 'dir' && parsed.children) tree = parsed
    }
  } catch {}

  function persist() {
    try {
      const json = JSON.stringify(tree, (_k, v) => (v instanceof Uint8Array ? undefined : v))
      if (json.length < 1_500_000) {
        win?.localStorage?.setItem?.(FALLBACK_KEY, json)
      }
    } catch {}
  }

  function resolveNode(absPath, createDirs = false) {
    const segs = splitSegments(absPath)
    let cur = tree
    for (let i = 0; i < segs.length; i++) {
      if (!cur || cur.type !== 'dir') return null
      const seg = segs[i]
      if (!cur.children[seg]) {
        if (!createDirs) return null
        cur.children[seg] = { type: 'dir', children: {} }
      }
      cur = cur.children[seg]
    }
    return cur
  }

  return {
    backend: 'memory',
    async ensureDir(absPath) {
      const node = resolveNode(absPath, true)
      if (!node || node.type !== 'dir') throw new Error(`Not a directory: ${absPath}`)
      persist()
    },
    async readText(absPath) {
      const node = resolveNode(absPath, false)
      if (!node) throw new Error(`ENOENT: ${absPath}`)
      if (node.type !== 'file') throw new Error(`EISDIR: ${absPath}`)
      if (node.bytes instanceof Uint8Array) {
        return new TextDecoder().decode(node.bytes)
      }
      return String(node.content ?? '')
    },
    async readBytes(absPath) {
      const node = resolveNode(absPath, false)
      if (!node) throw new Error(`ENOENT: ${absPath}`)
      if (node.type !== 'file') throw new Error(`EISDIR: ${absPath}`)
      if (node.bytes instanceof Uint8Array) return new Uint8Array(node.bytes)
      return new TextEncoder().encode(String(node.content ?? ''))
    },
    async writeText(absPath, content) {
      const text = String(content ?? '')
      if (text.length > MAX_FILE_BYTES) throw new Error(`File too large (max ${MAX_FILE_BYTES} bytes)`)
      const segs = splitSegments(absPath)
      if (!segs.length) throw new Error('Cannot write root directory')
      const name = segs.pop()
      const parentPath = '/' + segs.join('/')
      const parent = resolveNode(parentPath, true)
      if (!parent || parent.type !== 'dir') throw new Error(`Parent is not a directory: ${parentPath}`)
      parent.children[name] = { type: 'file', content: text, updatedAt: Date.now() }
      persist()
    },
    async writeBytes(absPath, data) {
      const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data)
      if (bytes.byteLength > MAX_FILE_BYTES) throw new Error(`File too large (max ${MAX_FILE_BYTES} bytes)`)
      const segs = splitSegments(absPath)
      if (!segs.length) throw new Error('Cannot write root directory')
      const name = segs.pop()
      const parentPath = '/' + segs.join('/')
      const parent = resolveNode(parentPath, true)
      if (!parent || parent.type !== 'dir') throw new Error(`Parent is not a directory: ${parentPath}`)
      parent.children[name] = { type: 'file', bytes, updatedAt: Date.now() }
    },
    async list(absPath) {
      const node = resolveNode(absPath, false)
      if (!node) return []
      if (node.type !== 'dir') throw new Error(`ENOTDIR: ${absPath}`)
      return Object.entries(node.children)
        .map(([name, child]) => ({
          name,
          kind: child.type === 'dir' ? 'directory' : 'file',
          size: child.type === 'file'
            ? (child.bytes instanceof Uint8Array ? child.bytes.byteLength : String(child.content || '').length)
            : 0,
        }))
        .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1))
    },
    async remove(absPath, { recursive = true } = {}) {
      const segs = splitSegments(absPath)
      if (!segs.length) throw new Error('Cannot remove root')
      const name = segs.pop()
      const parent = resolveNode('/' + segs.join('/'), false)
      if (!parent || parent.type !== 'dir' || !parent.children[name]) return false
      const target = parent.children[name]
      if (target.type === 'dir' && !recursive && Object.keys(target.children).length > 0) {
        throw new Error(`ENOTEMPTY: ${absPath}`)
      }
      delete parent.children[name]
      persist()
      return true
    },
    async exists(absPath) {
      return Boolean(resolveNode(absPath, false))
    },
    async stat(absPath) {
      const node = resolveNode(absPath, false)
      if (!node) return null
      if (node.type === 'dir') return { kind: 'directory', size: 0 }
      return {
        kind: 'file',
        size: node.bytes instanceof Uint8Array ? node.bytes.byteLength : String(node.content || '').length,
      }
    },
  }
}

function createOpfsBackend(rootDirHandle) {
  async function getDirHandle(segs, create = false) {
    let dir = rootDirHandle
    for (const seg of segs) {
      dir = await dir.getDirectoryHandle(seg, { create })
    }
    return dir
  }

  return {
    backend: 'opfs',
    async ensureDir(absPath) {
      await getDirHandle(splitSegments(absPath), true)
    },
    async readText(absPath) {
      const segs = splitSegments(absPath)
      if (!segs.length) throw new Error(`EISDIR: ${absPath}`)
      const name = segs.pop()
      const dir = await getDirHandle(segs, false)
      const fh = await dir.getFileHandle(name, { create: false })
      const file = await fh.getFile()
      return await file.text()
    },
    async readBytes(absPath) {
      const segs = splitSegments(absPath)
      if (!segs.length) throw new Error(`EISDIR: ${absPath}`)
      const name = segs.pop()
      const dir = await getDirHandle(segs, false)
      const fh = await dir.getFileHandle(name, { create: false })
      const file = await fh.getFile()
      return new Uint8Array(await file.arrayBuffer())
    },
    async writeText(absPath, content) {
      const text = String(content ?? '')
      if (text.length > MAX_FILE_BYTES) throw new Error(`File too large (max ${MAX_FILE_BYTES} bytes)`)
      const segs = splitSegments(absPath)
      if (!segs.length) throw new Error('Cannot write root directory')
      const name = segs.pop()
      const dir = await getDirHandle(segs, true)
      const fh = await dir.getFileHandle(name, { create: true })
      const writable = await fh.createWritable()
      await writable.write(text)
      await writable.close()
    },
    async writeBytes(absPath, data) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
      if (bytes.byteLength > MAX_FILE_BYTES) throw new Error(`File too large (max ${MAX_FILE_BYTES} bytes)`)
      const segs = splitSegments(absPath)
      if (!segs.length) throw new Error('Cannot write root directory')
      const name = segs.pop()
      const dir = await getDirHandle(segs, true)
      const fh = await dir.getFileHandle(name, { create: true })
      const writable = await fh.createWritable()
      await writable.write(bytes)
      await writable.close()
    },
    async list(absPath) {
      let dir
      try {
        dir = await getDirHandle(splitSegments(absPath), false)
      } catch {
        return []
      }
      const entries = []
      for await (const [name, handle] of dir.entries()) {
        let size = 0
        if (handle.kind === 'file') {
          try {
            const f = await handle.getFile()
            size = f.size
          } catch {}
        }
        entries.push({ name, kind: handle.kind, size })
      }
      return entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1))
    },
    async remove(absPath, { recursive = true } = {}) {
      const segs = splitSegments(absPath)
      if (!segs.length) throw new Error('Cannot remove root')
      const name = segs.pop()
      try {
        const dir = await getDirHandle(segs, false)
        await dir.removeEntry(name, { recursive })
        return true
      } catch {
        return false
      }
    },
    async stat(absPath) {
      const segs = splitSegments(absPath)
      if (!segs.length) return { kind: 'directory', size: 0 }
      const name = segs.pop()
      try {
        const dir = await getDirHandle(segs, false)
        try {
          const fh = await dir.getFileHandle(name, { create: false })
          const file = await fh.getFile()
          return { kind: 'file', size: file.size }
        } catch {
          await dir.getDirectoryHandle(name, { create: false })
          return { kind: 'directory', size: 0 }
        }
      } catch {
        return null
      }
    },
    async exists(absPath) {
      const segs = splitSegments(absPath)
      if (!segs.length) return true
      const name = segs.pop()
      try {
        const dir = await getDirHandle(segs, false)
        try {
          await dir.getFileHandle(name, { create: false })
          return true
        } catch {
          await dir.getDirectoryHandle(name, { create: false })
          return true
        }
      } catch {
        return false
      }
    },
  }
}

export function createKernelVfs(win = globalThis.window) {
  let backendPromise = null
  const listeners = new Set()

  function emit(event) {
    for (const fn of listeners) {
      try { fn(event) } catch {}
    }
  }

  async function getBackend() {
    if (!backendPromise) {
      backendPromise = (async () => {
        try {
          const storage = win?.navigator?.storage
          if (storage && typeof storage.getDirectory === 'function') {
            const opfsRoot = await storage.getDirectory()
            const osRoot = await opfsRoot.getDirectoryHandle(OPFS_ROOT_DIR, { create: true })
            const backend = createOpfsBackend(osRoot)
            await backend.ensureDir('/home')
            await backend.ensureDir('/home/Desktop')
            await backend.ensureDir('/apps')
            await backend.ensureDir('/bin')
            await backend.ensureDir('/tmp')
            return backend
          }
        } catch {}
        const fallback = createMemoryBackend(win)
        await fallback.ensureDir('/home')
        await fallback.ensureDir('/home/Desktop')
        await fallback.ensureDir('/apps')
        await fallback.ensureDir('/bin')
        await fallback.ensureDir('/tmp')
        return fallback
      })()
    }
    return backendPromise
  }

  async function copyRecursive(b, srcPath, dstPath) {
    const entries = await b.list(srcPath)
    await b.ensureDir(dstPath)
    for (const e of entries) {
      const from = normalizeVfsPath(`${srcPath}/${e.name}`)
      const to = normalizeVfsPath(`${dstPath}/${e.name}`)
      if (e.kind === 'directory') {
        await copyRecursive(b, from, to)
      } else {
        const bytes = await b.readBytes(from)
        await b.writeBytes(to, bytes)
      }
    }
  }

  return {
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    async backendName() {
      const b = await getBackend()
      return b.backend
    },
    async ensureDir(path) {
      const b = await getBackend()
      const norm = normalizeVfsPath(path)
      await b.ensureDir(norm)
      emit({ type: 'mkdir', path: norm })
    },
    async readText(path) {
      const b = await getBackend()
      return b.readText(normalizeVfsPath(path))
    },
    async readBytes(path) {
      const b = await getBackend()
      return b.readBytes(normalizeVfsPath(path))
    },
    async writeText(path, content) {
      const b = await getBackend()
      const norm = normalizeVfsPath(path)
      await b.writeText(norm, content)
      emit({ type: 'write', path: norm })
    },
    async writeBytes(path, bytes) {
      const b = await getBackend()
      const norm = normalizeVfsPath(path)
      await b.writeBytes(norm, bytes)
      emit({ type: 'write', path: norm })
    },
    async list(path = '/') {
      const b = await getBackend()
      return b.list(normalizeVfsPath(path))
    },
    async remove(path, opts) {
      const b = await getBackend()
      const norm = normalizeVfsPath(path)
      const ok = await b.remove(norm, opts)
      if (ok) emit({ type: 'remove', path: norm })
      return ok
    },
    async move(srcPath, dstPath) {
      const b = await getBackend()
      const src = normalizeVfsPath(srcPath)
      const dst = normalizeVfsPath(dstPath)
      if (src === dst) return true
      if (src === '/' || dst === '/') throw new Error('Cannot move root directory')
      if (dst.startsWith(src + '/')) throw new Error('Cannot move a folder into itself')
      const info = await b.stat(src)
      if (!info) throw new Error(`ENOENT: ${src}`)

      if (info.kind === 'directory') {
        await copyRecursive(b, src, dst)
      } else {
        const bytes = await b.readBytes(src)
        await b.writeBytes(dst, bytes)
      }
      await b.remove(src, { recursive: true })
      emit({ type: 'move', from: src, to: dst })
      return true
    },
    async exists(path) {
      const b = await getBackend()
      return b.exists(normalizeVfsPath(path))
    },
    async stat(path) {
      const b = await getBackend()
      return b.stat(normalizeVfsPath(path))
    },
  }
}
