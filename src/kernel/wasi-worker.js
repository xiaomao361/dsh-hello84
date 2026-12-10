// Hello '84 OS — Inline Blob Web Worker WASI Process Manager
// Runs /bin/*.wasm binaries off the main thread with hard timeout kill and VFS /home sync.

import {
  WasiExit,
  createWasiPreview1,
  runWasiBytes,
  buildHelloWasiBinary,
  buildUpperWasiBinary,
} from './wasi.js'
import { normalizeVfsPath } from './vfs.js'

const BIN_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,31}$/i

function isValidWasmMagic(bytes) {
  return bytes instanceof Uint8Array
    && bytes.byteLength >= 8
    && bytes[0] === 0x00
    && bytes[1] === 0x61
    && bytes[2] === 0x73
    && bytes[3] === 0x6d
}

export function buildWorkerSource() {
  // Embed the exact WASI Preview 1 runtime into a self-contained Blob Worker.
  // Wrap toString() outputs as expressions so esbuild's anonymous `class extends Error` never causes SyntaxError.
  return `
    const ERRNO = { SUCCESS:0, BADF:8, EXIST:20, INVAL:28, ISDIR:31, NOENT:44, NOSYS:52, NOTDIR:54, NOTEMPTY:55 };
    const FILETYPE = { UNKNOWN:0, CHARACTER_DEVICE:2, DIRECTORY:3, REGULAR_FILE:4 };
    const OFLAGS = { CREAT:1, DIRECTORY:2, EXCL:4, TRUNC:8 };
    const WasiExit = (${WasiExit.toString()});
    const createWasiPreview1 = (${createWasiPreview1.toString()});
    const runWasiBytes = (${runWasiBytes.toString()});

    self.onmessage = async (ev) => {
      const { wasmBytes, args, env, stdin, filesEntries } = ev.data;
      try {
        const files = new Map();
        for (const [k, v] of (filesEntries || [])) {
          files.set(k, v instanceof Uint8Array ? v : new Uint8Array(v));
        }
        const res = await runWasiBytes(
          wasmBytes instanceof Uint8Array ? wasmBytes : new Uint8Array(wasmBytes),
          { args, env, stdin, files, preopenPath: '/home' }
        );
        const dirtyEntries = [];
        for (const [k, v] of res.dirtyFiles.entries()) {
          dirtyEntries.push([k, v]);
        }
        self.postMessage({
          ok: true,
          exitCode: res.exitCode,
          stdout: res.stdout,
          stderr: res.stderr,
          dirtyEntries,
          engine: 'worker-wasi',
        });
      } catch (err) {
        self.postMessage({
          ok: false,
          error: String(err && err.message || err),
        });
      }
    };
  `
}

async function runInBlobWorker(win, payload, { timeoutMs = 15000, signal } = {}) {
  const WorkerCtor = win?.Worker
  const BlobCtor = win?.Blob
  const UrlApi = win?.URL
  if (typeof WorkerCtor !== 'function' || typeof BlobCtor !== 'function' || typeof UrlApi?.createObjectURL !== 'function') {
    return null
  }

  let blobUrl = null
  let worker = null

  return new Promise((resolve, reject) => {
    let settled = false
    function cleanup() {
      clearTimeout(timer)
      if (signal) {
        try { signal.removeEventListener('abort', onAbort) } catch {}
      }
      if (worker) {
        try { worker.terminate() } catch {}
      }
      if (blobUrl) {
        try { UrlApi.revokeObjectURL(blobUrl) } catch {}
      }
    }
    function ok(res) {
      if (settled) return
      settled = true
      cleanup()
      resolve(res)
    }
    function fail(err) {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    }
    function onAbort() {
      fail(new Error('WASI process aborted'))
    }

    const timer = setTimeout(() => {
      fail(new Error(`WASI process timed out after ${timeoutMs}ms (terminated)`))
    }, timeoutMs)

    if (signal) {
      if (signal.aborted) { onAbort(); return }
      signal.addEventListener('abort', onAbort, { once: true })
    }

    try {
      blobUrl = UrlApi.createObjectURL(new BlobCtor([buildWorkerSource()], { type: 'text/javascript' }))
      worker = new WorkerCtor(blobUrl)
      worker.onmessage = ev => {
        const data = ev?.data
        if (!data) { fail(new Error('Empty WASI worker reply')); return }
        if (!data.ok) { fail(new Error(data.error || 'WASI execution failed')); return }
        ok(data)
      }
      worker.onerror = ev => {
        fail(new Error(ev?.message || 'WASI worker error'))
      }
      worker.postMessage(payload)
    } catch (err) {
      fail(err)
    }
  })
}

async function snapshotHomeFiles(vfs, dir = '/home', prefix = '', out = new Map(), budget = { count: 0 }) {
  if (budget.count > 64) return out
  const entries = await vfs.list(dir)
  for (const entry of entries) {
    if (budget.count > 64) break
    const full = `${dir}/${entry.name}`
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.kind === 'directory') {
      if (entry.name === 'data') continue // keep app private dirs isolated from generic CLI
      await snapshotHomeFiles(vfs, full, rel, out, budget)
    } else if (entry.kind === 'file' && entry.size <= 512 * 1024) {
      try {
        out.set(rel, await vfs.readBytes(full))
        budget.count++
      } catch {}
    }
  }
  return out
}

async function commitDirtyHomeFiles(vfs, dirtyEntries) {
  for (const [rel, data] of dirtyEntries) {
    const abs = normalizeVfsPath(`/home/${rel}`)
    if (!abs.startsWith('/home/')) continue
    if (data === null) {
      await vfs.remove(abs).catch(() => {})
    } else {
      await vfs.writeBytes(abs, data instanceof Uint8Array ? data : new Uint8Array(data))
    }
  }
}

export function createProcManager(win, vfs) {
  return {
    async listBins() {
      const entries = await vfs.list('/bin')
      return entries
        .filter(e => e.kind === 'file' && e.name.endsWith('.wasm'))
        .map(e => ({
          name: e.name.slice(0, -5),
          file: `/bin/${e.name}`,
          size: e.size,
        }))
    },

    async hasBin(cmdName) {
      const clean = String(cmdName || '').trim().replace(/\.wasm$/i, '')
      if (!BIN_NAME_RE.test(clean)) return false
      return vfs.exists(`/bin/${clean}.wasm`)
    },

    async installBin(cmdName, bytes) {
      const clean = String(cmdName || '').trim().replace(/\.wasm$/i, '')
      if (!BIN_NAME_RE.test(clean)) {
        return { ok: false, error: 'Invalid binary name (use letters, digits, ., _, -)' }
      }
      const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
      if (!isValidWasmMagic(data)) {
        return { ok: false, error: 'Invalid WebAssembly binary (missing \\0asm magic header)' }
      }
      await vfs.ensureDir('/bin')
      const path = `/bin/${clean}.wasm`
      await vfs.writeBytes(path, data)
      return { ok: true, name: clean, path, size: data.byteLength }
    },

    async installDemos() {
      const r1 = await this.installBin('wasi-hello', buildHelloWasiBinary())
      const r2 = await this.installBin('upper', buildUpperWasiBinary())
      return [r1, r2]
    },

    async removeBin(cmdName) {
      const clean = String(cmdName || '').trim().replace(/\.wasm$/i, '')
      if (!BIN_NAME_RE.test(clean)) return { ok: false, error: 'Invalid binary name' }
      const removed = await vfs.remove(`/bin/${clean}.wasm`)
      return { ok: removed, name: clean }
    },

    async exec(cmdOrPath, args = [], { stdin = '', env = {}, timeoutMs = 15000, signal } = {}) {
      const raw = String(cmdOrPath || '').trim()
      if (!raw) throw new Error('Missing command or .wasm path')
      const binPath = raw.startsWith('/')
        ? normalizeVfsPath(raw)
        : `/bin/${raw.replace(/\.wasm$/i, '')}.wasm`
      const wasmBytes = await vfs.readBytes(binPath)
      if (!isValidWasmMagic(wasmBytes)) {
        throw new Error(`Not a valid .wasm binary: ${binPath}`)
      }

      const cmdLabel = binPath.split('/').pop().replace(/\.wasm$/i, '')
      const argv = [cmdLabel, ...args.map(String)]
      const fullEnv = { HOME: '/home', OS: 'Hello84', ...env }
      const filesMap = await snapshotHomeFiles(vfs)
      const filesEntries = [...filesMap.entries()]

      const workerRes = await runInBlobWorker(
        win,
        { wasmBytes, args: argv, env: fullEnv, stdin, filesEntries },
        { timeoutMs, signal }
      )

      if (workerRes) {
        await commitDirtyHomeFiles(vfs, workerRes.dirtyEntries || [])
        return {
          exitCode: workerRes.exitCode,
          stdout: workerRes.stdout,
          stderr: workerRes.stderr,
          engine: workerRes.engine,
        }
      }

      // Main-thread fallback (Node / JSDOM / restricted environments)
      const res = await runWasiBytes(wasmBytes, {
        args: argv,
        env: fullEnv,
        stdin,
        files: filesMap,
        preopenPath: '/home',
      })
      await commitDirtyHomeFiles(vfs, [...res.dirtyFiles.entries()])
      return {
        exitCode: res.exitCode,
        stdout: res.stdout,
        stderr: res.stderr,
        engine: 'inline-wasi',
      }
    },
  }
}
