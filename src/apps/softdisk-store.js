// Hello '84 OS — SoftDisk Store (.h84 App & /bin/*.wasm Package Manager UI)

import {
  OFFICIAL_SOFTDISK_CATALOG,
  compareVersions,
  fetchOfficialRegistry,
  fetchRemoteRegistry,
  mergeOfficialCatalog,
} from '../kernel/store-catalog.js'
import { getPrefs } from '../prefs.js'
import { getLang } from '../i18n.js'

const REGISTRY_URL_KEY = 'softdisk.registryUrl.v1'

export function renderSoftDiskStore(doc, { win, kernel, desktopApi, fetchImpl, notify }) {
  const prefs = getPrefs(win)
  const en = getLang(win) === 'en'
  let activeTab = 'catalog'
  let liveOfficialApps = null
  let liveSourceHost = ''
  let remoteApps = []
  let installedMap = new Map()

  const root = doc.createElement('div')
  root.className = 'h84-store'
  root.style.cssText = 'display:flex;flex-direction:column;height:100%;gap:6px;padding:6px;font-size:11px;'

  const tabs = doc.createElement('div')
  tabs.style.cssText = 'display:flex;gap:4px;border-bottom:1px solid var(--h84-fg);padding-bottom:5px;'
  const tabDefs = [
    { id: 'catalog', label: en ? 'Official Disks' : '官方软盘' },
    { id: 'installed', label: en ? 'Installed' : '已安装' },
    { id: 'remote', label: en ? 'Remote / Import' : '远程源 / 导入' },
  ]
  const tabBtns = new Map()
  for (const td of tabDefs) {
    const b = doc.createElement('button')
    b.type = 'button'
    b.className = 'h84-btn'
    b.textContent = td.label
    b.dataset.storeTab = td.id
    b.addEventListener('click', () => { activeTab = td.id; render() })
    tabs.append(b)
    tabBtns.set(td.id, b)
  }

  const body = doc.createElement('div')
  body.style.cssText = 'flex:1;overflow:auto;display:flex;flex-direction:column;gap:6px;'

  const statusBar = doc.createElement('div')
  statusBar.style.cssText = 'font-size:10px;opacity:0.75;border-top:1px dotted var(--h84-fg);padding-top:4px;'
  statusBar.textContent = en
    ? 'Tip: You can also drag .h84.json or .wasm files directly onto the desktop.'
    : '提示：也可以直接把 .h84.json 或 .wasm 文件拖进小 Mac 桌面安装。'

  root.append(tabs, body, statusBar)

  async function refreshInstalled() {
    const list = await kernel.apps.listApps()
    installedMap = new Map(list.map(a => [a.id, a]))
  }

  function makeAppRow(app, { isInstalled, hasUpdate = false, installedVer = '', onInstall, onOpen, onRemove, onExport } = {}) {
    const card = doc.createElement('div')
    card.style.cssText = 'border:1px solid var(--h84-fg);padding:6px 8px;display:flex;flex-direction:column;gap:4px;'

    const top = doc.createElement('div')
    top.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;'
    const title = doc.createElement('strong')
    title.textContent = `${app.name} `
    const ver = doc.createElement('span')
    ver.style.opacity = '0.7'
    ver.textContent = hasUpdate
      ? `v${installedVer} → v${app.version}`
      : `v${app.version || '1.0.0'}`
    title.append(ver)

    const actions = doc.createElement('div')
    actions.style.cssText = 'display:flex;gap:4px;'

    if (isInstalled && onOpen) {
      const openBtn = doc.createElement('button')
      openBtn.type = 'button'
      openBtn.className = 'h84-btn'
      openBtn.textContent = en ? 'Open' : '打开'
      openBtn.addEventListener('click', onOpen)
      actions.append(openBtn)
    }
    if (onInstall) {
      const instBtn = doc.createElement('button')
      instBtn.type = 'button'
      instBtn.className = 'h84-btn'
      instBtn.dataset.installId = app.id
      if (hasUpdate) {
        instBtn.style.background = 'var(--h84-invert-bg, var(--h84-fg))'
        instBtn.style.color = 'var(--h84-invert-fg, var(--h84-bg))'
        instBtn.textContent = en ? `Update v${app.version}` : `更新 v${app.version}`
      } else {
        instBtn.textContent = isInstalled ? (en ? 'Reinstall' : '重装') : (en ? 'Install' : '安装')
      }
      instBtn.addEventListener('click', onInstall)
      actions.append(instBtn)
    }
    if (isInstalled && onExport) {
      const expBtn = doc.createElement('button')
      expBtn.type = 'button'
      expBtn.className = 'h84-btn'
      expBtn.textContent = en ? 'Export' : '导出'
      expBtn.addEventListener('click', onExport)
      actions.append(expBtn)
    }
    if (isInstalled && onRemove) {
      const rmBtn = doc.createElement('button')
      rmBtn.type = 'button'
      rmBtn.className = 'h84-btn'
      rmBtn.textContent = en ? 'Remove' : '卸载'
      rmBtn.addEventListener('click', onRemove)
      actions.append(rmBtn)
    }

    top.append(title, actions)

    const desc = doc.createElement('div')
    desc.style.opacity = '0.85'
    desc.textContent = app.description || app.id

    const perms = doc.createElement('div')
    perms.style.cssText = 'font-size:10px;opacity:0.65;'
    perms.textContent = `perms: ${(app.permissions || ['ui']).join(', ')}`

    card.append(top, desc, perms)
    return card
  }

  async function installCatalogItem(item) {
    let html = item.html
    if (!html && item.url) {
      statusBar.textContent = en ? `Downloading ${item.name}...` : `正在下载 ${item.name}...`
      const fetcher = fetchImpl || win?.fetch?.bind(win) || globalThis.fetch
      const resp = await fetcher(item.url)
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const text = await resp.text()
      if (item.url.endsWith('.json') || text.trim().startsWith('{')) {
        const res = await kernel.apps.importPackage(text)
        if (!res.ok) throw new Error(res.error)
        return res
      }
      html = text
    }
    const res = await kernel.apps.installApp({ manifest: item, html })
    if (!res.ok) throw new Error(res.error)
    return res
  }

  async function render() {
    await refreshInstalled()
    for (const [id, b] of tabBtns.entries()) {
      b.style.fontWeight = id === activeTab ? 'bold' : 'normal'
      b.style.textDecoration = id === activeTab ? 'underline' : 'none'
    }
    body.replaceChildren()

    if (activeTab === 'catalog') {
      const syncBar = doc.createElement('div')
      syncBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;padding-bottom:4px;border-bottom:1px dotted var(--h84-fg);'
      const srcInfo = doc.createElement('span')
      srcInfo.style.cssText = 'font-size:10px;opacity:0.75;'
      srcInfo.textContent = liveSourceHost
        ? (en ? `Online mirror: ${liveSourceHost}` : `在线源：${liveSourceHost}`)
        : (en ? 'Built-in offline catalog' : '内置离线软盘目录')
      const checkBtn = doc.createElement('button')
      checkBtn.type = 'button'
      checkBtn.className = 'h84-btn'
      checkBtn.dataset.storeCheckUpdates = ''
      checkBtn.textContent = en ? 'Check Updates' : '检查官方源更新'
      checkBtn.addEventListener('click', async () => {
        statusBar.textContent = en ? 'Checking official mirrors...' : '正在检查官方软件源...'
        const res = await fetchOfficialRegistry({
          fetchImpl: fetchImpl || win?.fetch?.bind(win) || globalThis.fetch,
        })
        if (!res.ok) {
          statusBar.textContent = en ? 'Offline (using built-in catalog)' : '无法连接在线源（已保持内置目录）'
          return
        }
        liveOfficialApps = res.apps
        try { liveSourceHost = new URL(res.sourceUrl).host } catch { liveSourceHost = 'online' }
        statusBar.textContent = en ? `Synced ${res.apps.length} apps from ${liveSourceHost}` : `已从 ${liveSourceHost} 同步 ${res.apps.length} 款官方软盘`
        await render()
      })
      syncBar.append(srcInfo, checkBtn)
      body.append(syncBar)

      const catalogList = liveOfficialApps
        ? mergeOfficialCatalog(OFFICIAL_SOFTDISK_CATALOG, liveOfficialApps)
        : OFFICIAL_SOFTDISK_CATALOG
      for (const item of catalogList) {
        const installed = installedMap.get(item.id)
        const isInstalled = Boolean(installed)
        const hasUpdate = isInstalled && compareVersions(item.version, installed.version) > 0
        body.append(makeAppRow(item, {
          isInstalled,
          hasUpdate,
          installedVer: installed?.version || '',
          onOpen: () => desktopApi?.openApp?.(item.id),
          onInstall: async () => {
            try {
              await installCatalogItem(item)
              statusBar.textContent = en ? `Installed ${item.name} v${item.version}` : `已安装 ${item.name} v${item.version}`
              await render()
            } catch (e) {
              statusBar.textContent = `ERR: ${e.message}`
            }
          },
          onRemove: async () => {
            await kernel.apps.removeApp(item.id)
            await render()
          },
        }))
      }
      return
    }

    if (activeTab === 'installed') {
      const list = [...installedMap.values()]
      if (!list.length) {
        const empty = doc.createElement('div')
        empty.style.opacity = '0.7'
        empty.textContent = en ? 'No .h84 apps installed yet. Install one from Official Disks or ask Mini DSH to build one!' : '暂未安装 .h84 应用。可以从「官方软盘」一键安装，或直接让 Mini DSH 现场给你写一个！'
        body.append(empty)
        return
      }
      for (const app of list) {
        body.append(makeAppRow(app, {
          isInstalled: true,
          onOpen: () => desktopApi?.openApp?.(app.id),
          onExport: async () => {
            const json = await kernel.apps.exportPackage(app.id)
            if (json) desktopApi?.downloadTextFile?.(`${app.id}.h84.json`, json)
          },
          onRemove: async () => {
            await kernel.apps.removeApp(app.id)
            await render()
          },
        }))
      }
      return
    }

    // Remote / Import tab
    const urlRow = doc.createElement('div')
    urlRow.style.cssText = 'display:flex;gap:4px;'
    const urlInput = doc.createElement('input')
    urlInput.type = 'text'
    urlInput.style.cssText = 'flex:1;border:1px solid var(--h84-fg);background:var(--h84-bg);color:var(--h84-fg);padding:3px 5px;font:inherit;'
    urlInput.placeholder = 'https://.../registry.json'
    urlInput.value = prefs.get(REGISTRY_URL_KEY, '') || ''
    const fetchBtn = doc.createElement('button')
    fetchBtn.type = 'button'
    fetchBtn.className = 'h84-btn'
    fetchBtn.textContent = en ? 'Fetch' : '拉取源'
    fetchBtn.addEventListener('click', async () => {
      const url = urlInput.value.trim()
      prefs.set(REGISTRY_URL_KEY, url)
      statusBar.textContent = en ? 'Fetching registry...' : '正在拉取远程软盘源...'
      try {
        remoteApps = await fetchRemoteRegistry(url, fetchImpl || win?.fetch?.bind(win) || globalThis.fetch)
        statusBar.textContent = en ? `Loaded ${remoteApps.length} remote apps` : `已加载 ${remoteApps.length} 个远程应用`
        await render()
      } catch (e) {
        statusBar.textContent = `ERR: ${e.message}`
      }
    })
    urlRow.append(urlInput, fetchBtn)
    body.append(urlRow)

    // Local file picker fallback
    const fileRow = doc.createElement('div')
    fileRow.style.cssText = 'display:flex;gap:6px;align-items:center;border:1px dashed var(--h84-fg);padding:6px;'
    const fileInput = doc.createElement('input')
    fileInput.type = 'file'
    fileInput.accept = '.json,.h84,.wasm'
    fileInput.style.fontSize = '10px'
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0]
      if (!file) return
      try {
        if (file.name.endsWith('.wasm')) {
          const bytes = new Uint8Array(await file.arrayBuffer())
          const name = file.name.replace(/\.wasm$/i, '')
          const res = await kernel.proc.installBin(name, bytes)
          if (!res.ok) throw new Error(res.error)
          notify?.(`Installed /bin/${res.name}.wasm`)
          statusBar.textContent = `Installed /bin/${res.name}.wasm (${res.size} B)`
        } else {
          const text = await file.text()
          const res = await kernel.apps.importPackage(text)
          if (!res.ok) throw new Error(res.error)
          statusBar.textContent = `Installed .h84 app: ${res.manifest.name}`
          await render()
        }
      } catch (e) {
        statusBar.textContent = `Import ERR: ${e.message}`
      }
    })
    fileRow.append(fileInput)
    body.append(fileRow)

    for (const item of remoteApps) {
      const isInstalled = installedMap.has(item.id)
      body.append(makeAppRow(item, {
        isInstalled,
        onOpen: () => desktopApi?.openApp?.(item.id),
        onInstall: async () => {
          try {
            await installCatalogItem(item)
            await render()
          } catch (e) {
            statusBar.textContent = `ERR: ${e.message}`
          }
        },
      }))
    }
  }

  const unsub = kernel.apps.subscribe(() => { render().catch(() => {}) })
  render().catch(() => {})

  return {
    element: root,
    destroy() { unsub() },
  }
}
