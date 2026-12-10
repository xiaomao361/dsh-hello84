// Hello '84 OS — Finder '84 (Real OPFS File Manager & Whole-Disk Backup)

import { getLang } from '../i18n.js'
import { normalizeVfsPath } from '../kernel/vfs.js'

const ROOTS = [
  { path: '/home', label: '/home' },
  { path: '/apps', label: '/apps' },
  { path: '/bin', label: '/bin' },
  { path: '/tmp', label: '/tmp' },
]

function formatBytes(n) {
  const v = Number(n) || 0
  if (v < 1024) return `${v} B`
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`
  return `${(v / (1024 * 1024)).toFixed(2)} MB`
}

async function dumpDirectory(vfs, dirPath, out = {}) {
  const entries = await vfs.list(dirPath)
  for (const e of entries) {
    const full = normalizeVfsPath(`${dirPath}/${e.name}`)
    if (e.kind === 'directory') {
      await dumpDirectory(vfs, full, out)
    } else if (e.kind === 'file' && !e.name.endsWith('.wasm') && e.size <= 512 * 1024) {
      try {
        out[full] = await vfs.readText(full)
      } catch {}
    }
  }
  return out
}

export function renderFinderApp(doc, { win, kernel, desktopApi, notify }) {
  const en = getLang(win) === 'en'
  let cwd = '/home'
  let selectedFile = null
  let editing = false

  const root = doc.createElement('div')
  root.className = 'h84-finder'
  root.style.cssText = 'display:flex;flex-direction:column;height:100%;font-size:11px;'

  // Toolbar
  const toolbar = doc.createElement('div')
  toolbar.style.cssText = 'display:flex;gap:4px;align-items:center;padding:5px 6px;border-bottom:1px solid var(--h84-fg);flex-wrap:wrap;'

  const upBtn = doc.createElement('button')
  upBtn.type = 'button'
  upBtn.className = 'h84-btn'
  upBtn.textContent = '↑'
  upBtn.title = en ? 'Parent folder' : '上级目录'

  const pathLabel = doc.createElement('span')
  pathLabel.dataset.finderPath = ''
  pathLabel.style.cssText = 'flex:1;font-weight:bold;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'

  const newFileBtn = doc.createElement('button')
  newFileBtn.type = 'button'
  newFileBtn.className = 'h84-btn'
  newFileBtn.dataset.finderAct = 'new-file'
  newFileBtn.textContent = en ? '+File' : '+文件'

  const newDirBtn = doc.createElement('button')
  newDirBtn.type = 'button'
  newDirBtn.className = 'h84-btn'
  newDirBtn.dataset.finderAct = 'new-dir'
  newDirBtn.textContent = en ? '+Dir' : '+目录'

  const backupBtn = doc.createElement('button')
  backupBtn.type = 'button'
  backupBtn.className = 'h84-btn'
  backupBtn.dataset.finderAct = 'backup'
  backupBtn.textContent = en ? 'Backup .dsk' : '整盘备份'

  toolbar.append(upBtn, pathLabel, newFileBtn, newDirBtn, backupBtn)

  // Main split pane: sidebar + content
  const main = doc.createElement('div')
  main.style.cssText = 'flex:1;display:flex;min-height:0;overflow:hidden;'

  const sidebar = doc.createElement('div')
  sidebar.style.cssText = 'width:74px;border-right:1px solid var(--h84-fg);padding:4px;display:flex;flex-direction:column;gap:3px;'

  const sideBtns = new Map()
  for (const r of ROOTS) {
    const b = doc.createElement('button')
    b.type = 'button'
    b.className = 'h84-btn'
    b.style.cssText = 'text-align:left;padding:3px 5px;font-size:10px;'
    b.dataset.finderRoot = r.path
    b.textContent = r.label
    b.addEventListener('click', () => {
      cwd = r.path
      selectedFile = null
      editing = false
      render()
    })
    sidebar.append(b)
    sideBtns.set(r.path, b)
  }

  const content = doc.createElement('div')
  content.style.cssText = 'flex:1;display:flex;flex-direction:column;min-width:0;overflow:hidden;'

  const listEl = doc.createElement('div')
  listEl.dataset.finderList = ''
  listEl.style.cssText = 'flex:1;overflow:auto;padding:4px 6px;display:flex;flex-direction:column;gap:3px;'

  const editorWrap = doc.createElement('div')
  editorWrap.hidden = true
  editorWrap.style.cssText = 'flex:1;display:flex;flex-direction:column;padding:6px;gap:5px;min-height:0;'
  const editorHeader = doc.createElement('div')
  editorHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:4px;'
  const editorTitle = doc.createElement('strong')
  const editorBtns = doc.createElement('div')
  editorBtns.style.cssText = 'display:flex;gap:4px;'
  const saveEditBtn = doc.createElement('button')
  saveEditBtn.type = 'button'
  saveEditBtn.className = 'h84-btn'
  saveEditBtn.textContent = en ? 'Save' : '保存'
  const closeEditBtn = doc.createElement('button')
  closeEditBtn.type = 'button'
  closeEditBtn.className = 'h84-btn'
  closeEditBtn.textContent = en ? 'Back' : '返回'
  editorBtns.append(saveEditBtn, closeEditBtn)
  editorHeader.append(editorTitle, editorBtns)

  const editorArea = doc.createElement('textarea')
  editorArea.style.cssText = 'flex:1;width:100%;resize:none;border:1px solid var(--h84-fg);background:var(--h84-bg);color:var(--h84-fg);font:11px/1.4 ui-monospace,monospace;padding:5px;'
  editorWrap.append(editorHeader, editorArea)

  content.append(listEl, editorWrap)
  main.append(sidebar, content)

  const statusBar = doc.createElement('div')
  statusBar.style.cssText = 'padding:3px 6px;font-size:10px;opacity:0.8;border-top:1px dotted var(--h84-fg);'

  root.append(toolbar, main, statusBar)

  async function openTextEditor(absPath) {
    try {
      const text = await kernel.vfs.readText(absPath)
      selectedFile = absPath
      editing = true
      editorTitle.textContent = absPath
      editorArea.value = text
      listEl.hidden = true
      editorWrap.hidden = false
      statusBar.textContent = `${absPath} (${formatBytes(text.length)})`
    } catch (err) {
      statusBar.textContent = `ERR: ${err?.message || err}`
    }
  }

  saveEditBtn.addEventListener('click', async () => {
    if (!selectedFile) return
    try {
      await kernel.vfs.writeText(selectedFile, editorArea.value)
      statusBar.textContent = en ? `Saved ${selectedFile}` : `已保存 ${selectedFile}`
      notify?.(en ? `Saved ${selectedFile}` : `已保存 ${selectedFile}`)
    } catch (err) {
      statusBar.textContent = `ERR: ${err?.message || err}`
    }
  })

  closeEditBtn.addEventListener('click', () => {
    editing = false
    selectedFile = null
    editorWrap.hidden = true
    listEl.hidden = false
    render()
  })

  upBtn.addEventListener('click', () => {
    if (editing) {
      closeEditBtn.click()
      return
    }
    if (cwd === '/') return
    const parts = cwd.split('/').filter(Boolean)
    parts.pop()
    cwd = '/' + parts.join('/')
    render()
  })

  newFileBtn.addEventListener('click', async () => {
    const raw = win.prompt?.(en ? 'New file name:' : '新建文件名（如 note.md）：', 'untitled.txt')
    const name = String(raw || '').trim().replace(/[\\/]/g, '')
    if (!name) return
    const target = normalizeVfsPath(`${cwd}/${name}`)
    await kernel.vfs.writeText(target, '')
    await render()
    await openTextEditor(target)
  })

  newDirBtn.addEventListener('click', async () => {
    const raw = win.prompt?.(en ? 'New folder name:' : '新建目录名：', 'folder')
    const name = String(raw || '').trim().replace(/[\\/]/g, '')
    if (!name) return
    await kernel.vfs.ensureDir(normalizeVfsPath(`${cwd}/${name}`))
    await render()
  })

  backupBtn.addEventListener('click', async () => {
    statusBar.textContent = en ? 'Packing disk backup...' : '正在打包整盘镜像...'
    try {
      const files = {}
      await dumpDirectory(kernel.vfs, '/home', files)
      await dumpDirectory(kernel.vfs, '/apps', files)
      const dump = JSON.stringify({
        format: 'hello84-disk/v1',
        exportedAt: new Date().toISOString(),
        files,
      }, null, 2)
      desktopApi?.downloadTextFile?.(`hello84-disk-${Date.now()}.h84.dsk.json`, dump)
      statusBar.textContent = en ? `Backed up ${Object.keys(files).length} files` : `已备份 ${Object.keys(files).length} 个文件`
    } catch (err) {
      statusBar.textContent = `ERR: ${err?.message || err}`
    }
  })

  async function render() {
    const backend = await kernel.vfs.backendName()
    pathLabel.textContent = cwd
    for (const [p, b] of sideBtns.entries()) {
      const active = cwd === p || cwd.startsWith(p + '/')
      b.style.fontWeight = active ? 'bold' : 'normal'
      b.style.textDecoration = active ? 'underline' : 'none'
    }
    if (editing) return

    listEl.hidden = false
    editorWrap.hidden = true
    listEl.replaceChildren()

    const entries = await kernel.vfs.list(cwd)
    if (!entries.length) {
      const empty = doc.createElement('div')
      empty.style.cssText = 'opacity:0.65;padding:8px 2px;'
      empty.textContent = en ? '(empty folder)' : '（空目录）'
      listEl.append(empty)
      statusBar.textContent = `${backend.toUpperCase()} · 0 items`
      return
    }

    for (const entry of entries) {
      const abs = normalizeVfsPath(`${cwd}/${entry.name}`)
      const row = doc.createElement('div')
      row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:3px 5px;border:1px solid transparent;'
      row.dataset.finderEntry = abs

      const nameBtn = doc.createElement('button')
      nameBtn.type = 'button'
      nameBtn.style.cssText = 'flex:1;text-align:left;background:transparent;border:0;color:inherit;font:inherit;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
      const icon = entry.kind === 'directory' ? '📁' : entry.name.endsWith('.wasm') ? '⚙' : '📄'
      nameBtn.textContent = `${icon} ${entry.name}`
      nameBtn.addEventListener('click', () => {
        if (entry.kind === 'directory') {
          cwd = abs
          render()
        } else if (!entry.name.endsWith('.wasm')) {
          openTextEditor(abs)
        }
      })

      const sizeEl = doc.createElement('span')
      sizeEl.style.cssText = 'font-size:10px;opacity:0.65;white-space:nowrap;'
      sizeEl.textContent = entry.kind === 'directory' ? 'DIR' : formatBytes(entry.size)

      const acts = doc.createElement('div')
      acts.style.cssText = 'display:flex;gap:3px;'

      if (cwd === '/apps' && entry.kind === 'directory') {
        const runAppBtn = doc.createElement('button')
        runAppBtn.type = 'button'
        runAppBtn.className = 'h84-btn'
        runAppBtn.textContent = en ? 'Open' : '启动'
        runAppBtn.addEventListener('click', () => desktopApi?.openApp?.(entry.name))
        acts.append(runAppBtn)
      }

      if (cwd === '/bin' && entry.name.endsWith('.wasm')) {
        const runBinBtn = doc.createElement('button')
        runBinBtn.type = 'button'
        runBinBtn.className = 'h84-btn'
        runBinBtn.textContent = en ? 'Run' : '运行'
        runBinBtn.addEventListener('click', async () => {
          statusBar.textContent = `Running ${entry.name}...`
          try {
            const res = await kernel.proc.exec(abs, [])
            statusBar.textContent = `[exit=${res.exitCode}] ${(res.stdout || res.stderr || '(no output)').trim().slice(0, 80)}`
          } catch (err) {
            statusBar.textContent = `ERR: ${err?.message || err}`
          }
        })
        acts.append(runBinBtn)
      }

      const delBtn = doc.createElement('button')
      delBtn.type = 'button'
      delBtn.className = 'h84-btn'
      delBtn.textContent = '×'
      delBtn.title = en ? 'Delete' : '删除'
      delBtn.addEventListener('click', async () => {
        if (cwd === '/apps' && entry.kind === 'directory') {
          await kernel.apps.removeApp(entry.name)
        } else {
          await kernel.vfs.remove(abs, { recursive: true })
        }
        render()
      })
      acts.append(delBtn)

      row.append(nameBtn, sizeEl, acts)
      listEl.append(row)
    }

    statusBar.textContent = `${backend.toUpperCase()} · ${entries.length} ${en ? 'items' : '项'}`
  }

  const unsub = kernel.apps.subscribe(() => {
    if (cwd === '/apps') render().catch(() => {})
  })
  render().catch(() => {})

  return {
    element: root,
    destroy() { unsub() },
  }
}
