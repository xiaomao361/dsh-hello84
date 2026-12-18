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
import { renderAppIcon } from '../icons.js'

const REGISTRY_URL_KEY = 'softdisk.registryUrl.v1'
const SENSITIVE_PERMS = new Set(['ai', 'host:write', 'net', 'proc'])

const CATEGORY_MAP = {
  'macweb-84': 'web',
  'reader-1bit': 'web',
  'macpaint-84': 'creative',
  'macdither-84': 'creative',
  'mactracker-84': 'creative',
  'mines-84': 'game',
  'doom-84': 'game',
  'advent-350': 'game',
  'advent-350-zh': 'game',
}

function classifyApp(app) {
  if (app?.category && ['web', 'creative', 'game', 'tools'].includes(app.category)) return app.category
  const id = String(app?.id || '').toLowerCase()
  if (CATEGORY_MAP[id]) return CATEGORY_MAP[id]
  const text = `${id} ${app?.name || ''} ${app?.description || ''}`.toLowerCase()
  if (/(browser|web|rss|feed|reader|news|阅读|浏览)/.test(text)) return 'web'
  if (/(paint|dither|draw|svg|icon|music|tracker|synth|drum|audio|画|音|暗房|像素)/.test(text)) return 'creative'
  if (/(game|doom|mine|cave|chess|rogue|card|puzzle|冒险|扫雷|游戏)/.test(text)) return 'game'
  return 'tools'
}

export function extractH84PackageJson(rawText) {
  const text = String(rawText || '').trim()
  if (!text) return null
  // 1. Try fenced code blocks first (prefer blocks containing h84-package/v1)
  const fences = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(m => m[1].trim())
  const prioritized = [
    ...fences.filter(b => b.includes('h84-package/v1')),
    ...fences.filter(b => !b.includes('h84-package/v1')),
  ]
  for (const candidate of prioritized) {
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && parsed.format === 'h84-package/v1' && parsed.manifest && parsed.html) {
        return candidate
      }
    } catch {}
  }
  // 2. Fallback: find first { ... } span containing h84-package/v1
  const marker = text.indexOf('h84-package/v1')
  if (marker >= 0) {
    const start = text.lastIndexOf('{', marker)
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) {
      const slice = text.slice(start, end + 1)
      try {
        const parsed = JSON.parse(slice)
        if (parsed && parsed.format === 'h84-package/v1' && parsed.manifest && parsed.html) {
          return slice
        }
      } catch {}
    }
  }
  return null
}

export function renderSoftDiskStore(doc, { win, kernel, bridge, desktopApi, fetchImpl, notify }) {
  const prefs = getPrefs(win)
  const en = getLang(win) === 'en'
  let activeTab = 'catalog'
  let activeCategory = 'all'
  let searchQuery = ''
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
    const titleWrap = doc.createElement('div')
    titleWrap.style.cssText = 'display:flex;align-items:center;gap:5px;min-width:0;'
    const iconEl = renderAppIcon(doc, app.icon, 20)
    iconEl.style.flexShrink = '0'
    const title = doc.createElement('strong')
    title.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
    title.textContent = `${app.name} `
    const ver = doc.createElement('span')
    ver.style.opacity = '0.7'
    ver.textContent = hasUpdate
      ? `v${installedVer} → v${app.version}`
      : `v${app.version || '1.0.0'}`
    title.append(ver)
    titleWrap.append(iconEl, title)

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

    top.append(titleWrap, actions)

    const desc = doc.createElement('div')
    desc.style.opacity = '0.85'
    desc.textContent = app.description || app.id

    const permList = Array.isArray(app.permissions) && app.permissions.length ? app.permissions : ['ui']
    const perms = doc.createElement('div')
    perms.style.cssText = 'font-size:10px;opacity:0.75;display:flex;flex-wrap:wrap;gap:3px;align-items:center;'
    const permsLbl = doc.createElement('span')
    permsLbl.textContent = 'perms:'
    perms.append(permsLbl)
    for (const p of permList) {
      const tag = doc.createElement('span')
      const isSens = SENSITIVE_PERMS.has(p)
      tag.textContent = isSens ? `!${p}` : p
      if (isSens) {
        tag.style.cssText = 'border:1px solid var(--h84-fg);padding:0 3px;font-weight:700;'
      }
      perms.append(tag)
    }

    card.append(top, desc, perms)
    return card
  }

  async function installCatalogItem(item) {
    let html = item.html
    if (!html && item.url) {
      statusBar.textContent = en ? `Downloading ${item.name}...` : `正在下载 ${item.name}...`
      const fetcher = fetchImpl || win?.fetch?.bind(win) || globalThis.fetch
      const resp = await fetcher(item.url, { cache: 'no-store' })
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

      const filterBar = doc.createElement('div')
      filterBar.style.cssText = 'display:flex;flex-direction:column;gap:4px;'
      const searchInput = doc.createElement('input')
      searchInput.type = 'search'
      searchInput.className = 'h84-input'
      searchInput.dataset.storeSearch = ''
      searchInput.value = searchQuery
      searchInput.placeholder = en ? 'Search floppies...' : '搜索软盘名称或简介...'
      searchInput.style.cssText = 'width:100%;font-size:11px;padding:2px 6px;box-sizing:border-box;'

      const pillsRow = doc.createElement('div')
      pillsRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:3px;'
      const cats = [
        { id: 'all', label: en ? 'All' : '全部' },
        { id: 'installed', label: en ? 'Installed' : '已安装' },
        { id: 'web', label: en ? 'Web & Read' : '网络阅读' },
        { id: 'creative', label: en ? 'Creative' : '创作' },
        { id: 'game', label: en ? 'Games' : '游戏' },
        { id: 'tools', label: en ? 'Dev & Tools' : '开发效率' },
      ]
      const pillBtns = new Map()
      const listEl = doc.createElement('div')
      listEl.style.cssText = 'display:flex;flex-direction:column;gap:6px;'

      const renderList = () => {
        for (const [cid, pb] of pillBtns.entries()) {
          const active = cid === activeCategory
          pb.style.background = active ? 'var(--h84-invert-bg, var(--h84-fg))' : ''
          pb.style.color = active ? 'var(--h84-invert-fg, var(--h84-bg))' : ''
        }
        listEl.replaceChildren()
        const q = searchQuery.trim().toLowerCase()
        const filtered = catalogList.filter(item => {
          if (activeCategory === 'installed' && !installedMap.has(item.id)) return false
          if (activeCategory !== 'all' && activeCategory !== 'installed' && classifyApp(item) !== activeCategory) return false
          if (q) {
            const hay = `${item.id} ${item.name || ''} ${item.description || ''}`.toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        })
        if (!filtered.length) {
          const empty = doc.createElement('div')
          empty.style.cssText = 'padding:12px 6px;text-align:center;opacity:0.7;'
          empty.textContent = en ? 'No matching floppies.' : '没有匹配的软盘。'
          listEl.append(empty)
          return
        }
        for (const item of filtered) {
          const installed = installedMap.get(item.id)
          const isInstalled = Boolean(installed)
          const hasUpdate = isInstalled && compareVersions(item.version, installed.version) > 0
          listEl.append(makeAppRow(item, {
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
      }

      for (const c of cats) {
        const pb = doc.createElement('button')
        pb.type = 'button'
        pb.className = 'h84-btn'
        pb.dataset.storeCat = c.id
        pb.textContent = c.label
        pb.style.cssText = 'font-size:10px;padding:1px 6px;'
        pb.addEventListener('click', () => { activeCategory = c.id; renderList() })
        pillsRow.append(pb)
        pillBtns.set(c.id, pb)
      }
      searchInput.addEventListener('input', () => { searchQuery = searchInput.value; renderList() })
      filterBar.append(searchInput, pillsRow)
      body.append(filterBar, listEl)
      renderList()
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

    // Main DSH AI Builder Bridge + Paste JSON installer
    const aiCard = doc.createElement('div')
    aiCard.style.cssText = 'border:1px solid var(--h84-fg);padding:6px 8px;display:flex;flex-direction:column;gap:5px;'
    const aiTitle = doc.createElement('strong')
    aiTitle.textContent = en ? 'Build .h84 with Main DSH LLM' : '用主 DSH 大模型开发 .h84 应用'
    const aiRow = doc.createElement('div')
    aiRow.style.cssText = 'display:flex;gap:4px;'
    const ideaInput = doc.createElement('input')
    ideaInput.type = 'text'
    ideaInput.style.cssText = 'flex:1;border:1px solid var(--h84-fg);background:var(--h84-bg);color:var(--h84-fg);padding:3px 5px;font:inherit;'
    ideaInput.placeholder = en ? 'Describe your app idea (e.g. 1-bit snake game)...' : '描述想做的应用（如：1-bit 贪吃蛇 / 习惯打卡）...'
    const fillMainBtn = doc.createElement('button')
    fillMainBtn.type = 'button'
    fillMainBtn.className = 'h84-btn'
    fillMainBtn.dataset.storeBuildPrompt = ''
    fillMainBtn.textContent = en ? 'Send Prompt to DSH' : '填入主 DSH 框'
    fillMainBtn.addEventListener('click', () => {
      const idea = ideaInput.value.trim() || (en ? 'a useful retro 1-bit tool' : '一个好用的 1-bit 复古小工具')
      const prompt = en
        ? [
            `Build a complete, self-contained Hello '84 OS (.h84) app package for: ${idea}`,
            '',
            'Output ONLY a single valid JSON fenced block (```json ... ```) using format "h84-package/v1":',
            '{"format":"h84-package/v1","manifest":{"id":"kebab-id","name":"Short Name","version":"1.0.0","icon":"floppy","description":"...","permissions":["fs:home","ui"],"width":380,"height":320},"html":"<!doctype html>..."}',
            '',
            'STRICT SANDBOX & SDK RULES (follow every item to avoid runtime errors):',
            '1. NO localStorage / sessionStorage / cookies (sandboxed srcdoc iframe has opaque origin and throws SecurityError). Persist ALL state via await H84.fs.write("/home/data/<id>/state.json", ...) and H84.fs.read(...).',
            '2. NO external CDN scripts/CSS/fonts. System 6 1-bit CSS (hello84-kit.css) and window.H84 SDK are auto-injected.',
            '3. Theme-safe 1-bit styling: use CSS vars --bg, --fg, --surface, --border, --muted, --accent-bg, --accent-fg; layout classes .h84-stack, .h84-row, .h84-between, .h84-card. For <canvas>, read getComputedStyle(document.body).color / backgroundColor.',
            '4. Manifest limits: id matches /^[a-z0-9][a-z0-9-]{1,31}$/ (not built-in ROM ids); width 220-540, height 180-460; icon one of floppy/browser/devkit/calculator/macpaint/minesweeper/folder/doc/gear/alarm/notepad/scrapbook/terminal.',
            '5. Available window.H84 SDK (all return Promises): H84.fs.{read,write,list,rm} (/home/data/<id>/ always allowed; /home/... needs "fs:home"), H84.net.fetch(url) (needs "net"), H84.ai.complete(prompt,{maxTokens}) (needs "ai"), H84.host.{getChat,fillDraft} ("host:read"/"host:write"), H84.proc.{listBins,exec} ("proc"), H84.ui.{notify,beep,setTitle}, H84.app.{info,onOpenFile}.',
            '6. Make sure the JSON is 100% valid (properly escape quotes/newlines inside "html") and every inline <script> has zero syntax errors.',
          ].join('\n')
        : [
            `请帮我开发一个完整可运行的 Hello '84 OS 原生 .h84 应用软盘包，需求：${idea}`,
            '',
            '请只输出一个可直接导入的合法 JSON 代码块（```json ... ```），格式必须严格为 "h84-package/v1"：',
            '{"format":"h84-package/v1","manifest":{"id":"小写连字符id","name":"简短名称","version":"1.0.0","icon":"floppy","description":"简介","permissions":["fs:home","ui"],"width":380,"height":320},"html":"<!doctype html>..."}',
            '',
            '【.h84 沙盒与 SDK 铁律（请逐条遵守，避免运行报错）】',
            '1. 严禁使用 localStorage / sessionStorage / document.cookie（srcdoc 沙盒会直接抛 SecurityError）！存档/高分/配置请一律用异步 await H84.fs.write("/home/data/<你的id>/state.json", JSON.stringify(...)) 和 H84.fs.read(...)。',
            '2. 严禁引入外部 CDN 脚本或样式。系统会自动注入 1-bit 复古样式 hello84-kit.css 和 window.H84 SDK。',
            '3. 适配 Classic / CRT Green / CRT Amber 主题：请使用 CSS 变量 var(--bg)、var(--fg)、var(--surface)、var(--border) 及工具类 .h84-stack / .h84-row / .h84-between / .h84-card；如用 Canvas，请用 getComputedStyle(document.body).color 作为前景色。',
            '4. manifest 规范：id 为 2-32 位小写字母/数字/连字符；width 220-540，height 180-460；icon 可选 floppy/browser/devkit/calculator/macpaint/minesweeper/folder/doc/gear/alarm/notepad/scrapbook/terminal。',
            '5. 可用 window.H84 SDK（全部返回 Promise）：H84.fs.{read,write,list,rm}、H84.net.fetch(url)（需 "net" 权限）、H84.ai.complete(prompt,{maxTokens})（需 "ai"）、H84.host.{getChat,fillDraft}、H84.ui.{notify,beep,setTitle}、H84.app.{info,onOpenFile}。',
            '6. 确保 JSON 转义完全合法、内联 <script> 零语法错误。生成后我会直接在 SoftDisk 点「从主回复提取安装」一键运行。',
          ].join('\n')
      const ok = bridge?.fillHostDraft?.(prompt, true)
      statusBar.textContent = ok
        ? (en ? 'Full .h84 spec prompt filled into Main DSH! Send it, then click "Install from Main Reply".' : '已把完整 .h84 开发规范填入主 DSH 框！发送等生成完，直接点下方「从主回复提取安装」即可秒玩。')
        : (en ? 'Host DSH input unavailable; try Mini DSH or App Studio.' : '未检测到主 DSH 输入框，可在 Mini DSH 或 App Studio 中开发。')
      notify?.(statusBar.textContent)
    })
    aiRow.append(ideaInput, fillMainBtn)

    const pasteRow = doc.createElement('div')
    pasteRow.style.cssText = 'display:flex;gap:4px;align-items:stretch;'
    const pasteArea = doc.createElement('textarea')
    pasteArea.rows = 2
    pasteArea.style.cssText = 'flex:1;border:1px solid var(--h84-fg);background:var(--h84-bg);color:var(--h84-fg);padding:3px 5px;font:inherit;resize:vertical;'
    pasteArea.placeholder = en ? 'Or paste .h84.json here...' : '也可直接粘贴 .h84.json 到这里...'
    const pasteCol = doc.createElement('div')
    pasteCol.style.cssText = 'display:flex;flex-direction:column;gap:3px;'
    const fromHostBtn = doc.createElement('button')
    fromHostBtn.type = 'button'
    fromHostBtn.className = 'h84-btn'
    fromHostBtn.dataset.storeInstallFromHost = ''
    fromHostBtn.style.background = 'var(--h84-invert-bg, var(--h84-fg))'
    fromHostBtn.style.color = 'var(--h84-invert-fg, var(--h84-bg))'
    fromHostBtn.textContent = en ? 'Install from Main Reply' : '从主回复提取安装'
    fromHostBtn.addEventListener('click', async () => {
      const latest = bridge?.getLatestAssistantMessage?.() || ''
      const extracted = extractH84PackageJson(latest)
      if (!extracted) {
        statusBar.textContent = en
          ? 'No valid h84-package/v1 JSON found in latest Main DSH reply.'
          : '主 DSH 最新回复里未检测到合法的 h84-package/v1 JSON 代码块。'
        return
      }
      try {
        const res = await kernel.apps.importPackage(extracted)
        if (!res.ok) throw new Error(res.error)
        statusBar.textContent = en ? `Installed & launched ${res.manifest.name}!` : `已提取安装并启动 ${res.manifest.name}！`
        notify?.(statusBar.textContent)
        desktopApi?.openApp?.(res.id)
        await render()
      } catch (e) {
        statusBar.textContent = `Extract ERR: ${e.message}`
      }
    })
    const pasteBtn = doc.createElement('button')
    pasteBtn.type = 'button'
    pasteBtn.className = 'h84-btn'
    pasteBtn.dataset.storePasteInstall = ''
    pasteBtn.textContent = en ? 'Install Pasted' : '安装粘贴 JSON'
    pasteBtn.addEventListener('click', async () => {
      const raw = extractH84PackageJson(pasteArea.value) || pasteArea.value.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
      if (!raw) return
      try {
        const res = await kernel.apps.importPackage(raw)
        if (!res.ok) throw new Error(res.error)
        pasteArea.value = ''
        statusBar.textContent = en ? `Installed ${res.manifest.name}!` : `已安装并打开 ${res.manifest.name}！`
        notify?.(statusBar.textContent)
        desktopApi?.openApp?.(res.id)
        await render()
      } catch (e) {
        statusBar.textContent = `JSON ERR: ${e.message}`
      }
    })
    pasteCol.append(fromHostBtn, pasteBtn)
    pasteRow.append(pasteArea, pasteCol)
    aiCard.append(aiTitle, aiRow, pasteRow)
    body.append(aiCard)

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
