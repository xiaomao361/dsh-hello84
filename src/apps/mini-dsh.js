import { getPrefs } from '../prefs.js'
import { sound } from '../sound.js'

const CONFIG_KEY = 'minidsh.config.v1'
const HISTORY_KEY = 'minidsh.history.v1'
const MAX_HISTORY = 20

export const DEFAULT_SIDECAR_CONFIG = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-flash',
  proxyUrl: '',
}

export async function fetchWithProxyFallback({ endpoint, apiKey, proxyUrl, payload, fetchImpl = globalThis.fetch, signal }) {
  const explicitProxy = String(proxyUrl || '').trim()
  const makeDirectOpts = () => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  })
  const makeProxyOpts = () => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: endpoint,
      authorization: `Bearer ${apiKey.trim()}`,
      payload,
    }),
    ...(signal ? { signal } : {}),
  })

  if (explicitProxy) {
    return await fetchImpl(explicitProxy, makeProxyOpts())
  }

  try {
    return await fetchImpl(endpoint, makeDirectOpts())
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    // Auto-fallback to local DSH server proxy when browser CORS blocks direct fetch
    try {
      const proxyRes = await fetchImpl('/hello84/proxy', makeProxyOpts())
      if (proxyRes && proxyRes.status !== 404 && proxyRes.status !== 405) {
        return proxyRes
      }
    } catch {
      // Ignore fallback error and surface original failure
    }
    throw err
  }
}

async function readSseMessage(res, onDelta) {
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  const toolMap = new Map()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''
    for (const raw of lines) {
      const line = raw.trim()
      if (!line.startsWith('data:')) continue
      const dataStr = line.slice(5).trim()
      if (!dataStr || dataStr === '[DONE]') continue
      let chunk
      try { chunk = JSON.parse(dataStr) } catch { continue }
      const delta = chunk?.choices?.[0]?.delta
      if (!delta) continue
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content
        onDelta?.(delta.content, content)
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0
          if (!toolMap.has(idx)) {
            toolMap.set(idx, {
              id: tc.id || `call_${idx}`,
              type: 'function',
              function: { name: '', arguments: '' },
            })
          }
          const entry = toolMap.get(idx)
          if (tc.id) entry.id = tc.id
          if (tc.function?.name) entry.function.name += tc.function.name
          if (tc.function?.arguments) entry.function.arguments += tc.function.arguments
        }
      }
    }
  }

  const toolCalls = [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
  return {
    role: 'assistant',
    content: content || null,
    ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
  }
}

export const SIDECAR_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'write_note',
      description: 'Write a snippet or summary into the Macintosh Note Pad app.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short note title' },
          content: { type: 'string', description: 'Note body text' },
        },
        required: ['content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_alarm',
      description: 'Start a countdown timer in the Macintosh Alarm Clock app.',
      parameters: {
        type: 'object',
        properties: {
          minutes: { type: 'number', description: 'Countdown duration in minutes' },
          label: { type: 'string', description: 'Short label for the alarm' },
        },
        required: ['minutes'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fill_host_draft',
      description: 'Insert or replace text in the external DSH composer input box.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Text to place into the host composer' },
          replace: { type: 'boolean', description: 'Whether to replace existing draft' },
        },
        required: ['text'],
      },
    },
  },
]

export async function runSidecarTurn({
  config,
  messages,
  toolHandlers = {},
  fetchImpl = globalThis.fetch,
  stream = false,
  onDelta,
  signal,
}) {
  if (!config?.apiKey?.trim()) {
    throw new Error('请先在设置中填写 API Key（支持 DeepSeek 或任意 OpenAI 兼容接口）')
  }
  const endpoint = `${String(config.baseUrl || DEFAULT_SIDECAR_CONFIG.baseUrl).replace(/\/+$/, '')}/chat/completions`

  const history = [
    {
      role: 'system',
      content: '你是运行在 1984 Macintosh 里的 Mini DSH 旁路副脑。回答简洁、直接、实用，默认用中文。必要时可调用 write_note、set_alarm 或 fill_host_draft 工具。',
    },
    ...messages,
  ]

  const toolLogs = []
  let finalReply = ''

  for (let step = 0; step < 3; step++) {
    const payload = {
      model: config.model || 'deepseek-flash',
      messages: history,
      tools: SIDECAR_TOOLS,
      temperature: 0.4,
      ...(stream ? { stream: true } : {}),
    }

    let res
    try {
      res = await fetchWithProxyFallback({
        endpoint,
        apiKey: config.apiKey,
        proxyUrl: config.proxyUrl,
        payload,
        fetchImpl,
        signal,
      })
    } catch (err) {
      if (err?.name === 'AbortError') throw err
      throw new Error(`网络/CORS 请求失败：${err?.message || err}。若目标接口未开放浏览器 CORS，请在设置中填写代理地址（如 /hello84/proxy）。`)
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`接口返回 HTTP ${res.status}：${errText.slice(0, 180)}`)
    }

    const contentType = res.headers?.get?.('content-type') || ''
    let msg
    if (stream && res.body && contentType.includes('text/event-stream')) {
      msg = await readSseMessage(res, onDelta)
    } else {
      const data = await res.json()
      msg = data?.choices?.[0]?.message
      if (msg?.content && stream) onDelta?.(msg.content, msg.content)
    }
    if (!msg) throw new Error('模型返回格式异常（缺少 choices[0].message）')

    const calls = msg.tool_calls || []
    if (!calls.length) {
      finalReply = msg.content || ''
      break
    }

    history.push(msg)
    for (const call of calls) {
      const name = call.function?.name
      let args = {}
      try { args = JSON.parse(call.function?.arguments || '{}') } catch {}
      let result = { ok: false, error: `Unknown tool: ${name}` }
      if (typeof toolHandlers[name] === 'function') {
        try {
          result = await toolHandlers[name](args)
        } catch (err) {
          result = { ok: false, error: String(err?.message || err) }
        }
      }
      toolLogs.push({ name, args, result })
      history.push({
        role: 'tool',
        tool_call_id: call.id,
        content: JSON.stringify(result),
      })
    }
  }

  return { reply: finalReply || '（工具已执行完毕）', toolLogs }
}

const STATUS_GLYPH = {
  idle: '○',
  thinking: '◷',
  working: '●',
  tool: '▣',
  busy: '●',
  waiting: '!',
  error: '✕',
}

export function renderMiniDsh(doc, { win, bridge, noteStore, alarmStore, notify }) {
  const prefs = getPrefs(win)
  const savedConfig = { ...DEFAULT_SIDECAR_CONFIG, ...(prefs.get(CONFIG_KEY) || {}) }
  let activeTab = 'remote'
  let showConfig = false
  let busy = false
  let abortCtrl = null
  const storedHistory = prefs.get(HISTORY_KEY)
  const sidecarMessages = Array.isArray(storedHistory)
    ? storedHistory.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-MAX_HISTORY)
    : []

  function saveHistory() {
    prefs.set(HISTORY_KEY, sidecarMessages.slice(-MAX_HISTORY))
  }

  const root = doc.createElement('div')
  root.className = 'h84-minidsh'
  root.innerHTML = `
    <div class="h84-tabs">
      <button type="button" class="h84-tab is-active" data-tab="remote">宿主遥控 (零配置)</button>
      <button type="button" class="h84-tab" data-tab="sidecar">旁路副脑 (配 Key)</button>
    </div>
    <div class="h84-pane" data-pane="remote">
      <div class="h84-remote-status" data-status-bar>状态：IDLE</div>
      <div class="h84-session-list" data-sessions></div>
      <div class="h84-terminal-bar">
        <input type="text" class="h84-input" data-remote-input placeholder="输入指令填入或发往外部 DSH…">
        <button type="button" class="h84-btn" data-act="fill">填入</button>
        <button type="button" class="h84-btn" data-act="send">发送</button>
      </div>
    </div>
    <div class="h84-pane" data-pane="sidecar" hidden>
      <div class="h84-app-bar">
        <button type="button" class="h84-btn" data-quick="polish">润色草稿</button>
        <button type="button" class="h84-btn" data-quick="critique">挑刺回复</button>
        <button type="button" class="h84-btn" data-quick="translate">翻译</button>
        <button type="button" class="h84-btn" data-quick="summary">总结</button>
        <button type="button" class="h84-btn" data-act="toggle-cfg">⚙ API</button>
      </div>
      <div class="h84-sidecar-cfg" data-cfg hidden>
        <label>Base URL<input type="text" data-field="baseUrl"></label>
        <label>API Key<input type="password" data-field="apiKey" placeholder="sk-..."></label>
        <label>Model<input type="text" data-field="model"></label>
        <label>Proxy (可选)<input type="text" data-field="proxyUrl" placeholder="留空直连，CORS 失败自动试 /hello84/proxy"></label>
        <button type="button" class="h84-btn" data-act="save-cfg">保存配置</button>
      </div>
      <div class="h84-sidecar-log" data-log>
        <div class="h84-msg h84-msg-sys">READY. 配 Key 后可独立旁路问答，并可自动调用 Note Pad / Alarm / 外部草稿。</div>
      </div>
      <div class="h84-terminal-bar">
        <input type="text" class="h84-input" data-sidecar-input placeholder="问副脑，不污染主会话…">
        <button type="button" class="h84-btn" data-act="ask">问</button>
        <button type="button" class="h84-btn" data-act="clear-log">清</button>
      </div>
    </div>
  `

  const statusBar = root.querySelector('[data-status-bar]')
  const sessionsEl = root.querySelector('[data-sessions]')
  const remoteInput = root.querySelector('[data-remote-input]')
  const cfgBox = root.querySelector('[data-cfg]')
  const logEl = root.querySelector('[data-log]')
  const sidecarInput = root.querySelector('[data-sidecar-input]')
  const askBtn = root.querySelector('[data-act="ask"]')

  function fillConfigInputs() {
    for (const key of ['baseUrl', 'apiKey', 'model', 'proxyUrl']) {
      cfgBox.querySelector(`[data-field="${key}"]`).value = savedConfig[key] || ''
    }
  }
  fillConfigInputs()

  function renderRemote() {
    const snap = bridge.getSnapshot()
    statusBar.textContent = `[${snap.workspaceName || 'DSH'}] ${snap.sessionTitle || '主界面'} · ${snap.status.toUpperCase()}`
    sessionsEl.replaceChildren()
    if (!snap.sessions.length) {
      const empty = doc.createElement('div')
      empty.className = 'h84-empty'
      empty.textContent = '暂无同步会话（打开 DSH 工作区后自动同步）'
      sessionsEl.append(empty)
      return
    }
    for (const s of snap.sessions) {
      const btn = doc.createElement('button')
      btn.type = 'button'
      btn.className = 'h84-session-row' + (s.id === snap.sessionId ? ' is-current' : '') + (s.waiting ? ' is-waiting' : '')
      btn.dataset.openSession = s.id
      const glyph = STATUS_GLYPH[s.status] || '○'
      btn.textContent = `${glyph} ${s.title}`
      sessionsEl.append(btn)
    }
  }

  function attachAssistantActions(item, getText) {
    const bar = doc.createElement('div')
    bar.className = 'h84-msg-acts'
    bar.innerHTML = `
      <button type="button" class="h84-btn-sm" data-mact="copy">复制</button>
      <button type="button" class="h84-btn-sm" data-mact="fill">填入主框</button>
      <button type="button" class="h84-btn-sm" data-mact="note">存便签</button>
    `
    bar.addEventListener('click', async e => {
      const b = e.target.closest('[data-mact]')
      if (!b) return
      sound.click(win)
      const txt = getText().trim()
      if (!txt) return
      const act = b.dataset.mact
      if (act === 'copy') {
        try {
          await win.navigator.clipboard.writeText(txt)
          notify?.('已复制副脑回复')
        } catch {
          notify?.('剪贴板不可用')
        }
      } else if (act === 'fill') {
        const ok = bridge.fillHostDraft(txt, { replace: false })
        notify?.(ok ? '已填入外部输入框' : '未找到外部输入框')
      } else if (act === 'note') {
        const idx = noteStore.appendNote('Sidecar', txt)
        notify?.(`已存入便签第 ${idx + 1} 页`)
      }
    })
    item.append(bar)
  }

  function appendLog(kind, text) {
    const item = doc.createElement('div')
    item.className = `h84-msg h84-msg-${kind}`
    const body = doc.createElement('div')
    body.className = 'h84-msg-body'
    body.textContent = text
    item.append(body)
    if (kind === 'assistant') {
      attachAssistantActions(item, () => body.textContent || '')
    }
    logEl.append(item)
    logEl.scrollTop = logEl.scrollHeight
    return { item, body }
  }

  // Restore persisted sidecar history
  if (sidecarMessages.length) {
    for (const m of sidecarMessages) {
      appendLog(m.role === 'user' ? 'user' : 'assistant', m.role === 'user' ? `> ${m.content}` : m.content)
    }
  }

  const toolHandlers = {
    write_note({ title, content }) {
      const idx = noteStore.appendNote(title || 'Mini DSH', content || '')
      notify?.(`副脑已写入便签第 ${idx + 1} 页`)
      return { ok: true, page: idx + 1 }
    },
    set_alarm({ minutes, label }) {
      alarmStore.start(minutes || 5, label || '副脑提醒')
      notify?.(`副脑已设定 ${minutes} 分钟闹钟`)
      return { ok: true, minutes }
    },
    fill_host_draft({ text, replace }) {
      const ok = bridge.fillHostDraft(text || '', { replace: Boolean(replace) })
      notify?.(ok ? '副脑已回填外部草稿' : '未找到外部输入框')
      return { ok }
    },
  }

  function setBusyState(next) {
    busy = next
    askBtn.textContent = busy ? '停' : '问'
    askBtn.dataset.act = busy ? 'stop' : 'ask'
  }

  async function askSidecar(promptText) {
    const text = String(promptText || '').trim()
    if (!text || busy) return
    setBusyState(true)
    abortCtrl = typeof win.AbortController === 'function' ? new win.AbortController() : new AbortController()
    sidecarMessages.push({ role: 'user', content: text })
    saveHistory()
    appendLog('user', `> ${text}`)
    const streamSlot = appendLog('assistant', 'THINKING…')
    let streamed = false

    try {
      const { reply, toolLogs } = await runSidecarTurn({
        config: savedConfig,
        messages: sidecarMessages.slice(-10),
        toolHandlers,
        fetchImpl: win.fetch?.bind(win) || globalThis.fetch,
        stream: true,
        signal: abortCtrl.signal,
        onDelta(_chunk, full) {
          streamed = true
          streamSlot.body.textContent = full
          logEl.scrollTop = logEl.scrollHeight
        },
      })
      for (const tl of toolLogs) {
        const toolNode = doc.createElement('div')
        toolNode.className = 'h84-msg h84-msg-tool'
        toolNode.textContent = `[TOOL:${tl.name}] ${JSON.stringify(tl.result)}`
        logEl.insertBefore(toolNode, streamSlot.item)
      }
      streamSlot.body.textContent = reply
      sidecarMessages.push({ role: 'assistant', content: reply })
      saveHistory()
      logEl.scrollTop = logEl.scrollHeight
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (!streamed) streamSlot.item.remove()
        else {
          const partial = streamSlot.body.textContent
          if (partial && partial !== 'THINKING…') {
            sidecarMessages.push({ role: 'assistant', content: partial })
            saveHistory()
          }
        }
        appendLog('sys', '已中止当前副脑请求。')
      } else {
        streamSlot.item.remove()
        appendLog('error', String(err?.message || err))
      }
    } finally {
      abortCtrl = null
      setBusyState(false)
    }
  }

  const unsub = bridge.subscribe(renderRemote)
  renderRemote()

  root.addEventListener('click', e => {
    const tabBtn = e.target.closest('[data-tab]')
    if (tabBtn) {
      sound.click(win)
      activeTab = tabBtn.dataset.tab
      for (const b of root.querySelectorAll('[data-tab]')) b.classList.toggle('is-active', b.dataset.tab === activeTab)
      for (const p of root.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== activeTab
      return
    }
    const openRow = e.target.closest('[data-open-session]')
    if (openRow) {
      sound.click(win)
      bridge.openSession(openRow.dataset.openSession)
      notify?.('已切换外部 DSH 会话')
      return
    }
    const quick = e.target.closest('[data-quick]')
    if (quick) {
      sound.click(win)
      const kind = quick.dataset.quick
      const draft = bridge.getHostDraft().trim()
      const last = bridge.getLatestAssistantMessage().trim()
      if (kind === 'polish') {
        if (!draft) return notify?.('外部输入框暂无草稿')
        askSidecar(`请帮我润色以下准备发给 AI 的草稿，使其更清晰具体：\n\n${draft}`)
      } else if (kind === 'critique') {
        if (!last) return notify?.('当前会话暂无助手回复可挑刺')
        askSidecar(`请审查以下回复，指出漏洞、遗漏或潜在风险：\n\n${last.slice(0, 3000)}`)
      } else if (kind === 'translate') {
        const src = draft || last
        if (!src) return notify?.('没有可翻译的草稿或回复')
        askSidecar(`请将以下内容自然地翻译（中译英或英译中）：\n\n${src.slice(0, 3000)}`)
      } else if (kind === 'summary') {
        if (!last) return notify?.('当前会话暂无助手回复可总结')
        askSidecar(`请用 3-5 条要点总结以下内容：\n\n${last.slice(0, 3000)}`)
      }
      return
    }
    const actBtn = e.target.closest('[data-act]')
    if (!actBtn) return
    const act = actBtn.dataset.act
    sound.click(win)
    if (act === 'fill') {
      const val = remoteInput.value.trim()
      if (!val) return
      const ok = bridge.fillHostDraft(val, { replace: false })
      if (ok) remoteInput.value = ''
      notify?.(ok ? '已填入外部输入框' : '未找到外部输入框')
    } else if (act === 'send') {
      const val = remoteInput.value.trim()
      if (!val) return
      const ok = bridge.sendHostMessage(val)
      if (ok) remoteInput.value = ''
      notify?.(ok ? '已发送至外部 DSH' : '发送失败（未找到输入框）')
    } else if (act === 'toggle-cfg') {
      showConfig = !showConfig
      cfgBox.hidden = !showConfig
    } else if (act === 'save-cfg') {
      for (const key of ['baseUrl', 'apiKey', 'model', 'proxyUrl']) {
        savedConfig[key] = cfgBox.querySelector(`[data-field="${key}"]`).value.trim()
      }
      prefs.set(CONFIG_KEY, savedConfig)
      showConfig = false
      cfgBox.hidden = true
      notify?.('Sidecar API 配置已保存')
    } else if (act === 'ask') {
      const val = sidecarInput.value.trim()
      if (!val) return
      sidecarInput.value = ''
      askSidecar(val)
    } else if (act === 'stop') {
      abortCtrl?.abort()
    } else if (act === 'clear-log') {
      abortCtrl?.abort()
      sidecarMessages.length = 0
      prefs.remove(HISTORY_KEY)
      logEl.replaceChildren()
      appendLog('sys', 'SESSION CLEARED.')
    }
  })

  remoteInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault()
      root.querySelector('[data-act="send"]').click()
    }
  })
  sidecarInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (!busy) root.querySelector('[data-act="ask"]')?.click()
    }
  })

  function switchToSidecar(promptText = '', { autoSend = false } = {}) {
    activeTab = 'sidecar'
    for (const b of root.querySelectorAll('[data-tab]')) b.classList.toggle('is-active', b.dataset.tab === activeTab)
    for (const p of root.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== activeTab
    if (promptText) {
      if (autoSend && savedConfig.apiKey?.trim()) {
        askSidecar(promptText)
      } else {
        sidecarInput.value = promptText
        sidecarInput.focus()
      }
    }
  }

  return {
    element: root,
    switchToSidecar,
    destroy() {
      abortCtrl?.abort()
      unsub()
    },
  }
}
