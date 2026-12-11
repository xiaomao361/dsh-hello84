// Hello '84 OS — SoftDisk Store Official Catalog & Remote Registry Loader
import { CLASSIC_MIGRATED_APPS } from './store-classic-apps.js'
import { MACWEB_CATALOG_ENTRY } from './store-macweb.js'

const READER_HTML = `<!doctype html>
<html>
<head>
<style>
  html, body { height:100%; overflow:hidden; }
  body { display:flex; flex-direction:column; gap:6px; padding:6px; }
  .reader-bar { display:flex; gap:4px; align-items:center; flex-wrap:nowrap; }
  .reader-bar select { flex:1; min-width:90px; }
  .reader-doc {
    flex:1;
    min-height:0;
    border: 1px solid var(--border);
    background: var(--bg);
    padding: 8px 10px;
    overflow: auto;
    line-height: 1.55;
  }
  .reader-doc h1, .reader-doc h2, .reader-doc h3 { margin: 6px 0 4px; border-bottom: 1px solid var(--border); padding-bottom: 2px; }
  .reader-doc blockquote { margin: 6px 0; padding: 4px 8px; border-left: 3px solid var(--border); background: var(--surface); }
  .reader-doc ul { padding-left: 18px; margin: 4px 0; }
  .reader-doc pre { margin: 6px 0; font-size: 11px; }
  #src { flex:1; min-height:0; resize:none; }
</style>
</head>
<body>
  <div class="reader-bar">
    <select id="picker" title="Select OPFS document"></select>
    <button id="refresh-btn" title="Refresh files">↻</button>
    <button id="mode-btn">Edit</button>
    <button id="save-btn">Save</button>
    <button id="ai-btn" class="primary">AI</button>
  </div>
  <textarea id="src" hidden placeholder="Paste Markdown or notes..."></textarea>
  <article id="view" class="reader-doc"></article>
  <div class="h84-row h84-between">
    <span id="status" class="h84-muted">1-bit Reader ready</span>
    <div class="h84-row">
      <button id="sm-btn">A-</button>
      <button id="lg-btn">A+</button>
    </div>
  </div>
  <script>
    const pickerEl = document.getElementById('picker')
    const srcEl = document.getElementById('src')
    const viewEl = document.getElementById('view')
    const statusEl = document.getElementById('status')
    const modeBtn = document.getElementById('mode-btn')
    let editing = false
    let fontSize = 12
    let currentPath = '/home/article.md'

    const DEFAULT_MD = [
      '# Hello \\'84 1-bit Reader',
      '',
      'Pick any **.md / .txt** file from the dropdown above, or double-click any Markdown file on the Desktop / Finder.',
      '',
      '- **Edit / Save**: edit and persist directly to OPFS',
      '- **AI**: summarize the open document with your Control Panel model',
    ].join('\\n')

    function esc(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    }
    function renderMd(md) {
      const lines = String(md || '').split(/\\r?\\n/)
      let html = ''
      let inList = false
      let inCode = false
      for (const line of lines) {
        if (line.trim().startsWith('\`\`\`')) {
          if (inList) { html += '</ul>'; inList = false }
          html += inCode ? '</code></pre>' : '<pre><code>'
          inCode = !inCode
          continue
        }
        if (inCode) {
          html += esc(line) + '\\n'
          continue
        }
        const t = line.trim()
        if (!t) {
          if (inList) { html += '</ul>'; inList = false }
          continue
        }
        const fmt = s => esc(s).replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>').replace(/\`([^\`]+)\`/g, '<code>$1</code>')
        if (/^###\\s+/.test(t)) {
          if (inList) { html += '</ul>'; inList = false }
          html += '<h3>' + fmt(t.replace(/^###\\s+/, '')) + '</h3>'
        } else if (/^##\\s+/.test(t)) {
          if (inList) { html += '</ul>'; inList = false }
          html += '<h2>' + fmt(t.replace(/^##\\s+/, '')) + '</h2>'
        } else if (/^#\\s+/.test(t)) {
          if (inList) { html += '</ul>'; inList = false }
          html += '<h1>' + fmt(t.replace(/^#\\s+/, '')) + '</h1>'
        } else if (/^>\\s?/.test(t)) {
          if (inList) { html += '</ul>'; inList = false }
          html += '<blockquote>' + fmt(t.replace(/^>\\s?/, '')) + '</blockquote>'
        } else if (/^[-*]\\s+/.test(t)) {
          if (!inList) { html += '<ul>'; inList = true }
          html += '<li>' + fmt(t.replace(/^[-*]\\s+/, '')) + '</li>'
        } else {
          if (inList) { html += '</ul>'; inList = false }
          html += '<p style="margin:4px 0;">' + fmt(t) + '</p>'
        }
      }
      if (inCode) html += '</code></pre>'
      if (inList) html += '</ul>'
      return html || '<p class="h84-muted">(empty document)</p>'
    }

    function syncView() {
      viewEl.innerHTML = renderMd(srcEl.value)
      viewEl.style.fontSize = fontSize + 'px'
    }

    async function refreshPicker(selectPath) {
      const dirs = ['/home/Desktop', '/home']
      const found = []
      for (const dir of dirs) {
        try {
          const entries = await H84.fs.list(dir)
          for (const e of entries) {
            if (e.kind === 'file' && /\\.(md|markdown|txt)$/i.test(e.name)) {
              found.push(dir + '/' + e.name)
            }
          }
        } catch {}
      }
      if (selectPath && !found.includes(selectPath)) found.unshift(selectPath)
      if (!found.length) found.push('/home/article.md')
      pickerEl.innerHTML = ''
      for (const p of found) {
        const opt = document.createElement('option')
        opt.value = p
        opt.textContent = p.replace(/^\\/home\\//, '')
        pickerEl.append(opt)
      }
      if (selectPath) pickerEl.value = selectPath
      return found
    }

    async function loadFile(path) {
      if (!path) return
      currentPath = path
      await refreshPicker(path)
      try {
        srcEl.value = await H84.fs.read(path)
        editing = false
        srcEl.hidden = true
        viewEl.hidden = false
        modeBtn.textContent = 'Edit'
        syncView()
        H84.ui.setTitle('Reader — ' + path.split('/').pop())
        statusEl.textContent = path
      } catch {
        srcEl.value = DEFAULT_MD
        syncView()
        statusEl.textContent = 'New: ' + path
      }
    }

    pickerEl.onchange = () => loadFile(pickerEl.value)
    document.getElementById('refresh-btn').onclick = () => refreshPicker(currentPath)

    modeBtn.onclick = () => {
      editing = !editing
      srcEl.hidden = !editing
      viewEl.hidden = editing
      modeBtn.textContent = editing ? 'Read' : 'Edit'
      if (!editing) syncView()
    }

    document.getElementById('save-btn').onclick = async () => {
      try {
        await H84.fs.write(currentPath, srcEl.value)
        statusEl.textContent = 'Saved ' + currentPath
        H84.ui.notify('Saved ' + currentPath)
      } catch (e) {
        statusEl.textContent = 'ERR: ' + e.message
      }
    }

    document.getElementById('ai-btn').onclick = async () => {
      const text = srcEl.value.trim()
      if (!text) return
      statusEl.textContent = 'Summarizing with AI...'
      try {
        const digest = await H84.ai.complete('Summarize the following text into 3-5 crisp bullet points in the same language:\\n\\n' + text.slice(0, 5000))
        srcEl.value = '## AI Digest\\n\\n' + digest.trim() + '\\n\\n---\\n\\n' + text
        editing = false
        srcEl.hidden = true
        viewEl.hidden = false
        modeBtn.textContent = 'Edit'
        syncView()
        statusEl.textContent = 'AI digest inserted'
      } catch (e) {
        statusEl.textContent = 'AI ERR: ' + e.message
      }
    }

    document.getElementById('sm-btn').onclick = () => { fontSize = Math.max(10, fontSize - 1); syncView() }
    document.getElementById('lg-btn').onclick = () => { fontSize = Math.min(18, fontSize + 1); syncView() }

    H84.app.onOpenFile(path => loadFile(path))
    H84.app.info().then(async info => {
      if (info && info.launchFile) {
        await loadFile(info.launchFile)
      } else {
        const files = await refreshPicker()
        if (files.length && files[0] !== '/home/article.md') await loadFile(files[0])
        else { srcEl.value = DEFAULT_MD; syncView() }
      }
    })
  </script>
</body>
</html>`

const POMODORO_HTML = `<!doctype html>
<html>
<body>
  <div class="h84-stack" style="align-items:center;text-align:center;">
    <div id="clock" style="font-size:36px;font-weight:bold;letter-spacing:2px;border:2px solid var(--border);padding:10px 20px;width:100%;">25:00</div>
    <div class="h84-row">
      <button id="start-btn" class="primary">Start</button>
      <button id="reset-btn">Reset</button>
      <button data-min="25">25m</button>
      <button data-min="15">15m</button>
      <button data-min="5">5m</button>
    </div>
    <div id="stats" class="h84-card" style="width:100%;">Completed sessions: 0</div>
  </div>
  <script>
    const clockEl = document.getElementById('clock')
    const startBtn = document.getElementById('start-btn')
    const statsEl = document.getElementById('stats')
    const LOG = '/home/data/pomodoro/stats.json'
    let totalSec = 25 * 60
    let leftSec = totalSec
    let timer = null
    let doneCount = 0

    function render() {
      const m = String(Math.floor(leftSec / 60)).padStart(2, '0')
      const s = String(leftSec % 60).padStart(2, '0')
      clockEl.textContent = m + ':' + s
      statsEl.textContent = 'Completed sessions: ' + doneCount
    }

    async function loadStats() {
      try {
        const d = JSON.parse(await H84.fs.read(LOG))
        doneCount = Number(d.doneCount) || 0
      } catch {}
      render()
    }

    async function saveStats() {
      await H84.fs.write(LOG, JSON.stringify({ doneCount, updatedAt: Date.now() })).catch(() => {})
    }

    function stop() {
      if (timer) { clearInterval(timer); timer = null }
      startBtn.textContent = 'Start'
    }

    startBtn.onclick = () => {
      if (timer) { stop(); return }
      startBtn.textContent = 'Pause'
      timer = setInterval(async () => {
        leftSec--
        render()
        if (leftSec <= 0) {
          stop()
          doneCount++
          await saveStats()
          H84.ui.beep()
          H84.ui.notify('Pomodoro complete! Total: ' + doneCount)
          leftSec = totalSec
          render()
        }
      }, 1000)
    }

    document.getElementById('reset-btn').onclick = () => { stop(); leftSec = totalSec; render() }
    for (const b of document.querySelectorAll('[data-min]')) {
      b.onclick = () => { stop(); totalSec = Number(b.dataset.min) * 60; leftSec = totalSec; render() }
    }
    loadStats()
  </script>
</body>
</html>`

const DISTILLER_HTML = `<!doctype html>
<html>
<body>
  <div class="h84-stack">
    <div class="h84-row h84-between">
      <strong>DSH Chat Distiller</strong>
      <button id="run-btn" class="primary">Distill Chat</button>
    </div>
    <textarea id="out" rows="9" placeholder="Click Distill Chat to extract key decisions & action items from the active DSH conversation..."></textarea>
    <div class="h84-row h84-between">
      <span id="status" class="h84-muted">Ready</span>
      <div class="h84-row">
        <button id="save-btn">Save /home/digest.md</button>
        <button id="draft-btn">Send to DSH Input</button>
      </div>
    </div>
  </div>
  <script>
    const outEl = document.getElementById('out')
    const statusEl = document.getElementById('status')

    document.getElementById('run-btn').onclick = async () => {
      statusEl.textContent = 'Reading host chat...'
      try {
        const msgs = await H84.host.getChat(10)
        if (!msgs || !msgs.length) {
          statusEl.textContent = 'No messages in active DSH chat'
          return
        }
        const transcript = msgs.map(m => '[' + m.role + '] ' + m.text).join('\\n\\n')
        statusEl.textContent = 'Distilling via AI...'
        const res = await H84.ai.complete(
          'Extract concise Decisions, Open Risks, and Next Actions in Markdown from this conversation:\\n\\n' + transcript.slice(0, 6000)
        )
        outEl.value = res.trim()
        statusEl.textContent = 'Distilled ' + msgs.length + ' messages'
      } catch (e) {
        statusEl.textContent = 'ERR: ' + e.message
      }
    }

    document.getElementById('save-btn').onclick = async () => {
      if (!outEl.value.trim()) return
      await H84.fs.write('/home/digest.md', outEl.value)
      H84.ui.notify('Saved to /home/digest.md')
      statusEl.textContent = 'Saved /home/digest.md'
    }

    document.getElementById('draft-btn').onclick = async () => {
      if (!outEl.value.trim()) return
      await H84.host.fillDraft(outEl.value, false)
      H84.ui.notify('Inserted into DSH composer')
    }
  </script>
</body>
</html>`

const WASM_LAB_HTML = `<!doctype html>
<html>
<body>
  <div class="h84-stack">
    <div class="h84-row">
      <select id="bin" style="flex:1;"></select>
      <button id="refresh-btn">Reload</button>
      <button id="run-btn" class="primary">Run</button>
    </div>
    <fieldset>
      <legend>stdin</legend>
      <textarea id="stdin" rows="3" placeholder="Pipe input to WASI fd 0...">hello 1984 wasi</textarea>
    </fieldset>
    <fieldset>
      <legend>stdout / stderr</legend>
      <pre id="out" style="min-height:86px;margin:0;">(click Run)</pre>
    </fieldset>
  </div>
  <script>
    const binEl = document.getElementById('bin')
    const stdinEl = document.getElementById('stdin')
    const outEl = document.getElementById('out')

    async function refresh() {
      const bins = await H84.proc.listBins()
      binEl.innerHTML = ''
      if (!bins.length) {
        const opt = document.createElement('option')
        opt.value = ''
        opt.textContent = '(no /bin/*.wasm — run: wasm install-demo)'
        binEl.append(opt)
        return
      }
      for (const b of bins) {
        const opt = document.createElement('option')
        opt.value = b.name
        opt.textContent = b.name + '.wasm (' + b.size + ' B)'
        binEl.append(opt)
      }
    }

    document.getElementById('refresh-btn').onclick = refresh
    document.getElementById('run-btn').onclick = async () => {
      if (!binEl.value) return
      outEl.textContent = 'Running in Web Worker...'
      try {
        const res = await H84.proc.exec(binEl.value, [], { stdin: stdinEl.value })
        outEl.textContent = '[exit=' + res.exitCode + ' engine=' + res.engine + ']\\n' + (res.stdout || '') + (res.stderr ? '\\n[stderr] ' + res.stderr : '')
      } catch (e) {
        outEl.textContent = 'ERR: ' + e.message
      }
    }
    refresh()
  </script>
</body>
</html>`

export const OFFICIAL_SOFTDISK_CATALOG = [
  MACWEB_CATALOG_ENTRY,
  {
    id: 'reader-1bit',
    name: '1-bit Reader',
    icon: 'doc',
    version: '1.1.0',
    description: 'Distraction-free 1-bit Markdown reader with OPFS file picker, .md association & AI Digest.',
    permissions: ['fs:home', 'ai', 'ui'],
    fileTypes: ['.md', '.markdown', '.txt'],
    width: 380,
    height: 330,
    html: READER_HTML,
  },
  {
    id: 'pomodoro',
    name: 'Pomodoro',
    version: '1.0.0',
    description: 'Classic 25/15/5 focus timer with beep alert and OPFS session log.',
    permissions: ['ui'],
    width: 290,
    height: 220,
    html: POMODORO_HTML,
  },
  {
    id: 'chat-distiller',
    name: 'Chat Distiller',
    version: '1.0.0',
    description: 'Extract decisions & action items from the active DSH conversation.',
    permissions: ['host:read', 'host:write', 'ai', 'fs:home', 'ui'],
    width: 370,
    height: 300,
    html: DISTILLER_HTML,
  },
  {
    id: 'wasm-lab',
    name: 'WASM Lab',
    icon: 'gear',
    version: '1.0.0',
    description: 'Interactive workbench to execute /bin/*.wasm binaries in Web Worker.',
    permissions: ['proc', 'ui'],
    width: 360,
    height: 300,
    html: WASM_LAB_HTML,
  },
  ...CLASSIC_MIGRATED_APPS,
]

export const DEFAULT_OFFICIAL_REGISTRIES = [
  'https://h84.zhou-wei.com/registry.json',
  'https://cdn.jsdelivr.net/gh/xiaomao361/dsh-hello84@main/registry/registry.json',
  'https://raw.githubusercontent.com/xiaomao361/dsh-hello84/main/registry/registry.json',
]

export function compareVersions(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0)
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length, 3)
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0
    const db = pb[i] || 0
    if (da > db) return 1
    if (da < db) return -1
  }
  return 0
}

export function mergeOfficialCatalog(builtIn = OFFICIAL_SOFTDISK_CATALOG, remoteApps = []) {
  const byId = new Map()
  const order = []
  for (const item of builtIn || []) {
    if (!item?.id) continue
    byId.set(item.id, item)
    order.push(item.id)
  }
  for (const item of remoteApps || []) {
    if (!item?.id) continue
    const existing = byId.get(item.id)
    if (!existing) {
      byId.set(item.id, item)
      order.push(item.id)
    } else if (compareVersions(item.version, existing.version) > 0) {
      byId.set(item.id, item)
    }
  }
  return order.map(id => byId.get(id))
}

export async function fetchRemoteRegistry(url, fetchImpl = globalThis.fetch, { timeoutMs = 4500 } = {}) {
  const cleanUrl = String(url || '').trim()
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Registry URL must start with http:// or https://')
  }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
  let resp
  try {
    resp = await fetchImpl(cleanUrl, ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' })
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
  const data = await resp.json()
  const list = Array.isArray(data) ? data : Array.isArray(data?.apps) ? data.apps : null
  if (!list) throw new Error('Invalid registry JSON (expected { apps: [...] })')
  return list
    .filter(item => item && typeof item.id === 'string' && typeof item.name === 'string')
    .map(item => ({
      ...item,
      url: item.url ? new URL(item.url, cleanUrl).toString() : item.url,
    }))
}

export async function fetchOfficialRegistry({
  urls = DEFAULT_OFFICIAL_REGISTRIES,
  fetchImpl = globalThis.fetch,
  timeoutMs = 4500,
} = {}) {
  const errors = []
  for (const url of urls) {
    try {
      const apps = await fetchRemoteRegistry(url, fetchImpl, { timeoutMs })
      return { ok: true, sourceUrl: url, apps }
    } catch (err) {
      errors.push(`${url}: ${err?.message || err}`)
    }
  }
  return { ok: false, error: errors.join(' | '), apps: [] }
}
