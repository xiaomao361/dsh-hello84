// Hello '84 OS Kernel Capability Probe
// Tests host/browser constraints before committing to sandbox iframe, Worker, WASI, and OPFS strategies.

// Minimal valid 41-byte WASM module exporting add(i32, i32) -> i32
export const MINIMAL_ADD_WASM = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x07, 0x01, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f,
  0x03, 0x02, 0x01, 0x00,
  0x07, 0x07, 0x01, 0x03, 0x61, 0x64, 0x64, 0x00, 0x00,
  0x0a, 0x09, 0x01, 0x07, 0x00, 0x20, 0x00, 0x20, 0x01, 0x6a, 0x0b,
])

function errMsg(err) {
  if (!err) return 'unknown error'
  return String(err.message || err)
}

function makeNonce() {
  return `h84_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

async function probeIframeSandbox(win, mode, timeoutMs = 1500) {
  const doc = win?.document
  if (!doc || !doc.body || typeof win.addEventListener !== 'function') {
    return { ok: false, error: 'DOM/window unavailable' }
  }
  const nonce = makeNonce()
  const html = `<!doctype html><html><body><script>try{parent.postMessage({__h84Probe:${JSON.stringify(nonce)},ok:true},'*')}catch(e){parent.postMessage({__h84Probe:${JSON.stringify(nonce)},ok:false,error:String(e)},'*')}</script></body></html>`
  const iframe = doc.createElement('iframe')
  iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;'
  let blobUrl = null

  return new Promise(resolve => {
    let settled = false
    const start = Date.now()

    function finish(result) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { win.removeEventListener('message', onMessage) } catch {}
      try { iframe.remove() } catch {}
      if (blobUrl) {
        try { win.URL?.revokeObjectURL?.(blobUrl) } catch {}
      }
      resolve({ ...result, ms: Date.now() - start })
    }

    function onMessage(ev) {
      const data = ev?.data
      if (!data || data.__h84Probe !== nonce) return
      if (data.ok) finish({ ok: true })
      else finish({ ok: false, error: data.error || 'sandbox script failed' })
    }

    const timer = setTimeout(() => {
      finish({ ok: false, error: `timeout (${timeoutMs}ms) — likely blocked by CSP or sandbox` })
    }, timeoutMs)

    win.addEventListener('message', onMessage)

    try {
      if (mode === 'srcdoc') {
        iframe.srcdoc = html
      } else if (mode === 'blob') {
        if (typeof win.Blob !== 'function' || typeof win.URL?.createObjectURL !== 'function') {
          finish({ ok: false, error: 'Blob/URL.createObjectURL unavailable' })
          return
        }
        blobUrl = win.URL.createObjectURL(new win.Blob([html], { type: 'text/html' }))
        iframe.src = blobUrl
      } else {
        finish({ ok: false, error: `unknown mode: ${mode}` })
        return
      }
      doc.body.appendChild(iframe)
    } catch (err) {
      finish({ ok: false, error: errMsg(err) })
    }
  })
}

async function probeWasmMain(win) {
  const WA = win?.WebAssembly || globalThis.WebAssembly
  if (!WA || typeof WA.instantiate !== 'function') {
    return { ok: false, error: 'WebAssembly unavailable' }
  }
  const start = Date.now()
  try {
    const { instance } = await WA.instantiate(MINIMAL_ADD_WASM)
    const sum = instance.exports.add(2, 3)
    if (sum !== 5) return { ok: false, error: `unexpected result: ${sum}`, ms: Date.now() - start }
    return { ok: true, ms: Date.now() - start }
  } catch (err) {
    return { ok: false, error: errMsg(err), ms: Date.now() - start }
  }
}

async function probeWorkerSuite(win, timeoutMs = 2000) {
  const WorkerCtor = win?.Worker
  const BlobCtor = win?.Blob
  const UrlApi = win?.URL
  if (typeof WorkerCtor !== 'function' || typeof BlobCtor !== 'function' || typeof UrlApi?.createObjectURL !== 'function') {
    return {
      blobWorker: { ok: false, error: 'Worker/Blob unavailable' },
      wasmWorker: { ok: false, error: 'Worker unavailable' },
      opfsSyncHandle: { ok: false, error: 'Worker unavailable' },
    }
  }

  const wasmBytesJson = JSON.stringify(Array.from(MINIMAL_ADD_WASM))
  const workerCode = `
    self.onmessage = async () => {
      const out = {
        blobWorker: { ok: true },
        wasmWorker: { ok: false, error: 'not run' },
        opfsSyncHandle: { ok: false, error: 'not run' },
      };
      try {
        const bytes = new Uint8Array(${wasmBytesJson});
        const { instance } = await WebAssembly.instantiate(bytes);
        const sum = instance.exports.add(2, 3);
        out.wasmWorker = sum === 5 ? { ok: true } : { ok: false, error: 'bad result: ' + sum };
      } catch (e) {
        out.wasmWorker = { ok: false, error: String(e && e.message || e) };
      }
      try {
        if (!self.navigator || !self.navigator.storage || typeof self.navigator.storage.getDirectory !== 'function') {
          out.opfsSyncHandle = { ok: false, error: 'OPFS unavailable in worker' };
        } else {
          const root = await self.navigator.storage.getDirectory();
          const name = '.h84_probe_' + Date.now() + '.tmp';
          const fh = await root.getFileHandle(name, { create: true });
          if (typeof fh.createSyncAccessHandle !== 'function') {
            await root.removeEntry(name).catch(() => {});
            out.opfsSyncHandle = { ok: false, error: 'createSyncAccessHandle unavailable' };
          } else {
            const handle = await fh.createSyncAccessHandle();
            try {
              const payload = new TextEncoder().encode('h84');
              handle.write(payload, { at: 0 });
              handle.flush();
              const buf = new Uint8Array(3);
              handle.read(buf, { at: 0 });
              const text = new TextDecoder().decode(buf);
              out.opfsSyncHandle = text === 'h84' ? { ok: true } : { ok: false, error: 'readback mismatch' };
            } finally {
              handle.close();
              await root.removeEntry(name).catch(() => {});
            }
          }
        }
      } catch (e) {
        out.opfsSyncHandle = { ok: false, error: String(e && e.message || e) };
      }
      self.postMessage(out);
    };
  `

  let blobUrl = null
  let worker = null
  const start = Date.now()

  return new Promise(resolve => {
    let settled = false
    function finish(result) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (worker) {
        try { worker.terminate() } catch {}
      }
      if (blobUrl) {
        try { UrlApi.revokeObjectURL(blobUrl) } catch {}
      }
      resolve(result)
    }

    const timer = setTimeout(() => {
      finish({
        blobWorker: { ok: false, error: `timeout (${timeoutMs}ms) — likely blocked by CSP worker-src`, ms: Date.now() - start },
        wasmWorker: { ok: false, error: 'skipped (worker blocked)' },
        opfsSyncHandle: { ok: false, error: 'skipped (worker blocked)' },
      })
    }, timeoutMs)

    try {
      blobUrl = UrlApi.createObjectURL(new BlobCtor([workerCode], { type: 'text/javascript' }))
      worker = new WorkerCtor(blobUrl)
      worker.onmessage = ev => {
        const ms = Date.now() - start
        const data = ev?.data || {}
        finish({
          blobWorker: { ...(data.blobWorker || { ok: false, error: 'no data' }), ms },
          wasmWorker: data.wasmWorker || { ok: false, error: 'no data' },
          opfsSyncHandle: data.opfsSyncHandle || { ok: false, error: 'no data' },
        })
      }
      worker.onerror = ev => {
        const msg = ev?.message || 'worker error (likely CSP worker-src)'
        finish({
          blobWorker: { ok: false, error: msg, ms: Date.now() - start },
          wasmWorker: { ok: false, error: 'skipped (worker failed)' },
          opfsSyncHandle: { ok: false, error: 'skipped (worker failed)' },
        })
      }
      worker.postMessage('run')
    } catch (err) {
      finish({
        blobWorker: { ok: false, error: errMsg(err), ms: Date.now() - start },
        wasmWorker: { ok: false, error: 'skipped (worker constructor failed)' },
        opfsSyncHandle: { ok: false, error: 'skipped (worker constructor failed)' },
      })
    }
  })
}

async function probeOpfsMain(win) {
  const storage = win?.navigator?.storage
  if (!storage || typeof storage.getDirectory !== 'function') {
    return { ok: false, error: 'navigator.storage.getDirectory unavailable' }
  }
  const start = Date.now()
  const name = `.h84_main_probe_${Date.now()}.tmp`
  try {
    const root = await storage.getDirectory()
    const fh = await root.getFileHandle(name, { create: true })
    if (typeof fh.createWritable === 'function') {
      const w = await fh.createWritable()
      await w.write('h84')
      await w.close()
    }
    await root.removeEntry(name).catch(() => {})
    return { ok: true, ms: Date.now() - start }
  } catch (err) {
    return { ok: false, error: errMsg(err), ms: Date.now() - start }
  }
}

function probeStorageAndIsolation(win) {
  const indexedDB = { ok: Boolean(win?.indexedDB) }
  if (!indexedDB.ok) indexedDB.error = 'indexedDB unavailable'

  const crossOriginIsolated = Boolean(win?.crossOriginIsolated)
  const hasSab = typeof win?.SharedArrayBuffer === 'function'
  const sharedArrayBuffer = {
    ok: crossOriginIsolated && hasSab,
    crossOriginIsolated,
    ...(crossOriginIsolated && hasSab ? {} : { error: crossOriginIsolated ? 'SharedArrayBuffer missing' : 'crossOriginIsolated=false (expected in normal Web/Electron)' }),
  }

  return { indexedDB, sharedArrayBuffer }
}

export async function runKernelProbe(win = globalThis.window, { timeoutMs = 1500 } = {}) {
  const [iframeSrcdoc, iframeBlob, wasmMain, opfsMain, workerSuite] = await Promise.all([
    probeIframeSandbox(win, 'srcdoc', timeoutMs),
    probeIframeSandbox(win, 'blob', timeoutMs),
    probeWasmMain(win),
    probeOpfsMain(win),
    probeWorkerSuite(win, Math.max(timeoutMs, 2000)),
  ])
  const { indexedDB, sharedArrayBuffer } = probeStorageAndIsolation(win)

  const checks = {
    iframeSrcdoc,
    iframeBlob,
    blobWorker: workerSuite.blobWorker,
    wasmMain,
    wasmWorker: workerSuite.wasmWorker,
    opfsMain,
    opfsSyncHandle: workerSuite.opfsSyncHandle,
    indexedDB,
    sharedArrayBuffer,
  }

  const recommendations = {
    appSandbox: iframeSrcdoc.ok
      ? 'iframe-srcdoc'
      : iframeBlob.ok
        ? 'iframe-blob'
        : 'fallback-needed',
    vfsBackend: opfsMain.ok
      ? 'opfs'
      : indexedDB.ok
        ? 'indexeddb'
        : 'localstorage',
    wasiRuntime: workerSuite.blobWorker.ok && workerSuite.wasmWorker.ok
      ? (workerSuite.opfsSyncHandle.ok ? 'worker-wasi-opfs-sync' : 'worker-wasi-memfs')
      : wasmMain.ok
        ? 'main-thread-wasi-memfs'
        : 'unavailable',
  }

  return {
    origin: String(win?.location?.origin || ''),
    protocol: String(win?.location?.protocol || ''),
    isSecureContext: Boolean(win?.isSecureContext),
    checks,
    recommendations,
  }
}

export function formatKernelProbeReport(report) {
  const mark = r => (r?.ok ? '[OK]  ' : '[FAIL]')
  const detail = r => {
    if (!r) return ''
    if (r.ok) return typeof r.ms === 'number' ? `(${r.ms}ms)` : ''
    return r.error || 'failed'
  }
  const c = report.checks
  const rec = report.recommendations
  return [
    `Hello '84 OS Kernel Probe (${report.protocol || 'unknown'} ${report.origin || ''})`,
    `secureContext=${report.isSecureContext}`,
    '',
    `  ${mark(c.iframeSrcdoc)} .h84 Sandbox (srcdoc)      ${detail(c.iframeSrcdoc)}`,
    `  ${mark(c.iframeBlob)} .h84 Sandbox (blob:)       ${detail(c.iframeBlob)}`,
    `  ${mark(c.blobWorker)} Inline Blob Web Worker     ${detail(c.blobWorker)}`,
    `  ${mark(c.wasmMain)} WebAssembly (main thread)  ${detail(c.wasmMain)}`,
    `  ${mark(c.wasmWorker)} WebAssembly (worker)       ${detail(c.wasmWorker)}`,
    `  ${mark(c.opfsMain)} OPFS (async)               ${detail(c.opfsMain)}`,
    `  ${mark(c.opfsSyncHandle)} OPFS SyncHandle (WASI)     ${detail(c.opfsSyncHandle)}`,
    `  ${mark(c.indexedDB)} IndexedDB fallback         ${detail(c.indexedDB)}`,
    `  ${mark(c.sharedArrayBuffer)} SharedArrayBuffer/COI      ${detail(c.sharedArrayBuffer)}`,
    '',
    `Recommended Kernel Profile:`,
    `  App Sandbox : ${rec.appSandbox}`,
    `  VFS Backend : ${rec.vfsBackend}`,
    `  WASI Engine : ${rec.wasiRuntime}`,
  ].join('\n')
}
