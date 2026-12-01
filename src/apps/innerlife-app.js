import { sound } from '../sound.js'
import { getLang, t } from '../i18n.js'
import { LLM_PROVIDERS } from '../llm-client.js'

export function renderInnerLifeApp(doc, { win, bridge, innerLife, noteStore, openSidecarWithPrompt, notify }) {
  const lang = getLang(win)
  const tr = (key, ...args) => t(lang, 'innerlife', key, ...args)
  const mtr = (key, ...args) => t(lang, 'miniDsh', key, ...args)

  const providerOptions = Object.values(LLM_PROVIDERS)
    .map(p => `<option value="${p.id}">${p.label[lang] || p.label.zh}</option>`)
    .join('')

  const root = doc.createElement('div')
  root.className = 'h84-innerlife'
  root.innerHTML = `
    <div class="h84-il-head">
      <div class="h84-il-status" data-status>InnerLife</div>
      <div class="h84-app-bar">
        <label class="h84-check"><input type="checkbox" data-enabled> ${tr('autoThink')}</label>
        <label class="h84-check" title="${tr('dndTitle')}"><input type="checkbox" data-dnd> ${tr('dnd')}</label>
        <select class="h84-select" data-persona aria-label="小 Mac 性格">
          <option value="chill">${tr('personaChill')}</option>
          <option value="sharp">${tr('personaSharp')}</option>
          <option value="calm">${tr('personaCalm')}</option>
          <option value="playful">${tr('personaPlayful')}</option>
        </select>
        <button type="button" class="h84-btn" data-act="tick">${tr('tickNow')}</button>
        <button type="button" class="h84-btn" data-act="toggle-cfg">${tr('cfgBtn')}</button>
      </div>
    </div>
    <div class="h84-sidecar-cfg" data-il-cfg hidden>
      <label class="h84-check"><input type="checkbox" data-il-follow> ${tr('followSidecar')}</label>
      <div data-il-fields>
        <label>${mtr('providerLabel')}<select data-il-field="provider">${providerOptions}</select></label>
        <label>${mtr('protocolLabel')}<select data-il-field="protocol">
          <option value="openai">${mtr('protoOpenai')}</option>
          <option value="anthropic">${mtr('protoAnthropic')}</option>
        </select></label>
        <label>${mtr('baseUrlLabel')}<input type="text" data-il-field="baseUrl"></label>
        <label>${mtr('apiKeyLabel')}<input type="password" data-il-field="apiKey" placeholder="sk-..."></label>
        <label>${mtr('modelLabel')}<input type="text" data-il-field="model"></label>
        <label>${mtr('proxyLabel')}<input type="text" data-il-field="proxyUrl" placeholder="${mtr('proxyPlaceholder')}"></label>
        <button type="button" class="h84-btn" data-act="save-cfg">${tr('saveModel')}</button>
      </div>
    </div>
    <div class="h84-tabs">
      <button type="button" class="h84-tab is-active" data-tab="pending">${tr('tabPending')} (<span data-pcount>0</span>)</button>
      <button type="button" class="h84-tab" data-tab="log">${tr('tabLog')}</button>
    </div>
    <div class="h84-il-list" data-pane="pending"></div>
    <div class="h84-il-list" data-pane="log" hidden></div>
  `

  const statusEl = root.querySelector('[data-status]')
  const enabledEl = root.querySelector('[data-enabled]')
  const dndEl = root.querySelector('[data-dnd]')
  const personaEl = root.querySelector('[data-persona]')
  const tickBtn = root.querySelector('[data-act="tick"]')
  const cfgBox = root.querySelector('[data-il-cfg]')
  const followEl = root.querySelector('[data-il-follow]')
  const fieldsBox = root.querySelector('[data-il-fields]')
  const providerSel = root.querySelector('[data-il-field="provider"]')
  const pcountEl = root.querySelector('[data-pcount]')
  const pendingPane = root.querySelector('[data-pane="pending"]')
  const logPane = root.querySelector('[data-pane="log"]')

  let activeTab = 'pending'
  let showCfg = false

  function syncConfigFields(snap) {
    followEl.checked = snap.followSidecar
    fieldsBox.hidden = snap.followSidecar
    const mc = snap.modelConfig || {}
    for (const key of ['provider', 'protocol', 'baseUrl', 'apiKey', 'model', 'proxyUrl']) {
      const el = cfgBox.querySelector(`[data-il-field="${key}"]`)
      if (el) el.value = mc[key] || ''
    }
  }

  function render() {
    const snap = innerLife.getSnapshot()
    if (snap.busy) {
      statusEl.textContent = tr('busyText')
    } else {
      const protoTag = snap.protocol === 'anthropic' ? 'Anthropic' : 'OpenAI'
      const modeDesc = snap.hasApiKey
        ? `${snap.modelName} (${protoTag})`
        : (lang === 'en' ? 'Zero-Key' : '零配置启发')
      statusEl.textContent = lang === 'en'
        ? `InnerLife · ${modeDesc} · Pool ${snap.pending.length}/8 · Inbox ${snap.inboxCount}`
        : `InnerLife · ${modeDesc} · 池 ${snap.pending.length}/8 · 待消化 ${snap.inboxCount}`
    }
    enabledEl.checked = snap.enabled
    dndEl.checked = snap.dnd
    personaEl.value = snap.persona
    tickBtn.disabled = snap.busy
    pcountEl.textContent = String(snap.pending.length)

    if (!showCfg) {
      syncConfigFields(snap)
    }

    pendingPane.replaceChildren()
    if (!snap.pending.length) {
      const empty = doc.createElement('div')
      empty.className = 'h84-empty'
      empty.textContent = snap.hasApiKey ? tr('emptyPendingKey') : tr('emptyPendingZero')
      pendingPane.append(empty)
    } else {
      for (const item of snap.pending) {
        const card = doc.createElement('div')
        card.className = 'h84-il-card'
        const meta = doc.createElement('div')
        meta.className = 'h84-il-meta'
        const time = new Date(item.createdAt).toTimeString().slice(0, 5)
        meta.textContent = `[${item.generationSource === 'model' ? 'AI' : 'LOCAL'} · ${item.source}] ${time}`
        const body = doc.createElement('div')
        body.className = 'h84-il-body'
        body.textContent = item.text
        const acts = doc.createElement('div')
        acts.className = 'h84-il-acts'
        acts.innerHTML = `
          <button type="button" class="h84-btn-sm" data-share-act="fill" data-id="${item.id}">${tr('btnFill')}</button>
          <button type="button" class="h84-btn-sm" data-share-act="chat" data-id="${item.id}">${tr('btnChat')}</button>
          <button type="button" class="h84-btn-sm" data-share-act="note" data-id="${item.id}">${tr('btnNote')}</button>
          <button type="button" class="h84-btn-sm" data-share-act="dismiss" data-id="${item.id}">${tr('btnDismiss')}</button>
        `
        card.append(meta, body, acts)
        pendingPane.append(card)
      }
    }

    logPane.replaceChildren()
    if (!snap.thoughts.length) {
      const empty = doc.createElement('div')
      empty.className = 'h84-empty'
      empty.textContent = tr('emptyLog')
      logPane.append(empty)
    } else {
      for (const tRow of snap.thoughts) {
        const row = doc.createElement('div')
        row.className = 'h84-il-log-row'
        const time = new Date(tRow.at).toTimeString().slice(0, 5)
        row.textContent = `${time} [${tRow.kind}] ${tRow.text}`
        logPane.append(row)
      }
    }
  }

  const unsub = innerLife.subscribe(render)
  render()

  enabledEl.addEventListener('change', () => {
    sound.click(win)
    innerLife.setConfig({ enabled: enabledEl.checked })
    notify?.(enabledEl.checked ? tr('autoOn') : tr('autoOff'))
  })

  dndEl.addEventListener('change', () => {
    sound.click(win)
    innerLife.setConfig({ dnd: dndEl.checked })
    notify?.(dndEl.checked ? tr('dndOn') : tr('dndOff'))
  })

  personaEl.addEventListener('change', () => {
    sound.click(win)
    innerLife.setConfig({ persona: personaEl.value })
  })

  followEl.addEventListener('change', () => {
    sound.click(win)
    const follow = followEl.checked
    fieldsBox.hidden = follow
    innerLife.setModelConfig({ followSidecar: follow })
  })

  providerSel?.addEventListener('change', () => {
    const preset = LLM_PROVIDERS[providerSel.value]
    if (!preset) return
    cfgBox.querySelector('[data-il-field="protocol"]').value = preset.protocol
    cfgBox.querySelector('[data-il-field="baseUrl"]').value = preset.baseUrl
    cfgBox.querySelector('[data-il-field="model"]').value = preset.defaultModel
  })

  root.addEventListener('click', async e => {
    const tab = e.target.closest('[data-tab]')
    if (tab) {
      sound.click(win)
      activeTab = tab.dataset.tab
      for (const b of root.querySelectorAll('[data-tab]')) b.classList.toggle('is-active', b.dataset.tab === activeTab)
      pendingPane.hidden = activeTab !== 'pending'
      logPane.hidden = activeTab !== 'log'
      return
    }
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'toggle-cfg') {
      sound.click(win)
      showCfg = !showCfg
      cfgBox.hidden = !showCfg
      if (showCfg) syncConfigFields(innerLife.getSnapshot())
      return
    }
    if (act === 'save-cfg') {
      sound.click(win)
      const patch = { followSidecar: false }
      for (const key of ['provider', 'protocol', 'baseUrl', 'apiKey', 'model', 'proxyUrl']) {
        const el = cfgBox.querySelector(`[data-il-field="${key}"]`)
        if (el) patch[key] = el.value.trim()
      }
      innerLife.setModelConfig(patch)
      showCfg = false
      cfgBox.hidden = true
      notify?.(tr('savedModel'))
      return
    }
    if (act === 'tick') {
      sound.click(win)
      const msgs = bridge.getConversationMessages?.() || []
      const draft = bridge.getHostDraft?.().trim()
      if (!innerLife.getSnapshot().inboxCount) {
        const tail = msgs.slice(-2).map(m => `${m.role === 'user' ? (lang === 'en' ? 'User' : '用户') : (lang === 'en' ? 'Assistant' : '助手')}: ${m.text.slice(0, 260)}`).join('\n')
        if (tail) innerLife.pushInbox('afterthought', tail)
        else if (draft) innerLife.pushInbox('draft', draft)
      }
      const res = await innerLife.tick({ manual: true, reason: 'manual' })
      if (res?.outcome === 'no_material') notify?.(res.message)
      else if (res?.outcome === 'no_share') notify?.(tr('noShare'))
      else if (res?.outcome === 'dedup') notify?.(tr('dupShare'))
      else if (res?.outcome === 'shared') notify?.(tr('newShare'))
      return
    }
    const actBtn = e.target.closest('[data-share-act]')
    if (!actBtn) return
    sound.click(win)
    const id = actBtn.dataset.id
    const shareAct = actBtn.dataset.shareAct
    const item = innerLife.getSnapshot().pending.find(p => p.id === id)
    if (!item) return
    if (shareAct === 'fill') {
      const ok = bridge.fillHostDraft(item.text, { replace: false })
      if (ok) innerLife.markUsed(id)
      notify?.(ok ? tr('filled') : tr('noInput'))
    } else if (shareAct === 'chat') {
      innerLife.markUsed(id)
      const prompt = lang === 'en'
        ? `Regarding your thought: "${item.text}" — unpack how we should apply or adjust this.`
        : `关于你刚才琢磨的这点：「${item.text}」——展开说说具体怎么改？`
      openSidecarWithPrompt?.(prompt, { autoSend: true })
    } else if (shareAct === 'note') {
      noteStore.appendNote('InnerLife', item.text)
      innerLife.markUsed(id)
      notify?.(tr('savedNote'))
    } else if (shareAct === 'dismiss') {
      innerLife.dismiss(id)
    }
  })

  return { element: root, destroy: unsub }
}
