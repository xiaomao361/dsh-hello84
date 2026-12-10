import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createHello84Kernel } from '../src/kernel/index.js'
import { createHostBridge } from '../src/host-bridge.js'
import { mountHello84 } from '../src/desktop.js'

function flushAsync() {
  return new Promise(r => setTimeout(r, 30))
}

test('VFS move renames files & folders and blocks moving folder into itself', async () => {
  const kernel = createHello84Kernel({})
  await kernel.vfs.writeText('/home/a.txt', 'alpha')
  await kernel.vfs.ensureDir('/home/sub')
  await kernel.vfs.move('/home/a.txt', '/home/sub/b.txt')
  assert.equal(await kernel.vfs.exists('/home/a.txt'), false)
  assert.equal(await kernel.vfs.readText('/home/sub/b.txt'), 'alpha')

  await kernel.vfs.move('/home/sub', '/home/moved-sub')
  assert.equal(await kernel.vfs.readText('/home/moved-sub/b.txt'), 'alpha')
  await assert.rejects(() => kernel.vfs.move('/home/moved-sub', '/home/moved-sub/inside'), /into itself/)
})

test('Desktop mounts /home/Desktop live, opens files in Finder editor, and Finder toggles icon/list view', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://dsh.local/' })
  const win = dom.window
  const bridge = createHostBridge(win)
  const widget = mountHello84(win, bridge, '')
  try {
    widget.setExpanded(true)

    // Writing into /home/Desktop should automatically mount a desktop icon
    await widget.kernel.vfs.writeText('/home/Desktop/todo.md', '- ship finder')
    await widget.kernel.vfs.ensureDir('/home/Desktop/docs')
    await flushAsync()

    const fileIcon = widget.shadow.querySelector('.h84-desk-icon[data-desktop-file="/home/Desktop/todo.md"]')
    const dirIcon = widget.shadow.querySelector('.h84-desk-icon[data-desktop-file="/home/Desktop/docs"]')
    assert.ok(fileIcon, 'File in /home/Desktop should appear on desktop')
    assert.ok(dirIcon, 'Folder in /home/Desktop should appear on desktop')

    // Clicking desktop file opens Finder directly in editor mode
    fileIcon.click()
    await flushAsync()
    const finderWin = widget.shadow.querySelector('.h84-win[data-app="finder"]')
    assert.ok(finderWin, 'Clicking desktop file should open Finder')
    const textarea = finderWin.querySelector('textarea')
    assert.equal(textarea.value, '- ship finder')

    // Go back to directory view and toggle Icon <-> List view
    finderWin.querySelector('button[data-finder-root="/home/Desktop"]').click()
    await flushAsync()
    const viewBtn = finderWin.querySelector('button[data-finder-act="toggle-view"]')
    assert.match(viewBtn.textContent, /List|列表/)
    viewBtn.click()
    await flushAsync()
    assert.match(viewBtn.textContent, /Icons|图标/)

    // Removing file from /home/Desktop removes the desktop icon live
    await widget.kernel.vfs.remove('/home/Desktop/todo.md')
    await flushAsync()
    assert.equal(widget.shadow.querySelector('.h84-desk-icon[data-desktop-file="/home/Desktop/todo.md"]'), null)
  } finally {
    widget.destroy()
    dom.window.close()
  }
})
