import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createHello84Kernel } from '../src/kernel/index.js'
import { normalizeVfsPath } from '../src/kernel/vfs.js'
import { buildStarterAppHtml, validateH84Manifest } from '../src/kernel/apps.js'
import { buildSandboxedSrcdoc, createSyscallDispatcher, isPathAllowedForApp } from '../src/kernel/runtime.js'
import { createHostBridge } from '../src/host-bridge.js'
import { mountHello84 } from '../src/desktop.js'
import { createTerminalEngine } from '../src/apps/terminal.js'

function flushAsync() {
  return new Promise(r => setTimeout(r, 20))
}

test('Kernel VFS normalizes paths and supports read/write/list/remove', async () => {
  assert.equal(normalizeVfsPath('/home/../apps/demo'), '/apps/demo')
  assert.equal(normalizeVfsPath('../../etc/passwd'), '/etc/passwd')

  const kernel = createHello84Kernel({})
  assert.equal(await kernel.vfs.backendName(), 'memory')
  await kernel.vfs.writeText('/home/hello.txt', '1984')
  assert.equal(await kernel.vfs.readText('/home/hello.txt'), '1984')

  const entries = await kernel.vfs.list('/home')
  assert.equal(entries.some(e => e.name === 'hello.txt' && e.kind === 'file'), true)

  assert.equal(await kernel.vfs.remove('/home/hello.txt'), true)
  assert.equal(await kernel.vfs.exists('/home/hello.txt'), false)
})

test('.h84 App Registry validates manifests, blocks reserved IDs, and exports/imports packages', async () => {
  assert.equal(validateH84Manifest({ id: 'mini-dsh', name: 'Evil' }).ok, false)
  assert.equal(validateH84Manifest({ id: 'Bad Id!', name: 'Bad' }).ok, false)

  const kernel = createHello84Kernel({})
  const res = await kernel.apps.installApp({
    manifest: { id: 'pomodoro', name: 'Pomodoro', permissions: ['fs:home', 'invalid-perm', 'ai'] },
    html: buildStarterAppHtml('Pomodoro'),
  })
  assert.equal(res.ok, true)
  assert.deepEqual(res.manifest.permissions.sort(), ['ai', 'fs:home', 'ui'])

  const exported = await kernel.apps.exportPackage('pomodoro')
  assert.ok(exported && exported.includes('h84-package/v1'))

  await kernel.apps.removeApp('pomodoro')
  assert.equal((await kernel.apps.listApps()).length, 0)

  const imported = await kernel.apps.importPackage(exported)
  assert.equal(imported.ok, true)
  assert.equal((await kernel.apps.listApps()).length, 1)
})

test('Syscall dispatcher enforces FS path and permission boundaries', async () => {
  const kernel = createHello84Kernel({})
  await kernel.vfs.writeText('/apps/secret/index.html', 'TOP SECRET')
  await kernel.vfs.writeText('/home/notes.txt', 'hello home')

  assert.equal(isPathAllowedForApp('demo', ['ui'], '/home/data/demo/state.json'), true)
  assert.equal(isPathAllowedForApp('demo', ['ui'], '/home/notes.txt'), false)
  assert.equal(isPathAllowedForApp('demo', ['fs:home', 'ui'], '/home/notes.txt'), true)
  assert.equal(isPathAllowedForApp('demo', ['fs:home', 'ui'], '/apps/secret/index.html'), false)

  let latestTitle = ''
  const dispatch = createSyscallDispatcher({
    win: {},
    manifest: { id: 'demo', name: 'Demo', version: '0.1.0', permissions: ['fs:home', 'ui'] },
    kernel,
    bridge: { getConversationMessages: () => [{ role: 'user', text: 'hi' }] },
    getScreenMode: () => 'green',
    onTitleChange: t => { latestTitle = t },
  })

  assert.equal(await dispatch('fs.read', { path: '/home/notes.txt' }), 'hello home')
  await assert.rejects(() => dispatch('fs.read', { path: '/apps/secret/index.html' }), /FS permission denied/)
  await assert.rejects(() => dispatch('host.getChat', {}), /Permission denied/)

  await dispatch('ui.setTitle', { title: 'Custom Title' })
  assert.equal(latestTitle, 'Custom Title')

  const srcdoc = buildSandboxedSrcdoc({ html: '<button>Hi</button>', appId: 'demo', nonce: 'n1', screenMode: 'amber' })
  assert.match(srcdoc, /id="h84-kit"/)
  assert.match(srcdoc, /window\.H84/)
  assert.match(srcdoc, /data-mode="amber"/)
})

test('Desktop & Terminal integrate .h84 lifecycle: h84 new -> desktop icon -> sandbox window -> h84 rm', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://dsh.local/' })
  const win = dom.window
  const bridge = createHostBridge(win)
  const widget = mountHello84(win, bridge, '')
  try {
    widget.setExpanded(true)

    const term = createTerminalEngine({
      win,
      bridge,
      kernel: widget.kernel,
      desktopApi: { openApp: id => widget.openApp(id) },
    })

    const createRes = await term.execute('h84 new timer "Focus Timer"')
    assert.equal(createRes.exitCode, 0)
    await flushAsync()

    // Dynamic desktop icon should appear alongside the 12 built-in ROM icons in column 3 (to the left)
    const dynIcon = widget.shadow.querySelector('.h84-desk-icon[data-h84-app="timer"]')
    assert.ok(dynIcon, 'Dynamic .h84 icon should mount on desktop')
    assert.equal(dynIcon.textContent, 'Focus Timer')
    const builtInLeft = parseFloat(widget.shadow.querySelector('.h84-desk-icon[data-open-app="mini-dsh"]').style.left)
    const dynLeft = parseFloat(dynIcon.style.left)
    const dynTop = parseFloat(dynIcon.style.top)
    assert.ok(dynLeft < builtInLeft, `Expected .h84 icon (${dynLeft}px) to overflow into left column (< ${builtInLeft}px)`)
    assert.ok(dynTop >= 6 && dynTop <= 300, `Expected .h84 icon top (${dynTop}px) to stay visible inside desktop bounds`)

    const openRes = await term.execute('h84 open timer')
    assert.equal(openRes.exitCode, 0)
    await flushAsync()

    const winEl = widget.shadow.querySelector('.h84-win[data-app="timer"]')
    assert.ok(winEl, '.h84 app window should open')
    const iframe = winEl.querySelector('iframe.h84-sandbox-frame')
    assert.ok(iframe, 'Sandbox iframe should render inside .h84 window')
    assert.equal(iframe.getAttribute('sandbox'), 'allow-scripts allow-downloads')
    assert.match(iframe.srcdoc, /window\.H84/)

    const rmRes = await term.execute('h84 rm timer')
    assert.equal(rmRes.exitCode, 0)
    await flushAsync()

    assert.equal(widget.shadow.querySelector('.h84-win[data-app="timer"]'), null)
    assert.equal(widget.shadow.querySelector('.h84-desk-icon[data-h84-app="timer"]'), null)
  } finally {
    widget.destroy()
    dom.window.close()
  }
})

test('Desktop UI: wide chassis toggle, window clamp, zoom box, switcher menu, drag shield, and iframe focus bridge', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://dsh.local/' })
  const win = dom.window
  const bridge = createHostBridge(win)
  const widget = mountHello84(win, bridge, '')
  try {
    widget.setExpanded(true)
    const stage = widget.shadow.querySelector('.h84-stage')
    const layer = widget.shadow.querySelector('.h84-windows-layer')
    const sizeBtn = widget.shadow.querySelector('[data-hw="size"]')
    const winMenuBtn = widget.shadow.querySelector('[data-menu="windows"]')
    const dropdown = widget.shadow.querySelector('[data-dropdown]')

    // 1. Wide chassis toggle persists
    assert.equal(stage.dataset.chassisSize, 'standard')
    sizeBtn.click()
    assert.equal(stage.dataset.chassisSize, 'wide')
    assert.equal(sizeBtn.textContent, 'WIDE')
    sizeBtn.click()
    assert.equal(stage.dataset.chassisSize, 'standard')

    // 2. Oversized .h84 window gets clamped within standard layer bounds (498x373 fallback)
    await widget.kernel.apps.installApp({
      manifest: { id: 'big-app', name: 'Big App', width: 540, height: 460, permissions: ['ui'] },
      html: buildStarterAppHtml('Big App'),
    })
    widget.openApp('big-app')
    await flushAsync()
    const bigWin = widget.shadow.querySelector('.h84-win[data-app="big-app"]')
    assert.ok(bigWin)
    assert.ok(parseFloat(bigWin.style.width) <= 490)
    assert.ok(parseFloat(bigWin.style.height) <= 365)

    // 3. Zoom box toggles maximize/restore
    const origW = bigWin.style.width
    const origH = bigWin.style.height
    const zoomBtn = bigWin.querySelector('.h84-win-zoom')
    zoomBtn.click()
    assert.equal(bigWin.classList.contains('is-maximized'), true)
    assert.equal(bigWin.style.left, '2px')
    assert.equal(bigWin.style.top, '2px')
    zoomBtn.click()
    assert.equal(bigWin.classList.contains('is-maximized'), false)
    assert.equal(bigWin.style.width, origW)
    assert.equal(bigWin.style.height, origH)

    // 4. Drag adds global is-window-busy shield and pointercancel clears it
    const bar = bigWin.querySelector('.h84-win-bar')
    bar.dispatchEvent(new win.Event('pointerdown', { bubbles: true }))
    assert.equal(layer.classList.contains('is-window-busy'), true)
    win.dispatchEvent(new win.Event('pointercancel'))
    assert.equal(layer.classList.contains('is-window-busy'), false)

    // 5. Window switcher menu updates count, aligns right, and unshades/focuses chosen window
    assert.match(winMenuBtn.textContent, /2/)
    const miniWin = widget.shadow.querySelector('.h84-win[data-app="mini-dsh"]')
    miniWin.classList.add('is-shaded')
    winMenuBtn.click()
    assert.equal(dropdown.hidden, false)
    assert.equal(dropdown.style.right, '2px')
    const miniItem = [...dropdown.querySelectorAll('.h84-drop-item')].find(b => b.textContent.includes('Mini DSH'))
    assert.ok(miniItem && miniItem.textContent.includes('[—]'))
    miniItem.click()
    assert.equal(miniWin.classList.contains('is-shaded'), false)
    assert.equal(miniWin.classList.contains('is-focused'), true)

    // 6. Alt+` cycles focus back to big-app
    win.dispatchEvent(new win.KeyboardEvent('keydown', { key: '`', code: 'Backquote', altKey: true }))
    assert.equal(bigWin.classList.contains('is-focused'), true)

    // 7. Sandboxed srcdoc includes focus bridge
    const iframe = bigWin.querySelector('iframe.h84-sandbox-frame')
    assert.match(iframe.srcdoc, /type:\s*'focus'/)

    // 8. Closing focused window restores focus to remaining top window and decrements count
    widget.closeApp('big-app')
    assert.equal(miniWin.classList.contains('is-focused'), true)
    assert.match(winMenuBtn.textContent, /1/)
  } finally {
    widget.destroy()
    dom.window.close()
  }
})
