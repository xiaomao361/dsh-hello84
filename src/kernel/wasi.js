// Hello '84 OS — Zero-dependency WASI Preview 1 (wasi_snapshot_preview1) Runtime
// Works both in Web Workers (with OPFS sync handles or preloaded VFS) and in Node/main-thread fallback.

const ERRNO = {
  SUCCESS: 0,
  BADF: 8,
  EXIST: 20,
  INVAL: 28,
  ISDIR: 31,
  NOENT: 44,
  NOSYS: 52,
  NOTDIR: 54,
  NOTEMPTY: 55,
}

const FILETYPE = {
  UNKNOWN: 0,
  CHARACTER_DEVICE: 2,
  DIRECTORY: 3,
  REGULAR_FILE: 4,
}

const OFLAGS = {
  CREAT: 1,
  DIRECTORY: 2,
  EXCL: 4,
  TRUNC: 8,
}

export class WasiExit extends Error {
  constructor(code) {
    super(`WASI proc_exit(${code})`)
    this.name = 'WasiExit'
    this.exitCode = Number(code) || 0
  }
}

export function createWasiPreview1({
  args = [],
  env = {},
  stdin = '',
  files = new Map(), // relative path under /home (e.g. "note.txt") -> Uint8Array
  preopenPath = '/home',
} = {}) {
  const enc = new TextEncoder()
  const dec = new TextDecoder()

  const stdinBytes = stdin instanceof Uint8Array ? stdin : enc.encode(String(stdin || ''))
  let stdinPos = 0
  const stdoutChunks = []
  const stderrChunks = []
  const dirtyFiles = new Map() // relPath -> Uint8Array | null (null = deleted)

  // File descriptors: 0=stdin, 1=stdout, 2=stderr, 3=preopen dir (/home)
  const fds = new Map([
    [0, { kind: 'stdin' }],
    [1, { kind: 'stdout' }],
    [2, { kind: 'stderr' }],
    [3, { kind: 'preopen', path: preopenPath }],
  ])
  let nextFd = 4
  let memory = null

  function view() {
    return new DataView(memory.buffer)
  }
  function u8() {
    return new Uint8Array(memory.buffer)
  }

  function normRel(raw) {
    const parts = []
    for (const seg of String(raw || '').replace(/\\/g, '/').split('/')) {
      if (!seg || seg === '.') continue
      if (seg === '..') {
        if (!parts.length) return null // block escape outside preopen
        parts.pop()
      } else {
        parts.push(seg)
      }
    }
    return parts.join('/')
  }

  function readStr(ptr, len) {
    return dec.decode(u8().subarray(ptr, ptr + len))
  }

  const argBufs = args.map(a => enc.encode(`${a}\0`))
  const envEntries = Object.entries(env).map(([k, v]) => enc.encode(`${k}=${v}\0`))

  const wasiImports = {
    args_sizes_get(argcPtr, argvBufSizePtr) {
      const dv = view()
      dv.setUint32(argcPtr, argBufs.length, true)
      const total = argBufs.reduce((s, b) => s + b.length, 0)
      dv.setUint32(argvBufSizePtr, total, true)
      return ERRNO.SUCCESS
    },

    args_get(argvPtr, argvBufPtr) {
      const dv = view()
      const mem = u8()
      let offset = argvBufPtr
      for (let i = 0; i < argBufs.length; i++) {
        dv.setUint32(argvPtr + i * 4, offset, true)
        mem.set(argBufs[i], offset)
        offset += argBufs[i].length
      }
      return ERRNO.SUCCESS
    },

    environ_sizes_get(countPtr, bufSizePtr) {
      const dv = view()
      dv.setUint32(countPtr, envEntries.length, true)
      const total = envEntries.reduce((s, b) => s + b.length, 0)
      dv.setUint32(bufSizePtr, total, true)
      return ERRNO.SUCCESS
    },

    environ_get(environPtr, environBufPtr) {
      const dv = view()
      const mem = u8()
      let offset = environBufPtr
      for (let i = 0; i < envEntries.length; i++) {
        dv.setUint32(environPtr + i * 4, offset, true)
        mem.set(envEntries[i], offset)
        offset += envEntries[i].length
      }
      return ERRNO.SUCCESS
    },

    fd_prestat_get(fd, bufPtr) {
      const entry = fds.get(fd)
      if (!entry || entry.kind !== 'preopen') return ERRNO.BADF
      const dv = view()
      dv.setUint8(bufPtr, 0) // preopentype_dir
      dv.setUint32(bufPtr + 4, enc.encode(entry.path).length, true)
      return ERRNO.SUCCESS
    },

    fd_prestat_dir_name(fd, pathPtr, pathLen) {
      const entry = fds.get(fd)
      if (!entry || entry.kind !== 'preopen') return ERRNO.BADF
      const encoded = enc.encode(entry.path)
      u8().set(encoded.subarray(0, pathLen), pathPtr)
      return ERRNO.SUCCESS
    },

    fd_fdstat_get(fd, statPtr) {
      const entry = fds.get(fd)
      if (!entry) return ERRNO.BADF
      const dv = view()
      const ftype = entry.kind === 'preopen'
        ? FILETYPE.DIRECTORY
        : entry.kind === 'file'
          ? FILETYPE.REGULAR_FILE
          : FILETYPE.CHARACTER_DEVICE
      dv.setUint8(statPtr, ftype)
      dv.setUint16(statPtr + 2, 0, true) // flags
      dv.setBigUint64(statPtr + 8, 0xffffffffffffffffn, true) // rights_base
      dv.setBigUint64(statPtr + 16, 0xffffffffffffffffn, true) // rights_inheriting
      return ERRNO.SUCCESS
    },

    fd_fdstat_set_flags() {
      return ERRNO.SUCCESS
    },

    fd_filestat_get(fd, statPtr) {
      const entry = fds.get(fd)
      if (!entry) return ERRNO.BADF
      const dv = view()
      u8().fill(0, statPtr, statPtr + 64)
      const ftype = entry.kind === 'preopen' ? FILETYPE.DIRECTORY : FILETYPE.REGULAR_FILE
      dv.setUint8(statPtr + 16, ftype)
      const size = entry.kind === 'file' ? BigInt(entry.data.length) : 0n
      dv.setBigUint64(statPtr + 32, size, true)
      return ERRNO.SUCCESS
    },

    fd_read(fd, iovsPtr, iovsLen, nreadPtr) {
      const entry = fds.get(fd)
      if (!entry) return ERRNO.BADF
      const dv = view()
      const mem = u8()
      let total = 0

      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv.getUint32(iovsPtr + i * 8, true)
        const len = dv.getUint32(iovsPtr + i * 8 + 4, true)
        if (len === 0) continue

        if (entry.kind === 'stdin') {
          const avail = Math.min(len, stdinBytes.length - stdinPos)
          if (avail <= 0) break
          mem.set(stdinBytes.subarray(stdinPos, stdinPos + avail), ptr)
          stdinPos += avail
          total += avail
        } else if (entry.kind === 'file') {
          const avail = Math.min(len, entry.data.length - entry.pos)
          if (avail <= 0) break
          mem.set(entry.data.subarray(entry.pos, entry.pos + avail), ptr)
          entry.pos += avail
          total += avail
        } else {
          return ERRNO.BADF
        }
      }
      dv.setUint32(nreadPtr, total, true)
      return ERRNO.SUCCESS
    },

    fd_write(fd, iovsPtr, iovsLen, nwrittenPtr) {
      const entry = fds.get(fd)
      if (!entry) return ERRNO.BADF
      const dv = view()
      const mem = u8()
      let total = 0

      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv.getUint32(iovsPtr + i * 8, true)
        const len = dv.getUint32(iovsPtr + i * 8 + 4, true)
        if (len === 0) continue
        const chunk = mem.slice(ptr, ptr + len)
        if (entry.kind === 'stdout') {
          stdoutChunks.push(chunk)
          total += len
        } else if (entry.kind === 'stderr') {
          stderrChunks.push(chunk)
          total += len
        } else if (entry.kind === 'file') {
          const end = entry.pos + len
          if (end > entry.data.length) {
            const grown = new Uint8Array(end)
            grown.set(entry.data)
            entry.data = grown
          }
          entry.data.set(chunk, entry.pos)
          entry.pos = end
          files.set(entry.relPath, entry.data)
          dirtyFiles.set(entry.relPath, entry.data)
          total += len
        } else {
          return ERRNO.BADF
        }
      }
      dv.setUint32(nwrittenPtr, total, true)
      return ERRNO.SUCCESS
    },

    fd_seek(fd, offset, whence, newOffsetPtr) {
      const entry = fds.get(fd)
      if (!entry || entry.kind !== 'file') return ERRNO.BADF
      const off = Number(offset)
      let next = entry.pos
      if (whence === 0) next = off
      else if (whence === 1) next = entry.pos + off
      else if (whence === 2) next = entry.data.length + off
      else return ERRNO.INVAL
      if (next < 0) return ERRNO.INVAL
      entry.pos = next
      view().setBigUint64(newOffsetPtr, BigInt(entry.pos), true)
      return ERRNO.SUCCESS
    },

    fd_tell(fd, offsetPtr) {
      const entry = fds.get(fd)
      if (!entry || entry.kind !== 'file') return ERRNO.BADF
      view().setBigUint64(offsetPtr, BigInt(entry.pos), true)
      return ERRNO.SUCCESS
    },

    fd_close(fd) {
      if (fd <= 3) return ERRNO.SUCCESS
      if (!fds.has(fd)) return ERRNO.BADF
      fds.delete(fd)
      return ERRNO.SUCCESS
    },

    fd_sync() { return ERRNO.SUCCESS },
    fd_datasync() { return ERRNO.SUCCESS },
    fd_advise() { return ERRNO.SUCCESS },

    path_open(dirfd, _dirflags, pathPtr, pathLen, oflags, _rightsBase, _rightsInh, _fdflags, openedFdPtr) {
      const dir = fds.get(dirfd)
      if (!dir || dir.kind !== 'preopen') return ERRNO.BADF
      const rel = normRel(readStr(pathPtr, pathLen))
      if (!rel) return ERRNO.INVAL

      let existing = files.get(rel)
      if (!existing) {
        if (!(oflags & OFLAGS.CREAT)) return ERRNO.NOENT
        existing = new Uint8Array(0)
        files.set(rel, existing)
        dirtyFiles.set(rel, existing)
      } else if ((oflags & OFLAGS.CREAT) && (oflags & OFLAGS.EXCL)) {
        return ERRNO.EXIST
      }

      if (oflags & OFLAGS.TRUNC) {
        existing = new Uint8Array(0)
        files.set(rel, existing)
        dirtyFiles.set(rel, existing)
      }

      const fd = nextFd++
      fds.set(fd, { kind: 'file', relPath: rel, data: existing, pos: 0 })
      view().setUint32(openedFdPtr, fd, true)
      return ERRNO.SUCCESS
    },

    path_filestat_get(dirfd, _flags, pathPtr, pathLen, statPtr) {
      const dir = fds.get(dirfd)
      if (!dir || dir.kind !== 'preopen') return ERRNO.BADF
      const rel = normRel(readStr(pathPtr, pathLen))
      if (!rel || !files.has(rel)) return ERRNO.NOENT
      const data = files.get(rel)
      const dv = view()
      u8().fill(0, statPtr, statPtr + 64)
      dv.setUint8(statPtr + 16, FILETYPE.REGULAR_FILE)
      dv.setBigUint64(statPtr + 32, BigInt(data.length), true)
      return ERRNO.SUCCESS
    },

    path_unlink_file(dirfd, pathPtr, pathLen) {
      const dir = fds.get(dirfd)
      if (!dir || dir.kind !== 'preopen') return ERRNO.BADF
      const rel = normRel(readStr(pathPtr, pathLen))
      if (!rel || !files.has(rel)) return ERRNO.NOENT
      files.delete(rel)
      dirtyFiles.set(rel, null)
      return ERRNO.SUCCESS
    },

    path_create_directory() { return ERRNO.SUCCESS },
    path_remove_directory() { return ERRNO.NOSYS },
    fd_readdir() { return ERRNO.NOSYS },

    clock_res_get(_id, resPtr) {
      view().setBigUint64(resPtr, 1000000n, true)
      return ERRNO.SUCCESS
    },

    clock_time_get(_id, _precision, timePtr) {
      view().setBigUint64(timePtr, BigInt(Date.now()) * 1000000n, true)
      return ERRNO.SUCCESS
    },

    random_get(bufPtr, bufLen) {
      const slice = u8().subarray(bufPtr, bufPtr + bufLen)
      if (globalThis.crypto?.getRandomValues) {
        globalThis.crypto.getRandomValues(slice)
      } else {
        for (let i = 0; i < slice.length; i++) slice[i] = Math.floor(Math.random() * 256)
      }
      return ERRNO.SUCCESS
    },

    poll_oneoff() { return ERRNO.NOSYS },
    sched_yield() { return ERRNO.SUCCESS },

    proc_exit(code) {
      throw new WasiExit(code)
    },
  }

  function concatChunks(chunks) {
    const total = chunks.reduce((s, c) => s + c.length, 0)
    const out = new Uint8Array(total)
    let off = 0
    for (const c of chunks) {
      out.set(c, off)
      off += c.length
    }
    return dec.decode(out)
  }

  return {
    imports: { wasi_snapshot_preview1: wasiImports },
    setMemory(mem) { memory = mem },
    getResult(exitCode = 0) {
      return {
        exitCode,
        stdout: concatChunks(stdoutChunks),
        stderr: concatChunks(stderrChunks),
        dirtyFiles,
      }
    },
  }
}

export async function runWasiBytes(wasmBytes, opts = {}) {
  const wasi = createWasiPreview1(opts)
  const { instance } = await WebAssembly.instantiate(wasmBytes, wasi.imports)
  if (!instance.exports.memory) {
    throw new Error('WASI module does not export memory')
  }
  wasi.setMemory(instance.exports.memory)
  const start = instance.exports._start
  if (typeof start !== 'function') {
    throw new Error('WASI module does not export _start')
  }
  let exitCode = 0
  try {
    start()
  } catch (err) {
    if (err instanceof WasiExit) exitCode = err.exitCode
    else throw err
  }
  return wasi.getResult(exitCode)
}

// --- Tiny WASM binary assembler for built-in real wasm32-wasip1 demo tools ---
function uleb(n) {
  const out = []
  let v = n >>> 0
  do {
    let b = v & 0x7f
    v >>>= 7
    if (v !== 0) b |= 0x80
    out.push(b)
  } while (v !== 0)
  return out
}

function sleb(n) {
  const out = []
  let v = n | 0
  while (true) {
    const b = v & 0x7f
    v >>= 7
    const done = (v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)
    out.push(done ? b : (b | 0x80))
    if (done) break
  }
  return out
}

function encodeStr(s) {
  const bytes = Array.from(new TextEncoder().encode(s))
  return [...uleb(bytes.length), ...bytes]
}

function encodeSection(id, body) {
  return [id, ...uleb(body.length), ...body]
}

// Builds a genuine wasm32-wasip1 binary that writes a static message via fd_write(1)
export function buildHelloWasiBinary(message = "Hello from Hello '84 WASI (wasm32-wasip1)!\n") {
  const msgBytes = Array.from(new TextEncoder().encode(message))
  const msgPtr = 64
  const msgLen = msgBytes.length

  // Type 0: (i32, i32, i32, i32) -> i32   [fd_write]
  // Type 1: () -> ()                      [_start]
  const typeSec = encodeSection(1, [
    2,
    0x60, 4, 0x7f, 0x7f, 0x7f, 0x7f, 1, 0x7f,
    0x60, 0, 0,
  ])
  // Import 0: wasi_snapshot_preview1.fd_write : type 0
  const importSec = encodeSection(2, [
    1,
    ...encodeStr('wasi_snapshot_preview1'),
    ...encodeStr('fd_write'),
    0x00, 0,
  ])
  // Function 1 (_start): type 1
  const funcSec = encodeSection(3, [1, 1])
  // Memory: 1 page (64KB)
  const memSec = encodeSection(5, [1, 0x00, 1])
  // Exports: memory (mem 0), _start (func 1)
  const exportSec = encodeSection(7, [
    2,
    ...encodeStr('memory'), 0x02, 0,
    ...encodeStr('_start'), 0x00, 1,
  ])
  // _start body: iov at 0 = {ptr: msgPtr, len: msgLen}; call fd_write(1, 0, 1, 16); drop
  const body = [
    0, // 0 locals
    // i32.store(0, msgPtr)
    0x41, 0, 0x41, ...sleb(msgPtr), 0x36, 2, 0,
    // i32.store(4, msgLen)
    0x41, 4, 0x41, ...sleb(msgLen), 0x36, 2, 0,
    // fd_write(1, 0, 1, 16)
    0x41, 1, 0x41, 0, 0x41, 1, 0x41, 16, 0x10, 0,
    0x1a, // drop
    0x0b, // end
  ]
  const codeSec = encodeSection(10, [1, ...uleb(body.length), ...body])
  // Data segment at msgPtr
  const dataSec = encodeSection(11, [
    1,
    0x00, 0x41, ...sleb(msgPtr), 0x0b,
    ...uleb(msgBytes.length), ...msgBytes,
  ])

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSec, ...importSec, ...funcSec, ...memSec, ...exportSec, ...codeSec, ...dataSec,
  ])
}

// Builds a genuine wasm32-wasip1 filter binary: reads stdin via fd_read(0), uppercases ASCII a-z, writes stdout via fd_write(1)
export function buildUpperWasiBinary() {
  const BUF_PTR = 1024
  const BUF_CAP = 4096

  // Type 0: (i32, i32, i32, i32) -> i32 [fd_read, fd_write]
  // Type 1: () -> () [_start]
  const typeSec = encodeSection(1, [
    2,
    0x60, 4, 0x7f, 0x7f, 0x7f, 0x7f, 1, 0x7f,
    0x60, 0, 0,
  ])
  // Import 0: fd_read, Import 1: fd_write
  const importSec = encodeSection(2, [
    2,
    ...encodeStr('wasi_snapshot_preview1'), ...encodeStr('fd_read'), 0x00, 0,
    ...encodeStr('wasi_snapshot_preview1'), ...encodeStr('fd_write'), 0x00, 0,
  ])
  const funcSec = encodeSection(3, [1, 1])
  const memSec = encodeSection(5, [1, 0x00, 1])
  const exportSec = encodeSection(7, [
    2,
    ...encodeStr('memory'), 0x02, 0,
    ...encodeStr('_start'), 0x00, 2,
  ])

  // Locals: 0=nread (i32), 1=i (i32), 2=ch (i32)
  const body = [
    1, 3, 0x7f, // 3 x i32 locals
    // outer loop
    0x02, 0x40, // block $done
      0x03, 0x40, // loop $read_loop
        // iov[0] = { BUF_PTR, BUF_CAP } at addr 0
        0x41, 0, 0x41, ...sleb(BUF_PTR), 0x36, 2, 0,
        0x41, 4, 0x41, ...sleb(BUF_CAP), 0x36, 2, 0,
        // fd_read(0, 0, 1, 16)
        0x41, 0, 0x41, 0, 0x41, 1, 0x41, 16, 0x10, 0, 0x1a,
        // nread = i32.load(16)
        0x41, 16, 0x28, 2, 0, 0x22, 0,
        // if nread == 0 -> br $done
        0x45, 0x0d, 1,
        // i = 0
        0x41, 0, 0x21, 1,
        // inner transform loop
        0x02, 0x40, // block $xform_done
          0x03, 0x40, // loop $xform
            // if i >= nread -> br $xform_done
            0x20, 1, 0x20, 0, 0x4f, 0x0d, 1,
            // ch = u8[BUF_PTR + i]
            0x20, 1, 0x41, ...sleb(BUF_PTR), 0x6a, 0x2d, 0, 0, 0x22, 2,
            // if ch >= 97 ('a') && ch <= 122 ('z')
            0x41, ...sleb(97), 0x4f, // ch >= 97 (i32.ge_u)
            0x20, 2, 0x41, ...sleb(122), 0x4d, // ch <= 122 (i32.le_u)
            0x71, // i32.and
            0x04, 0x40, // if
              0x20, 1, 0x41, ...sleb(BUF_PTR), 0x6a,
              0x20, 2, 0x41, 32, 0x6b, // ch - 32
              0x3a, 0, 0, // i32.store8
            0x0b, // end if
            // i++
            0x20, 1, 0x41, 1, 0x6a, 0x21, 1,
            0x0c, 0, // br $xform
          0x0b, // end loop
        0x0b, // end block
        // write back: iov[0] = { BUF_PTR, nread }
        0x41, 0, 0x41, ...sleb(BUF_PTR), 0x36, 2, 0,
        0x41, 4, 0x20, 0, 0x36, 2, 0,
        // fd_write(1, 0, 1, 20)
        0x41, 1, 0x41, 0, 0x41, 1, 0x41, 20, 0x10, 1, 0x1a,
        0x0c, 0, // br $read_loop
      0x0b, // end loop
    0x0b, // end block
    0x0b, // end func
  ]
  const codeSec = encodeSection(10, [1, ...uleb(body.length), ...body])

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSec, ...importSec, ...funcSec, ...memSec, ...exportSec, ...codeSec,
  ])
}
