import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import {
  OFFICIAL_SOFTDISK_CATALOG,
  compareVersions,
  fetchOfficialRegistry,
  fetchRemoteRegistry,
  mergeOfficialCatalog,
} from '../src/kernel/store-catalog.js'
import { bumpSemver, mergeBuiltInAndDrops, validateRegistryPackage } from '../scripts/registry-lib.mjs'
import { extractH84PackageJson } from '../src/apps/softdisk-store.js'
import { createHostBridge } from '../src/host-bridge.js'
import { mountHello84 } from '../src/desktop.js'
import { createTerminalEngine } from '../src/apps/terminal.js'

function flushAsync() {
  return new Promise(r => setTimeout(r, 30))
}

test('OFFICIAL_SOFTDISK_CATALOG contains 1-bit Reader and 5 migrated classic .h84 apps', () => {
  assert.ok(OFFICIAL_SOFTDISK_CATALOG.length >= 9)
  const ids = new Set(OFFICIAL_SOFTDISK_CATALOG.map(a => a.id))
  for (const required of ['reader-1bit', 'pomodoro', 'chat-distiller', 'wasm-lab', 'devkit-84', 'calc-84', 'macpaint-84', 'mines-84', 'floppy-84']) {
    assert.ok(ids.has(required), `Missing official .h84 app: ${required}`)
  }
  const reader = OFFICIAL_SOFTDISK_CATALOG.find(a => a.id === 'reader-1bit')
  assert.match(reader.html, /H84\.fs\.read/)
  assert.match(reader.html, /H84\.ai\.complete/)
})

test('fetchRemoteRegistry validates URL scheme, resolves relative app URLs, and supports multi-mirror fallback', async () => {
  assert.equal(compareVersions('1.2.0', '1.1.0'), 1)
  assert.equal(compareVersions('1.1.0', '1.1.0'), 0)
  assert.equal(compareVersions('1.0.9', '1.1.0'), -1)

  const merged = mergeOfficialCatalog(
    [
      { id: 'macweb-84', name: "MacWeb '84", version: '1.0.1', html: '<local/>' },
      { id: 'reader-1bit', name: '1-bit Reader', version: '1.1.0', html: '<local-reader/>' },
    ],
    [
      { id: 'reader-1bit', name: '1-bit Reader', version: '1.2.0', url: 'https://mirror/reader.json' },
      { id: 'new-remote', name: 'New Remote', version: '1.0.0', url: 'https://mirror/new.json' },
    ]
  )
  assert.deepEqual(merged.map(a => a.id), ['macweb-84', 'reader-1bit', 'new-remote'])
  assert.equal(merged.find(a => a.id === 'macweb-84').version, '1.0.1')
  assert.equal(merged.find(a => a.id === 'reader-1bit').version, '1.2.0')

  await assert.rejects(() => fetchRemoteRegistry('javascript:alert(1)'), /http/)
  const mockFetch = async url => {
    if (url.includes('down.example')) throw new Error('network down')
    return {
      ok: true,
      json: async () => ({ apps: [{ id: 'ext-calc', name: 'Ext Calc', version: '1.2.0', url: './apps/ext-calc.h84.json' }] }),
    }
  }
  const res = await fetchOfficialRegistry({
    urls: ['https://down.example/registry.json', 'https://mirror.example/reg/registry.json'],
    fetchImpl: mockFetch,
  })
  assert.equal(res.ok, true)
  assert.equal(res.sourceUrl, 'https://mirror.example/reg/registry.json')
  assert.equal(res.apps.length, 1)
  assert.equal(res.apps[0].url, 'https://mirror.example/reg/apps/ext-calc.h84.json')
})

test('registry-lib validates inline scripts, bumps semver, and merges drop-in floppies cleanly', () => {
  assert.equal(bumpSemver('1.0.2', 'patch'), '1.0.3')
  assert.equal(bumpSemver('1.0.2', 'minor'), '1.1.0')
  assert.equal(bumpSemver('1.0.2', 'major'), '2.0.0')

  const badScript = validateRegistryPackage({
    format: 'h84-package/v1',
    manifest: { id: 'broken-app', name: 'Broken' },
    html: '<html><body><script>const x = (;</script></body></html>',
  })
  assert.equal(badScript.ok, false)
  assert.match(badScript.error, /syntax error/i)

  const goodDrop = validateRegistryPackage({
    format: 'h84-package/v1',
    manifest: { id: 'rss-84', name: "RSS '84", version: '1.0.0', permissions: ['net', 'ui'] },
    html: '<html><body><script>const ok = 1 + 1;</script></body></html>',
  })
  assert.equal(goodDrop.ok, true)

  const merged = mergeBuiltInAndDrops(
    [{ id: 'macweb-84', name: "MacWeb '84", version: '1.0.2', html: '<html><body>v102</body></html>' }],
    [
      { manifest: { id: 'macweb-84', name: "MacWeb '84", version: '1.0.3', permissions: ['net', 'ui'] }, html: '<html><body>v103</body></html>', source: 'drops/macweb-84.h84.json' },
      { manifest: goodDrop.manifest, html: goodDrop.html, source: 'drops/rss-84.h84.json' },
    ]
  )
  assert.deepEqual(merged.map(m => m.manifest.id), ['macweb-84', 'rss-84'])
  assert.equal(merged[0].manifest.version, '1.0.3')
  assert.equal(merged[0].source, 'drops/macweb-84.h84.json')
})

test('SoftDisk Store installs 1-bit Reader from catalog onto desktop and opens sandboxed window', async () => {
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

    const res = await term.execute('store')
    assert.equal(res.exitCode, 0)
    await flushAsync()

    const storeWin = widget.shadow.querySelector('.h84-win[data-app="store"]')
    assert.ok(storeWin, 'SoftDisk Store window should open')

    const installBtn = storeWin.querySelector('button[data-install-id="reader-1bit"]')
    assert.ok(installBtn, 'Install button for 1-bit Reader should exist')
    installBtn.click()
    await flushAsync()

    const dynIcon = widget.shadow.querySelector('.h84-desk-icon[data-h84-app="reader-1bit"]')
    assert.ok(dynIcon, '1-bit Reader icon should mount on desktop after store install')

    // File association: .md files should resolve to installed 1-bit Reader
    const mdHandlers = await widget.kernel.apps.findAppsForFile('/home/Desktop/H84-DEV-GUIDE.md')
    assert.equal(mdHandlers.length, 1)
    assert.equal(mdHandlers[0].id, 'reader-1bit')

    widget.openApp('reader-1bit')
    await flushAsync()
    const readerWin = widget.shadow.querySelector('.h84-win[data-app="reader-1bit"]')
    assert.ok(readerWin, '1-bit Reader sandbox window should open')
    assert.ok(readerWin.querySelector('iframe.h84-sandbox-frame'))

    // Finder 84 should browse /home and Control Panel OS tab should show stats
    await widget.kernel.vfs.writeText('/home/hello.md', '# Hi 1984')
    widget.openApp('finder')
    await flushAsync()
    const finderWin = widget.shadow.querySelector('.h84-win[data-app="finder"]')
    assert.ok(finderWin, 'Finder 84 window should open')
    assert.ok(finderWin.querySelector('[data-finder-entry="/home/hello.md"]'), 'Finder should list /home/hello.md')

    widget.openApp('settings', { tab: 'system' })
    await flushAsync()
    const setWin = widget.shadow.querySelector('.h84-win[data-app="settings"]')
    assert.match(setWin.querySelector('[data-os-summary]').textContent, /VFS:/)

    // SoftDisk Remote/Import tab: Main DSH prompt bridge + extractH84PackageJson + Paste JSON install
    storeWin.querySelector('[data-store-tab="remote"]').click()
    await flushAsync()
    const samplePkg = JSON.stringify({
      format: 'h84-package/v1',
      manifest: { id: 'pasted-demo', name: 'Pasted Demo', version: '1.0.0', permissions: ['ui'] },
      html: '<!doctype html><html><body>Hi Pasted</body></html>',
    })
    assert.ok(extractH84PackageJson(`Here is your app:\n\`\`\`json\n${samplePkg}\n\`\`\``))
    const pasteBtn = storeWin.querySelector('[data-store-paste-install]')
    assert.ok(pasteBtn, 'Paste JSON install button should exist')
    const pasteArea = storeWin.querySelector('textarea')
    pasteArea.value = samplePkg
    pasteBtn.click()
    await flushAsync()
    assert.ok(widget.shadow.querySelector('.h84-win[data-app="pasted-demo"]'), 'Pasted .h84 app should install and launch')
  } finally {
    widget.destroy()
    dom.window.close()
  }
})
