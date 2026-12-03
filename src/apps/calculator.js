import { sound } from '../sound.js'
import { getLang, t } from '../i18n.js'

function formatDisplayNumber(n, base) {
  if (!Number.isFinite(n)) return 'ERR'
  if (base === 16) return Math.trunc(n).toString(16).toUpperCase()
  if (base === 2) return Math.trunc(n).toString(2)
  const rounded = Math.round(n * 1e10) / 1e10
  return String(rounded)
}

function parseDisplayNumber(str, base) {
  if (!str || str === 'ERR') return 0
  if (base === 10) return Number(str) || 0
  return parseInt(str, base) || 0
}

export function createCalculatorEngine() {
  let display = '0'
  let acc = null
  let pendingOp = null
  let resetNext = false
  let base = 10 // 10 | 16 | 2

  function applyOp(a, b, op) {
    if (op === '+') return a + b
    if (op === '-') return a - b
    if (op === '*') return a * b
    if (op === '/') return b === 0 ? NaN : (base === 10 ? a / b : Math.trunc(a / b))
    return b
  }

  function currentNumber() {
    return parseDisplayNumber(display, base)
  }

  function setBase(nextBase) {
    if (![10, 16, 2].includes(nextBase) || nextBase === base) return
    const val = currentNumber()
    base = nextBase
    display = formatDisplayNumber(val, base)
    resetNext = false
  }

  function inputDigit(d) {
    const ch = String(d).toUpperCase()
    if (base === 2 && !/^[01]$/.test(ch)) return
    if (base === 10 && !/^[0-9]$/.test(ch)) return
    if (base === 16 && !/^[0-9A-F]$/.test(ch)) return
    if (display === 'ERR' || resetNext) {
      display = ch
      resetNext = false
    } else if (display === '0') {
      display = ch
    } else if (display.length < 16) {
      display += ch
    }
  }

  function inputDot() {
    if (base !== 10) return
    if (display === 'ERR' || resetNext) {
      display = '0.'
      resetNext = false
      return
    }
    if (!display.includes('.')) display += '.'
  }

  function inputOp(op) {
    if (display === 'ERR') return
    const cur = currentNumber()
    if (acc === null) {
      acc = cur
    } else if (pendingOp && !resetNext) {
      acc = applyOp(acc, cur, pendingOp)
      display = formatDisplayNumber(acc, base)
    }
    pendingOp = op
    resetNext = true
  }

  function evaluate() {
    if (display === 'ERR') return
    if (acc === null || !pendingOp) return
    const cur = currentNumber()
    const res = applyOp(acc, cur, pendingOp)
    display = formatDisplayNumber(res, base)
    acc = null
    pendingOp = null
    resetNext = true
  }

  function clear() {
    display = '0'
    acc = null
    pendingOp = null
    resetNext = false
  }

  function backspace() {
    if (display === 'ERR' || resetNext) {
      display = '0'
      resetNext = false
      return
    }
    display = display.length > 1 ? display.slice(0, -1) : '0'
    if (display === '-') display = '0'
  }

  function negate() {
    if (display === 'ERR') return
    const val = -currentNumber()
    display = formatDisplayNumber(val, base)
  }

  function percent() {
    if (base !== 10 || display === 'ERR') return
    display = formatDisplayNumber(currentNumber() / 100, 10)
  }

  function getSnapshot() {
    const val = currentNumber()
    const intVal = Number.isFinite(val) ? Math.trunc(val) : 0
    return {
      display,
      base,
      pendingOp,
      expr: acc !== null && pendingOp ? `${formatDisplayNumber(acc, base)} ${pendingOp}` : '',
      dec: Number.isFinite(val) ? formatDisplayNumber(val, 10) : 'ERR',
      hex: Number.isFinite(val) ? intVal.toString(16).toUpperCase() : 'ERR',
      bin: Number.isFinite(val) ? intVal.toString(2) : 'ERR',
    }
  }

  return {
    getSnapshot,
    setBase,
    inputDigit,
    inputDot,
    inputOp,
    evaluate,
    clear,
    backspace,
    negate,
    percent,
  }
}

export function renderCalculatorApp(doc, { win, notify }) {
  const lang = getLang(win)
  const tr = key => t(lang, 'calculator', key)
  const calc = createCalculatorEngine()

  const root = doc.createElement('div')
  root.className = 'h84-calc'
  root.tabIndex = 0
  root.innerHTML = `
    <div class="h84-calc-screen" data-act="copy" title="${tr('copyHint')}">
      <div class="h84-calc-expr" data-expr></div>
      <div class="h84-calc-val" data-val>0</div>
    </div>
    <div class="h84-calc-bases">
      <button type="button" class="h84-btn-sm is-active" data-base="10">DEC</button>
      <button type="button" class="h84-btn-sm" data-base="16">HEX</button>
      <button type="button" class="h84-btn-sm" data-base="2">BIN</button>
    </div>
    <div class="h84-calc-radix" data-radix></div>
    <div class="h84-calc-hex" data-hex-row hidden>
      <button type="button" class="h84-calc-key" data-digit="A">A</button>
      <button type="button" class="h84-calc-key" data-digit="B">B</button>
      <button type="button" class="h84-calc-key" data-digit="C">C</button>
      <button type="button" class="h84-calc-key" data-digit="D">D</button>
      <button type="button" class="h84-calc-key" data-digit="E">E</button>
      <button type="button" class="h84-calc-key" data-digit="F">F</button>
    </div>
    <div class="h84-calc-grid">
      <button type="button" class="h84-calc-key" data-fn="clear">C</button>
      <button type="button" class="h84-calc-key" data-fn="back">&#x232b;</button>
      <button type="button" class="h84-calc-key" data-fn="neg">&plusmn;</button>
      <button type="button" class="h84-calc-key is-op" data-op="/">&divide;</button>

      <button type="button" class="h84-calc-key" data-digit="7">7</button>
      <button type="button" class="h84-calc-key" data-digit="8">8</button>
      <button type="button" class="h84-calc-key" data-digit="9">9</button>
      <button type="button" class="h84-calc-key is-op" data-op="*">&times;</button>

      <button type="button" class="h84-calc-key" data-digit="4">4</button>
      <button type="button" class="h84-calc-key" data-digit="5">5</button>
      <button type="button" class="h84-calc-key" data-digit="6">6</button>
      <button type="button" class="h84-calc-key is-op" data-op="-">&minus;</button>

      <button type="button" class="h84-calc-key" data-digit="1">1</button>
      <button type="button" class="h84-calc-key" data-digit="2">2</button>
      <button type="button" class="h84-calc-key" data-digit="3">3</button>
      <button type="button" class="h84-calc-key is-op" data-op="+">+</button>

      <button type="button" class="h84-calc-key is-wide" data-digit="0">0</button>
      <button type="button" class="h84-calc-key" data-fn="dot">.</button>
      <button type="button" class="h84-calc-key is-eq" data-fn="eq">=</button>
    </div>
  `

  const exprEl = root.querySelector('[data-expr]')
  const valEl = root.querySelector('[data-val]')
  const radixEl = root.querySelector('[data-radix]')
  const hexRow = root.querySelector('[data-hex-row]')

  function render() {
    const snap = calc.getSnapshot()
    exprEl.textContent = snap.expr
    valEl.textContent = snap.display
    radixEl.textContent = `DEC ${snap.dec} · HEX 0x${snap.hex} · BIN ${snap.bin.slice(-12)}`
    hexRow.hidden = snap.base !== 16

    for (const b of root.querySelectorAll('[data-base]')) {
      b.classList.toggle('is-active', Number(b.dataset.base) === snap.base)
    }
    for (const btn of root.querySelectorAll('[data-digit]')) {
      const d = btn.dataset.digit
      const disabled = (snap.base === 2 && d !== '0' && d !== '1') || (snap.base === 10 && /[A-F]/.test(d))
      btn.disabled = disabled
    }
    root.querySelector('[data-fn="dot"]').disabled = snap.base !== 10
  }

  render()

  root.addEventListener('click', async e => {
    const baseBtn = e.target.closest('[data-base]')
    if (baseBtn) {
      sound.click(win)
      calc.setBase(Number(baseBtn.dataset.base))
      render()
      return
    }
    const digitBtn = e.target.closest('[data-digit]')
    if (digitBtn && !digitBtn.disabled) {
      sound.click(win)
      calc.inputDigit(digitBtn.dataset.digit)
      render()
      return
    }
    const opBtn = e.target.closest('[data-op]')
    if (opBtn) {
      sound.click(win)
      calc.inputOp(opBtn.dataset.op)
      render()
      return
    }
    const fnBtn = e.target.closest('[data-fn]')
    if (fnBtn && !fnBtn.disabled) {
      sound.click(win)
      const fn = fnBtn.dataset.fn
      if (fn === 'clear') calc.clear()
      else if (fn === 'back') calc.backspace()
      else if (fn === 'neg') calc.negate()
      else if (fn === 'dot') calc.inputDot()
      else if (fn === 'eq') calc.evaluate()
      render()
      return
    }
    if (e.target.closest('[data-act="copy"]')) {
      sound.click(win)
      try {
        await win.navigator?.clipboard?.writeText?.(calc.getSnapshot().display)
        notify?.(tr('copied'))
      } catch {}
    }
  })

  root.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const k = e.key
    if (/^[0-9a-fA-F]$/.test(k)) {
      e.preventDefault()
      calc.inputDigit(k)
      sound.click(win)
      render()
    } else if (k === '.') {
      e.preventDefault()
      calc.inputDot()
      render()
    } else if (['+', '-', '*', '/'].includes(k)) {
      e.preventDefault()
      calc.inputOp(k)
      sound.click(win)
      render()
    } else if (k === 'Enter' || k === '=') {
      e.preventDefault()
      calc.evaluate()
      sound.click(win)
      render()
    } else if (k === 'Backspace') {
      e.preventDefault()
      calc.backspace()
      render()
    } else if (k === 'Escape' || k.toLowerCase() === 'c') {
      if (k === 'Escape') e.stopPropagation()
      e.preventDefault()
      calc.clear()
      render()
    } else if (k === '%') {
      e.preventDefault()
      calc.percent()
      render()
    }
  })

  return { element: root, destroy() {} }
}
