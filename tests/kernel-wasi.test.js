import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { buildHelloWasiBinary, buildUpperWasiBinary, runWasiBytes } from '../src/kernel/wasi.js'
import { buildWorkerSource } from '../src/kernel/wasi-worker.js'
import { createHello84Kernel } from '../src/kernel/index.js'
import { createSyscallDispatcher } from '../src/kernel/runtime.js'
import { createHostBridge } from '../src/host-bridge.js'
import { createTerminalEngine } from '../src/apps/terminal.js'

test('Blob Worker source parses as valid JS even when class is bundled anonymously', () => {
  const src = buildWorkerSource()
  assert.doesNotThrow(() => new Function(src))
})

test('Built-in real wasm32-wasip1 binaries execute fd_read/fd_write accurately', async () => {
  const helloBytes = buildHelloWasiBinary()
  const helloRes = await runWasiBytes(helloBytes)
  assert.equal(helloRes.exitCode, 0)
  assert.equal(helloRes.stdout, "Hello from Hello '84 WASI (wasm32-wasip1)!\n")

  const upperBytes = buildUpperWasiBinary()
  const upperRes = await runWasiBytes(upperBytes, { stdin: 'hello 1984 wasi! 测试' })
  assert.equal(upperRes.exitCode, 0)
  assert.equal(upperRes.stdout, 'HELLO 1984 WASI! 测试')
})

test('Kernel proc manager validates WASM magic and enforces .h84 proc permission', async () => {
  const kernel = createHello84Kernel({})
  const bad = await kernel.proc.installBin('bad', new Uint8Array([1, 2, 3, 4]))
  assert.equal(bad.ok, false)

  await kernel.proc.installDemos()
  const bins = await kernel.proc.listBins()
  assert.deepEqual(bins.map(b => b.name).sort(), ['upper', 'wasi-hello'])

  const deniedDispatch = createSyscallDispatcher({
    win: {},
    manifest: { id: 'demo', name: 'Demo', version: '0.1.0', permissions: ['ui'] },
    kernel,
  })
  await assert.rejects(() => deniedDispatch('proc.exec', { cmd: 'upper', stdin: 'abc' }), /Permission denied/)

  const allowedDispatch = createSyscallDispatcher({
    win: {},
    manifest: { id: 'demo', name: 'Demo', version: '0.1.0', permissions: ['proc', 'ui'] },
    kernel,
  })
  const res = await allowedDispatch('proc.exec', { cmd: 'upper', stdin: 'retro mac' })
  assert.equal(res.exitCode, 0)
  assert.equal(res.stdout, 'RETRO MAC')
})

test('Terminal pipes directly into /bin/*.wasm binaries via wasm install-demo', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://dsh.local/' })
  try {
    const win = dom.window
    const bridge = createHostBridge(win)
    const kernel = createHello84Kernel(win)
    const term = createTerminalEngine({ win, bridge, kernel })

    const installRes = await term.execute('wasm install-demo')
    assert.equal(installRes.exitCode, 0)
    assert.match(installRes.output, /\/bin\/wasi-hello\.wasm/)
    assert.match(installRes.output, /\/bin\/upper\.wasm/)

    const helloRes = await term.execute('wasi-hello')
    assert.equal(helloRes.exitCode, 0)
    assert.equal(helloRes.output, "Hello from Hello '84 WASI (wasm32-wasip1)!")

    const pipeRes = await term.execute('echo "hello 1984 wasi" | upper')
    assert.equal(pipeRes.exitCode, 0)
    assert.equal(pipeRes.output, 'HELLO 1984 WASI')

    const rmRes = await term.execute('wasm rm upper')
    assert.equal(rmRes.exitCode, 0)
    assert.equal(await kernel.proc.hasBin('upper'), false)
  } finally {
    dom.window.close()
  }
})
