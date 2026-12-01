import { getPrefs } from '../prefs.js'
import { sound } from '../sound.js'
import { getLang, t } from '../i18n.js'

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

const STATE_KEY = 'alarm.state.v1'

export function createAlarmStore(win, bridge, onRing) {
  const prefs = getPrefs(win)
  const listeners = new Set()
  let timer = null

  const saved = prefs.get(STATE_KEY) || {}
  const initTotal = Number.isFinite(saved.total) && saved.total > 0 ? saved.total : 25 * 60
  let initRunning = Boolean(saved.running)
  let initPaused = Boolean(saved.paused)
  let initEndAt = Number.isFinite(saved.endAt) ? saved.endAt : 0
  let initRemaining = Number.isFinite(saved.remaining) ? Math.max(0, saved.remaining) : initTotal

  if (initRunning && !initPaused) {
    if (initEndAt > Date.now()) {
      initRemaining = Math.max(1, Math.ceil((initEndAt - Date.now()) / 1000))
    } else {
      initRunning = false
      initPaused = false
      initEndAt = 0
      initRemaining = initTotal
    }
  }

  let state = {
    running: initRunning,
    paused: initPaused,
    remaining: initRemaining,
    total: initTotal,
    endAt: initEndAt,
    label: typeof saved.label === 'string' && saved.label ? saved.label : '番茄钟',
    watchComplete: prefs.get('alarm.watchComplete', true),
    watchAttention: prefs.get('alarm.watchAttention', true),
  }

  function persist() {
    prefs.set(STATE_KEY, {
      running: state.running,
      paused: state.paused,
      remaining: state.remaining,
      total: state.total,
      endAt: state.endAt,
      label: state.label,
    })
  }

  function emit() {
    const snap = { ...state }
    for (const fn of listeners) {
      try { fn(snap) } catch {}
    }
  }

  function stopInterval() {
    if (timer) {
      win.clearInterval(timer)
      timer = null
    }
  }

  function tick(now = Date.now()) {
    if (!state.running || state.paused) return
    const nextRemaining = Math.max(0, Math.ceil((state.endAt - now) / 1000))
    if (nextRemaining === state.remaining && nextRemaining > 0) return
    state.remaining = nextRemaining
    if (state.remaining <= 0) {
      stopInterval()
      state.running = false
      state.paused = false
      state.endAt = 0
      persist()
      sound.alarm(win, false)
      onRing?.(`闹钟到点：${state.label}`, 'alarm')
    }
    emit()
  }

  function ensureInterval() {
    stopInterval()
    timer = win.setInterval(() => tick(), 500)
  }

  function start(minutes = 25, label = '倒计时') {
    const secs = Math.max(1, Math.round(Number(minutes) * 60))
    const endAt = Date.now() + secs * 1000
    state = { ...state, running: true, paused: false, remaining: secs, total: secs, endAt, label: label || '倒计时' }
    persist()
    ensureInterval()
    emit()
  }

  function togglePause() {
    if (!state.running) return
    if (!state.paused) {
      state.remaining = Math.max(1, Math.ceil((state.endAt - Date.now()) / 1000))
      state.paused = true
      state.endAt = 0
      stopInterval()
    } else {
      state.paused = false
      state.endAt = Date.now() + state.remaining * 1000
      ensureInterval()
    }
    persist()
    emit()
  }

  function reset() {
    stopInterval()
    state = { ...state, running: false, paused: false, remaining: state.total, endAt: 0 }
    persist()
    emit()
  }

  function setWatch(key, value) {
    const bool = Boolean(value)
    state[key] = bool
    prefs.set(`alarm.${key}`, bool)
    emit()
  }

  if (state.running && !state.paused) {
    ensureInterval()
  }

  const onVisibility = () => {
    if (win.document?.visibilityState === 'visible') tick()
  }
  win.document?.addEventListener?.('visibilitychange', onVisibility)

  const unsubBridge = bridge.onTransition((prev, next, info) => {
    const wasActive = ['thinking', 'working', 'tool', 'busy'].includes(prev)
    if (state.watchComplete && wasActive && next === 'idle') {
      sound.happy(win)
      onRing?.(`外部任务已完成：${info.sessionTitle || '当前会话'}`, 'complete')
    } else if (state.watchAttention && next === 'waiting') {
      sound.happy(win)
      onRing?.(`外部会话等待审批：${info.sessionTitle || '当前会话'}`, 'waiting')
    } else if (state.watchAttention && next === 'error') {
      sound.sad(win)
      onRing?.(`外部会话发生异常：${info.sessionTitle || '当前会话'}`, 'error')
    }
  })

  return {
    getSnapshot: () => ({ ...state }),
    start,
    togglePause,
    reset,
    tick,
    setWatch,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    destroy() {
      stopInterval()
      win.document?.removeEventListener?.('visibilitychange', onVisibility)
      unsubBridge()
      listeners.clear()
    },
  }
}

export function renderAlarmClock(doc, { win, alarmStore, notify }) {
  const lang = getLang(win)
  const tr = (key, ...args) => t(lang, 'alarm', key, ...args)
  const root = doc.createElement('div')
  root.className = 'h84-alarm'
  root.innerHTML = `
    <div class="h84-alarm-face">
      <div class="h84-alarm-clock" data-wall>00:00:00</div>
      <div class="h84-alarm-countdown" data-cd>25:00</div>
      <div class="h84-alarm-label" data-label>番茄钟 · ${tr('standby')}</div>
    </div>
    <div class="h84-app-bar">
      <button type="button" class="h84-btn" data-preset="5">5m</button>
      <button type="button" class="h84-btn" data-preset="15">15m</button>
      <button type="button" class="h84-btn" data-preset="25">25m</button>
      <input type="number" class="h84-input-num" data-custom min="1" max="180" value="10" aria-label="自定义分钟">
      <button type="button" class="h84-btn" data-act="start-custom">${tr('startBtn')}</button>
    </div>
    <div class="h84-app-bar">
      <button type="button" class="h84-btn" data-act="pause">${tr('pauseBtn')}</button>
      <button type="button" class="h84-btn" data-act="reset">${tr('resetBtn')}</button>
      <button type="button" class="h84-btn" data-act="breathe">${tr('breatheBtn')}</button>
      <button type="button" class="h84-btn" data-act="ding">${tr('dingBtn')}</button>
    </div>
    <div class="h84-alarm-watches">
      <label class="h84-check"><input type="checkbox" data-watch="watchComplete"> ${tr('watchComplete')}</label>
      <label class="h84-check"><input type="checkbox" data-watch="watchAttention"> ${tr('watchAttention')}</label>
    </div>
  `

  const wallEl = root.querySelector('[data-wall]')
  const cdEl = root.querySelector('[data-cd]')
  const labelEl = root.querySelector('[data-label]')
  const customInput = root.querySelector('[data-custom]')
  const watchCompleteEl = root.querySelector('[data-watch="watchComplete"]')
  const watchAttentionEl = root.querySelector('[data-watch="watchAttention"]')

  function tickWall() {
    const now = new Date()
    wallEl.textContent = now.toTimeString().slice(0, 8)
  }
  tickWall()
  const wallTimer = win.setInterval(tickWall, 1000)

  let breatheTimer = null
  let breatheLeft = 0

  function stopBreathe() {
    if (breatheTimer) {
      win.clearInterval(breatheTimer)
      breatheTimer = null
    }
    breatheLeft = 0
  }

  function startBreathe() {
    if (breatheTimer) {
      stopBreathe()
      sync()
      return
    }
    breatheLeft = 60
    const renderBreathe = () => {
      const elapsed = 60 - breatheLeft
      const phase = elapsed % 12
      let cue
      if (phase < 4) cue = lang === 'en' ? `INHALE · ${4 - phase}s` : `吸气 · ${4 - phase}s`
      else if (phase < 8) cue = lang === 'en' ? `HOLD · ${8 - phase}s` : `屏息 · ${8 - phase}s`
      else cue = lang === 'en' ? `EXHALE · ${12 - phase}s` : `慢呼 · ${12 - phase}s`
      cdEl.textContent = formatDuration(breatheLeft)
      labelEl.textContent = `☕ ${cue}`
    }
    renderBreathe()
    breatheTimer = win.setInterval(() => {
      breatheLeft -= 1
      if (breatheLeft <= 0) {
        stopBreathe()
        sound.pet(win)
        notify?.(lang === 'en' ? 'Nice breather. Back whenever you are ready.' : '深呼吸完成，肩膀放松了吗？')
        sync()
        return
      }
      renderBreathe()
    }, 1000)
  }

  function sync() {
    if (breatheTimer) return
    const snap = alarmStore.getSnapshot()
    cdEl.textContent = formatDuration(snap.remaining)
    labelEl.textContent = `${snap.label} · ${snap.running ? (snap.paused ? tr('paused') : tr('running')) : tr('standby')}`
    watchCompleteEl.checked = snap.watchComplete
    watchAttentionEl.checked = snap.watchAttention
  }

  const unsub = alarmStore.subscribe(sync)
  sync()

  root.addEventListener('click', e => {
    const preset = e.target.closest('[data-preset]')
    if (preset) {
      sound.click(win)
      stopBreathe()
      const mins = Number(preset.dataset.preset)
      alarmStore.start(mins, lang === 'en' ? `${mins}m Focus` : `${mins} 分钟专注`)
      notify?.(tr('startedToast', mins))
      return
    }
    const btn = e.target.closest('[data-act]')
    if (!btn) return
    const act = btn.dataset.act
    sound.click(win)
    if (act === 'start-custom') {
      stopBreathe()
      const mins = Math.max(1, Number(customInput.value) || 10)
      alarmStore.start(mins, lang === 'en' ? `${mins}m Timer` : `${mins} 分钟倒计时`)
      notify?.(tr('startedToast', mins))
    } else if (act === 'pause') {
      alarmStore.togglePause()
    } else if (act === 'reset') {
      stopBreathe()
      alarmStore.reset()
    } else if (act === 'breathe') {
      startBreathe()
    } else if (act === 'ding') {
      sound.alarm(win, true)
      notify?.(tr('dingToast'))
    }
  })

  root.addEventListener('change', e => {
    const w = e.target.closest('[data-watch]')
    if (!w) return
    alarmStore.setWatch(w.dataset.watch, w.checked)
  })

  return {
    element: root,
    destroy() {
      stopBreathe()
      win.clearInterval(wallTimer)
      unsub()
    },
  }
}
