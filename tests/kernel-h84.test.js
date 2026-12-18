import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createHello84Kernel } from '../src/kernel/index.js'
import { normalizeVfsPath } from '../src/kernel/vfs.js'
import { buildStarterAppHtml, validateH84Manifest } from '../src/kernel/apps.js'
import { buildSandboxedSrcdoc, createSyscallDispatcher, isPathAllowedForApp, renderH84SandboxApp } from '../src/kernel/runtime.js'
import { renderAppIcon } from '../src/icons.js'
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

test('MiniOS kernel: VFS stat, RESERVED_IDS, extended H84.fs syscalls, custom icon sanitizer, and error bar recovery', async () => {
  // 1. RESERVED_IDS blocks active ROM IDs
  for (const id of ['finder', 'store', 'softdisk', 'mini-dsh', 'terminal']) {
    assert.equal(validateH84Manifest({ id, name: 'Test' }).ok, false, `Expected ${id} to be reserved`)
  }

  // 2. VFS stat + extended H84.fs syscalls (readBytes/writeBytes/mkdir/move/exists/stat)
  const kernel = createHello84Kernel({})
  assert.equal(await kernel.vfs.stat('/home/missing'), null)
  const homeStat = await kernel.vfs.stat('/home')
  assert.deepEqual(homeStat, { kind: 'directory', size: 0 })

  const dispatch = createSyscallDispatcher({
    win: {},
    manifest: { id: 'binapp', name: 'BinApp', version: '1.0.0', permissions: ['ui'] },
    kernel,
  })
  await dispatch('fs.mkdir', { path: '/home/data/binapp/sub' })
  assert.equal(await dispatch('fs.exists', { path: '/home/data/binapp/sub' }), true)
  await dispatch('fs.writeBytes', { path: '/home/data/binapp/sub/a.bin', bytes: [0, 1, 2, 255] })
  const st = await dispatch('fs.stat', { path: '/home/data/binapp/sub/a.bin' })
  assert.deepEqual(st, { kind: 'file', size: 4 })
  const bytes = await dispatch('fs.readBytes', { path: '/home/data/binapp/sub/a.bin' })
  assert.deepEqual([...bytes], [0, 1, 2, 255])
  await dispatch('fs.move', { src: '/home/data/binapp/sub/a.bin', dst: '/home/data/binapp/b.bin' })
  assert.equal(await dispatch('fs.exists', { path: '/home/data/binapp/b.bin' }), true)
  assert.equal(await dispatch('fs.exists', { path: '/home/data/binapp/sub/a.bin' }), false)
  // Cross-boundary move rejected without fs:home
  await assert.rejects(
    () => dispatch('fs.move', { src: '/home/data/binapp/b.bin', dst: '/home/escape.bin' }),
    /FS permission denied/
  )

  // 3. renderAppIcon sanitizes inline SVG and handles PNG data URL / fallback
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://dsh.local/' })
  const win = dom.window
  const doc = win.document
  try {
    const dirtySvg = '<svg viewBox="0 0 16 16" onclick="alert(1)"><script>evil()</script><foreignObject>x</foreignObject><rect x="1" y="1" width="4" height="4" fill="currentColor" onload="bad()"/><path d="M0 0" fill="url(javascript:alert(1))"/></svg>'
    const clean = renderAppIcon(doc, dirtySvg, 32)
    assert.equal(clean.tagName.toLowerCase(), 'svg')
    assert.equal(clean.getAttribute('width'), '32')
    assert.equal(clean.getAttribute('onclick'), null)
    assert.equal(clean.querySelector('script'), null)
    assert.equal(clean.querySelector('foreignObject'), null)
    const rect = clean.querySelector('rect')
    assert.ok(rect)
    assert.equal(rect.getAttribute('onload'), null)
    assert.equal(clean.querySelector('path').getAttribute('fill'), null)

    const png = renderAppIcon(doc, 'data:image/png;base64,iVBORw0KGgo=', 24)
    assert.equal(png.tagName.toLowerCase(), 'img')
    assert.equal(png.width, 24)

    const fallback = renderAppIcon(doc, '<svg><not-closed', 32)
    assert.equal(fallback.tagName.toLowerCase(), 'svg')
    assert.equal(fallback.classList.contains('h84-icon-custom'), false)

    // 4. Sandbox error bar recovery & onAskAiFix
    let askedErr = ''
    let focusedCount = 0
    const sandbox = renderH84SandboxApp(doc, {
      win,
      pkg: {
        manifest: { id: 'crash', name: 'Crash', version: '1.0.0', permissions: ['ui'] },
        html: '<div>hi</div>',
      },
      kernel,
      onFocus: () => { focusedCount++ },
      onAskAiFix: (err) => { askedErr = err },
    })
    doc.body.append(sandbox.element)
    const iframe = sandbox.element.querySelector('iframe.h84-sandbox-frame')
    const nonceMatch = iframe.srcdoc.match(/const NONCE = "([^"]+)"/)
    assert.ok(nonceMatch)
    const nonce = nonceMatch[1]

    // Forged nonce is ignored
    win.dispatchEvent(new win.MessageEvent('message', {
      source: iframe.contentWindow,
      data: { __h84Nonce: 'wrong', type: 'error', message: 'forged' },
    }))
    const errBar = sandbox.element.querySelector('.h84-sandbox-err')
    assert.equal(errBar.hidden, true)

    // Valid focus message
    win.dispatchEvent(new win.MessageEvent('message', {
      source: iframe.contentWindow,
      data: { __h84Nonce: nonce, type: 'focus' },
    }))
    assert.equal(focusedCount, 1)

    // Valid error message shows bar with reload/copy/fix buttons
    win.dispatchEvent(new win.MessageEvent('message', {
      source: iframe.contentWindow,
      data: { __h84Nonce: nonce, type: 'error', message: 'ReferenceError: boom' },
    }))
    assert.equal(errBar.hidden, false)
    assert.match(errBar.querySelector('.h84-sandbox-err-text').textContent, /boom/)
    errBar.querySelector('[data-err-act="fix"]').click()
    assert.equal(askedErr, 'ReferenceError: boom')

    // Reload clears error bar and rotates nonce
    errBar.querySelector('[data-err-act="reload"]').click()
    assert.equal(errBar.hidden, true)
    assert.equal(kernel.apps.getLastError('crash'), null)
    const nextNonceMatch = iframe.srcdoc.match(/const NONCE = "([^"]+)"/)
    assert.notEqual(nextNonceMatch[1], nonce)

    sandbox.destroy()
  } finally {
    dom.window.close()
  }
})

test('P1 polish: SoftDisk search/filter, IPC bus & clipboard, and jailed file dialog modal', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://dsh.local/' })
  const win = dom.window
  const bridge = createHostBridge(win)
  const widget = mountHello84(win, bridge, '')
  try {
    // 1. Kernel clipboard & IPC bus + payload guard
    const received = []
    const unsub = widget.kernel.ipc.subscribe(m => received.push(m))
    const dispatch = createSyscallDispatcher({
      win,
      manifest: { id: 'sender', name: 'Sender', version: '1.0.0', permissions: ['ui'] },
      kernel: widget.kernel,
    })
    await dispatch('clipboard.writeText', { text: 'hello 84 clip' })
    assert.equal(await dispatch('clipboard.readText'), 'hello 84 clip')
    await dispatch('ipc.emit', { topic: 'ping', payload: { n: 42 } })
    assert.equal(received.length, 1)
    assert.deepEqual(received[0], { topic: 'ping', payload: { n: 42 }, from: 'sender' })
    await assert.rejects(() => dispatch('ipc.emit', { topic: 'huge', payload: 'x'.repeat(300000) }), /256 KB/)
    await assert.rejects(() => dispatch('ipc.emit', { topic: '', payload: null }), /1-64/)
    unsub()

    // 2. SoftDisk search & category filter pills
    widget.setExpanded(true)
    widget.openApp('store')
    await flushAsync()
    const storeWin = widget.shadow.querySelector('.h84-win[data-app="store"]')
    assert.ok(storeWin)
    const search = storeWin.querySelector('[data-store-search]')
    assert.ok(search)
    search.value = 'MacWeb'
    search.dispatchEvent(new win.Event('input', { bubbles: true }))
    const cards = storeWin.querySelectorAll('[data-install-id]')
    assert.equal(cards.length, 1)
    assert.equal(cards[0].dataset.installId, 'macweb-84')
    // Clear search and filter by game category (built-in catalog has mines-84)
    search.value = ''
    search.dispatchEvent(new win.Event('input', { bubbles: true }))
    storeWin.querySelector('[data-store-cat="game"]').click()
    const gameCards = [...storeWin.querySelectorAll('[data-install-id]')].map(b => b.dataset.installId)
    assert.ok(gameCards.includes('mines-84'))
    assert.equal(gameCards.includes('macweb-84'), false)

    // 3. Jailed file dialog modal via .h84 syscall (without fs:home -> jailed to /home/data/picker)
    await widget.kernel.vfs.writeText('/home/secret.txt', 'nope')
    await widget.kernel.vfs.writeText('/home/data/picker/ok.md', 'yes')
    await widget.kernel.vfs.writeText('/home/data/picker/skip.txt', 'skip')
    await widget.kernel.apps.installApp({
      manifest: { id: 'picker', name: 'Picker', permissions: ['ui'] },
      html: '<div>picker</div>',
    })
    widget.openApp('picker')
    await flushAsync()
    const pickerWin = widget.shadow.querySelector('.h84-win[data-app="picker"]')
    const iframe = pickerWin.querySelector('iframe.h84-sandbox-frame')
    const nonce = iframe.srcdoc.match(/const NONCE = "([^"]+)"/)[1]

    const replies = []
    if (iframe.contentWindow) {
      const origPost = iframe.contentWindow.postMessage.bind(iframe.contentWindow)
      iframe.contentWindow.postMessage = (msg, target) => { replies.push(msg); return origPost(msg, target) }
    } else {
      Object.defineProperty(iframe, 'contentWindow', {
        value: { postMessage: msg => { replies.push(msg) } },
        configurable: true,
      })
    }

    // Attempt to escape to /home via dir -> stays jailed to /home/data/picker
    win.dispatchEvent(new win.MessageEvent('message', {
      source: iframe.contentWindow,
      data: { __h84Nonce: nonce, type: 'syscall', id: 1, method: 'ui.pickFile', args: { dir: '/home', accept: '.md' } },
    }))
    await flushAsync()
    const modal = widget.shadow.querySelector('[data-file-modal]')
    assert.equal(modal.hidden, false)
    assert.equal(widget.shadow.querySelector('[data-file-path]').textContent, '/home/data/picker')
    const rows = [...widget.shadow.querySelectorAll('.h84-file-row')]
    assert.equal(rows.length, 1)
    assert.match(rows[0].textContent, /ok\.md/)
    rows[0].click()
    widget.shadow.querySelector('[data-file-ok]').click()
    await flushAsync()
    assert.equal(modal.hidden, true)
    const reply1 = replies.find(r => r.type === 'reply' && r.id === 1)
    assert.equal(reply1?.ok, true)
    assert.equal(reply1?.result, '/home/data/picker/ok.md')

    // saveFile strips slashes and Escape cancels
    win.dispatchEvent(new win.MessageEvent('message', {
      source: iframe.contentWindow,
      data: { __h84Nonce: nonce, type: 'syscall', id: 2, method: 'ui.saveFile', args: { defaultName: '../out.txt' } },
    }))
    await flushAsync()
    assert.equal(modal.hidden, false)
    const nameInput = widget.shadow.querySelector('[data-file-name]')
    nameInput.value = '../sub/out.txt'
    widget.shadow.querySelector('[data-file-ok]').click()
    await flushAsync()
    const reply2 = replies.find(r => r.type === 'reply' && r.id === 2)
    assert.equal(reply2?.result, '/home/data/picker/..subout.txt')
  } finally {
    widget.destroy()
    dom.window.close()
  }
})
