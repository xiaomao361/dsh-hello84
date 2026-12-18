import packageInfo from '../package.json' with { type: 'json' }
import { getPrefs } from './prefs.js'
import { sound, ambient } from './sound.js'
import { getLang, normalizeLang, setLang, t } from './i18n.js'
import { pixelIcon, renderAppIcon, helloBootSvg } from './icons.js'
import { createNotePadStore, renderNotePad } from './apps/notepad.js'
import { createAlarmStore, renderAlarmClock } from './apps/alarm.js'
import { renderMiniDsh } from './apps/mini-dsh.js'
import { createInnerLifeEngine } from './innerlife.js'
import { createSidecarObserver } from './sidecar-observer.js'
import { renderInnerLifeApp } from './apps/innerlife-app.js'
import { renderTerminal } from './apps/terminal.js'
import { renderSettingsApp } from './apps/settings-app.js'
import { createScrapbookStore, renderScrapbookApp } from './apps/scrapbook.js'
import { createHello84Kernel } from './kernel/index.js'
import { renderH84SandboxApp } from './kernel/runtime.js'
import { normalizeVfsPath } from './kernel/vfs.js'
import { renderSoftDiskStore } from './apps/softdisk-store.js'
import { renderFinderApp } from './apps/finder.js'
import { H84_DEV_GUIDE_PATH, H84_DEV_GUIDE_MD } from './kernel/dev-guide.js'

const SCREEN_MODES = [
  { id: 'classic', label: 'Classic 1-bit' },
  { id: 'green', label: 'CRT Green' },
  { id: 'amber', label: 'CRT Amber' },
]

const STATUS_META = {
  idle: { icon: 'happyMac', label: 'IDLE', face: 'ready' },
  thinking: { icon: 'wristwatch', label: 'THINK', face: 'think' },
  working: { icon: 'miniDsh', label: 'WRITE', face: 'work' },
  tool: { icon: 'floppy', label: 'DISK', face: 'tool' },
  busy: { icon: 'wristwatch', label: 'BUSY', face: 'think' },
  waiting: { icon: 'happyMac', label: 'APPROVE!', face: 'wait' },
  error: { icon: 'sadMac', label: '0F0064', face: 'error' },
}

const IDLE_SCENES = ['happy', 'coffee', 'toaster', 'stars', 'clock', 'nap']

const APPS = [
  { id: 'mini-dsh', title: 'Mini DSH', icon: 'miniDsh', width: 396, height: 308 },
  { id: 'innerlife', title: 'InnerLife', icon: 'innerlife', width: 368, height: 282 },
  { id: 'terminal', title: 'Terminal', icon: 'terminal', width: 376, height: 266 },
  { id: 'finder', title: 'Finder', icon: 'finder', width: 396, height: 300 },
  { id: 'store', title: 'SoftDisk', icon: 'store', width: 392, height: 324 },
  { id: 'settings', title: 'Control Panel', icon: 'gear', width: 356, height: 292 },
  { id: 'notepad', title: 'Note Pad', icon: 'notepad', width: 312, height: 242 },
  { id: 'scrapbook', title: 'Scrapbook', icon: 'scrapbook', width: 356, height: 282 },
  { id: 'alarm', title: 'Alarm', icon: 'alarm', width: 302, height: 244 },
]

export function mountHello84(win, bridge, cssText, options = {}) {
  const doc = win.document
  const prefs = getPrefs(win)
  const fetchImpl = options.fetchImpl || bridge?.getFetchImpl?.() || null

  const host = doc.createElement('div')
  host.id = 'dsh-hello84-host'
  // Keep the shadow host zero-sized instead of inset:0 so it never occludes
  // Electron's -webkit-app-region: drag titlebar on the host DSH window.
  host.style.cssText = 'position:fixed;bottom:0;right:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:2147483000;'
  const shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host
  const styleEl = doc.createElement('style')
  styleEl.textContent = cssText || ''
  shadow.append(styleEl)

  const stage = doc.createElement('div')
  stage.className = 'h84-stage'
  shadow.append(stage)
  doc.body.append(host)

  let screenMode = prefs.get('screenMode', 'classic')
  if (!SCREEN_MODES.some(m => m.id === screenMode)) screenMode = 'classic'
  let lang = getLang(win)
  const tr = (key, ...args) => t(lang, 'desktop', key, ...args)
  let soundOn = prefs.get('sound', false) === true
  let chassisSize = prefs.get('chassisSize', 'standard') === 'wide' ? 'wide' : 'standard'
  let expanded = false
  let docked = prefs.get('docked', null)
  let hasBooted = prefs.get('skipBoot', false) === true
  let zCounter = 10
  let idleSceneIndex = 0
  let activeBubbleShare = null
  let activeRiskBubble = false
  let petBubbleTimer = null
  const WIN_BOUNDS_KEY = 'desktop.windowBounds.v1'
  let savedWinBounds = { ...(prefs.get(WIN_BOUNDS_KEY, {}) || {}) }
  const openWindows = new Map()

  const noteStore = createNotePadStore(win)
  const scrapbookStore = createScrapbookStore(win)
  const kernel = createHello84Kernel(win)
  const alarmStore = createAlarmStore(win, bridge, (msg, kind) => {
    showAlertBanner(msg, kind)
  })
  const innerLife = createInnerLifeEngine(win, bridge, {
    noteStore,
    fetchImpl,
    onProactiveShare(candidate) {
      showThoughtBubble(candidate)
    },
  })
  const sidecarObserver = createSidecarObserver(win, bridge)

  // --- Mini Standby Mac + Proactive Thought Bubble ---
  const miniWrap = doc.createElement('div')
  miniWrap.className = 'h84-mini-wrap'
  const savedPos = prefs.get('miniPos')
  if (savedPos && Number.isFinite(savedPos.x) && Number.isFinite(savedPos.y)) {
    miniWrap.style.left = `${savedPos.x}px`
    miniWrap.style.top = `${savedPos.y}px`
  } else {
    miniWrap.style.right = '22px'
    miniWrap.style.bottom = '26px'
  }

  miniWrap.innerHTML = `
    <div class="h84-bubble" data-bubble hidden>
      <div class="h84-bubble-head">
        <span class="h84-bubble-tag" data-bubble-tag> InnerLife</span>
        <button type="button" class="h84-bubble-x" data-bact="dismiss" aria-label="关闭气泡">×</button>
      </div>
      <div class="h84-bubble-text" data-bubble-text></div>
      <div class="h84-bubble-acts">
        <button type="button" class="h84-btn-sm" data-bact="fill">填入主框</button>
        <button type="button" class="h84-btn-sm" data-bact="chat">聊聊</button>
        <button type="button" class="h84-btn-sm" data-bact="note">存便签</button>
        <button type="button" class="h84-btn-sm" data-bact="review" hidden></button>
      </div>
    </div>
    <div class="h84-mini-mac" role="button" tabindex="0" aria-label="展开 Hello '84 复古 Macintosh（Alt+8）">
      <div class="h84-mini-bezel">
        <div class="h84-mini-crt" data-mini-crt>
          <span class="h84-mini-badge" data-mini-badge hidden>0</span>
          <span class="h84-mini-glyph" data-mini-glyph></span>
          <span class="h84-mini-text" data-mini-text>IDLE</span>
        </div>
        <div class="h84-mini-chin">
          <span class="h84-rainbow-badge" aria-hidden="true"></span>
          <span class="h84-floppy-slot"><span class="h84-floppy-led" data-mini-led></span></span>
        </div>
      </div>
      <span class="h84-dock-tab" data-dock-tab>84</span>
    </div>
    <button type="button" class="h84-btn-sm h84-mini-observer" data-observer-open hidden>!</button>
  `
  stage.append(miniWrap)

  const ctxMenuEl = doc.createElement('div')
  ctxMenuEl.className = 'h84-ctx-menu'
  ctxMenuEl.hidden = true
  stage.append(ctxMenuEl)

  // --- Full 1984 Macintosh Chassis ---
  const macWrap = doc.createElement('section')
  macWrap.className = 'h84-mac-wrap'
  macWrap.hidden = true
  macWrap.setAttribute('role', 'dialog')
  macWrap.setAttribute('aria-label', "Hello '84 Macintosh")
  const savedMacPos = prefs.get('macPos')
  if (savedMacPos && Number.isFinite(savedMacPos.x) && Number.isFinite(savedMacPos.y)) {
    macWrap.style.right = 'auto'
    macWrap.style.bottom = 'auto'
    macWrap.style.left = `${savedMacPos.x}px`
    macWrap.style.top = `${savedMacPos.y}px`
  }

  macWrap.innerHTML = `
    <div class="h84-chassis">
      <div class="h84-chassis-top" data-mac-drag>
        <div class="h84-vents" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
        <span class="h84-model-tag">Macintosh 128K · Hello '84</span>
        <div class="h84-chassis-ctrls">
          <button type="button" class="h84-hw-btn" data-hw="size" title="切换机壳尺寸">1×</button>
          <button type="button" class="h84-hw-btn" data-hw="mode" title="切换屏幕模式">CRT</button>
          <button type="button" class="h84-hw-btn" data-hw="sound" title="开关复古提示音"></button>
          <button type="button" class="h84-hw-btn" data-hw="collapse" title="收起为迷你待机态">—</button>
        </div>
      </div>
      <div class="h84-crt-frame">
        <div class="h84-crt-screen" data-screen>
          <header class="h84-menubar">
            <div class="h84-menu-left">
              <button type="button" class="h84-menu-item h84-apple-btn" data-menu="apple" aria-label="Apple 菜单"></button>
              <button type="button" class="h84-menu-item" data-menu="file">File</button>
              <button type="button" class="h84-menu-item" data-menu="view">View</button>
              <button type="button" class="h84-menu-item" data-menu="special">Special</button>
            </div>
            <div class="h84-menu-right">
              <button type="button" class="h84-btn-sm" data-observer-open hidden>!</button>
              <span class="h84-host-pill" data-host-pill>IDLE</span>
              <span class="h84-menu-clock" data-menu-clock>12:00</span>
              <button type="button" class="h84-menu-item h84-menu-win-btn" data-menu="windows" data-align="right" title="已打开窗口" aria-label="已打开窗口">◫ 0</button>
            </div>
          </header>
          <div class="h84-dropdown" data-dropdown hidden></div>
          <div class="h84-desktop" data-desktop>
            <div class="h84-icons-col" data-icons></div>
            <div class="h84-windows-layer" data-windows></div>
            <div class="h84-toast" data-toast hidden></div>
            <div class="h84-alert-modal" data-alert hidden>
              <div class="h84-alert-box">
                <div class="h84-alert-icon" data-alert-icon></div>
                <div class="h84-alert-body">
                  <strong data-alert-title>Happy Mac</strong>
                  <p data-alert-msg></p>
                </div>
                <button type="button" class="h84-btn" data-alert-ok>OK</button>
              </div>
            </div>
            <div class="h84-alert-modal" data-file-modal hidden>
              <div class="h84-alert-box h84-file-box">
                <div class="h84-file-head">
                  <strong data-file-title>选择文件</strong>
                  <span class="h84-file-path" data-file-path>/home</span>
                </div>
                <div class="h84-file-list" data-file-list></div>
                <input type="text" class="h84-input" data-file-name placeholder="filename.txt" hidden />
                <div class="h84-file-acts">
                  <button type="button" class="h84-btn" data-file-cancel>取消</button>
                  <button type="button" class="h84-btn" data-file-ok>确定</button>
                </div>
              </div>
            </div>
            <div class="h84-boot-overlay" data-boot hidden>
              <div class="h84-boot-inner">
                <div data-boot-svg></div>
                <div class="h84-boot-sub">Welcome to Macintosh · DeepSeek Harness</div>
                <button type="button" class="h84-btn" data-boot-skip>Skip</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="h84-chassis-chin">
        <div class="h84-chin-left">
          <span class="h84-rainbow-badge is-lg" aria-hidden="true"></span>
          <span class="h84-chin-name">Hello '84</span>
        </div>
        <div class="h84-chin-right">
          <span class="h84-mode-label" data-mode-label>Classic 1-bit</span>
          <div class="h84-floppy-drive">
            <span class="h84-floppy-led" data-main-led></span>
            <span class="h84-floppy-bevel"></span>
          </div>
        </div>
      </div>
    </div>
  `
  stage.append(macWrap)

  const miniMacEl = miniWrap.querySelector('.h84-mini-mac')
  const miniCrtEl = miniWrap.querySelector('[data-mini-crt]')
  const miniGlyphEl = miniWrap.querySelector('[data-mini-glyph]')
  const miniTextEl = miniWrap.querySelector('[data-mini-text]')
  const miniBadgeEl = miniWrap.querySelector('[data-mini-badge]')
  const miniLedEl = miniWrap.querySelector('[data-mini-led]')
  const bubbleEl = miniWrap.querySelector('[data-bubble]')
  const bubbleTagEl = miniWrap.querySelector('[data-bubble-tag]')
  const bubbleTextEl = miniWrap.querySelector('[data-bubble-text]')
  const bubbleActsEl = miniWrap.querySelector('.h84-bubble-acts')
  const bubbleReviewEl = bubbleActsEl.querySelector('[data-bact="review"]')
  const bubbleShareActions = bubbleActsEl.querySelectorAll('[data-bact]:not([data-bact="review"])')
  const observerButtons = stage.querySelectorAll('[data-observer-open]')
  const mainLedEl = macWrap.querySelector('[data-main-led]')
  const hostPillEl = macWrap.querySelector('[data-host-pill]')
  const menuClockEl = macWrap.querySelector('[data-menu-clock]')
  const winMenuBtn = macWrap.querySelector('[data-menu="windows"]')
  const sizeHwBtn = macWrap.querySelector('[data-hw="size"]')
  const soundHwBtn = macWrap.querySelector('[data-hw="sound"]')
  const modeLabelEl = macWrap.querySelector('[data-mode-label]')
  const appleMenuBtn = macWrap.querySelector('[data-menu="apple"]')
  const dropdownEl = macWrap.querySelector('[data-dropdown]')
  const iconsColEl = macWrap.querySelector('[data-icons]')
  const windowsLayerEl = macWrap.querySelector('[data-windows]')
  const toastEl = macWrap.querySelector('[data-toast]')
  const alertEl = macWrap.querySelector('[data-alert]')
  const fileModalEl = macWrap.querySelector('[data-file-modal]')
  const fileTitleEl = macWrap.querySelector('[data-file-title]')
  const filePathEl = macWrap.querySelector('[data-file-path]')
  const fileListEl = macWrap.querySelector('[data-file-list]')
  const fileNameInput = macWrap.querySelector('[data-file-name]')
  const fileCancelBtn = macWrap.querySelector('[data-file-cancel]')
  const fileOkBtn = macWrap.querySelector('[data-file-ok]')
  let fileDialogResolver = null

  function closeFileDialog(result = null) {
    if (fileModalEl) fileModalEl.hidden = true
    const resolve = fileDialogResolver
    fileDialogResolver = null
    resolve?.(result)
  }

  async function openFileDialog({ mode = 'open', appId, perms = [], dir, accept, defaultName, title } = {}) {
    if (fileDialogResolver) closeFileDialog(null)
    const canHome = Array.isArray(perms) && perms.includes('fs:home')
    const rootJail = canHome ? '/home' : `/home/data/${appId}`
    await kernel.vfs.ensureDir(rootJail).catch(() => {})

    let curDir = rootJail
    if (typeof dir === 'string' && dir.trim()) {
      const norm = normalizeVfsPath(dir)
      if (norm === rootJail || norm.startsWith(rootJail + '/')) {
        if (await kernel.vfs.exists(norm)) curDir = norm
      }
    }

    const exts = (Array.isArray(accept) ? accept : (typeof accept === 'string' ? accept.split(',') : []))
      .map(s => String(s || '').trim().toLowerCase())
      .filter(s => s.startsWith('.') && s.length > 1)

    const isSave = mode === 'save'
    fileTitleEl.textContent = title || (isSave ? (lang === 'en' ? 'Save File' : '保存文件') : (lang === 'en' ? 'Open File' : '打开文件'))
    fileOkBtn.textContent = isSave ? (lang === 'en' ? 'Save' : '保存') : (lang === 'en' ? 'Open' : '打开')
    fileCancelBtn.textContent = lang === 'en' ? 'Cancel' : '取消'
    fileNameInput.hidden = !isSave
    fileNameInput.value = isSave ? String(defaultName || 'untitled.txt').replace(/[\\/]/g, '') : ''

    let selectedFile = null

    const confirm = () => {
      if (isSave) {
        const base = String(fileNameInput.value || '').trim().replace(/[\\/]/g, '')
        if (!base || base === '.' || base === '..') return
        closeFileDialog(normalizeVfsPath(`${curDir}/${base}`))
      } else if (selectedFile) {
        closeFileDialog(selectedFile)
      }
    }

    const renderDir = async () => {
      filePathEl.textContent = curDir
      filePathEl.title = curDir
      fileListEl.replaceChildren()
      selectedFile = null
      if (!isSave) fileOkBtn.disabled = true

      const addRow = (label, meta, { onClick, onDblClick } = {}) => {
        const row = doc.createElement('button')
        row.type = 'button'
        row.className = 'h84-file-row'
        const left = doc.createElement('span')
        left.textContent = label
        row.append(left)
        if (meta) {
          const right = doc.createElement('span')
          right.style.opacity = '0.65'
          right.textContent = meta
          row.append(right)
        }
        if (onClick) row.addEventListener('click', () => onClick(row))
        if (onDblClick) row.addEventListener('dblclick', () => onDblClick(row))
        fileListEl.append(row)
        return row
      }

      if (curDir !== rootJail) {
        const parent = normalizeVfsPath(`${curDir}/..`)
        addRow('📁 ..', 'DIR', {
          onDblClick: () => { curDir = parent; renderDir() },
          onClick: (row) => {
            for (const r of fileListEl.querySelectorAll('.is-selected')) r.classList.remove('is-selected')
            row.classList.add('is-selected')
          },
        })
      }

      let entries = []
      try { entries = await kernel.vfs.list(curDir) } catch {}
      for (const e of entries) {
        const full = normalizeVfsPath(`${curDir}/${e.name}`)
        if (e.kind === 'directory') {
          addRow(`📁 ${e.name}`, 'DIR', {
            onClick: (row) => {
              for (const r of fileListEl.querySelectorAll('.is-selected')) r.classList.remove('is-selected')
              row.classList.add('is-selected')
            },
            onDblClick: () => { curDir = full; renderDir() },
          })
        } else {
          if (exts.length && !exts.some(ext => e.name.toLowerCase().endsWith(ext))) continue
          addRow(`📄 ${e.name}`, `${e.size || 0}B`, {
            onClick: (row) => {
              for (const r of fileListEl.querySelectorAll('.is-selected')) r.classList.remove('is-selected')
              row.classList.add('is-selected')
              selectedFile = full
              if (isSave) fileNameInput.value = e.name
              else fileOkBtn.disabled = false
            },
            onDblClick: () => {
              selectedFile = full
              if (isSave) fileNameInput.value = e.name
              confirm()
            },
          })
        }
      }
      if (!fileListEl.children.length) {
        const empty = doc.createElement('div')
        empty.style.cssText = 'padding:16px 8px;text-align:center;opacity:0.65;'
        empty.textContent = lang === 'en' ? '(Empty folder)' : '（空目录）'
        fileListEl.append(empty)
      }
    }

    fileCancelBtn.onclick = () => closeFileDialog(null)
    fileOkBtn.onclick = confirm
    fileNameInput.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); confirm() } }
    fileOkBtn.disabled = !isSave
    fileModalEl.hidden = false
    await renderDir()
    if (isSave) fileNameInput.focus()

    return new Promise(resolve => { fileDialogResolver = resolve })
  }
  const alertIconEl = macWrap.querySelector('[data-alert-icon]')
  const alertTitleEl = macWrap.querySelector('[data-alert-title]')
  const alertMsgEl = macWrap.querySelector('[data-alert-msg]')
  const bootEl = macWrap.querySelector('[data-boot]')
  const bootSvgSlot = macWrap.querySelector('[data-boot-svg]')

  appleMenuBtn.append(pixelIcon(doc, 'apple', 13))
  bootSvgSlot.append(helloBootSvg(doc))

  let toastTimer = null
  function notify(message) {
    if (!message) return
    toastEl.textContent = message
    toastEl.hidden = false
    win.clearTimeout(toastTimer)
    toastTimer = win.setTimeout(() => { toastEl.hidden = true }, 2600)
  }

  function showAlertBanner(message, kind = 'waiting') {
    const isError = kind === 'error'
    alertIconEl.replaceChildren(pixelIcon(doc, isError ? 'sadMac' : 'happyMac', 36))
    alertTitleEl.textContent = isError ? tr('alertError') : tr('alertHappy')
    alertMsgEl.textContent = message
    alertEl.hidden = false
    if (!expanded) {
      miniWrap.classList.add('is-alerting')
    }
  }

  function positionBubble() {
    const rect = miniWrap.getBoundingClientRect()
    const vw = win.innerWidth || 1280
    const vh = win.innerHeight || 800
    const openRight = docked === 'left' || (rect.left > 0 && rect.left < 260 && vw - rect.right > 260)
    const openBelow = rect.top > 0 && rect.top < 170 && vh - rect.bottom > 170
    bubbleEl.dataset.bposX = openRight ? 'left' : 'right'
    bubbleEl.dataset.bposY = openBelow ? 'below' : 'above'
  }

  function showThoughtBubble(candidate) {
    if (!candidate || activeRiskBubble) return
    win.clearTimeout(petBubbleTimer)
    activeBubbleShare = candidate
    bubbleTagEl.textContent = candidate.generationSource === 'model' ? ' InnerLife · AI' : ' InnerLife'
    bubbleTextEl.textContent = candidate.text
    if (bubbleActsEl) bubbleActsEl.hidden = false
    bubbleReviewEl.hidden = true
    for (const button of bubbleShareActions) button.hidden = false
    positionBubble()
    bubbleEl.hidden = false
    sound.happy(win)
    if (expanded) {
      notify(`${tr('toastIlNew')}${candidate.text.slice(0, 32)}…`)
    }
  }

  function hideThoughtBubble() {
    win.clearTimeout(petBubbleTimer)
    activeBubbleShare = null
    activeRiskBubble = false
    bubbleEl.hidden = true
  }

  function openSidecarReview() {
    if (activeRiskBubble) hideThoughtBubble()
    setExpanded(true)
    openApp('mini-dsh')
    const entry = openWindows.get('mini-dsh')
    entry?.el.classList.remove('is-shaded')
    entry?.api?.showObservation()
  }

  function applyObservation({ finding, mode, quiet }, bubble = false) {
    const visible = Boolean(finding) && !quiet
    for (const button of observerButtons) button.hidden = !visible
    if (activeRiskBubble && (!visible || mode !== 'bubble')) hideThoughtBubble()
    if (!bubble || !visible) return
    const message = t(lang, 'miniDsh', finding.kind === 'dataLoss' ? 'riskDataLoss' : 'riskProduction')
    if (expanded) {
      notify(message)
      return
    }
    hideThoughtBubble()
    activeRiskBubble = true
    bubbleTagEl.textContent = ' Mini DSH'
    bubbleTextEl.textContent = message
    for (const button of bubbleShareActions) button.hidden = true
    bubbleReviewEl.hidden = false
    bubbleActsEl.hidden = false
    positionBubble()
    bubbleEl.hidden = false
  }

  function openSidecarWithPrompt(promptText, opts = {}) {
    setExpanded(true)
    openApp('mini-dsh')
    const entry = openWindows.get('mini-dsh')
    entry?.api?.switchToSidecar?.(promptText, opts)
  }

  bubbleEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-bact]')
    if (!btn) return
    e.stopPropagation()
    sound.click(win)
    const act = btn.dataset.bact
    if (act === 'review') {
      openSidecarReview()
      return
    }
    if (act === 'dismiss') {
      if (activeBubbleShare) innerLife.dismiss(activeBubbleShare.id)
      hideThoughtBubble()
      return
    }
    if (!activeBubbleShare) return
    const share = activeBubbleShare
    if (act === 'fill') {
      const ok = bridge.fillHostDraft(share.text, { replace: false })
      if (ok) innerLife.markUsed(share.id)
      hideThoughtBubble()
      notify(ok ? tr('toastFilled') : tr('toastNoInput'))
    } else if (act === 'note') {
      noteStore.appendNote('InnerLife', share.text)
      innerLife.markUsed(share.id)
      hideThoughtBubble()
      setExpanded(true)
      openApp('notepad')
    } else if (act === 'chat') {
      innerLife.markUsed(share.id)
      hideThoughtBubble()
      const prompt = lang === 'en'
        ? `Regarding your thought: "${share.text}" — unpack how we should apply or adjust this.`
        : `关于你刚才琢磨的这点：「${share.text}」——展开说说具体怎么改？`
      openSidecarWithPrompt(prompt, { autoSend: true })
    }
  })

  for (const button of observerButtons) button.addEventListener('click', openSidecarReview)

  macWrap.querySelector('[data-alert-ok]').addEventListener('click', () => {
    sound.click(win)
    alertEl.hidden = true
    miniWrap.classList.remove('is-alerting')
  })

  function applyScreenMode(next, { persist = true } = {}) {
    screenMode = SCREEN_MODES.some(m => m.id === next) ? next : 'classic'
    if (persist) prefs.set('screenMode', screenMode)
    stage.dataset.screenMode = screenMode
    const meta = SCREEN_MODES.find(m => m.id === screenMode) || SCREEN_MODES[0]
    modeLabelEl.textContent = meta.label
    for (const entry of openWindows.values()) {
      entry.api?.setScreenMode?.(screenMode)
    }
  }

  function applySound(next, { persist = true } = {}) {
    soundOn = Boolean(next)
    if (persist) prefs.set('sound', soundOn)
    soundHwBtn.replaceChildren(pixelIcon(doc, soundOn ? 'soundOn' : 'soundOff', 12))
    soundHwBtn.title = soundOn ? tr('soundOn') : tr('soundOff')
    if (sizeHwBtn) {
      sizeHwBtn.title = lang === 'en'
        ? (chassisSize === 'wide' ? 'Switch to standard chassis' : 'Switch to wide chassis')
        : (chassisSize === 'wide' ? '切换为标准机壳' : '切换为宽屏机壳')
    }
    updateWindowsMenuButton()
  }

  function applyChassisSize(next, { persist = true } = {}) {
    chassisSize = next === 'wide' ? 'wide' : 'standard'
    if (persist) prefs.set('chassisSize', chassisSize)
    stage.dataset.chassisSize = chassisSize
    if (sizeHwBtn) {
      sizeHwBtn.textContent = chassisSize === 'wide' ? 'WIDE' : '1×'
      sizeHwBtn.title = lang === 'en'
        ? (chassisSize === 'wide' ? 'Switch to standard chassis' : 'Switch to wide chassis')
        : (chassisSize === 'wide' ? '切换为标准机壳' : '切换为宽屏机壳')
    }
    clampToViewport()
    if (expanded) {
      layoutDesktopIcons()
      clampAllWindows()
    }
  }

  function applyStaticLabels() {
    miniMacEl.setAttribute('aria-label', tr('openLabel'))
    const closeBubbleBtn = bubbleEl.querySelector('[data-bact="dismiss"]')
    if (closeBubbleBtn) closeBubbleBtn.setAttribute('aria-label', tr('bubbleClose'))
    const bFill = bubbleEl.querySelector('[data-bact="fill"]')
    const bChat = bubbleEl.querySelector('[data-bact="chat"]')
    const bNote = bubbleEl.querySelector('[data-bact="note"]')
    if (bFill) bFill.textContent = tr('bubbleFill')
    if (bChat) bChat.textContent = tr('bubbleChat')
    if (bNote) bNote.textContent = tr('bubbleNote')
    bubbleReviewEl.textContent = tr('observerOpen')
    for (const button of observerButtons) {
      button.title = tr('observerOpen')
      button.setAttribute('aria-label', tr('observerOpen'))
    }
    const modeBtn = macWrap.querySelector('[data-hw="mode"]')
    const colBtn = macWrap.querySelector('[data-hw="collapse"]')
    if (modeBtn) modeBtn.title = tr('modeTitle')
    if (colBtn) colBtn.title = tr('collapseTitle')
    soundHwBtn.title = soundOn ? tr('soundOn') : tr('soundOff')
    if (sizeHwBtn) {
      sizeHwBtn.title = lang === 'en'
        ? (chassisSize === 'wide' ? 'Switch to standard chassis' : 'Switch to wide chassis')
        : (chassisSize === 'wide' ? '切换为标准机壳' : '切换为宽屏机壳')
    }
    updateWindowsMenuButton()
  }

  function applyLang(next, { persist = true } = {}) {
    lang = normalizeLang(next)
    if (persist) setLang(win, lang)
    applyStaticLabels()
    openWindows.get('settings')?.api?.setLanguage(lang)
    notify(tr('toastLang'))
  }

  function applyAmbient(mode, { persist = true } = {}) {
    const next = ['off', 'rain', 'tape', 'crt'].includes(mode) ? mode : 'off'
    if (persist) prefs.set('ambientMode', next)
    if (next === 'off') ambient.stop(win)
    else ambient.start(win, next)
  }

  function resetPosition() {
    prefs.remove('miniPos')
    prefs.remove('macPos')
    applyDocked(null)
    miniWrap.style.left = ''
    miniWrap.style.top = ''
    miniWrap.style.right = '22px'
    miniWrap.style.bottom = '26px'
    macWrap.style.left = ''
    macWrap.style.top = ''
    macWrap.style.right = '22px'
    macWrap.style.bottom = '22px'
  }

  function showChillMessage(tag, message) {
    if (expanded) {
      notify(message)
      return
    }
    if (activeRiskBubble) hideThoughtBubble()
    win.clearTimeout(petBubbleTimer)
    activeBubbleShare = null
    bubbleTagEl.textContent = tag
    bubbleTextEl.textContent = message
    if (bubbleActsEl) bubbleActsEl.hidden = true
    positionBubble()
    bubbleEl.hidden = false
    petBubbleTimer = win.setTimeout(() => {
      if (!activeBubbleShare) bubbleEl.hidden = true
    }, 4200)
  }

  function petMac() {
    sound.pet(win)
    const lines = tr('petLines')
    const pick = Array.isArray(lines) ? lines[Math.floor(Math.random() * lines.length)] : '☕ Take it slow.'
    showChillMessage(" Hello '84 · Chill", pick)
  }

  async function triggerInnerLifeTick(reason) {
    const msgs = bridge.getConversationMessages?.() || []
    const draft = bridge.getHostDraft?.().trim()
    if (!innerLife.getSnapshot().inboxCount) {
      const tail = msgs.slice(-2).map(m => `${m.role === 'user' ? (lang === 'en' ? 'User' : '用户') : (lang === 'en' ? 'Assistant' : '助手')}: ${m.text.slice(0, 260)}`).join('\n')
      if (tail) innerLife.pushInbox('afterthought', tail)
      else if (draft) innerLife.pushInbox('draft', draft)
    }
    const res = await innerLife.tick({ manual: true, reason })
    if (res?.outcome === 'no_material') showChillMessage(' InnerLife', res.message)
    else if (res?.outcome === 'no_share') showChillMessage(' InnerLife', t(lang, 'innerlife', 'noShare'))
    else if (res?.outcome === 'dedup') showChillMessage(' InnerLife', t(lang, 'innerlife', 'dupShare'))
    return res
  }

  function applyDocked(side) {
    docked = side
    prefs.set('docked', side)
    miniWrap.dataset.docked = side || ''
  }

  // --- Living Mini Mac CRT Renderer ---
  function renderMiniScreen(snap) {
    const status = snap.status || 'idle'
    const meta = STATUS_META[status] || STATUS_META.idle
    miniCrtEl.dataset.scene = status === 'idle' ? IDLE_SCENES[idleSceneIndex] : status

    if (status === 'idle') {
      const scene = IDLE_SCENES[idleSceneIndex]
      if (scene === 'coffee') {
        miniGlyphEl.replaceChildren(pixelIcon(doc, 'coffee', 28))
        miniTextEl.textContent = 'COFFEE'
      } else if (scene === 'nap') {
        miniGlyphEl.replaceChildren(pixelIcon(doc, 'zzz', 28))
        miniTextEl.textContent = 'ZZZ…'
      } else if (scene === 'toaster') {
        miniGlyphEl.replaceChildren(pixelIcon(doc, 'toaster', 28))
        miniTextEl.textContent = 'TOAST'
      } else if (scene === 'stars') {
        miniGlyphEl.replaceChildren(pixelIcon(doc, 'stars', 28))
        miniTextEl.textContent = '1984'
      } else if (scene === 'clock') {
        miniGlyphEl.replaceChildren()
        const clk = doc.createElement('span')
        clk.className = 'h84-mini-clock'
        clk.textContent = new Date().toTimeString().slice(0, 5)
        miniGlyphEl.append(clk)
        miniTextEl.textContent = 'READY'
      } else {
        miniGlyphEl.replaceChildren(pixelIcon(doc, 'happyMac', 28))
        miniTextEl.textContent = 'IDLE'
      }
    } else if (status === 'working') {
      miniGlyphEl.replaceChildren()
      const bars = doc.createElement('span')
      bars.className = 'h84-code-bars'
      bars.innerHTML = '<i></i><i></i><i></i>'
      miniGlyphEl.append(bars)
      miniTextEl.textContent = 'WRITE'
    } else {
      miniGlyphEl.replaceChildren(pixelIcon(doc, meta.icon, 28))
      miniTextEl.textContent = meta.label
    }
  }

  function applyHostStatus(snap) {
    const meta = STATUS_META[snap.status] || STATUS_META.idle
    hostPillEl.textContent = meta.label
    renderMiniScreen(snap)
    const diskActive = snap.status === 'tool' || snap.status === 'working'
    miniLedEl.classList.toggle('is-lit', diskActive)
    mainLedEl.classList.toggle('is-lit', diskActive)
    miniWrap.dataset.status = snap.status
    if (snap.status === 'waiting') {
      miniWrap.classList.add('is-alerting')
    } else if (snap.status === 'idle') {
      miniWrap.classList.remove('is-alerting')
    }
  }

  const unsubInnerLife = innerLife.subscribe(ilSnap => {
    const n = ilSnap.pending.length
    miniBadgeEl.textContent = String(n)
    miniBadgeEl.hidden = n === 0
    sidecarObserver.setQuiet(ilSnap.dnd)
  })
  sidecarObserver.setQuiet(innerLife.getSnapshot().dnd)
  const unsubObserver = sidecarObserver.subscribe(applyObservation)

  // Rotate idle screensaver slowly every 14 seconds
  const sceneTimer = win.setInterval(() => {
    const snap = bridge.getSnapshot()
    if (snap.status === 'idle') {
      idleSceneIndex = (idleSceneIndex + 1) % IDLE_SCENES.length
      renderMiniScreen(snap)
    }
  }, 14000)

  // --- Boot Ritual ---
  let bootTimer = null
  function playBoot(force = false) {
    if (hasBooted && !force) return
    hasBooted = true
    bootEl.hidden = false
    sound.startup(win)
    bootSvgSlot.replaceChildren(helloBootSvg(doc))
    win.clearTimeout(bootTimer)
    bootTimer = win.setTimeout(() => { bootEl.hidden = true }, 2300)
  }

  macWrap.querySelector('[data-boot-skip]').addEventListener('click', () => {
    win.clearTimeout(bootTimer)
    bootEl.hidden = true
  })

  // --- Window Manager ---
  function getLayerBounds() {
    const fallbackW = chassisSize === 'wide' ? 706 : 498
    const fallbackH = chassisSize === 'wide' ? 493 : 373
    return {
      w: windowsLayerEl.clientWidth || fallbackW,
      h: windowsLayerEl.clientHeight || fallbackH,
    }
  }

  function clampWindowRect({ left, top, width, height }) {
    const layer = getLayerBounds()
    const maxW = Math.max(220, layer.w - 8)
    const maxH = Math.max(170, layer.h - 8)
    const w = Math.max(Math.min(220, maxW), Math.min(maxW, Math.round(Number(width) || 340)))
    const h = Math.max(Math.min(170, maxH), Math.min(maxH, Math.round(Number(height) || 260)))
    const l = Math.max(2, Math.min(Math.max(2, layer.w - w - 4), Math.round(Number.isFinite(left) ? left : 12)))
    const t = Math.max(2, Math.min(Math.max(2, layer.h - h - 4), Math.round(Number.isFinite(top) ? top : 12)))
    return { left: l, top: t, width: w, height: h }
  }

  function applyWindowRect(winEl, rect) {
    winEl.style.left = `${rect.left}px`
    winEl.style.top = `${rect.top}px`
    winEl.style.width = `${rect.width}px`
    winEl.style.height = `${rect.height}px`
  }

  function saveWindowBounds(appId, winEl) {
    if (!appId || !winEl) return
    if (winEl.classList.contains('is-maximized') || winEl.classList.contains('is-shaded')) return
    const left = parseFloat(winEl.style.left)
    const top = parseFloat(winEl.style.top)
    const width = parseFloat(winEl.style.width)
    const height = parseFloat(winEl.style.height)
    if (![left, top, width, height].every(Number.isFinite)) return
    savedWinBounds = { ...savedWinBounds, [appId]: { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) } }
    prefs.set(WIN_BOUNDS_KEY, savedWinBounds)
  }

  function clampAllWindows() {
    const layer = getLayerBounds()
    for (const entry of openWindows.values()) {
      const el = entry.el
      if (el.classList.contains('is-maximized')) {
        applyWindowRect(el, { left: 2, top: 2, width: Math.max(220, layer.w - 4), height: Math.max(170, layer.h - 4) })
      } else {
        applyWindowRect(el, clampWindowRect({
          left: parseFloat(el.style.left),
          top: parseFloat(el.style.top),
          width: parseFloat(el.style.width) || el.offsetWidth,
          height: parseFloat(el.style.height) || el.offsetHeight,
        }))
      }
    }
  }

  function updateWindowsMenuButton() {
    if (!winMenuBtn) return
    const count = openWindows.size
    winMenuBtn.textContent = `◫ ${count}`
    winMenuBtn.title = lang === 'en' ? `Open windows (${count})` : `已打开窗口（${count}）`
    winMenuBtn.setAttribute('aria-label', winMenuBtn.title)
  }

  function normalizeWindowZ() {
    const wins = [...windowsLayerEl.querySelectorAll('.h84-win')]
      .sort((a, b) => (parseInt(a.style.zIndex, 10) || 0) - (parseInt(b.style.zIndex, 10) || 0))
    let z = 10
    for (const el of wins) {
      el.style.zIndex = String(z++)
    }
    zCounter = z
  }

  function focusWindow(winEl) {
    if (zCounter >= 150) normalizeWindowZ()
    zCounter += 1
    winEl.style.zIndex = String(zCounter)
    for (const el of windowsLayerEl.querySelectorAll('.h84-win')) {
      el.classList.toggle('is-focused', el === winEl)
    }
    updateWindowsMenuButton()
  }

  function focusTopRemainingWindow() {
    const remaining = [...windowsLayerEl.querySelectorAll('.h84-win')]
      .sort((a, b) => (parseInt(a.style.zIndex, 10) || 0) - (parseInt(b.style.zIndex, 10) || 0))
    if (remaining.length) focusWindow(remaining.at(-1))
    else updateWindowsMenuButton()
  }

  function cycleWindowFocus() {
    const wins = [...windowsLayerEl.querySelectorAll('.h84-win')]
    if (wins.length < 2) return
    const curIdx = wins.findIndex(el => el.classList.contains('is-focused'))
    const nextEl = wins[(curIdx + 1) % wins.length]
    nextEl.classList.remove('is-shaded')
    focusWindow(nextEl)
  }

  function createWindowShell({ appId, title, width, height, instance }) {
    sound.click(win)
    const winEl = doc.createElement('section')
    winEl.className = 'h84-win'
    winEl.dataset.app = appId
    const offset = (openWindows.size % 5) * 16
    const saved = savedWinBounds[appId]
    const initialRect = clampWindowRect(
      saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)
        ? saved
        : { left: 12 + offset, top: 12 + offset, width, height }
    )
    applyWindowRect(winEl, initialRect)

    let restoreRect = null
    const toggleMaximize = () => {
      focusWindow(winEl)
      if (winEl.classList.contains('is-maximized')) {
        winEl.classList.remove('is-maximized')
        const target = clampWindowRect(restoreRect || initialRect)
        applyWindowRect(winEl, target)
        restoreRect = null
      } else {
        restoreRect = {
          left: parseFloat(winEl.style.left) || initialRect.left,
          top: parseFloat(winEl.style.top) || initialRect.top,
          width: parseFloat(winEl.style.width) || winEl.offsetWidth || initialRect.width,
          height: parseFloat(winEl.style.height) || winEl.offsetHeight || initialRect.height,
        }
        winEl.classList.remove('is-shaded')
        winEl.classList.add('is-maximized')
        const layer = getLayerBounds()
        applyWindowRect(winEl, { left: 2, top: 2, width: Math.max(220, layer.w - 4), height: Math.max(170, layer.h - 4) })
      }
    }

    const bar = doc.createElement('header')
    bar.className = 'h84-win-bar'
    const closeBtn = doc.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'h84-win-close'
    closeBtn.setAttribute('aria-label', `关闭 ${title}`)
    closeBtn.title = lang === 'en' ? 'Close' : '关闭'
    const titleEl = doc.createElement('span')
    titleEl.className = 'h84-win-title'
    titleEl.textContent = title
    const zoomBtn = doc.createElement('button')
    zoomBtn.type = 'button'
    zoomBtn.className = 'h84-win-zoom'
    zoomBtn.setAttribute('aria-label', lang === 'en' ? `Zoom ${title}` : `最大化/还原 ${title}`)
    zoomBtn.title = lang === 'en' ? 'Zoom window' : '最大化 / 还原'
    bar.append(closeBtn, titleEl, zoomBtn)

    const body = doc.createElement('div')
    body.className = 'h84-win-body'
    if (instance?.element) body.append(instance.element)

    const resizeHandle = doc.createElement('div')
    resizeHandle.className = 'h84-win-resize'
    resizeHandle.dataset.winResize = ''
    resizeHandle.title = lang === 'en' ? 'Resize window' : '拖拽调整窗口大小'

    winEl.append(bar, body, resizeHandle)
    windowsLayerEl.append(winEl)
    openWindows.set(appId, { el: winEl, titleEl, api: instance, destroy: instance?.destroy, toggleMaximize })
    focusWindow(winEl)

    winEl.addEventListener('pointerdown', () => focusWindow(winEl))
    closeBtn.addEventListener('click', e => {
      e.stopPropagation()
      sound.click(win)
      closeApp(appId)
    })
    zoomBtn.addEventListener('click', e => {
      e.stopPropagation()
      sound.click(win)
      toggleMaximize()
    })

    bar.addEventListener('dblclick', e => {
      if (e.target.closest('.h84-win-close, .h84-win-zoom')) return
      sound.click(win)
      winEl.classList.toggle('is-shaded')
    })

    bar.addEventListener('pointerdown', e => {
      if (e.target.closest('.h84-win-close, .h84-win-zoom')) return
      if (winEl.classList.contains('is-maximized')) {
        winEl.classList.remove('is-maximized')
        const target = clampWindowRect(restoreRect || initialRect)
        const layerRect = windowsLayerEl.getBoundingClientRect()
        const relX = e.clientX - layerRect.left
        target.left = Math.max(2, Math.min(getLayerBounds().w - target.width - 4, Math.round(relX - target.width / 2)))
        target.top = 2
        applyWindowRect(winEl, target)
        restoreRect = null
      }
      const startX = e.clientX
      const startY = e.clientY
      const origL = parseFloat(winEl.style.left) || winEl.offsetLeft
      const origT = parseFloat(winEl.style.top) || winEl.offsetTop
      winEl.classList.add('is-dragging')
      windowsLayerEl.classList.add('is-window-busy')
      const onMove = ev => {
        const layer = getLayerBounds()
        const nextL = Math.max(0, Math.min(Math.max(0, layer.w - 90), origL + ev.clientX - startX))
        const nextT = Math.max(0, Math.min(Math.max(0, layer.h - 36), origT + ev.clientY - startY))
        winEl.style.left = `${nextL}px`
        winEl.style.top = `${nextT}px`
      }
      const onUp = () => {
        winEl.classList.remove('is-dragging')
        windowsLayerEl.classList.remove('is-window-busy')
        win.removeEventListener('pointermove', onMove)
        win.removeEventListener('pointerup', onUp)
        win.removeEventListener('pointercancel', onUp)
        saveWindowBounds(appId, winEl)
      }
      win.addEventListener('pointermove', onMove)
      win.addEventListener('pointerup', onUp)
      win.addEventListener('pointercancel', onUp)
    })

    resizeHandle.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      e.stopPropagation()
      focusWindow(winEl)
      const startX = e.clientX
      const startY = e.clientY
      const origW = parseFloat(winEl.style.width) || winEl.offsetWidth || width
      const origH = parseFloat(winEl.style.height) || winEl.offsetHeight || height
      const layer = getLayerBounds()
      const origL = parseFloat(winEl.style.left) || winEl.offsetLeft
      const origT = parseFloat(winEl.style.top) || winEl.offsetTop
      const maxW = Math.max(220, layer.w - origL - 4)
      const maxH = Math.max(170, layer.h - origT - 4)
      winEl.classList.add('is-resizing')
      windowsLayerEl.classList.add('is-window-busy')
      const onMove = ev => {
        const nextW = Math.max(220, Math.min(maxW, Math.round(origW + ev.clientX - startX)))
        const nextH = Math.max(170, Math.min(maxH, Math.round(origH + ev.clientY - startY)))
        winEl.style.width = `${nextW}px`
        winEl.style.height = `${nextH}px`
      }
      const onUp = () => {
        winEl.classList.remove('is-resizing')
        windowsLayerEl.classList.remove('is-window-busy')
        win.removeEventListener('pointermove', onMove)
        win.removeEventListener('pointerup', onUp)
        win.removeEventListener('pointercancel', onUp)
        saveWindowBounds(appId, winEl)
      }
      win.addEventListener('pointermove', onMove)
      win.addEventListener('pointerup', onUp)
      win.addEventListener('pointercancel', onUp)
    })

    return { winEl, titleEl }
  }

  async function openH84App(appId, appOpts = {}) {
    if (openWindows.has(appId)) {
      const existing = openWindows.get(appId)
      existing.el.hidden = false
      existing.el.classList.remove('is-shaded')
      focusWindow(existing.el)
      if (appOpts?.launchFile) existing.api?.openFile?.(appOpts.launchFile)
      return true
    }
    const pkg = await kernel.apps.getApp(appId)
    if (!pkg) return false
    let titleElRef = null
    const instance = renderH84SandboxApp(doc, {
      win,
      pkg,
      kernel,
      bridge,
      getScreenMode: () => screenMode,
      launchFile: appOpts?.launchFile || null,
      onTitleChange: nextTitle => {
        if (titleElRef) titleElRef.textContent = nextTitle
        updateWindowsMenuButton()
      },
      onFocus: () => {
        const entry = openWindows.get(pkg.manifest.id)
        if (entry) focusWindow(entry.el)
        closeDropdown()
      },
      onAskAiFix: (errMsg, manifest) => {
        const id = manifest?.id || pkg.manifest.id
        const prompt = lang === 'en'
          ? `The .h84 app "${id}" crashed with runtime error:\n${errMsg}\n\nPlease call read_h84_app({ id: "${id}" }), diagnose the bug, and install the fixed version via install_h84_app.`
          : `.h84 应用「${id}」运行时报错：\n${errMsg}\n\n请先调用 read_h84_app({ id: "${id}" }) 查看源码和 lastError，定位根因并用 install_h84_app 热修安装。`
        openSidecarWithPrompt(prompt)
      },
      onFileDialog: openFileDialog,
      notify,
      fetchImpl,
    })
    const { titleEl } = createWindowShell({
      appId: pkg.manifest.id,
      title: pkg.manifest.name,
      width: pkg.manifest.width,
      height: pkg.manifest.height,
      instance,
    })
    titleElRef = titleEl
    return true
  }

  async function openFileWithSystem(filePath, { preferEditor = false } = {}) {
    if (!preferEditor && /\.h84\.json$/i.test(String(filePath || ''))) {
      try {
        const raw = await kernel.vfs.readText(filePath)
        const res = await kernel.apps.importPackage(raw)
        if (res.ok) {
          notify(lang === 'en' ? `Installed ${res.manifest.name}` : `已安装并打开 ${res.manifest.name}`)
          await openH84App(res.id)
          return
        }
        notify(`Install ERR: ${res.error}`)
      } catch (err) {
        notify(`Install ERR: ${err?.message || err}`)
      }
    }
    if (!preferEditor) {
      const handlers = await kernel.apps.findAppsForFile(filePath)
      if (handlers.length > 0) {
        await openH84App(handlers[0].id, { launchFile: filePath })
        return
      }
    }
    openApp('finder', { editFile: filePath })
  }

  function downloadTextFile(filename, content) {
    try {
      const blob = new win.Blob([String(content || '')], { type: 'application/json;charset=utf-8' })
      const url = win.URL.createObjectURL(blob)
      const a = doc.createElement('a')
      a.href = url
      a.download = filename
      doc.body.append(a)
      a.click()
      a.remove()
      win.setTimeout(() => { try { win.URL.revokeObjectURL(url) } catch {} }, 1000)
      notify(lang === 'en' ? `Exported ${filename}` : `已导出软盘文件：${filename}`)
    } catch {
      notify(lang === 'en' ? 'Export failed' : '导出失败')
    }
  }

  function openApp(appId, appOpts = {}) {
    closeCtxMenu()
    const def = APPS.find(a => a.id === appId)
    if (!def) {
      openH84App(appId, appOpts).catch(() => {})
      return
    }
    if (openWindows.has(appId)) {
      const existing = openWindows.get(appId)
      existing.el.hidden = false
      existing.el.classList.remove('is-shaded')
      focusWindow(existing.el)
      if (appId === 'settings' && appOpts?.tab) {
        existing.api?.selectTab?.(appOpts.tab)
      }
      if (appId === 'finder' && (appOpts?.initialPath || appOpts?.editFile)) {
        existing.api?.openPath?.(appOpts.initialPath, { editFile: appOpts.editFile })
      }
      return
    }

    let instance
    const ctxArgs = {
      win,
      bridge,
      noteStore,
      scrapbookStore,
      alarmStore,
      innerLife,
      sidecarObserver,
      kernel,
      fetchImpl,
      initialTab: appOpts?.tab,
      initialPath: appOpts?.initialPath,
      editFile: appOpts?.editFile,
      openSidecarWithPrompt,
      desktopApi: { openApp, closeApp, openFileWithSystem, downloadTextFile, applyScreenMode, applySound, applyAmbient, applyLang, resetPosition, petMac },
      getScreenMode: () => screenMode,
      notify,
    }
    if (appId === 'mini-dsh') instance = renderMiniDsh(doc, ctxArgs)
    else if (appId === 'innerlife') instance = renderInnerLifeApp(doc, ctxArgs)
    else if (appId === 'terminal') instance = renderTerminal(doc, ctxArgs)
    else if (appId === 'finder') instance = renderFinderApp(doc, ctxArgs)
    else if (appId === 'store') instance = renderSoftDiskStore(doc, ctxArgs)
    else if (appId === 'settings') instance = renderSettingsApp(doc, ctxArgs)
    else if (appId === 'notepad') instance = renderNotePad(doc, ctxArgs)
    else if (appId === 'scrapbook') instance = renderScrapbookApp(doc, ctxArgs)
    else if (appId === 'alarm') instance = renderAlarmClock(doc, ctxArgs)

    createWindowShell({ appId, title: def.title, width: def.width, height: def.height, instance })
  }

  function closeApp(appId) {
    const entry = openWindows.get(appId)
    if (!entry) return
    const wasFocused = entry.el.classList.contains('is-focused')
    entry.destroy?.()
    entry.el.remove()
    openWindows.delete(appId)
    if (wasFocused) focusTopRemainingWindow()
    else updateWindowsMenuButton()
  }

  // --- Desktop Icons (Free-positioned + Classic Right-to-Left Multi-Column Layout + Dragging) ---
  const ICON_POS_KEY = 'desktop.iconPos.v1'
  const ICON_W = 68
  const ICON_H = 54
  const ICON_COL_STEP = 74
  const ICON_ROW_STEP = 60
  const ICON_PAD_TOP = 8
  const ICON_PAD_RIGHT = 8
  let savedIconPos = { ...(prefs.get(ICON_POS_KEY, {}) || {}) }

  function getDeskBounds() {
    const w = iconsColEl.clientWidth || 436
    const h = iconsColEl.clientHeight || 360
    return { w, h }
  }

  function clampIconPos(x, y, bounds = getDeskBounds()) {
    return {
      x: Math.max(4, Math.min(Math.max(4, bounds.w - ICON_W - 4), Math.round(x))),
      y: Math.max(4, Math.min(Math.max(4, bounds.h - ICON_H - 4), Math.round(y))),
    }
  }

  function computeDefaultIconPos(index, bounds = getDeskBounds()) {
    // Classic Macintosh column-first layout: top-to-bottom starting from the rightmost column, wrapping leftward.
    const rows = Math.max(4, Math.min(5, Math.floor((bounds.h - ICON_PAD_TOP - 4) / ICON_ROW_STEP)))
    const colFromRight = Math.floor(index / rows)
    const row = index % rows
    const rawX = bounds.w - ICON_PAD_RIGHT - ICON_W - colFromRight * ICON_COL_STEP
    const rawY = ICON_PAD_TOP + row * ICON_ROW_STEP
    return clampIconPos(rawX, rawY, bounds)
  }

  function layoutDesktopIcons() {
    const bounds = getDeskBounds()
    const btns = [...iconsColEl.querySelectorAll('.h84-desk-icon')]
    btns.forEach((btn, index) => {
      const key = btn.dataset.openApp || btn.dataset.desktopFile
      const custom = savedIconPos[key]
      const pos = custom && Number.isFinite(custom.x) && Number.isFinite(custom.y)
        ? clampIconPos(custom.x, custom.y, bounds)
        : computeDefaultIconPos(index, bounds)
      btn.style.left = `${pos.x}px`
      btn.style.top = `${pos.y}px`
    })
  }

  const selectedIcons = new Set()
  function clearIconSelection() {
    for (const el of selectedIcons) el.classList.remove('is-selected')
    selectedIcons.clear()
  }

  function cleanUpDesktopIcons() {
    savedIconPos = {}
    prefs.set(ICON_POS_KEY, {})
    layoutDesktopIcons()
    notify(lang === 'en' ? 'Desktop icons cleaned up' : '已整理桌面图标')
  }

  function openDesktopCtxMenu(clientX, clientY, items) {
    sound.click(win)
    ctxMenuEl.replaceChildren()
    for (const item of items) {
      const b = doc.createElement('button')
      b.type = 'button'
      b.className = 'h84-drop-item'
      b.textContent = item.label
      b.addEventListener('click', () => { closeCtxMenu(); item.run() })
      ctxMenuEl.append(b)
    }
    ctxMenuEl.hidden = false
    ctxMenuEl.style.left = `${Math.max(8, Math.min(win.innerWidth - 190, clientX))}px`
    ctxMenuEl.style.top = `${Math.max(8, Math.min(win.innerHeight - Math.max(120, items.length * 28), clientY))}px`
  }

  function attachIconInteraction(btn, posKey, { isH84 = false, title = posKey, onOpen, onContextMenu } = {}) {
    let suppressClickUntil = 0
    btn.addEventListener('click', e => {
      e.stopPropagation()
      if (Date.now() < suppressClickUntil) {
        e.preventDefault()
        return
      }
      if (onOpen) onOpen()
      else openApp(posKey)
    })

    btn.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      e.stopPropagation()
      const startX = e.clientX
      const startY = e.clientY
      const group = selectedIcons.has(btn) && selectedIcons.size > 1 ? [...selectedIcons] : [btn]
      const origins = group.map(el => ({
        el,
        key: el.dataset.openApp || el.dataset.desktopFile,
        x: parseFloat(el.style.left) || 0,
        y: parseFloat(el.style.top) || 0,
      }))
      let dragged = false

      const onMove = ev => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        if (!dragged && Math.hypot(dx, dy) < 5) return
        dragged = true
        for (const o of origins) {
          o.el.classList.add('is-dragging')
          const pos = clampIconPos(o.x + dx, o.y + dy)
          o.el.style.left = `${pos.x}px`
          o.el.style.top = `${pos.y}px`
        }
      }

      const onUp = () => {
        win.removeEventListener('pointermove', onMove)
        win.removeEventListener('pointerup', onUp)
        for (const o of origins) o.el.classList.remove('is-dragging')
        if (dragged) {
          suppressClickUntil = Date.now() + 250
          for (const o of origins) {
            const pos = clampIconPos(parseFloat(o.el.style.left) || o.x, parseFloat(o.el.style.top) || o.y)
            savedIconPos[o.key] = pos
          }
          prefs.set(ICON_POS_KEY, savedIconPos)
        }
      }

      win.addEventListener('pointermove', onMove)
      win.addEventListener('pointerup', onUp)
    })

    if (onContextMenu) {
      btn.addEventListener('contextmenu', e => {
        e.preventDefault()
        e.stopPropagation()
        onContextMenu(e)
      })
    } else if (isH84) {
      btn.addEventListener('contextmenu', e => {
        e.preventDefault()
        e.stopPropagation()
        openDesktopCtxMenu(e.clientX, e.clientY, [
          { label: `${lang === 'en' ? 'Open' : '打开'} ${title}`, run: () => openApp(posKey) },
          {
            label: lang === 'en' ? 'Export .h84.json Disk' : '导出 .h84.json 软盘文件',
            run: async () => {
              const pkgJson = await kernel.apps.exportPackage(posKey)
              if (pkgJson) downloadTextFile(`${posKey}.h84.json`, pkgJson)
            },
          },
          {
            label: lang === 'en' ? 'Copy .h84 Package JSON' : '复制 .h84 软盘包 JSON',
            run: async () => {
              const pkgJson = await kernel.apps.exportPackage(posKey)
              if (pkgJson && win.navigator?.clipboard?.writeText) {
                await win.navigator.clipboard.writeText(pkgJson).catch(() => {})
                notify(lang === 'en' ? `Copied .h84 package: ${title}` : `已复制 .h84 软盘包：${title}`)
              }
            },
          },
          {
            label: `${lang === 'en' ? 'Uninstall' : '卸载'} ${title}`,
            run: () => kernel.apps.removeApp(posKey),
          },
        ])
      })
    }
  }

  for (const app of APPS) {
    const btn = doc.createElement('button')
    btn.type = 'button'
    btn.className = 'h84-desk-icon'
    btn.dataset.openApp = app.id
    const glyph = doc.createElement('span')
    glyph.className = 'h84-desk-glyph'
    glyph.append(pixelIcon(doc, app.icon, 32))
    const label = doc.createElement('span')
    label.className = 'h84-desk-label'
    label.textContent = app.title
    btn.append(glyph, label)
    attachIconInteraction(btn, app.id, { isH84: false, title: app.title })
    iconsColEl.append(btn)
  }
  layoutDesktopIcons()

  async function syncH84Icons() {
    for (const old of [...iconsColEl.querySelectorAll('.h84-desk-icon[data-h84-app]')]) {
      old.remove()
    }
    let installed = []
    try {
      installed = await kernel.apps.listApps()
    } catch {
      return
    }
    for (const app of installed) {
      const btn = doc.createElement('button')
      btn.type = 'button'
      btn.className = 'h84-desk-icon'
      btn.dataset.openApp = app.id
      btn.dataset.h84App = app.id
      btn.title = app.description || `${app.name} (.h84)`
      const glyph = doc.createElement('span')
      glyph.className = 'h84-desk-glyph'
      glyph.append(renderAppIcon(doc, app.icon, 32))
      const label = doc.createElement('span')
      label.className = 'h84-desk-label'
      label.textContent = app.name
      btn.append(glyph, label)
      attachIconInteraction(btn, app.id, { isH84: true, title: app.name })
      iconsColEl.append(btn)
    }
    layoutDesktopIcons()
  }

  async function syncDesktopFiles() {
    for (const old of [...iconsColEl.querySelectorAll('.h84-desk-icon[data-desktop-file]')]) {
      selectedIcons.delete(old)
      old.remove()
    }
    let entries = []
    try {
      entries = await kernel.vfs.list('/home/Desktop')
    } catch {
      return
    }
    for (const entry of entries) {
      const fullPath = `/home/Desktop/${entry.name}`
      const btn = doc.createElement('button')
      btn.type = 'button'
      btn.className = 'h84-desk-icon'
      btn.dataset.desktopFile = fullPath
      btn.title = fullPath
      const glyph = doc.createElement('span')
      glyph.className = 'h84-desk-glyph'
      glyph.append(pixelIcon(doc, entry.kind === 'directory' ? 'folder' : 'doc', 32))
      const label = doc.createElement('span')
      label.className = 'h84-desk-label'
      label.textContent = entry.name
      btn.append(glyph, label)
      attachIconInteraction(btn, fullPath, {
        title: entry.name,
        onOpen: () => {
          if (entry.kind === 'directory') openApp('finder', { initialPath: fullPath })
          else openFileWithSystem(fullPath).catch(() => openApp('finder', { editFile: fullPath }))
        },
        onContextMenu: async e => {
          const items = [
            {
              label: `${lang === 'en' ? 'Open' : '打开'} ${entry.name}`,
              run: () => {
                if (entry.kind === 'directory') openApp('finder', { initialPath: fullPath })
                else openFileWithSystem(fullPath).catch(() => openApp('finder', { editFile: fullPath }))
              },
            },
          ]
          if (entry.kind === 'file') {
            const handlers = await kernel.apps.findAppsForFile(fullPath).catch(() => [])
            for (const h of handlers) {
              items.push({
                label: lang === 'en' ? `Open with ${h.name}` : `用 ${h.name} 打开`,
                run: () => openH84App(h.id, { launchFile: fullPath }),
              })
            }
            items.push({
              label: lang === 'en' ? 'Edit in Finder' : '用 Finder 编辑器打开',
              run: () => openApp('finder', { editFile: fullPath }),
            })
            items.push({
              label: lang === 'en' ? 'Export File' : '导出文件',
              run: async () => {
                const text = await kernel.vfs.readText(fullPath)
                downloadTextFile(entry.name, text)
              },
            })
          }
          items.push({
            label: `${lang === 'en' ? 'Delete' : '删除'} ${entry.name}`,
            run: () => kernel.vfs.remove(fullPath, { recursive: true }),
          })
          openDesktopCtxMenu(e.clientX, e.clientY, items)
        },
      })
      iconsColEl.append(btn)
    }
    layoutDesktopIcons()
  }

  syncH84Icons().catch(() => {})
  syncDesktopFiles().catch(() => {})
  const unsubVfsDesktop = kernel.vfs.subscribe(ev => {
    const p = ev.path || ev.to || ev.from || ''
    if (!p || p.startsWith('/home/Desktop')) {
      syncDesktopFiles().catch(() => {})
    }
  })
  const unsubKernel = kernel.apps.subscribe(async ev => {
    await syncH84Icons()
    if (ev.type === 'installed') {
      notify(`已安装 .h84 应用：${ev.manifest?.name || ev.appId}`)
    } else if (ev.type === 'updated') {
      const openEntry = openWindows.get(ev.appId)
      if (openEntry?.api?.reload) {
        const nextPkg = await kernel.apps.getApp(ev.appId)
        if (nextPkg) {
          openEntry.api.reload(nextPkg)
          if (openEntry.titleEl) openEntry.titleEl.textContent = nextPkg.manifest.name
        }
      }
      notify(`已热更新 .h84 应用：${ev.manifest?.name || ev.appId}`)
    } else if (ev.type === 'removed') {
      closeApp(ev.appId)
      notify(`已卸载 .h84 应用：${ev.appId}`)
    }
  })

  // --- Desktop Drag-and-Drop Installer, Context Menu & Marquee Multi-Select ---
  const desktopEl = macWrap.querySelector('[data-desktop]')
  if (desktopEl) {
    const marqueeEl = doc.createElement('div')
    marqueeEl.className = 'h84-marquee'
    marqueeEl.hidden = true
    desktopEl.append(marqueeEl)

    desktopEl.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      if (e.target !== desktopEl) return
      clearIconSelection()
      const rect = desktopEl.getBoundingClientRect()
      const sx = e.clientX - rect.left
      const sy = e.clientY - rect.top
      let active = false

      const onMove = ev => {
        const cx = ev.clientX - rect.left
        const cy = ev.clientY - rect.top
        if (!active && Math.hypot(cx - sx, cy - sy) < 4) return
        active = true
        const x1 = Math.min(sx, cx)
        const y1 = Math.min(sy, cy)
        const w = Math.abs(cx - sx)
        const h = Math.abs(cy - sy)
        marqueeEl.hidden = false
        marqueeEl.style.left = `${x1}px`
        marqueeEl.style.top = `${y1}px`
        marqueeEl.style.width = `${w}px`
        marqueeEl.style.height = `${h}px`

        clearIconSelection()
        for (const icon of iconsColEl.querySelectorAll('.h84-desk-icon')) {
          const ix = parseFloat(icon.style.left) || 0
          const iy = parseFloat(icon.style.top) || 0
          if (ix < x1 + w && ix + ICON_W > x1 && iy < y1 + h && iy + ICON_H > y1) {
            selectedIcons.add(icon)
            icon.classList.add('is-selected')
          }
        }
      }

      const onUp = () => {
        win.removeEventListener('pointermove', onMove)
        win.removeEventListener('pointerup', onUp)
        marqueeEl.hidden = true
      }

      win.addEventListener('pointermove', onMove)
      win.addEventListener('pointerup', onUp)
    })

    desktopEl.addEventListener('contextmenu', e => {
      if (e.target !== desktopEl) return
      e.preventDefault()
      e.stopPropagation()
      openDesktopCtxMenu(e.clientX, e.clientY, [
        {
          label: lang === 'en' ? 'New File on Desktop' : '桌面新建文件',
          run: async () => {
            let name = 'note.txt'
            let i = 2
            while (await kernel.vfs.exists(`/home/Desktop/${name}`)) { name = `note-${i}.txt`; i++ }
            const target = `/home/Desktop/${name}`
            await kernel.vfs.writeText(target, '')
            openApp('finder', { editFile: target })
          },
        },
        {
          label: lang === 'en' ? 'New Folder on Desktop' : '桌面新建文件夹',
          run: async () => {
            let name = 'folder'
            let i = 2
            while (await kernel.vfs.exists(`/home/Desktop/${name}`)) { name = `folder-${i}`; i++ }
            await kernel.vfs.ensureDir(`/home/Desktop/${name}`)
          },
        },
        { label: lang === 'en' ? 'Open Finder' : '打开 Finder', run: () => openApp('finder', { initialPath: '/home/Desktop' }) },
        { label: lang === 'en' ? 'Clean Up Desktop Icons' : '整理桌面图标', run: () => cleanUpDesktopIcons() },
        { label: lang === 'en' ? 'Open Terminal' : '打开 Terminal', run: () => openApp('terminal') },
      ])
    })

    desktopEl.addEventListener('dragover', e => {
      e.preventDefault()
      desktopEl.classList.add('is-drop-active')
    })
    desktopEl.addEventListener('dragleave', e => {
      if (e.target === desktopEl) desktopEl.classList.remove('is-drop-active')
    })
    desktopEl.addEventListener('drop', async e => {
      e.preventDefault()
      desktopEl.classList.remove('is-drop-active')
      const files = [...(e.dataTransfer?.files || [])]
      for (const file of files) {
        try {
          if (file.name.endsWith('.wasm')) {
            const bytes = new Uint8Array(await file.arrayBuffer())
            const name = file.name.replace(/\.wasm$/i, '')
            const res = await kernel.proc.installBin(name, bytes)
            if (res.ok) notify(lang === 'en' ? `Installed /bin/${res.name}.wasm` : `已安装 WASI 二进制：/bin/${res.name}.wasm`)
            else notify(`WASM ERR: ${res.error}`)
          } else if (file.name.endsWith('.json') || file.name.endsWith('.h84')) {
            const text = await file.text()
            let parsed = null
            try { parsed = JSON.parse(text) } catch {}
            if (parsed?.format === 'hello84-disk/v1' && parsed.files && typeof parsed.files === 'object') {
              let restored = 0
              for (const [p, content] of Object.entries(parsed.files)) {
                if (typeof p === 'string' && (p.startsWith('/home/') || p.startsWith('/apps/'))) {
                  await kernel.vfs.writeText(p, String(content ?? ''))
                  restored++
                }
              }
              await syncH84Icons()
              notify(lang === 'en' ? `Restored disk backup (${restored} files)` : `已恢复整盘备份（${restored} 个文件）`)
            } else {
              const res = await kernel.apps.importPackage(text)
              if (!res.ok) notify(`.h84 ERR: ${res.error}`)
            }
          }
        } catch (err) {
          notify(`Install ERR: ${err?.message || err}`)
        }
      }
    })
  }

  const DEV_GUIDE_SEEDED_KEY = 'desktop.devGuideSeeded.v1'
  async function ensureDevGuide({ force = false } = {}) {
    if (!force && prefs.get(DEV_GUIDE_SEEDED_KEY, false) === true) return
    prefs.set(DEV_GUIDE_SEEDED_KEY, true)
    const exists = await kernel.vfs.exists(H84_DEV_GUIDE_PATH)
    if (!exists || force) {
      await kernel.vfs.writeText(H84_DEV_GUIDE_PATH, H84_DEV_GUIDE_MD)
    }
  }

  async function openDevGuide() {
    await ensureDevGuide({ force: !(await kernel.vfs.exists(H84_DEV_GUIDE_PATH)) })
    openApp('finder', { editFile: H84_DEV_GUIDE_PATH })
  }

  // --- Menu Bar Dropdowns ---
  let openMenu = null
  const menubarEl = macWrap.querySelector('.h84-menubar')
  const MENUS = {
    apple: () => [
      { label: "About Hello '84…", run: () => showAlertBanner(`Hello '84 v${packageInfo.version} — 1984 Macintosh + Hello '84 OS.`, 'info') },
      { label: lang === 'en' ? '.h84 Developer Guide…' : '开发者指南 (.h84 SDK)…', run: () => { openDevGuide().catch(() => {}) } },
      { sep: true },
      { label: lang === 'en' ? 'Replay Boot Screen' : '重播 hello. 开机动画', run: () => playBoot(true) },
      { label: prefs.get('skipBoot', false) ? (lang === 'en' ? '✓ Skip Boot Screen' : '✓ 跳过首次开机动画') : (lang === 'en' ? 'Skip Boot Screen' : '跳过首次开机动画'), run: () => {
        const next = !prefs.get('skipBoot', false)
        prefs.set('skipBoot', next)
        notify(next ? '已设为跳过开机动画' : '已开启开机动画')
      } },
    ],
    file: () => [
      ...APPS.map(a => ({
        label: lang === 'en' ? `Open ${a.title}` : `打开 ${a.title}`,
        run: () => openApp(a.id),
      })),
      { sep: true },
      {
        label: lang === 'en' ? 'Close All Windows' : '关闭全部窗口',
        run: () => { for (const id of [...openWindows.keys()]) closeApp(id) },
      },
    ],
    view: () => [
      ...SCREEN_MODES.map(m => ({
        label: `${screenMode === m.id ? '✓ ' : '  '}${m.label}`,
        run: () => { applyScreenMode(m.id); notify(`屏幕模式：${m.label}`) },
      })),
      { sep: true },
      {
        label: `${chassisSize === 'standard' ? '✓ ' : '  '}${lang === 'en' ? 'Standard Chassis (1×)' : '标准机壳 (1×)'}`,
        run: () => applyChassisSize('standard'),
      },
      {
        label: `${chassisSize === 'wide' ? '✓ ' : '  '}${lang === 'en' ? 'Wide Chassis (WIDE)' : '宽屏机壳 (WIDE)'}`,
        run: () => applyChassisSize('wide'),
      },
    ],
    windows: () => {
      const items = []
      if (!openWindows.size) {
        items.push({ label: lang === 'en' ? '(No open windows)' : '（暂无打开的窗口）', disabled: true })
      } else {
        for (const [id, entry] of openWindows.entries()) {
          const isFocused = entry.el.classList.contains('is-focused')
          const isShaded = entry.el.classList.contains('is-shaded')
          const name = entry.titleEl?.textContent || id
          items.push({
            label: `${isFocused ? '✓ ' : '  '}${name}${isShaded ? ' [—]' : ''}`,
            run: () => {
              entry.el.hidden = false
              entry.el.classList.remove('is-shaded')
              focusWindow(entry.el)
            },
          })
        }
        items.push({ sep: true })
        items.push({
          label: lang === 'en' ? 'Next Window' : '切换下一个窗口',
          kbd: 'Alt+`',
          run: () => cycleWindowFocus(),
        })
        items.push({
          label: lang === 'en' ? 'Shade All' : '全部折叠',
          run: () => { for (const entry of openWindows.values()) entry.el.classList.add('is-shaded') },
        })
        items.push({
          label: lang === 'en' ? 'Unshade All' : '全部展开',
          run: () => { for (const entry of openWindows.values()) entry.el.classList.remove('is-shaded') },
        })
        items.push({
          label: lang === 'en' ? 'Close All Windows' : '关闭全部窗口',
          run: () => { for (const id of [...openWindows.keys()]) closeApp(id) },
        })
      }
      return items
    },
    special: () => [
      { label: lang === 'en' ? 'Clean Up Desktop' : '整理桌面图标', run: () => cleanUpDesktopIcons() },
      { label: tr('menuThink'), run: () => { openApp('innerlife'); triggerInnerLifeTick('menu') } },
      { label: tr('ctxSettings'), kbd: '⌘,', run: () => openApp('settings') },
      { sep: true },
      { label: tr('ctxPet'), run: () => petMac() },
      { label: soundOn ? tr('menuSoundOn') : tr('menuSoundOff'), run: () => { applySound(!soundOn); notify(soundOn ? tr('menuSoundSavedOn') : tr('menuSoundSavedOff')) } },
      { label: tr('menuLangSwitch'), run: () => applyLang(lang === 'zh' ? 'en' : 'zh') },
      { sep: true },
      { label: tr('menuDockRight'), run: () => { setExpanded(false); applyDocked('right') } },
      { label: tr('menuDockLeft'), run: () => { setExpanded(false); applyDocked('left') } },
      { label: tr('menuResetPos'), run: () => resetPosition() },
    ],
  }

  function closeDropdown() {
    openMenu = null
    dropdownEl.hidden = true
    for (const el of menubarEl.querySelectorAll('.h84-menu-item.is-open')) {
      el.classList.remove('is-open')
    }
  }

  function showDropdownFor(item) {
    const name = item.dataset.menu
    openMenu = name
    for (const el of menubarEl.querySelectorAll('.h84-menu-item')) {
      el.classList.toggle('is-open', el === item)
    }
    dropdownEl.replaceChildren()
    for (const opt of MENUS[name]()) {
      if (opt.sep) {
        const hr = doc.createElement('hr')
        hr.className = 'h84-drop-sep'
        dropdownEl.append(hr)
        continue
      }
      const b = doc.createElement('button')
      b.type = 'button'
      b.className = 'h84-drop-item'
      const lbl = doc.createElement('span')
      lbl.textContent = opt.label
      b.append(lbl)
      if (opt.kbd) {
        const kbd = doc.createElement('span')
        kbd.className = 'h84-drop-kbd'
        kbd.textContent = opt.kbd
        b.append(kbd)
      }
      if (opt.disabled) {
        b.disabled = true
      } else {
        b.addEventListener('click', () => { closeDropdown(); opt.run() })
      }
      dropdownEl.append(b)
    }
    if (item.dataset.align === 'right') {
      dropdownEl.style.left = 'auto'
      dropdownEl.style.right = '2px'
    } else {
      dropdownEl.style.right = 'auto'
      dropdownEl.style.left = `${item.offsetLeft}px`
    }
    dropdownEl.hidden = false
  }

  menubarEl.addEventListener('click', e => {
    const item = e.target.closest('[data-menu]')
    if (!item) return
    sound.click(win)
    if (openMenu === item.dataset.menu) { closeDropdown(); return }
    showDropdownFor(item)
  })

  // Classic Mac menu scrubbing: hover sibling menu title while a menu is open
  menubarEl.addEventListener('pointerover', e => {
    if (!openMenu) return
    const item = e.target.closest('[data-menu]')
    if (!item || item.dataset.menu === openMenu) return
    showDropdownFor(item)
  })

  macWrap.querySelector('[data-desktop]').addEventListener('pointerdown', closeDropdown)

  // --- Hardware Buttons ---
  macWrap.querySelector('.h84-chassis-ctrls').addEventListener('click', e => {
    const btn = e.target.closest('[data-hw]')
    if (!btn) return
    sound.click(win)
    const hw = btn.dataset.hw
    if (hw === 'collapse') setExpanded(false)
    else if (hw === 'sound') applySound(!soundOn)
    else if (hw === 'size') applyChassisSize(chassisSize === 'wide' ? 'standard' : 'wide')
    else if (hw === 'mode') {
      const idx = SCREEN_MODES.findIndex(m => m.id === screenMode)
      const next = SCREEN_MODES[(idx + 1) % SCREEN_MODES.length]
      applyScreenMode(next.id)
      notify(`屏幕模式：${next.label}`)
    }
  })

  // --- Dragging Full Mac Chassis ---
  const macDragHandle = macWrap.querySelector('[data-mac-drag]')
  macDragHandle.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return
    const rect = macWrap.getBoundingClientRect()
    const startX = e.clientX
    const startY = e.clientY
    macWrap.style.right = 'auto'
    macWrap.style.bottom = 'auto'
    macWrap.style.left = `${rect.left}px`
    macWrap.style.top = `${rect.top}px`
    const onMove = ev => {
      const x = Math.max(8, Math.min(win.innerWidth - rect.width - 8, rect.left + ev.clientX - startX))
      const y = Math.max(8, Math.min(win.innerHeight - 60, rect.top + ev.clientY - startY))
      macWrap.style.left = `${x}px`
      macWrap.style.top = `${y}px`
    }
    const onUp = () => {
      win.removeEventListener('pointermove', onMove)
      win.removeEventListener('pointerup', onUp)
      const cur = macWrap.getBoundingClientRect()
      prefs.set('macPos', { x: Math.round(cur.left), y: Math.round(cur.top) })
    }
    win.addEventListener('pointermove', onMove)
    win.addEventListener('pointerup', onUp)
  })

  // --- Viewport Clamp on Resize ---
  function clampToViewport() {
    const vw = win.innerWidth || 1280
    const vh = win.innerHeight || 800
    if (!docked && miniWrap.style.left && miniWrap.style.top) {
      const curL = parseFloat(miniWrap.style.left)
      const curT = parseFloat(miniWrap.style.top)
      if (Number.isFinite(curL) && Number.isFinite(curT)) {
        const w = miniWrap.offsetWidth || 82
        const h = miniWrap.offsetHeight || 88
        const nextL = Math.max(0, Math.min(Math.max(0, vw - w), curL))
        const nextT = Math.max(0, Math.min(Math.max(0, vh - h), curT))
        miniWrap.style.left = `${nextL}px`
        miniWrap.style.top = `${nextT}px`
      }
    }
    if (macWrap.style.left && macWrap.style.top) {
      const curL = parseFloat(macWrap.style.left)
      const curT = parseFloat(macWrap.style.top)
      if (Number.isFinite(curL) && Number.isFinite(curT)) {
        const w = macWrap.offsetWidth || (chassisSize === 'wide' ? 760 : 552)
        const nextL = Math.max(8, Math.min(Math.max(8, vw - w - 8), curL))
        const nextT = Math.max(8, Math.min(Math.max(8, vh - 60), curT))
        macWrap.style.left = `${nextL}px`
        macWrap.style.top = `${nextT}px`
      }
    }
    if (expanded) clampAllWindows()
    if (!bubbleEl.hidden) positionBubble()
  }
  win.addEventListener('resize', clampToViewport)

  // --- Mini Mac Context Menu ---
  function closeCtxMenu() {
    ctxMenuEl.hidden = true
  }

  function openMiniContextMenu(clientX, clientY) {
    const ilSnap = innerLife.getSnapshot()
    const nextMode = SCREEN_MODES[(SCREEN_MODES.findIndex(m => m.id === screenMode) + 1) % SCREEN_MODES.length]
    const items = [
      { label: tr('ctxExpand'), run: () => setExpanded(true) },
      { label: tr('ctxPet'), run: () => petMac() },
      { label: tr('ctxSettings'), run: () => { setExpanded(true); openApp('settings') } },
      { label: `${tr('ctxModePrefix')}${nextMode.label}`, run: () => applyScreenMode(nextMode.id) },
      { label: soundOn ? tr('menuSoundOn') : tr('menuSoundOff'), run: () => applySound(!soundOn) },
      { label: tr('ctxThink'), run: () => triggerInnerLifeTick('ctxmenu') },
      { label: ilSnap.dnd ? tr('ctxDndOn') : tr('ctxDndOff'), run: () => innerLife.setConfig({ dnd: !ilSnap.dnd }) },
      { label: tr('ctxLangSwitch'), run: () => applyLang(lang === 'zh' ? 'en' : 'zh') },
      { label: docked === 'right' ? tr('ctxUndock') : tr('ctxDockRight'), run: () => applyDocked(docked === 'right' ? null : 'right') },
      { label: tr('ctxResetPos'), run: () => resetPosition() },
    ]
    ctxMenuEl.replaceChildren()
    for (const opt of items) {
      const b = doc.createElement('button')
      b.type = 'button'
      b.className = 'h84-drop-item'
      b.textContent = opt.label
      b.addEventListener('click', () => {
        sound.click(win)
        closeCtxMenu()
        opt.run()
      })
      ctxMenuEl.append(b)
    }
    const vw = win.innerWidth || 1280
    const vh = win.innerHeight || 800
    const menuW = 176
    const menuH = items.length * 26 + 8
    const left = Math.max(8, Math.min(vw - menuW - 8, clientX))
    const top = Math.max(8, Math.min(vh - menuH - 8, clientY))
    ctxMenuEl.style.left = `${left}px`
    ctxMenuEl.style.top = `${top}px`
    ctxMenuEl.hidden = false
  }

  miniMacEl.addEventListener('contextmenu', e => {
    e.preventDefault()
    e.stopPropagation()
    sound.click(win)
    openMiniContextMenu(e.clientX, e.clientY)
  })

  const onGlobalPointerDown = e => {
    if (!ctxMenuEl.hidden && !e.composedPath?.().includes(ctxMenuEl)) {
      closeCtxMenu()
    }
  }
  doc.addEventListener('pointerdown', onGlobalPointerDown)

  // --- Global Keyboard Shortcuts (Alt+8 / Cmd|Ctrl+Shift+8, Esc) ---
  const onGlobalKeyDown = e => {
    const isToggle =
      (e.altKey && !e.ctrlKey && !e.metaKey && e.key === '8') ||
      ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === '8' || e.key === '*'))
    if (isToggle) {
      e.preventDefault()
      sound.click(win)
      closeCtxMenu()
      setExpanded(!expanded)
      return
    }
    if (expanded && e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '`' || e.code === 'Backquote')) {
      e.preventDefault()
      sound.click(win)
      cycleWindowFocus()
      return
    }
    if (e.key === 'Escape') {
      if (!ctxMenuEl.hidden) {
        closeCtxMenu()
        return
      }
      if (!expanded) return
      if (!dropdownEl.hidden) {
        closeDropdown()
        return
      }
      if (!alertEl.hidden) {
        alertEl.hidden = true
        return
      }
      if (fileModalEl && !fileModalEl.hidden) {
        closeFileDialog(null)
        return
      }
      const focusedWin = windowsLayerEl.querySelector('.h84-win.is-focused')
      if (focusedWin?.dataset?.app) {
        closeApp(focusedWin.dataset.app)
        return
      }
      setExpanded(false)
    }
  }
  win.addEventListener('keydown', onGlobalKeyDown)

  // --- Dragging Mini Mac + Edge Docking ---
  let miniDragged = false
  miniMacEl.addEventListener('pointerdown', e => {
    miniDragged = false
    const startX = e.clientX
    const startY = e.clientY
    const rect = miniWrap.getBoundingClientRect()
    const onMove = ev => {
      if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 5) return
      miniDragged = true
      applyDocked(null)
      miniWrap.style.right = 'auto'
      miniWrap.style.bottom = 'auto'
      const x = Math.max(0, Math.min(win.innerWidth - rect.width, rect.left + ev.clientX - startX))
      const y = Math.max(0, Math.min(win.innerHeight - rect.height, rect.top + ev.clientY - startY))
      miniWrap.style.left = `${x}px`
      miniWrap.style.top = `${y}px`
    }
    const onUp = () => {
      win.removeEventListener('pointermove', onMove)
      win.removeEventListener('pointerup', onUp)
      if (!miniDragged) return
      const cur = miniWrap.getBoundingClientRect()
      if (cur.left <= 14) {
        applyDocked('left')
      } else if (win.innerWidth - cur.right <= 14) {
        applyDocked('right')
      } else {
        prefs.set('miniPos', { x: Math.round(cur.left), y: Math.round(cur.top) })
      }
    }
    win.addEventListener('pointermove', onMove)
    win.addEventListener('pointerup', onUp)
  })

  function setExpanded(next) {
    expanded = Boolean(next)
    macWrap.hidden = !expanded
    miniWrap.hidden = expanded
    closeCtxMenu()
    if (expanded) {
      if (activeRiskBubble) hideThoughtBubble()
      miniWrap.classList.remove('is-alerting')
      clampToViewport()
      playBoot(false)
      ensureDevGuide().catch(() => {})
      layoutDesktopIcons()
      if (!openWindows.size) openApp('mini-dsh')
    }
  }

  miniMacEl.addEventListener('click', () => {
    if (miniDragged) return
    sound.click(win)
    setExpanded(true)
  })
  miniMacEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setExpanded(true)
    }
  })

  // --- Clock ---
  function tickClock() {
    menuClockEl.textContent = new Date().toTimeString().slice(0, 5)
    if (bridge.getSnapshot().status === 'idle' && IDLE_SCENES[idleSceneIndex] === 'clock') {
      renderMiniScreen(bridge.getSnapshot())
    }
  }
  tickClock()
  const clockTimer = win.setInterval(tickClock, 15000)

  // --- Init ---
  applyScreenMode(screenMode, { persist: false })
  applySound(soundOn, { persist: false })
  applyChassisSize(chassisSize, { persist: false })
  updateWindowsMenuButton()
  applyStaticLabels()
  applyDocked(docked)
  clampToViewport()
  applyHostStatus(bridge.getSnapshot())
  const unsubBridge = bridge.subscribe(applyHostStatus)
  const unsubPrefs = prefs.subscribe((key, val) => {
    if (key === 'screenMode' && val && val !== screenMode) {
      applyScreenMode(val, { persist: false })
    } else if (key === 'sound' && typeof val === 'boolean' && val !== soundOn) {
      applySound(val, { persist: false })
    } else if (key === 'chassisSize' && (val === 'wide' || val === 'standard') && val !== chassisSize) {
      applyChassisSize(val, { persist: false })
    } else if (key === 'lang' && val && normalizeLang(val) !== lang) {
      applyLang(val, { persist: false })
    }
  })

  return {
    host,
    shadow,
    innerLife,
    kernel,
    setExpanded,
    openApp,
    closeApp,
    applyScreenMode,
    applyAmbient,
    applyLang,
    petMac,
    getScreenMode: () => screenMode,
    getLang: () => lang,
    clampToViewport,
    destroy() {
      ambient.stop(win)
      win.clearInterval(clockTimer)
      win.clearInterval(sceneTimer)
      win.clearTimeout(toastTimer)
      win.clearTimeout(bootTimer)
      win.clearTimeout(petBubbleTimer)
      win.removeEventListener('resize', clampToViewport)
      win.removeEventListener('keydown', onGlobalKeyDown)
      doc.removeEventListener('pointerdown', onGlobalPointerDown)
      unsubBridge()
      unsubInnerLife()
      unsubObserver()
      unsubPrefs()
      unsubKernel()
      unsubVfsDesktop()
      innerLife.destroy()
      sidecarObserver.destroy()
      alarmStore.destroy()
      noteStore.destroy?.()
      scrapbookStore.destroy?.()
      for (const id of [...openWindows.keys()]) closeApp(id)
      host.remove()
    },
  }
}
