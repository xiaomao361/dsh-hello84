import test from 'node:test'
import assert from 'node:assert/strict'
import { MINIMAL_ADD_WASM, runKernelProbe, formatKernelProbeReport } from '../src/kernel/probe.js'

test('MINIMAL_ADD_WASM instantiates and computes add(2, 3) === 5', async () => {
  const { instance } = await WebAssembly.instantiate(MINIMAL_ADD_WASM)
  assert.equal(instance.exports.add(2, 3), 5)
  assert.equal(instance.exports.add(40, 2), 42)
})

test('runKernelProbe handles degraded environment cleanly and recommends safe fallbacks', async () => {
  const fakeWin = {
    location: { origin: 'null', protocol: 'file:' },
    isSecureContext: false,
    indexedDB: {},
    WebAssembly,
  }
  const report = await runKernelProbe(fakeWin, { timeoutMs: 50 })
  assert.equal(report.checks.wasmMain.ok, true)
  assert.equal(report.checks.iframeSrcdoc.ok, false)
  assert.equal(report.checks.blobWorker.ok, false)
  assert.equal(report.checks.opfsMain.ok, false)
  assert.equal(report.checks.indexedDB.ok, true)
  assert.equal(report.recommendations.appSandbox, 'fallback-needed')
  assert.equal(report.recommendations.vfsBackend, 'indexeddb')
  assert.equal(report.recommendations.wasiRuntime, 'main-thread-wasi-memfs')

  const text = formatKernelProbeReport(report)
  assert.match(text, /\[OK\]\s+WebAssembly \(main thread\)/)
  assert.match(text, /Recommended Kernel Profile:/)
  assert.match(text, /VFS Backend : indexeddb/)
})
