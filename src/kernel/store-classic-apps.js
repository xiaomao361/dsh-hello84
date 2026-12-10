// Hello '84 OS — Classic Built-in Apps Migrated to Official .h84 SoftDisk Packages
// DevKit '84, Calculator '84, MacPaint '84, Minesweeper '84, and Floppy Export '84

const DEVKIT_HTML = `<!doctype html>
<html>
<head>
<style>
  .tabs { display:flex; gap:4px; border-bottom:1px solid var(--border); padding-bottom:5px; }
  .tabs button.active { background:var(--accent-bg); color:var(--accent-fg); }
  .pane { display:none; flex-direction:column; gap:6px; }
  .pane.active { display:flex; }
</style>
</head>
<body>
  <div class="h84-stack">
    <div class="tabs">
      <button data-tab="json" class="active">JSON</button>
      <button data-tab="codec">Base64/JWT</button>
      <button data-tab="regex">Regex</button>
      <button data-tab="time">Time/UUID</button>
    </div>

    <div class="pane active" data-pane="json">
      <textarea id="json-in" rows="6" placeholder='{"b":2,"a":1}'></textarea>
      <div class="h84-row">
        <button id="j-fmt" class="primary">Format</button>
        <button id="j-min">Minify</button>
        <button id="j-sort">Sort Keys</button>
      </div>
      <div id="j-msg" class="h84-muted"></div>
    </div>

    <div class="pane" data-pane="codec">
      <textarea id="c-in" rows="4" placeholder="Text, Base64, or JWT (a.b.c)..."></textarea>
      <div class="h84-row">
        <button id="c-b64e">B64 Encode</button>
        <button id="c-b64d">B64 Decode</button>
        <button id="c-jwt" class="primary">Decode JWT</button>
      </div>
      <pre id="c-out" style="min-height:60px;margin:0;"></pre>
    </div>

    <div class="pane" data-pane="regex">
      <div class="h84-row">
        <input id="r-pat" style="flex:1;" placeholder="Pattern e.g. \\d+" value="\\b\\w{4}\\b" />
        <input id="r-flg" style="width:48px;" value="g" />
      </div>
      <textarea id="r-txt" rows="4">Hello 1984 Mac OS DevKit</textarea>
      <pre id="r-out" style="min-height:54px;margin:0;"></pre>
    </div>

    <div class="pane" data-pane="time">
      <div class="h84-row">
        <input id="t-in" style="flex:1;" placeholder="Unix timestamp or ISO date" />
        <button id="t-now" class="primary">Now</button>
        <button id="t-uuid">New UUID</button>
      </div>
      <pre id="t-out" style="min-height:80px;margin:0;"></pre>
    </div>
  </div>
  <script>
    for (const b of document.querySelectorAll('[data-tab]')) {
      b.onclick = () => {
        for (const x of document.querySelectorAll('[data-tab]')) x.classList.toggle('active', x === b)
        for (const p of document.querySelectorAll('[data-pane]')) p.classList.toggle('active', p.dataset.pane === b.dataset.tab)
      }
    }
    const jIn = document.getElementById('json-in'), jMsg = document.getElementById('j-msg')
    function sortObj(v) {
      if (Array.isArray(v)) return v.map(sortObj)
      if (v && typeof v === 'object') {
        const out = {}
        for (const k of Object.keys(v).sort()) out[k] = sortObj(v[k])
        return out
      }
      return v
    }
    function runJson(fn) {
      try { jIn.value = fn(JSON.parse(jIn.value)); jMsg.textContent = 'OK' }
      catch (e) { jMsg.textContent = 'ERR: ' + e.message }
    }
    document.getElementById('j-fmt').onclick = () => runJson(v => JSON.stringify(v, null, 2))
    document.getElementById('j-min').onclick = () => runJson(v => JSON.stringify(v))
    document.getElementById('j-sort').onclick = () => runJson(v => JSON.stringify(sortObj(v), null, 2))

    const cIn = document.getElementById('c-in'), cOut = document.getElementById('c-out')
    function b64Enc(s) {
      const bytes = new TextEncoder().encode(s)
      let bin = ''
      for (const b of bytes) bin += String.fromCharCode(b)
      return btoa(bin)
    }
    function b64Dec(s) {
      const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      return new TextDecoder().decode(bytes)
    }
    document.getElementById('c-b64e').onclick = () => { try { cOut.textContent = b64Enc(cIn.value) } catch (e) { cOut.textContent = 'ERR: ' + e.message } }
    document.getElementById('c-b64d').onclick = () => { try { cOut.textContent = b64Dec(cIn.value.trim()) } catch (e) { cOut.textContent = 'ERR: ' + e.message } }
    document.getElementById('c-jwt').onclick = () => {
      try {
        const parts = cIn.value.trim().split('.')
        if (parts.length < 2) throw new Error('Not a JWT')
        const h = JSON.parse(b64Dec(parts[0])), p = JSON.parse(b64Dec(parts[1]))
        cOut.textContent = JSON.stringify({ header: h, payload: p }, null, 2)
      } catch (e) { cOut.textContent = 'ERR: ' + e.message }
    }

    const rPat = document.getElementById('r-pat'), rFlg = document.getElementById('r-flg'), rTxt = document.getElementById('r-txt'), rOut = document.getElementById('r-out')
    function runRx() {
      try {
        const rx = new RegExp(rPat.value, rFlg.value)
        const m = rTxt.value.match(rx) || []
        rOut.textContent = m.length ? ('Matches (' + m.length + '): ' + JSON.stringify(m)) : '(no match)'
      } catch (e) { rOut.textContent = 'ERR: ' + e.message }
    }
    rPat.oninput = rFlg.oninput = rTxt.oninput = runRx
    runRx()

    const tIn = document.getElementById('t-in'), tOut = document.getElementById('t-out')
    function showTime(raw) {
      const d = raw ? (/^\\d+$/.test(raw) ? new Date(Number(raw) * (raw.length <= 10 ? 1000 : 1)) : new Date(raw)) : new Date()
      if (isNaN(d.getTime())) { tOut.textContent = 'Invalid date'; return }
      tOut.textContent = 'Unix (s) : ' + Math.floor(d.getTime() / 1000) + '\\nUnix (ms): ' + d.getTime() + '\\nISO UTC  : ' + d.toISOString() + '\\nLocal    : ' + d.toLocaleString()
    }
    document.getElementById('t-now').onclick = () => { tIn.value = String(Math.floor(Date.now() / 1000)); showTime(tIn.value) }
    tIn.oninput = () => showTime(tIn.value.trim())
    document.getElementById('t-uuid').onclick = () => {
      const id = (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16)
      }))
      tOut.textContent = 'UUID: ' + id
    }
    showTime('')
  </script>
</body>
</html>`

const CALC_HTML = `<!doctype html>
<html>
<head>
<style>
  .disp { border:2px solid var(--border); padding:6px 8px; text-align:right; font-size:20px; font-weight:bold; background:var(--surface); overflow:hidden; text-overflow:ellipsis; }
  .grid { display:grid; grid-template-columns:repeat(4,1fr); gap:4px; }
  .grid button { padding:7px 4px; font-weight:bold; }
</style>
</head>
<body>
  <div class="h84-stack">
    <div id="disp" class="disp">0</div>
    <div class="h84-row h84-between">
      <div class="h84-row">
        <button data-base="10" class="primary">DEC</button>
        <button data-base="16">HEX</button>
        <button data-base="2">BIN</button>
      </div>
      <span id="sub" class="h84-muted"></span>
    </div>
    <div class="grid" id="keys"></div>
  </div>
  <script>
    const disp = document.getElementById('disp'), sub = document.getElementById('sub'), keys = document.getElementById('keys')
    let cur = '0', prev = null, op = null, fresh = true, base = 10

    function formatVal(n) {
      if (!Number.isFinite(n)) return 'ERR'
      if (base === 10) return String(Number(n.toFixed(10)))
      return Math.trunc(n).toString(base).toUpperCase()
    }
    function sync() {
      disp.textContent = cur
      const num = base === 10 ? Number(cur) : parseInt(cur, base)
      sub.textContent = Number.isFinite(num) ? ('0x' + Math.trunc(num).toString(16).toUpperCase()) : ''
    }
    function press(k) {
      if (k === 'C') { cur = '0'; prev = null; op = null; fresh = true; sync(); return }
      if (k === '⌫') { cur = cur.length > 1 ? cur.slice(0, -1) : '0'; sync(); return }
      if (['+','-','*','/'].includes(k)) {
        prev = base === 10 ? Number(cur) : parseInt(cur, base)
        op = k; fresh = true; return
      }
      if (k === '=') {
        if (op == null || prev == null) return
        const b = base === 10 ? Number(cur) : parseInt(cur, base)
        if (op === '/' && b === 0) { cur = 'ERR'; prev = null; op = null; fresh = true; sync(); return }
        const res = op === '+' ? prev + b : op === '-' ? prev - b : op === '*' ? prev * b : prev / b
        cur = formatVal(res); prev = null; op = null; fresh = true; sync(); return
      }
      if (k === '.' && (base !== 10 || cur.includes('.'))) return
      cur = (fresh || cur === '0' || cur === 'ERR') ? (k === '.' ? '0.' : k) : (cur + k)
      fresh = false; sync()
    }
    const layout = ['C','⌫','/','*','7','8','9','-','4','5','6','+','1','2','3','=','0','.']
    for (const k of layout) {
      const b = document.createElement('button')
      b.textContent = k
      if (k === '=') b.className = 'primary'
      b.onclick = () => press(k)
      keys.append(b)
    }
    for (const b of document.querySelectorAll('[data-base]')) {
      b.onclick = () => {
        const num = base === 10 ? Number(cur) : parseInt(cur, base)
        base = Number(b.dataset.base)
        for (const x of document.querySelectorAll('[data-base]')) x.classList.toggle('primary', x === b)
        cur = formatVal(Number.isFinite(num) ? num : 0)
        fresh = true; sync()
      }
    }
    sync()
  </script>
</body>
</html>`

const MACPAINT_HTML = `<!doctype html>
<html>
<body>
  <div class="h84-stack">
    <div class="h84-row h84-between">
      <div class="h84-row">
        <button id="pen" class="primary">Pen</button>
        <button id="era">Erase</button>
        <button id="clr">Clear</button>
      </div>
      <div class="h84-row">
        <button id="save">Save</button>
        <button id="load">Load</button>
      </div>
    </div>
    <canvas id="cv" width="320" height="190" style="border:1px solid var(--border);background:#fff;cursor:crosshair;width:100%;image-rendering:pixelated;"></canvas>
    <div id="st" class="h84-muted">Draw 1-bit pixel art — saves to /home/macpaint.png.txt</div>
  </div>
  <script>
    const cv = document.getElementById('cv'), ctx = cv.getContext('2d'), st = document.getElementById('st')
    let tool = 'pen', down = false, last = null
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height)

    function pt(e) {
      const r = cv.getBoundingClientRect()
      return { x: Math.round((e.clientX - r.left) * cv.width / r.width), y: Math.round((e.clientY - r.top) * cv.height / r.height) }
    }
    function dot(p) {
      ctx.fillStyle = tool === 'pen' ? '#111111' : '#ffffff'
      const sz = tool === 'pen' ? 2 : 8
      ctx.fillRect(p.x - (sz >> 1), p.y - (sz >> 1), sz, sz)
    }
    cv.onpointerdown = e => { down = true; last = pt(e); dot(last) }
    cv.onpointermove = e => {
      if (!down) return
      const p = pt(e)
      const steps = Math.max(1, Math.hypot(p.x - last.x, p.y - last.y))
      for (let i = 0; i <= steps; i++) {
        dot({ x: Math.round(last.x + (p.x - last.x) * i / steps), y: Math.round(last.y + (p.y - last.y) * i / steps) })
      }
      last = p
    }
    window.onpointerup = () => { down = false; last = null }

    const penBtn = document.getElementById('pen'), eraBtn = document.getElementById('era')
    penBtn.onclick = () => { tool = 'pen'; penBtn.className = 'primary'; eraBtn.className = '' }
    eraBtn.onclick = () => { tool = 'era'; eraBtn.className = 'primary'; penBtn.className = '' }
    document.getElementById('clr').onclick = () => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height) }
    document.getElementById('save').onclick = async () => {
      await H84.fs.write('/home/macpaint.dataurl', cv.toDataURL('image/png'))
      st.textContent = 'Saved to /home/macpaint.dataurl'
      H84.ui.notify('MacPaint saved!')
    }
    document.getElementById('load').onclick = async () => {
      try {
        const url = await H84.fs.read('/home/macpaint.dataurl')
        const img = new Image()
        img.onload = () => { ctx.drawImage(img, 0, 0); st.textContent = 'Loaded!' }
        img.src = url
      } catch { st.textContent = 'No saved drawing yet' }
    }
  </script>
</body>
</html>`

const MINES_HTML = `<!doctype html>
<html>
<head>
<style>
  .board { display:grid; grid-template-columns:repeat(9,24px); gap:1px; justify-content:center; }
  .cell { width:24px; height:24px; padding:0; font-size:11px; font-weight:bold; display:flex; align-items:center; justify-content:center; }
  .cell.open { background:var(--surface); box-shadow:none; }
</style>
</head>
<body>
  <div class="h84-stack">
    <div class="h84-row h84-between">
      <span id="info">Mines: 10</span>
      <button id="reset" class="primary">New Game</button>
      <span id="best" class="h84-muted">Wins: 0</span>
    </div>
    <div id="board" class="board"></div>
  </div>
  <script>
    const N = 9, M = 10, boardEl = document.getElementById('board'), infoEl = document.getElementById('info'), bestEl = document.getElementById('best')
    let grid, over, first, wins = 0

    async function loadWins() {
      try { wins = Number(JSON.parse(await H84.fs.read('/home/data/mines-84/stats.json')).wins) || 0 } catch {}
      bestEl.textContent = 'Wins: ' + wins
    }
    function init() {
      grid = Array.from({ length: N * N }, () => ({ mine: false, open: false, flag: false, adj: 0 }))
      over = false; first = true; infoEl.textContent = 'Mines: ' + M; render()
    }
    function neighbors(idx) {
      const r = Math.floor(idx / N), c = idx % N, out = []
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue
        const nr = r + dr, nc = c + dc
        if (nr >= 0 && nr < N && nc >= 0 && nc < N) out.push(nr * N + nc)
      }
      return out
    }
    function placeMines(safeIdx) {
      let left = M
      while (left > 0) {
        const i = Math.floor(Math.random() * N * N)
        if (i === safeIdx || grid[i].mine) continue
        grid[i].mine = true; left--
      }
      for (let i = 0; i < N * N; i++) grid[i].adj = neighbors(i).filter(j => grid[j].mine).length
    }
    function reveal(idx) {
      const cell = grid[idx]
      if (cell.open || cell.flag) return
      cell.open = true
      if (cell.mine) { over = true; infoEl.textContent = 'BOOM!'; H84.ui.beep(); for (const c of grid) if (c.mine) c.open = true; return }
      if (cell.adj === 0) for (const n of neighbors(idx)) reveal(n)
      if (grid.filter(c => !c.mine && !c.open).length === 0) {
        over = true; wins++; infoEl.textContent = 'YOU WIN!'; bestEl.textContent = 'Wins: ' + wins
        H84.fs.write('/home/data/mines-84/stats.json', JSON.stringify({ wins })).catch(() => {})
      }
    }
    function render() {
      boardEl.innerHTML = ''
      grid.forEach((c, i) => {
        const b = document.createElement('button')
        b.className = 'cell' + (c.open ? ' open' : '')
        b.textContent = c.open ? (c.mine ? '*' : (c.adj || '')) : (c.flag ? 'F' : '')
        b.onclick = () => { if (over) return; if (first) { first = false; placeMines(i) } reveal(i); render() }
        b.oncontextmenu = e => { e.preventDefault(); if (over || c.open) return; c.flag = !c.flag; render() }
        boardEl.append(b)
      })
    }
    document.getElementById('reset').onclick = init
    loadWins(); init()
  </script>
</body>
</html>`

const FLOPPY_EXPORT_HTML = `<!doctype html>
<html>
<body>
  <div class="h84-stack">
    <div class="h84-row h84-between">
      <strong>Floppy Chat Export</strong>
      <button id="grab" class="primary">Read DSH Chat</button>
    </div>
    <textarea id="md" rows="9" placeholder="Click Read DSH Chat to capture sanitized Markdown..."></textarea>
    <div class="h84-row h84-between">
      <span id="st" class="h84-muted">Sanitizes user paths & API keys</span>
      <button id="save">Save /home/chat-export.md</button>
    </div>
  </div>
  <script>
    const mdEl = document.getElementById('md'), st = document.getElementById('st')
    function sanitize(s) {
      return String(s || '')
        .replace(/\\/(Users|home)\\/[^/\\s]+/g, '/$1/<user>')
        .replace(/sk-[a-zA-Z0-9_-]{12,}/g, 'sk-***')
        .replace(/Bearer\\s+[a-zA-Z0-9._-]{12,}/gi, 'Bearer ***')
    }
    document.getElementById('grab').onclick = async () => {
      try {
        const msgs = await H84.host.getChat(20)
        if (!msgs.length) { st.textContent = 'No messages found'; return }
        mdEl.value = msgs.map(m => '### ' + m.role.toUpperCase() + '\\n\\n' + sanitize(m.text)).join('\\n\\n---\\n\\n')
        st.textContent = 'Captured ' + msgs.length + ' messages'
      } catch (e) { st.textContent = 'ERR: ' + e.message }
    }
    document.getElementById('save').onclick = async () => {
      if (!mdEl.value.trim()) return
      await H84.fs.write('/home/chat-export.md', mdEl.value)
      st.textContent = 'Saved to /home/chat-export.md'
      H84.ui.notify('Exported /home/chat-export.md')
    }
  </script>
</body>
</html>`

export const CLASSIC_MIGRATED_APPS = [
  {
    id: 'devkit-84',
    name: 'DevKit',
    icon: 'devkit',
    version: '1.0.0',
    description: 'JSON formatter/sorter, Base64/JWT decoder, Regex tester & Unix/UUID tools.',
    permissions: ['ui'],
    width: 380,
    height: 300,
    html: DEVKIT_HTML,
  },
  {
    id: 'calc-84',
    name: 'Calc',
    icon: 'calculator',
    version: '1.0.0',
    description: 'Classic 1984 calculator with DEC/HEX/BIN programmer radix modes.',
    permissions: ['ui'],
    width: 248,
    height: 300,
    html: CALC_HTML,
  },
  {
    id: 'macpaint-84',
    name: 'MacPaint',
    icon: 'macpaint',
    version: '1.0.0',
    description: '1-bit pixel canvas with OPFS save/load.',
    permissions: ['fs:home', 'ui'],
    width: 360,
    height: 292,
    html: MACPAINT_HTML,
  },
  {
    id: 'mines-84',
    name: 'Mines',
    icon: 'minesweeper',
    version: '1.0.0',
    description: 'Classic 9x9 Minesweeper with safe first click and OPFS win counter.',
    permissions: ['ui'],
    width: 268,
    height: 304,
    html: MINES_HTML,
  },
  {
    id: 'floppy-84',
    name: 'Floppy',
    icon: 'floppy',
    version: '1.0.0',
    description: 'Export sanitized DSH conversation Markdown directly to OPFS /home.',
    permissions: ['host:read', 'fs:home', 'ui'],
    width: 360,
    height: 286,
    html: FLOPPY_EXPORT_HTML,
  },
]
