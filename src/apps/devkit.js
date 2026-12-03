import { sound } from '../sound.js'
import { getLang, t } from '../i18n.js'

function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep)
  if (value && typeof value === 'object') {
    const out = {}
    for (const k of Object.keys(value).sort((a, b) => a.localeCompare(b))) {
      out[k] = sortKeysDeep(value[k])
    }
    return out
  }
  return value
}

export function formatJsonText(raw, { indent = 2, sortKeys = false } = {}) {
  const parsed = JSON.parse(String(raw || ''))
  const target = sortKeys ? sortKeysDeep(parsed) : parsed
  const output = JSON.stringify(target, null, indent)
  const kind = Array.isArray(target)
    ? `Array (${target.length})`
    : (target && typeof target === 'object' ? `Object (${Object.keys(target).length} keys)` : typeof target)
  return { output, kind, bytes: new TextEncoder().encode(output).length }
}

export function encodeBase64Utf8(str) {
  const bytes = new TextEncoder().encode(String(str ?? ''))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

export function decodeBase64Utf8(b64) {
  const clean = String(b64 || '').trim().replace(/-/g, '+').replace(/_/g, '/')
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4)
  const bin = atob(padded)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

export function decodeJwtPayload(token) {
  const raw = String(token || '').trim().replace(/^Bearer\s+/i, '')
  const parts = raw.split('.')
  if (parts.length < 2) throw new Error('Invalid JWT format (expected header.payload.signature)')
  const header = JSON.parse(decodeBase64Utf8(parts[0]))
  const payload = JSON.parse(decodeBase64Utf8(parts[1]))
  const meta = []
  if (typeof payload.iat === 'number') {
    meta.push(`iat: ${new Date(payload.iat * 1000).toISOString()}`)
  }
  if (typeof payload.exp === 'number') {
    const expMs = payload.exp * 1000
    const expired = expMs < Date.now()
    meta.push(`exp: ${new Date(expMs).toISOString()} (${expired ? 'EXPIRED' : 'VALID'})`)
  }
  return { header, payload, meta }
}

export function testRegexMatches(pattern, flags = 'gm', sample = '') {
  const src = String(pattern || '')
  if (!src) return { matches: [], error: '' }
  const cleanFlags = String(flags || '').replace(/[^dgimsuvy]/g, '')
  const re = new RegExp(src, cleanFlags)
  const text = String(sample || '')
  const matches = []
  if (cleanFlags.includes('g')) {
    let m
    let guard = 0
    while ((m = re.exec(text)) !== null && guard < 100) {
      guard++
      matches.push({ match: m[0], index: m.index, groups: m.slice(1) })
      if (m[0] === '') re.lastIndex++
    }
  } else {
    const m = re.exec(text)
    if (m) matches.push({ match: m[0], index: m.index, groups: m.slice(1) })
  }
  return { matches, error: '' }
}

export function convertTimestamp(raw) {
  const s = String(raw || '').trim()
  let ms
  if (!s || s.toLowerCase() === 'now') {
    ms = Date.now()
  } else if (/^-?\d+(\.\d+)?$/.test(s)) {
    const num = Number(s)
    ms = Math.abs(num) < 1e11 ? Math.round(num * 1000) : Math.round(num)
  } else {
    ms = Date.parse(s)
  }
  if (!Number.isFinite(ms)) throw new Error(`Invalid timestamp/date: ${s}`)
  const d = new Date(ms)
  return {
    sec: Math.floor(ms / 1000),
    ms,
    iso: d.toISOString(),
    local: d.toLocaleString(),
  }
}

async function sha256Hex(text) {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('Web Crypto subtle unavailable')
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(String(text ?? '')))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

function makeUuid() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : ((r & 0x3) | 0x8)).toString(16)
  })
}

export function renderDevKitApp(doc, { win, noteStore, notify }) {
  const lang = getLang(win)
  const tr = (key, ...args) => t(lang, 'devkit', key, ...args)

  let activeTab = 'json'
  let codecMode = 'base64'

  const root = doc.createElement('div')
  root.className = 'h84-dk'
  root.innerHTML = `
    <div class="h84-tabs">
      <button type="button" class="h84-tab is-active" data-dktab="json">JSON</button>
      <button type="button" class="h84-tab" data-dktab="codec">Codec</button>
      <button type="button" class="h84-tab" data-dktab="regex">Regex</button>
      <button type="button" class="h84-tab" data-dktab="time">Time</button>
    </div>

    <div class="h84-dk-pane" data-dkpane="json">
      <div class="h84-app-bar">
        <button type="button" class="h84-btn-sm" data-dkact="json-fmt">${tr('jsonFmt')}</button>
        <button type="button" class="h84-btn-sm" data-dkact="json-min">${tr('jsonMin')}</button>
        <button type="button" class="h84-btn-sm" data-dkact="json-sort">${tr('jsonSort')}</button>
        <button type="button" class="h84-btn-sm" data-dkact="json-copy">${tr('copy')}</button>
        <button type="button" class="h84-btn-sm" data-dkact="json-note">${tr('saveNote')}</button>
      </div>
      <textarea class="h84-dk-area" data-json-in spellcheck="false" placeholder="${tr('jsonPh')}"></textarea>
      <div class="h84-dk-status" data-json-status>${tr('jsonReady')}</div>
    </div>

    <div class="h84-dk-pane" data-dkpane="codec" hidden>
      <div class="h84-app-bar">
        <select class="h84-select" data-codec-mode aria-label="Codec mode">
          <option value="base64">Base64 (UTF-8)</option>
          <option value="url">URL Encode</option>
          <option value="jwt">JWT Decode</option>
          <option value="sha256">SHA-256 Hash</option>
        </select>
        <button type="button" class="h84-btn-sm" data-dkact="codec-enc">${tr('encode')}</button>
        <button type="button" class="h84-btn-sm" data-dkact="codec-dec">${tr('decode')}</button>
        <button type="button" class="h84-btn-sm" data-dkact="codec-copy">${tr('copy')}</button>
      </div>
      <textarea class="h84-dk-area h84-dk-half" data-codec-in spellcheck="false" placeholder="${tr('codecPh')}"></textarea>
      <pre class="h84-dk-out" data-codec-out></pre>
    </div>

    <div class="h84-dk-pane" data-dkpane="regex" hidden>
      <div class="h84-dk-row">
        <input type="text" class="h84-input" data-re-pat placeholder="${tr('rePatPh')}" spellcheck="false">
        <input type="text" class="h84-input h84-dk-flags" data-re-flags value="gm" aria-label="Flags" spellcheck="false">
      </div>
      <textarea class="h84-dk-area h84-dk-half" data-re-sample spellcheck="false" placeholder="${tr('reSamplePh')}"></textarea>
      <pre class="h84-dk-out" data-re-out></pre>
    </div>

    <div class="h84-dk-pane" data-dkpane="time" hidden>
      <div class="h84-dk-row">
        <input type="text" class="h84-input" data-ts-in placeholder="${tr('tsPh')}" spellcheck="false">
        <button type="button" class="h84-btn-sm" data-dkact="ts-now">${tr('nowBtn')}</button>
        <button type="button" class="h84-btn-sm" data-dkact="ts-uuid">UUID</button>
      </div>
      <div class="h84-dk-kv" data-ts-out></div>
    </div>
  `

  const jsonIn = root.querySelector('[data-json-in]')
  const jsonStatus = root.querySelector('[data-json-status]')
  const codecSel = root.querySelector('[data-codec-mode]')
  const codecEncBtn = root.querySelector('[data-dkact="codec-enc"]')
  const codecDecBtn = root.querySelector('[data-dkact="codec-dec"]')
  const codecIn = root.querySelector('[data-codec-in]')
  const codecOut = root.querySelector('[data-codec-out]')
  const rePat = root.querySelector('[data-re-pat]')
  const reFlags = root.querySelector('[data-re-flags]')
  const reSample = root.querySelector('[data-re-sample]')
  const reOut = root.querySelector('[data-re-out]')
  const tsIn = root.querySelector('[data-ts-in]')
  const tsOut = root.querySelector('[data-ts-out]')

  function syncCodecButtons() {
    codecMode = codecSel.value
    if (codecMode === 'jwt') {
      codecEncBtn.hidden = true
      codecDecBtn.hidden = false
      codecDecBtn.textContent = tr('decode')
    } else if (codecMode === 'sha256') {
      codecEncBtn.hidden = false
      codecEncBtn.textContent = 'SHA-256'
      codecDecBtn.hidden = true
    } else {
      codecEncBtn.hidden = false
      codecEncBtn.textContent = tr('encode')
      codecDecBtn.hidden = false
      codecDecBtn.textContent = tr('decode')
    }
  }
  syncCodecButtons()

  function runRegex() {
    const pat = rePat.value
    if (!pat) {
      reOut.textContent = tr('reReady')
      return
    }
    try {
      const { matches } = testRegexMatches(pat, reFlags.value, reSample.value)
      if (!matches.length) {
        reOut.textContent = tr('reNoMatch')
        return
      }
      reOut.textContent = [
        tr('reCount', matches.length),
        ...matches.slice(0, 30).map((m, i) => {
          const grp = m.groups.length ? `  groups=[${m.groups.join(', ')}]` : ''
          return `#${i + 1} @${m.index}: ${JSON.stringify(m.match)}${grp}`
        }),
      ].join('\n')
    } catch (err) {
      reOut.textContent = `ERR: ${err?.message || err}`
    }
  }

  function renderTimeRows(raw, uuidOverride = '') {
    tsOut.replaceChildren()
    const rows = []
    if (uuidOverride) {
      rows.push(['UUID v4', uuidOverride])
    } else {
      try {
        const res = convertTimestamp(raw)
        rows.push(
          ['Unix (s)', String(res.sec)],
          ['Unix (ms)', String(res.ms)],
          ['ISO 8601', res.iso],
          ['Local', res.local]
        )
      } catch (err) {
        const errEl = doc.createElement('div')
        errEl.className = 'h84-dk-status'
        errEl.textContent = `ERR: ${err?.message || err}`
        tsOut.append(errEl)
        return
      }
    }
    for (const [k, v] of rows) {
      const row = doc.createElement('div')
      row.className = 'h84-dk-kv-row'
      const keyEl = doc.createElement('span')
      keyEl.className = 'h84-dk-k'
      keyEl.textContent = k
      const valBtn = doc.createElement('button')
      valBtn.type = 'button'
      valBtn.className = 'h84-dk-v'
      valBtn.textContent = v
      valBtn.title = tr('clickCopy')
      valBtn.addEventListener('click', async () => {
        sound.click(win)
        try {
          await win.navigator?.clipboard?.writeText?.(v)
          notify?.(tr('copied'))
        } catch {
          notify?.(tr('noClip'))
        }
      })
      row.append(keyEl, valBtn)
      tsOut.append(row)
    }
  }

  runRegex()
  renderTimeRows('now')

  codecSel.addEventListener('change', () => {
    sound.click(win)
    syncCodecButtons()
  })

  rePat.addEventListener('input', runRegex)
  reFlags.addEventListener('input', runRegex)
  reSample.addEventListener('input', runRegex)
  tsIn.addEventListener('input', () => renderTimeRows(tsIn.value || 'now'))

  root.addEventListener('click', async e => {
    const tab = e.target.closest('[data-dktab]')
    if (tab) {
      sound.click(win)
      activeTab = tab.dataset.dktab
      for (const b of root.querySelectorAll('[data-dktab]')) b.classList.toggle('is-active', b.dataset.dktab === activeTab)
      for (const p of root.querySelectorAll('[data-dkpane]')) p.hidden = p.dataset.dkpane !== activeTab
      return
    }

    const act = e.target.closest('[data-dkact]')?.dataset.dkact
    if (!act) return
    sound.click(win)

    if (act === 'json-fmt' || act === 'json-min' || act === 'json-sort') {
      try {
        const res = formatJsonText(jsonIn.value, {
          indent: act === 'json-min' ? 0 : 2,
          sortKeys: act === 'json-sort',
        })
        jsonIn.value = res.output
        jsonStatus.textContent = `OK · ${res.kind} · ${res.bytes} B`
      } catch (err) {
        jsonStatus.textContent = `ERR: ${err?.message || err}`
      }
    } else if (act === 'json-copy') {
      if (!jsonIn.value.trim()) return
      try {
        await win.navigator?.clipboard?.writeText?.(jsonIn.value)
        notify?.(tr('copied'))
      } catch {
        notify?.(tr('noClip'))
      }
    } else if (act === 'json-note') {
      if (!jsonIn.value.trim()) return
      noteStore?.appendNote?.('DevKit JSON', jsonIn.value.slice(0, 2000))
      notify?.(tr('savedNote'))
    } else if (act === 'codec-enc') {
      try {
        if (codecMode === 'base64') codecOut.textContent = encodeBase64Utf8(codecIn.value)
        else if (codecMode === 'url') codecOut.textContent = encodeURIComponent(codecIn.value)
        else if (codecMode === 'sha256') codecOut.textContent = await sha256Hex(codecIn.value)
      } catch (err) {
        codecOut.textContent = `ERR: ${err?.message || err}`
      }
    } else if (act === 'codec-dec') {
      try {
        if (codecMode === 'base64') codecOut.textContent = decodeBase64Utf8(codecIn.value)
        else if (codecMode === 'url') codecOut.textContent = decodeURIComponent(codecIn.value)
        else if (codecMode === 'jwt') {
          const { header, payload, meta } = decodeJwtPayload(codecIn.value)
          codecOut.textContent = [
            meta.length ? `--- META ---\n${meta.join('\n')}` : '',
            `--- HEADER ---\n${JSON.stringify(header, null, 2)}`,
            `--- PAYLOAD ---\n${JSON.stringify(payload, null, 2)}`,
          ].filter(Boolean).join('\n\n')
        }
      } catch (err) {
        codecOut.textContent = `ERR: ${err?.message || err}`
      }
    } else if (act === 'codec-copy') {
      if (!codecOut.textContent.trim()) return
      try {
        await win.navigator?.clipboard?.writeText?.(codecOut.textContent)
        notify?.(tr('copied'))
      } catch {
        notify?.(tr('noClip'))
      }
    } else if (act === 'ts-now') {
      tsIn.value = String(Math.floor(Date.now() / 1000))
      renderTimeRows(tsIn.value)
    } else if (act === 'ts-uuid') {
      renderTimeRows('', makeUuid())
    }
  })

  return { element: root, destroy() {} }
}
