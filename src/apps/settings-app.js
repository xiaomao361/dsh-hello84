import { getPrefs } from '../prefs.js'
import { sound, ambient } from '../sound.js'
import { getLang, t } from '../i18n.js'
import { syncSidecarForm } from './mini-dsh.js'
import { DEFAULT_SIDECAR_CONFIG, LLM_PROVIDERS, requestChatCompletion, resolveProtocol } from '../llm-client.js'
import { runKernelProbe, formatKernelProbeReport } from '../kernel/probe.js'

const CONFIG_KEY = 'minidsh.config.v1'

export function renderSettingsApp(doc, { win, innerLife, kernel, desktopApi, fetchImpl, getScreenMode, initialTab, notify }) {
  const prefs = getPrefs(win)
  let lang = getLang(win)
  const tr = (key, ...args) => t(lang, 'settings', key, ...args)

  const cfg = { ...DEFAULT_SIDECAR_CONFIG, ...(prefs.get(CONFIG_KEY) || {}) }
  cfg.protocol = resolveProtocol(cfg)
  const ilSnap = innerLife.getSnapshot()
  const ilMc = { ...DEFAULT_SIDECAR_CONFIG, ...(ilSnap.modelConfig || {}) }
  ilMc.protocol = resolveProtocol(ilMc)

  let activeTab = ['general', 'model', 'innerlife', 'system'].includes(initialTab) ? initialTab : 'general'
  let curMode = getScreenMode?.() || prefs.get('screenMode', 'classic')
  let curAmbient = ambient.getMode(win) || prefs.get('ambientMode', 'off')

  const makeProviderOptions = selectedId => Object.values(LLM_PROVIDERS)
    .map(p => `<option value="${p.id}" ${selectedId === p.id ? 'selected' : ''}></option>`)
    .join('')

  const root = doc.createElement('div')
  root.className = 'h84-settings'
  root.innerHTML = `
    <div class="h84-tabs">
      <button type="button" class="h84-tab" data-stab="general" data-i18n="settings.tabGeneral"></button>
      <button type="button" class="h84-tab" data-stab="model" data-i18n="settings.tabModel"></button>
      <button type="button" class="h84-tab" data-stab="innerlife" data-i18n="settings.tabInnerLife"></button>
      <button type="button" class="h84-tab" data-stab="system">OS</button>
    </div>

    <div class="h84-set-pane" data-spane="general">
      <div class="h84-set-group">
        <div class="h84-set-label" data-i18n="settings.langLabel"></div>
        <div class="h84-app-bar">
          <button type="button" class="h84-btn" data-set-lang="zh">中文</button>
          <button type="button" class="h84-btn" data-set-lang="en">English</button>
        </div>
      </div>

      <div class="h84-set-group">
        <div class="h84-set-label" data-i18n="settings.crtLabel"></div>
        <div class="h84-app-bar">
          <button type="button" class="h84-btn ${curMode === 'classic' ? 'is-active' : ''}" data-set-mode="classic">Classic</button>
          <button type="button" class="h84-btn ${curMode === 'green' ? 'is-active' : ''}" data-set-mode="green">CRT Green</button>
          <button type="button" class="h84-btn ${curMode === 'amber' ? 'is-active' : ''}" data-set-mode="amber">CRT Amber</button>
        </div>
      </div>

      <div class="h84-set-group">
        <div class="h84-set-label" data-i18n="settings.ambientLabel"></div>
        <div class="h84-app-bar">
          <button type="button" class="h84-btn ${curAmbient === 'off' ? 'is-active' : ''}" data-set-amb="off" data-i18n="settings.ambientOff"></button>
          <button type="button" class="h84-btn ${curAmbient === 'rain' ? 'is-active' : ''}" data-set-amb="rain" data-i18n="settings.ambientRain"></button>
          <button type="button" class="h84-btn ${curAmbient === 'tape' ? 'is-active' : ''}" data-set-amb="tape" data-i18n="settings.ambientTape"></button>
          <button type="button" class="h84-btn ${curAmbient === 'crt' ? 'is-active' : ''}" data-set-amb="crt" data-i18n="settings.ambientCrt"></button>
        </div>
        <div class="h84-set-hint" data-i18n="settings.ambientHint"></div>
      </div>

      <div class="h84-set-checks">
        <label class="h84-check"><input type="checkbox" data-set-sound ${prefs.get('sound', false) === true ? 'checked' : ''}> <span data-i18n="settings.soundLabel"></span></label>
        <label class="h84-check"><input type="checkbox" data-set-skipboot ${prefs.get('skipBoot', false) === true ? 'checked' : ''}> <span data-i18n="settings.skipBootLabel"></span></label>
      </div>

      <div class="h84-app-bar">
        <button type="button" class="h84-btn" data-set-act="reset-pos" data-i18n="settings.resetPosBtn"></button>
      </div>
    </div>

    <div class="h84-set-pane" data-spane="model" hidden>
      <div class="h84-set-hint" data-i18n="settings.modelHint"></div>
      <div class="h84-sidecar-cfg" data-set-model-form>
        <label><span data-i18n="miniDsh.providerLabel"></span><select data-mfield="provider">${makeProviderOptions(cfg.provider)}</select></label>
        <label><span data-i18n="miniDsh.protocolLabel"></span><select data-mfield="protocol">
          <option value="openai" ${cfg.protocol === 'openai' ? 'selected' : ''} data-i18n="miniDsh.protoOpenai"></option>
          <option value="anthropic" ${cfg.protocol === 'anthropic' ? 'selected' : ''} data-i18n="miniDsh.protoAnthropic"></option>
        </select></label>
        <label><span data-i18n="miniDsh.baseUrlLabel"></span><input type="text" data-mfield="baseUrl"></label>
        <label><span data-i18n="miniDsh.apiKeyLabel"></span><input type="password" data-mfield="apiKey" placeholder="sk-..."></label>
        <label><span data-i18n="miniDsh.modelLabel"></span><input type="text" data-mfield="model"></label>
        <label><span data-i18n="miniDsh.proxyLabel"></span><input type="text" data-mfield="proxyUrl"></label>
      </div>
      <div class="h84-app-bar">
        <button type="button" class="h84-btn" data-set-act="save-model" data-i18n="miniDsh.saveCfg"></button>
        <button type="button" class="h84-btn" data-set-act="test-model" data-i18n="settings.testBtn"></button>
      </div>
      <div class="h84-set-hint" data-test-status></div>

      <div class="h84-set-divider"></div>
      <label class="h84-check">
        <input type="checkbox" data-il-follow ${ilSnap.followSidecar ? 'checked' : ''}>
        <span data-i18n="innerlife.followSidecar"></span>
      </label>
      <div class="h84-sidecar-cfg" data-il-model-form ${ilSnap.followSidecar ? 'hidden' : ''}>
        <label><span data-i18n="miniDsh.providerLabel"></span><select data-il-field="provider">${makeProviderOptions(ilMc.provider)}</select></label>
        <label><span data-i18n="miniDsh.protocolLabel"></span><select data-il-field="protocol">
          <option value="openai" ${ilMc.protocol === 'openai' ? 'selected' : ''} data-i18n="miniDsh.protoOpenai"></option>
          <option value="anthropic" ${ilMc.protocol === 'anthropic' ? 'selected' : ''} data-i18n="miniDsh.protoAnthropic"></option>
        </select></label>
        <label><span data-i18n="miniDsh.baseUrlLabel"></span><input type="text" data-il-field="baseUrl"></label>
        <label><span data-i18n="miniDsh.apiKeyLabel"></span><input type="password" data-il-field="apiKey" placeholder="sk-..."></label>
        <label><span data-i18n="miniDsh.modelLabel"></span><input type="text" data-il-field="model"></label>
        <label><span data-i18n="miniDsh.proxyLabel"></span><input type="text" data-il-field="proxyUrl"></label>
        <div class="h84-app-bar">
          <button type="button" class="h84-btn" data-set-act="save-il-model" data-i18n="innerlife.saveModel"></button>
          <button type="button" class="h84-btn" data-set-act="test-il-model" data-i18n="settings.testBtn"></button>
        </div>
      </div>
    </div>

    <div class="h84-set-pane" data-spane="innerlife" hidden>
      <div class="h84-set-checks">
        <label class="h84-check"><input type="checkbox" data-il-enabled ${ilSnap.enabled ? 'checked' : ''}> <span data-i18n="settings.ilAuto"></span></label>
        <label class="h84-check"><input type="checkbox" data-il-bg-model ${ilSnap.allowBackgroundModel ? 'checked' : ''}> <span data-i18n="innerlife.allowBgModel"></span></label>
        <label class="h84-check"><input type="checkbox" data-il-dnd ${ilSnap.dnd ? 'checked' : ''}> <span data-i18n="settings.ilDnd"></span></label>
      </div>
      <div class="h84-sidecar-cfg">
        <label><span data-i18n="settings.ilPersona"></span><select data-il-persona>
          <option value="chill" ${ilSnap.persona === 'chill' ? 'selected' : ''} data-i18n="innerlife.personaChill"></option>
          <option value="sharp" ${ilSnap.persona === 'sharp' ? 'selected' : ''} data-i18n="innerlife.personaSharp"></option>
          <option value="calm" ${ilSnap.persona === 'calm' ? 'selected' : ''} data-i18n="innerlife.personaCalm"></option>
          <option value="playful" ${ilSnap.persona === 'playful' ? 'selected' : ''} data-i18n="innerlife.personaPlayful"></option>
        </select></label>
        <label><span data-i18n="settings.ilCooldown"></span><input type="number" min="1" max="120" data-il-cooldown value="${ilSnap.cooldownMinutes}"></label>
      </div>
      <div class="h84-app-bar">
        <button type="button" class="h84-btn" data-set-act="save-il" data-i18n="miniDsh.saveCfg"></button>
      </div>
    </div>

    <div class="h84-set-pane" data-spane="system" hidden>
      <div class="h84-set-group">
        <div class="h84-set-label">Hello '84 OS Microkernel</div>
        <div class="h84-set-hint" data-os-summary>Loading OS stats...</div>
        <div class="h84-app-bar">
          <button type="button" class="h84-btn" data-set-act="os-probe">Kernel Probe</button>
          <button type="button" class="h84-btn" data-set-act="os-finder">Finder</button>
          <button type="button" class="h84-btn" data-set-act="os-store">SoftDisk</button>
        </div>
        <pre data-os-probe-out hidden style="font-size:10px;max-height:110px;overflow:auto;border:1px solid var(--h84-fg);padding:4px;margin:4px 0;"></pre>
      </div>
      <div class="h84-set-group">
        <div class="h84-set-label">.h84 Permissions Audit</div>
        <div data-os-perms style="display:flex;flex-direction:column;gap:4px;font-size:10px;"></div>
      </div>
    </div>
  `

  const formBox = root.querySelector('[data-set-model-form]')
  const ilFormBox = root.querySelector('[data-il-model-form]')
  const ilFollowEl = root.querySelector('[data-il-follow]')
  for (const key of ['baseUrl', 'apiKey', 'model', 'proxyUrl']) {
    const el = formBox.querySelector(`[data-mfield="${key}"]`)
    if (el) el.value = cfg[key] || ''
    const ilEl = ilFormBox.querySelector(`[data-il-field="${key}"]`)
    if (ilEl) ilEl.value = ilMc[key] || ''
  }

  const testStatusEl = root.querySelector('[data-test-status]')
  const providerSel = formBox.querySelector('[data-mfield="provider"]')
  const ilProviderSel = ilFormBox.querySelector('[data-il-field="provider"]')

  async function refreshOsPane() {
    const sumEl = root.querySelector('[data-os-summary]')
    const permsEl = root.querySelector('[data-os-perms]')
    if (!sumEl || !permsEl || !kernel) return
    try {
      const [backend, homeList, apps, bins] = await Promise.all([
        kernel.vfs.backendName(),
        kernel.vfs.list('/home'),
        kernel.apps.listApps(),
        kernel.proc.listBins(),
      ])
      sumEl.textContent = `VFS: ${backend.toUpperCase()} · /home: ${homeList.length} · .h84 apps: ${apps.length} · /bin/*.wasm: ${bins.length}`
      permsEl.replaceChildren()
      if (!apps.length) {
        permsEl.textContent = lang === 'en' ? '(No .h84 apps installed)' : '（暂未安装 .h84 应用）'
        return
      }
      for (const app of apps) {
        const row = doc.createElement('div')
        row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;border:1px dotted var(--h84-fg);padding:3px 5px;gap:6px;'
        const info = doc.createElement('span')
        info.textContent = `${app.name} [${(app.permissions || []).join(', ')}]`
        const rm = doc.createElement('button')
        rm.type = 'button'
        rm.className = 'h84-btn'
        rm.textContent = lang === 'en' ? 'Remove' : '卸载'
        rm.addEventListener('click', async () => {
          await kernel.apps.removeApp(app.id)
          refreshOsPane()
        })
        row.append(info, rm)
        permsEl.append(row)
      }
    } catch {}
  }

  function selectTab(nextTab) {
    if (!['general', 'model', 'innerlife', 'system'].includes(nextTab)) return
    activeTab = nextTab
    for (const b of root.querySelectorAll('[data-stab]')) b.classList.toggle('is-active', b.dataset.stab === activeTab)
    for (const p of root.querySelectorAll('[data-spane]')) p.hidden = p.dataset.spane !== activeTab
    if (activeTab === 'system') refreshOsPane()
  }

  function setLanguage(next) {
    lang = next
    for (const el of root.querySelectorAll('[data-i18n]')) {
      const [section, key] = el.dataset.i18n.split('.')
      el.textContent = t(lang, section, key)
    }
    for (const sel of [providerSel, ilProviderSel]) {
      for (const option of sel.options) {
        option.textContent = LLM_PROVIDERS[option.value].label[lang]
      }
    }
    const proxyPh = t(lang, 'miniDsh', 'proxyPlaceholder')
    formBox.querySelector('[data-mfield="proxyUrl"]').placeholder = proxyPh
    ilFormBox.querySelector('[data-il-field="proxyUrl"]').placeholder = proxyPh
    for (const button of root.querySelectorAll('[data-set-lang]')) {
      button.classList.toggle('is-active', button.dataset.setLang === lang)
    }
  }

  selectTab(activeTab)
  setLanguage(lang)

  const unsubscribePrefs = prefs.subscribe((key, incoming) => {
    if (key === CONFIG_KEY && incoming && typeof incoming === 'object') {
      syncSidecarForm(formBox, 'data-mfield', cfg, incoming)
    }
  })

  const unsubscribeIl = innerLife.subscribe(snap => {
    const enEl = root.querySelector('[data-il-enabled]')
    const bgEl = root.querySelector('[data-il-bg-model]')
    const dndEl = root.querySelector('[data-il-dnd]')
    if (enEl) enEl.checked = snap.enabled
    if (bgEl) bgEl.checked = Boolean(snap.allowBackgroundModel)
    if (dndEl) dndEl.checked = Boolean(snap.dnd)
    if (ilFollowEl) {
      ilFollowEl.checked = snap.followSidecar
      ilFormBox.hidden = snap.followSidecar
    }
  })

  function wireProviderPreset(sel, box, attr) {
    sel?.addEventListener('change', () => {
      const preset = LLM_PROVIDERS[sel.value]
      if (!preset) return
      box.querySelector(`[${attr}="protocol"]`).value = preset.protocol
      box.querySelector(`[${attr}="baseUrl"]`).value = preset.baseUrl
      box.querySelector(`[${attr}="model"]`).value = preset.defaultModel
    })
  }
  wireProviderPreset(providerSel, formBox, 'data-mfield')
  wireProviderPreset(ilProviderSel, ilFormBox, 'data-il-field')

  function readForm(box, attr) {
    const next = { ...DEFAULT_SIDECAR_CONFIG }
    for (const key of ['provider', 'protocol', 'baseUrl', 'apiKey', 'model', 'proxyUrl']) {
      const el = box.querySelector(`[${attr}="${key}"]`)
      if (el) next[key] = el.value.trim()
    }
    next.protocol = resolveProtocol(next)
    return next
  }

  function extractAssistantTestText(msg) {
    if (!msg || (msg.role && msg.role !== 'assistant')) return ''
    if (typeof msg.content === 'string' && msg.content.trim()) {
      return msg.content.trim()
    }
    if (Array.isArray(msg.content)) {
      const joined = msg.content
        .map(part => (typeof part === 'string' ? part : (part?.text || '')))
        .join('')
        .trim()
      if (joined) return joined
    }
    const reasoning = typeof msg.reasoning_content === 'string'
      ? msg.reasoning_content.trim()
      : (typeof msg.reasoning === 'string' ? msg.reasoning.trim() : '')
    if (reasoning) return `reasoning: ${reasoning}`
    return ''
  }

  async function runConnectionTest(config) {
    testStatusEl.textContent = tr('testing')
    try {
      const { msg } = await requestChatCompletion({
        config,
        messages: [{ role: 'user', content: 'Reply OK.' }],
        temperature: 0,
        maxTokens: 128,
        stream: false,
        fetchImpl: fetchImpl || win.fetch?.bind(win) || globalThis.fetch,
      })
      const reply = extractAssistantTestText(msg)
      if (!reply) {
        throw new Error(lang === 'en' ? 'The API returned no assistant text.' : '接口未返回有效的助手文本。')
      }
      testStatusEl.textContent = `${tr('testOk')} (${reply.slice(0, 40)})`
    } catch (err) {
      testStatusEl.textContent = `ERR: ${err?.message || err}`
    }
  }

  ilFollowEl?.addEventListener('change', () => {
    sound.click(win)
    const follow = ilFollowEl.checked
    ilFormBox.hidden = follow
    innerLife.setModelConfig({ followSidecar: follow })
  })

  root.querySelector('[data-set-sound]')?.addEventListener('change', e => {
    desktopApi?.applySound?.(e.target.checked)
    sound.click(win)
  })

  root.querySelector('[data-set-skipboot]')?.addEventListener('change', e => {
    sound.click(win)
    prefs.set('skipBoot', e.target.checked)
    notify?.(tr('saved'))
  })

  root.addEventListener('click', async e => {
    const tab = e.target.closest('[data-stab]')
    if (tab) {
      sound.click(win)
      selectTab(tab.dataset.stab)
      return
    }

    const langBtn = e.target.closest('[data-set-lang]')
    if (langBtn) {
      sound.click(win)
      desktopApi?.applyLang?.(langBtn.dataset.setLang)
      return
    }

    const modeBtn = e.target.closest('[data-set-mode]')
    if (modeBtn) {
      sound.click(win)
      curMode = modeBtn.dataset.setMode
      desktopApi?.applyScreenMode?.(curMode)
      for (const b of root.querySelectorAll('[data-set-mode]')) b.classList.toggle('is-active', b.dataset.setMode === curMode)
      return
    }

    const ambBtn = e.target.closest('[data-set-amb]')
    if (ambBtn) {
      sound.click(win)
      curAmbient = ambBtn.dataset.setAmb
      desktopApi?.applyAmbient?.(curAmbient)
      for (const b of root.querySelectorAll('[data-set-amb]')) b.classList.toggle('is-active', b.dataset.setAmb === curAmbient)
      return
    }

    const act = e.target.closest('[data-set-act]')?.dataset.setAct
    if (!act) return
    sound.click(win)

    if (act === 'reset-pos') {
      desktopApi?.resetPosition?.()
      notify?.(tr('resetDone'))
    } else if (act === 'save-model') {
      const next = readForm(formBox, 'data-mfield')
      prefs.set(CONFIG_KEY, next)
      notify?.(tr('saved'))
    } else if (act === 'test-model') {
      await runConnectionTest(readForm(formBox, 'data-mfield'))
    } else if (act === 'save-il-model') {
      const next = readForm(ilFormBox, 'data-il-field')
      innerLife.setModelConfig({ followSidecar: false, ...next })
      notify?.(t(lang, 'innerlife', 'savedModel'))
    } else if (act === 'test-il-model') {
      await runConnectionTest(readForm(ilFormBox, 'data-il-field'))
    } else if (act === 'save-il') {
      innerLife.setConfig({
        enabled: root.querySelector('[data-il-enabled]').checked,
        allowBackgroundModel: root.querySelector('[data-il-bg-model]').checked,
        dnd: root.querySelector('[data-il-dnd]').checked,
        persona: root.querySelector('[data-il-persona]').value,
        cooldownMinutes: Number(root.querySelector('[data-il-cooldown]').value) || 8,
      })
      notify?.(tr('saved'))
    } else if (act === 'os-finder') {
      desktopApi?.openApp?.('finder')
    } else if (act === 'os-store') {
      desktopApi?.openApp?.('store')
    } else if (act === 'os-probe') {
      const outEl = root.querySelector('[data-os-probe-out]')
      if (outEl) {
        outEl.hidden = false
        outEl.textContent = 'Running kernel probe...'
        const report = await runKernelProbe(win)
        outEl.textContent = formatKernelProbeReport(report)
      }
    }
  })

  return {
    element: root,
    setLanguage,
    selectTab,
    destroy() {
      unsubscribePrefs()
      unsubscribeIl()
    },
  }
}
