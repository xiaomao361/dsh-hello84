// Hello '84 OS — Finder '84 (Macintosh Icon/List View, Marquee Multi-Select, Drag-to-Move, Inline Rename, Context Menu & Whole-Disk Backup)

import { getLang } from '../i18n.js'
import { pixelIcon } from '../icons.js'
import { normalizeVfsPath } from '../kernel/vfs.js'

const ROOTS = [
  { path: '/home/Desktop', label: 'Desktop' },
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

function parentDirOf(absPath) {
  const parts = normalizeVfsPath(absPath).split('/').filter(Boolean)
  parts.pop()
  return '/' + parts.join('/')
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

export function renderFinderApp(doc, { win, kernel, desktopApi, initialPath, editFile, notify }) {
  const en = getLang(win) === 'en'
  let cwd = initialPath ? normalizeVfsPath(initialPath) : '/home'
  let viewMode = 'icon' // 'icon' | 'list'
  const selectedPaths = new Set()
  let renamingPath = null
  let editingFile = null
  let renderSeq = 0
  let suppressCanvasClickUntil = 0

  const root = doc.createElement('div')
  root.className = 'h84-finder'
  root.style.cssText = 'position:relative;display:flex;flex-direction:column;height:100%;font-size:11px;user-select:none;'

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

  const viewBtn = doc.createElement('button')
  viewBtn.type = 'button'
  viewBtn.className = 'h84-btn'
  viewBtn.dataset.finderAct = 'toggle-view'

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
  backupBtn.textContent = en ? 'Backup' : '备份'

  toolbar.append(upBtn, pathLabel, viewBtn, newFileBtn, newDirBtn, backupBtn)

  // Main split pane: sidebar + content
  const main = doc.createElement('div')
  main.style.cssText = 'flex:1;display:flex;min-height:0;overflow:hidden;'

  const sidebar = doc.createElement('div')
  sidebar.style.cssText = 'width:74px;border-right:1px solid var(--h84-fg);padding:4px;display:flex;flex-direction:column;gap:3px;'

  async function movePathsIntoDir(srcList, targetDir) {
    let moved = 0
    for (const srcPath of srcList) {
      if (!srcPath || srcPath === targetDir) continue
      const baseName = srcPath.split('/').pop()
      const dstPath = normalizeVfsPath(`${targetDir}/${baseName}`)
      if (dstPath === srcPath) continue
      await kernel.vfs.move(srcPath, dstPath)
      selectedPaths.delete(srcPath)
      moved++
    }
    if (moved > 0) {
      statusBar.textContent = en ? `Moved ${moved} item(s) to ${targetDir}` : `已移动 ${moved} 项到 ${targetDir}`
      render()
    }
  }

  function parseDragPaths(dataTransfer) {
    const multi = dataTransfer?.getData('text/h84-vfs-paths')
    if (multi) {
      try {
        const arr = JSON.parse(multi)
        if (Array.isArray(arr) && arr.length) return arr
      } catch {}
    }
    const single = dataTransfer?.getData('text/h84-vfs-path')
    return single ? [single] : []
  }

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
      selectedPaths.clear()
      renamingPath = null
      editingFile = null
      render()
    })
    b.addEventListener('dragover', e => {
      e.preventDefault()
      b.style.outline = '1px dashed var(--h84-fg)'
    })
    b.addEventListener('dragleave', () => {
      b.style.outline = ''
    })
    b.addEventListener('drop', async e => {
      e.preventDefault()
      e.stopPropagation()
      b.style.outline = ''
      try {
        await movePathsIntoDir(parseDragPaths(e.dataTransfer), r.path)
      } catch (err) {
        statusBar.textContent = `ERR: ${err?.message || err}`
      }
    })
    sidebar.append(b)
    sideBtns.set(r.path, b)
  }

  const content = doc.createElement('div')
  content.style.cssText = 'flex:1;display:flex;flex-direction:column;min-width:0;overflow:hidden;position:relative;'

  const canvasEl = doc.createElement('div')
  canvasEl.dataset.finderList = ''
  canvasEl.style.cssText = 'position:relative;flex:1;overflow:auto;padding:6px;'

  const marqueeEl = doc.createElement('div')
  marqueeEl.className = 'h84-marquee'
  marqueeEl.hidden = true

  // Built-in text editor pane (explicit display:none so inline flex never overrides hidden)
  const editorWrap = doc.createElement('div')
  editorWrap.hidden = true
  editorWrap.style.cssText = 'flex:1;display:none;flex-direction:column;padding:6px;gap:5px;min-height:0;'
  const editorHeader = doc.createElement('div')
  editorHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:4px;'
  const editorTitle = doc.createElement('strong')
  editorTitle.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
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
  editorArea.style.cssText = 'flex:1;width:100%;resize:none;border:1px solid var(--h84-fg);background:var(--h84-bg);color:var(--h84-fg);font:11px/1.4 ui-monospace,monospace;padding:5px;user-select:text;'
  editorWrap.append(editorHeader, editorArea)

  content.append(canvasEl, editorWrap)
  main.append(sidebar, content)

  const statusBar = doc.createElement('div')
  statusBar.style.cssText = 'padding:3px 6px;font-size:10px;opacity:0.8;border-top:1px dotted var(--h84-fg);'

  // In-window Finder context menu
  const menuEl = doc.createElement('div')
  menuEl.className = 'h84-dropdown'
  menuEl.hidden = true
  menuEl.style.cssText = 'position:absolute;z-index:40;min-width:136px;'

  root.append(toolbar, main, statusBar, menuEl)

  function closeMenu() {
    menuEl.hidden = true
  }

  function showMenu(clientX, clientY, items) {
    menuEl.replaceChildren()
    for (const item of items) {
      const btn = doc.createElement('button')
      btn.type = 'button'
      btn.className = 'h84-drop-item'
      btn.textContent = item.label
      btn.addEventListener('click', e => {
        e.stopPropagation()
        closeMenu()
        item.run()
      })
      menuEl.append(btn)
    }
    const rect = root.getBoundingClientRect()
    const x = Math.max(4, Math.min(Math.max(4, rect.width - 144), clientX - rect.left))
    const y = Math.max(4, Math.min(Math.max(4, rect.height - items.length * 26 - 10), clientY - rect.top))
    menuEl.style.left = `${x}px`
    menuEl.style.top = `${y}px`
    menuEl.hidden = false
  }

  root.addEventListener('pointerdown', e => {
    if (!menuEl.hidden && !e.target.closest('.h84-dropdown')) closeMenu()
  })

  function applySelectionVisuals() {
    for (const node of canvasEl.querySelectorAll('[data-finder-entry]')) {
      const abs = node.dataset.finderEntry
      const isSel = selectedPaths.has(abs)
      if (viewMode === 'icon') {
        const glyph = node.querySelector('[data-finder-glyph]')
        const label = node.querySelector('[data-finder-label]')
        if (glyph) glyph.style.filter = isSel ? 'invert(1)' : ''
        if (label) {
          label.style.background = isSel ? 'var(--h84-invert-bg, var(--h84-fg))' : ''
          label.style.color = isSel ? 'var(--h84-invert-fg, var(--h84-bg))' : ''
        }
      } else {
        node.style.background = isSel ? 'var(--h84-invert-bg, var(--h84-fg))' : ''
        node.style.color = isSel ? 'var(--h84-invert-fg, var(--h84-bg))' : ''
      }
    }
    updateStatusCount()
  }

  let lastBackendName = 'OPFS'
  let lastItemCount = 0
  function updateStatusCount() {
    const selCount = selectedPaths.size
    const base = `${lastBackendName} · ${lastItemCount} ${en ? 'items' : '项'}`
    statusBar.textContent = selCount > 0
      ? `${base} (${en ? `${selCount} selected` : `已选 ${selCount} 项`})`
      : base
  }

  // Marquee multi-select on Finder canvas whitespace
  canvasEl.addEventListener('pointerdown', e => {
    if (e.button !== 0) return
    if (e.target.closest('[data-finder-entry]')) return
    if (renamingPath) return

    const rect = canvasEl.getBoundingClientRect()
    const sx = e.clientX - rect.left + canvasEl.scrollLeft
    const sy = e.clientY - rect.top + canvasEl.scrollTop
    let active = false

    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
      selectedPaths.clear()
      applySelectionVisuals()
    }

    const onMove = ev => {
      const cx = ev.clientX - rect.left + canvasEl.scrollLeft
      const cy = ev.clientY - rect.top + canvasEl.scrollTop
      if (!active && Math.hypot(cx - sx, cy - sy) < 4) return
      active = true
      const x1 = Math.min(sx, cx)
      const y1 = Math.min(sy, cy)
      const w = Math.abs(cx - sx)
      const h = Math.abs(cy - sy)
      if (!marqueeEl.isConnected) canvasEl.append(marqueeEl)
      marqueeEl.hidden = false
      marqueeEl.style.left = `${x1}px`
      marqueeEl.style.top = `${y1}px`
      marqueeEl.style.width = `${w}px`
      marqueeEl.style.height = `${h}px`

      const boxLeft = rect.left + (x1 - canvasEl.scrollLeft)
      const boxTop = rect.top + (y1 - canvasEl.scrollTop)
      const boxRight = boxLeft + w
      const boxBottom = boxTop + h

      selectedPaths.clear()
      for (const node of canvasEl.querySelectorAll('[data-finder-entry]')) {
        const nr = node.getBoundingClientRect()
        if (nr.left < boxRight && nr.right > boxLeft && nr.top < boxBottom && nr.bottom > boxTop) {
          selectedPaths.add(node.dataset.finderEntry)
        }
      }
      applySelectionVisuals()
    }

    const onUp = () => {
      win.removeEventListener('pointermove', onMove)
      win.removeEventListener('pointerup', onUp)
      marqueeEl.hidden = true
      if (active) suppressCanvasClickUntil = Date.now() + 200
    }

    win.addEventListener('pointermove', onMove)
    win.addEventListener('pointerup', onUp)
  })

  async function nextUniqueName(dir, base, ext = '') {
    let candidate = `${base}${ext}`
    let i = 2
    while (await kernel.vfs.exists(normalizeVfsPath(`${dir}/${candidate}`))) {
      candidate = `${base}-${i}${ext}`
      i++
    }
    return candidate
  }

  async function createNewFile() {
    const name = await nextUniqueName(cwd, 'untitled', '.txt')
    const target = normalizeVfsPath(`${cwd}/${name}`)
    selectedPaths.clear()
    selectedPaths.add(target)
    renamingPath = target
    await kernel.vfs.writeText(target, '')
    await render()
  }

  async function createNewFolder() {
    const name = await nextUniqueName(cwd, 'folder')
    const target = normalizeVfsPath(`${cwd}/${name}`)
    selectedPaths.clear()
    selectedPaths.add(target)
    renamingPath = target
    await kernel.vfs.ensureDir(target)
    await render()
  }

  async function openTextEditor(absPath) {
    try {
      const text = await kernel.vfs.readText(absPath)
      editingFile = absPath
      editorTitle.textContent = absPath
      editorArea.value = text
      canvasEl.hidden = true
      canvasEl.style.display = 'none'
      editorWrap.hidden = false
      editorWrap.style.display = 'flex'
      statusBar.textContent = `${absPath} (${formatBytes(text.length)})`
    } catch (err) {
      statusBar.textContent = `ERR: ${err?.message || err}`
    }
  }

  async function openEntry(entry, abs) {
    if (cwd === '/apps' && entry.kind === 'directory') {
      desktopApi?.openApp?.(entry.name)
      return
    }
    if (entry.kind === 'directory') {
      cwd = abs
      selectedPaths.clear()
      renamingPath = null
      render()
      return
    }
    if (cwd === '/bin' && entry.name.endsWith('.wasm')) {
      statusBar.textContent = `Running ${entry.name}...`
      try {
        const res = await kernel.proc.exec(abs, [])
        statusBar.textContent = `[exit=${res.exitCode}] ${(res.stdout || res.stderr || '(no output)').trim().slice(0, 80)}`
      } catch (err) {
        statusBar.textContent = `ERR: ${err?.message || err}`
      }
      return
    }
    if (desktopApi?.openFileWithSystem && !entry.name.endsWith('.wasm')) {
      const handlers = await kernel.apps.findAppsForFile(abs).catch(() => [])
      if (handlers.length > 0) {
        await desktopApi.openFileWithSystem(abs)
        return
      }
    }
    await openTextEditor(abs)
  }

  async function deletePaths(paths) {
    for (const abs of paths) {
      if (parentDirOf(abs) === '/apps') {
        await kernel.apps.removeApp(abs.split('/').pop())
      } else {
        await kernel.vfs.remove(abs, { recursive: true })
      }
      selectedPaths.delete(abs)
      if (renamingPath === abs) renamingPath = null
    }
    render()
  }

  async function commitRename(oldAbs, nextRawName) {
    const clean = String(nextRawName || '').trim().replace(/[\\/]/g, '')
    renamingPath = null
    if (!clean) {
      render()
      return
    }
    const nextAbs = normalizeVfsPath(`${parentDirOf(oldAbs)}/${clean}`)
    if (nextAbs !== oldAbs) {
      try {
        await kernel.vfs.move(oldAbs, nextAbs)
        selectedPaths.delete(oldAbs)
        selectedPaths.add(nextAbs)
      } catch (err) {
        statusBar.textContent = `Rename ERR: ${err?.message || err}`
      }
    }
    render()
  }

  saveEditBtn.addEventListener('click', async () => {
    if (!editingFile) return
    try {
      await kernel.vfs.writeText(editingFile, editorArea.value)
      statusBar.textContent = en ? `Saved ${editingFile}` : `已保存 ${editingFile}`
      notify?.(en ? `Saved ${editingFile}` : `已保存 ${editingFile}`)
    } catch (err) {
      statusBar.textContent = `ERR: ${err?.message || err}`
    }
  })

  closeEditBtn.addEventListener('click', () => {
    editingFile = null
    editorWrap.hidden = true
    editorWrap.style.display = 'none'
    canvasEl.hidden = false
    canvasEl.style.display = 'block'
    render()
  })

  upBtn.addEventListener('click', () => {
    if (editingFile) { closeEditBtn.click(); return }
    if (cwd === '/') return
    cwd = parentDirOf(cwd)
    selectedPaths.clear()
    renamingPath = null
    render()
  })

  viewBtn.addEventListener('click', () => {
    viewMode = viewMode === 'icon' ? 'list' : 'icon'
    render()
  })

  newFileBtn.addEventListener('click', () => createNewFile())
  newDirBtn.addEventListener('click', () => createNewFolder())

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

  canvasEl.addEventListener('click', e => {
    if (Date.now() < suppressCanvasClickUntil) return
    if (!e.target.closest('[data-finder-entry]')) {
      selectedPaths.clear()
      renamingPath = null
      applySelectionVisuals()
    }
  })

  canvasEl.addEventListener('contextmenu', e => {
    if (e.target.closest('[data-finder-entry]')) return
    e.preventDefault()
    e.stopPropagation()
    const items = [
      { label: en ? 'New File' : '新建文件', run: () => createNewFile() },
      { label: en ? 'New Folder' : '新建文件夹', run: () => createNewFolder() },
      { label: viewMode === 'icon' ? (en ? 'List View' : '切换列表视图') : (en ? 'Icon View' : '切换图标视图'), run: () => { viewMode = viewMode === 'icon' ? 'list' : 'icon'; render() } },
      { label: en ? 'Backup Disk (.dsk)' : '整盘备份 (.dsk)', run: () => backupBtn.click() },
      { label: en ? 'Refresh' : '刷新', run: () => render() },
    ]
    if (selectedPaths.size > 0) {
      items.unshift({
        label: en ? `Delete ${selectedPaths.size} Selected` : `删除已选 ${selectedPaths.size} 项`,
        run: () => deletePaths([...selectedPaths]),
      })
    }
    showMenu(e.clientX, e.clientY, items)
  })

  function iconKindFor(entry) {
    if (cwd === '/apps' && entry.kind === 'directory') return 'floppy'
    if (entry.kind === 'directory') return 'folder'
    if (entry.name.endsWith('.wasm')) return 'gear'
    return 'doc'
  }

  async function render() {
    const seq = ++renderSeq
    const [backend, entries] = await Promise.all([
      kernel.vfs.backendName(),
      kernel.vfs.list(cwd),
    ])
    if (seq !== renderSeq) return // discard stale concurrent render

    lastBackendName = backend.toUpperCase()
    lastItemCount = entries.length
    pathLabel.textContent = cwd
    viewBtn.textContent = viewMode === 'icon' ? (en ? '≡ List' : '≡ 列表') : (en ? '⊞ Icons' : '⊞ 图标')

    for (const [p, b] of sideBtns.entries()) {
      const active = cwd === p || (p !== '/home' && cwd.startsWith(p + '/'))
      b.style.fontWeight = active ? 'bold' : 'normal'
      b.style.textDecoration = active ? 'underline' : 'none'
    }
    if (editingFile) return

    canvasEl.hidden = false
    canvasEl.style.display = 'block'
    editorWrap.hidden = true
    editorWrap.style.display = 'none'

    if (!entries.length) {
      const empty = doc.createElement('div')
      empty.style.cssText = 'opacity:0.65;padding:12px 4px;'
      empty.textContent = en ? '(empty folder — right-click to create a file or folder)' : '（空目录 — 右键空白处可新建文件或文件夹）'
      canvasEl.replaceChildren(empty)
      updateStatusCount()
      return
    }

    const container = doc.createElement('div')
    if (viewMode === 'icon') {
      container.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(72px,1fr));gap:8px 4px;align-items:start;'
    } else {
      container.style.cssText = 'display:flex;flex-direction:column;gap:2px;'
    }

    for (const entry of entries) {
      const abs = normalizeVfsPath(`${cwd}/${entry.name}`)
      const isSelected = selectedPaths.has(abs)
      const isRenaming = renamingPath === abs

      const item = doc.createElement('div')
      item.dataset.finderEntry = abs
      item.draggable = !isRenaming

      if (viewMode === 'icon') {
        item.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;padding:4px 2px;cursor:pointer;border:1px solid transparent;'
      } else {
        item.style.cssText = 'display:flex;align-items:center;gap:6px;padding:3px 5px;cursor:pointer;border:1px solid transparent;'
        if (isSelected) {
          item.style.background = 'var(--h84-invert-bg, var(--h84-fg))'
          item.style.color = 'var(--h84-invert-fg, var(--h84-bg))'
        }
      }

      const glyph = doc.createElement('span')
      glyph.dataset.finderGlyph = ''
      glyph.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;'
      glyph.append(pixelIcon(doc, iconKindFor(entry), viewMode === 'icon' ? 32 : 16))
      if (viewMode === 'icon' && isSelected) {
        glyph.style.filter = 'invert(1)'
      }

      let labelNode
      if (isRenaming) {
        const input = doc.createElement('input')
        input.type = 'text'
        input.value = entry.name
        input.dataset.finderRename = abs
        input.style.cssText = 'width:68px;font:10px/1.2 inherit;border:1px solid var(--h84-fg);background:var(--h84-bg);color:var(--h84-fg);padding:1px 3px;text-align:center;user-select:text;'
        input.addEventListener('keydown', e => {
          e.stopPropagation()
          if (e.key === 'Enter') commitRename(abs, input.value)
          else if (e.key === 'Escape') { renamingPath = null; render() }
        })
        input.addEventListener('blur', () => commitRename(abs, input.value))
        win.setTimeout(() => { try { input.focus(); input.select() } catch {} }, 0)
        labelNode = input
      } else {
        const span = doc.createElement('span')
        span.dataset.finderLabel = ''
        span.textContent = entry.name
        if (viewMode === 'icon') {
          span.style.cssText = 'font-size:10px;line-height:1.2;text-align:center;max-width:70px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:1px 3px;'
          if (isSelected) {
            span.style.background = 'var(--h84-invert-bg, var(--h84-fg))'
            span.style.color = 'var(--h84-invert-fg, var(--h84-bg))'
          }
        } else {
          span.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
        }
        labelNode = span
      }

      item.append(glyph, labelNode)

      if (viewMode === 'list') {
        const sizeEl = doc.createElement('span')
        sizeEl.style.cssText = 'font-size:10px;opacity:0.7;white-space:nowrap;'
        sizeEl.textContent = entry.kind === 'directory' ? 'DIR' : formatBytes(entry.size)
        item.append(sizeEl)
      }

      // Click to select (Cmd/Ctrl/Shift toggles multi-select), double-click to open
      item.addEventListener('click', e => {
        e.stopPropagation()
        if (isRenaming) return
        if (e.metaKey || e.ctrlKey || e.shiftKey) {
          if (selectedPaths.has(abs)) selectedPaths.delete(abs)
          else selectedPaths.add(abs)
        } else {
          selectedPaths.clear()
          selectedPaths.add(abs)
        }
        applySelectionVisuals()
      })
      item.addEventListener('dblclick', e => {
        e.stopPropagation()
        if (isRenaming) return
        openEntry(entry, abs)
      })

      // Context menu on item (supports batch delete when multiple selected)
      item.addEventListener('contextmenu', async e => {
        e.preventDefault()
        e.stopPropagation()
        if (!selectedPaths.has(abs)) {
          selectedPaths.clear()
          selectedPaths.add(abs)
          applySelectionVisuals()
        }
        if (selectedPaths.size > 1) {
          showMenu(e.clientX, e.clientY, [
            {
              label: en ? `Delete ${selectedPaths.size} Selected` : `删除已选 ${selectedPaths.size} 项`,
              run: () => deletePaths([...selectedPaths]),
            },
          ])
          return
        }
        const items = [
          { label: en ? 'Open' : '打开', run: () => openEntry(entry, abs) },
        ]
        if (entry.kind === 'file' && !entry.name.endsWith('.wasm')) {
          const handlers = await kernel.apps.findAppsForFile(abs).catch(() => [])
          for (const h of handlers) {
            items.push({
              label: en ? `Open with ${h.name}` : `用 ${h.name} 打开`,
              run: () => desktopApi?.openApp?.(h.id, { launchFile: abs }),
            })
          }
          if (handlers.length > 0) {
            items.push({
              label: en ? 'Edit in Finder' : '用 Finder 编辑器打开',
              run: () => openTextEditor(abs),
            })
          }
        }
        if (cwd !== '/apps') {
          items.push({ label: en ? 'Rename' : '重命名', run: () => { renamingPath = abs; render() } })
        }
        if (entry.kind === 'file' && !entry.name.endsWith('.wasm')) {
          items.push({
            label: en ? 'Export File' : '导出文件',
            run: async () => {
              const text = await kernel.vfs.readText(abs)
              desktopApi?.downloadTextFile?.(entry.name, text)
            },
          })
        }
        items.push({ label: en ? 'Delete' : '删除', run: () => deletePaths([abs]) })
        showMenu(e.clientX, e.clientY, items)
      })

      // Drag start (drags all selected items if item is part of selection)
      item.addEventListener('dragstart', e => {
        const dragList = selectedPaths.has(abs) && selectedPaths.size > 1 ? [...selectedPaths] : [abs]
        e.dataTransfer?.setData('text/h84-vfs-path', abs)
        e.dataTransfer?.setData('text/h84-vfs-paths', JSON.stringify(dragList))
      })
      if (entry.kind === 'directory' && cwd !== '/apps') {
        item.addEventListener('dragover', e => {
          e.preventDefault()
          item.style.border = '1px dashed var(--h84-fg)'
        })
        item.addEventListener('dragleave', () => {
          item.style.border = '1px solid transparent'
        })
        item.addEventListener('drop', async e => {
          e.preventDefault()
          e.stopPropagation()
          item.style.border = '1px solid transparent'
          try {
            await movePathsIntoDir(parseDragPaths(e.dataTransfer), abs)
          } catch (err) {
            statusBar.textContent = `ERR: ${err?.message || err}`
          }
        })
      }

      container.append(item)
    }

    canvasEl.replaceChildren(container)
    updateStatusCount()
  }

  const unsubApps = kernel.apps.subscribe(() => {
    if (cwd === '/apps') render().catch(() => {})
  })
  const unsubVfs = kernel.vfs.subscribe(() => {
    if (!editingFile && !renamingPath) render().catch(() => {})
  })

  if (editFile) {
    openTextEditor(normalizeVfsPath(editFile)).catch(() => render())
  } else {
    render().catch(() => {})
  }

  return {
    element: root,
    openPath(nextPath, { editFile: nextEdit } = {}) {
      if (nextEdit) {
        cwd = parentDirOf(nextEdit)
        openTextEditor(normalizeVfsPath(nextEdit))
      } else if (nextPath) {
        editingFile = null
        cwd = normalizeVfsPath(nextPath)
        selectedPaths.clear()
        renamingPath = null
        render()
      }
    },
    destroy() {
      unsubApps()
      unsubVfs()
    },
  }
}
