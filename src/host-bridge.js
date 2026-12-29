// Unified host bridge for DeepSeek Harness (DSH) + offline preview/test mocks.

export function sanitizePaths(text) {
  if (!text) return ''
  return String(text)
    .replace(/\/Users\/[^/\s"'`]+/g, '/Users/<user>')
    .replace(/\/home\/[^/\s"'`]+/g, '/home/<user>')
    .replace(/[A-Za-z]:\\Users\\[^\\\s"'`]+/g, 'C:\\Users\\<user>')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._\-~+/]+=*/gi, '$1<redacted>')
    .replace(/\b(sk-(?:proj-|ant-|live-|test-)?)[A-Za-z0-9_\-]{12,}/g, '$1<redacted>')
    .replace(/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]{12,}/g, '$1<redacted>')
    .replace(/\b(AIza)[0-9A-Za-z_\-]{20,}/g, '$1<redacted>')
}

function sessionDom(doc, sessionId) {
  if (!sessionId) return doc
  const panes = doc.querySelectorAll('[data-conversation-session]')
  return panes.length ? [...panes].find(el => el.dataset.conversationSession === sessionId) : doc
}

export function extractDomMessages(doc, sessionId) {
  if (!doc) return []
  const scope = sessionDom(doc, sessionId)
  const content = scope === doc ? doc.querySelector('[data-conversation-content]') || doc.querySelector('#thread') : scope
  if (!content) return []
  const rows = []
  const flowNodes = content.querySelectorAll('[data-chat-flow-kind="user"], [data-chat-flow-kind="steering"], [data-chat-flow-kind="assistant"]')
  if (flowNodes.length) {
    for (const node of flowNodes) {
      if (node.closest('[hidden], [aria-hidden="true"]') || node.dataset.chatGroupPart === 'process') continue
      const text = (node.textContent || '').trim()
      if (!text) continue
      rows.push({
        role: node.dataset.chatFlowKind === 'assistant' ? 'assistant' : 'user',
        text,
      })
    }
    return rows
  }
  const article = content.matches('article') ? content : content.querySelector('article')
  if (!article) return rows
  for (const el of article.children) {
    const text = (el.textContent || '').trim()
    if (!text) continue
    if (el.matches('.user-message')) {
      rows.push({ role: 'user', text })
    } else if (rows.at(-1)?.role === 'assistant') {
      rows.at(-1).text += '\n\n' + text
    } else {
      rows.push({ role: 'assistant', text })
    }
  }
  return rows
}

function messageText(blocks) {
  if (!Array.isArray(blocks)) return ''
  return blocks.map(block => {
    const type = block.kind || block.type
    if (type === 'text' && typeof block.text === 'string') return block.text
    if (type === 'image') return '[图片]'
    if (type === 'file') return '[文件' + (block.attachment?.name ? '：' + block.attachment.name : '') + ']'
    return ''
  }).filter(Boolean).join('\n\n')
}

export function extractLegacyMessages(legacy) {
  if (!Array.isArray(legacy?.nodes)) return null
  const rows = []
  for (const node of legacy.nodes) {
    if (node.kind === 'user' || node.kind === 'steering') {
      const text = messageText(node.content)
      if (text.trim()) rows.push({ role: 'user', text })
    } else if (node.kind === 'assistant') {
      const text = messageText(node.blocks)
      if (text.trim()) rows.push({ role: 'assistant', text })
    }
  }
  if (legacy.partial) {
    const exists = legacy.nodes.some(n => n.kind === 'assistant' && n.turn === legacy.partial.turn && n.step === legacy.partial.step)
    if (!exists) {
      const text = messageText(legacy.partial.blocks)
      if (text.trim()) rows.push({ role: 'assistant', text })
    }
  }
  return rows
}

function blockActivity(block) {
  if (block?.kind === 'reasoning') return 'thinking'
  if (block?.kind === 'tool-call') return 'tool'
  if (block?.kind === 'text' || block?.kind === 'image') return 'working'
  return 'busy'
}

export function selectActivity(chat) {
  if (chat?.legacy) {
    if (chat.legacy.runningCalls?.length) return 'tool'
    return blockActivity(chat.legacy.partial?.blocks?.at(-1))
  }
  if (!chat?.nodes?.get) return 'busy'
  const turn = chat.timeline?.turnOrder?.at(-1)
  if (chat.timeline?.turns?.get(turn)?.status === 'closed') return 'busy'
  const keys = chat.locations?.getTurn?.(turn) ?? chat.order ?? []
  let activity = 'busy'
  for (const key of keys) {
    const node = chat.nodes.get(key)
    if (!node || node.visibility === 'hidden') continue
    if (node.kind === 'tool-call') {
      const root = node.data.root
      if (root?.phase === 'preparing' || root?.phase === 'start') return 'tool'
    } else if (node.kind === 'assistant-step' && node.data.status === 'running') {
      activity = blockActivity(node.data.blocks.at(-1))
    }
  }
  return activity
}

// order spans the loaded Chat window, including offscreen rows. The live store
// also holds hidden nodes. Only the step itself owns assistant text, never its
// finalNode, the turn tail's closing copy, or the navigation preview.
export function extractChatMessages(chat) {
  if (chat?.legacy) return extractLegacyMessages(chat.legacy) ?? []
  if (!Array.isArray(chat?.order) || !chat.nodes?.get) return []
  const rows = []
  for (const key of chat.order) {
    const node = chat.nodes.get(key)
    if (!node || node.visibility === 'hidden') continue
    const user = node.kind === 'user' || node.kind === 'steering'
    if (!user && node.kind !== 'assistant-step') continue
    const text = messageText(user ? node.data.content : node.data.blocks)
    if (text.trim()) rows.push({ role: user ? 'user' : 'assistant', text })
  }
  return rows
}

export function createHostBridge(win, options = {}) {
  const doc = win?.document
  const listeners = new Set()
  const transitionListeners = new Set()

  let state = {
    status: 'idle',
    sessionId: null,
    sessionTitle: '',
    workspaceName: '默认工作区',
    sessions: [],
    ...(options.initialState || {}),
  }

  // undefined permits DOM-only hosts. A missing or empty bound snapshot must
  // never fall through to a different session's rendered transcript.
  let latestChat = options.chat
  let inputController
  let openSessionHandler = options.openSession || null
  let sendMessageHandler = options.sendMessage || null

  function emit() {
    const snap = getSnapshot()
    for (const fn of listeners) {
      try { fn(snap) } catch {}
    }
  }

  function update(next) {
    const { chat, ...patch } = next
    const prevStatus = state.status
    const prevSession = state.sessionId
    state = { ...state, ...patch }
    const sameSession = prevSession === state.sessionId
    if ('chat' in next) latestChat = chat
    else if (!sameSession && latestChat !== undefined) latestChat = null
    if (sameSession && patch.status && patch.status !== prevStatus) {
      for (const fn of transitionListeners) {
        try {
          fn(prevStatus, patch.status, {
            sessionId: state.sessionId,
            sessionTitle: state.sessionTitle,
            sameSession,
          })
        } catch {}
      }
    }
    emit()
  }

  function getSnapshot() {
    return {
      ...state,
      sessions: state.sessions.map(s => ({ ...s })),
    }
  }

  function findComposerInput() {
    if (!doc || inputController === null || latestChat === null || latestChat?.nodes?.get) return null
    const scope = sessionDom(doc, state.sessionId)
    return scope?.querySelector('[data-composer-input]') || scope?.querySelector('textarea#draft') || scope?.querySelector('textarea')
  }

  function inputMismatch() {
    return inputController?.sessionId && state.sessionId && inputController.sessionId !== state.sessionId
  }

  function getHostDraft() {
    if (inputMismatch()) return ''
    if (inputController?.getDraft) {
      const val = inputController.getDraft()
      if (typeof val === 'string') return val
    }
    const el = findComposerInput()
    if (!el) return ''
    return typeof el.value === 'string' ? el.value : (el.textContent || '')
  }

  function fillHostDraft(text, { replace = false } = {}) {
    const value = String(text ?? '')
    if (!value || inputMismatch()) return false
    if (inputController?.insertText && inputController?.captureInsertion) {
      try {
        const span = inputController.captureInsertion()
        if (!span) return false
        // Replacement uses the rendered draft length. Never combine it with
        // a newer editor revision if React has not committed the edit yet.
        const rev = inputController.getDraftRev?.()
        if (replace && rev != null && span.draftRev != null && rev !== span.draftRev) return false
        const range = replace ? { ...span, start: 0, end: getHostDraft().length } : span
        return inputController.insertText(value, range) === true
      } catch {
        // Respect the host's revision/lock checks even on a rejected edit.
        return false
      }
    }
    const el = findComposerInput()
    if (!el) return false
    if ('value' in el) {
      const current = el.value || ''
      const next = replace ? value : (current ? current + '\n' + value : value)
      const proto = Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement?.prototype || {}, 'value')
      if (proto?.set) proto.set.call(el, next)
      else el.value = next
      el.dispatchEvent(new win.Event('input', { bubbles: true }))
      el.focus?.()
      return true
    }
    if (el.isContentEditable) {
      const current = el.textContent || ''
      el.textContent = replace ? value : (current ? current + '\n' + value : value)
      el.dispatchEvent(new win.Event('input', { bubbles: true }))
      el.focus?.()
      return true
    }
    return false
  }

  function sendHostMessage(text) {
    const content = String(text ?? '').trim()
    if (!content) return false
    if (typeof sendMessageHandler === 'function') {
      return sendMessageHandler(content) !== false
    }
    const filled = fillHostDraft(content, { replace: true })
    if (!filled) return false
    if (inputController?.submit) {
      inputController.submit()
      return true
    }
    if (!doc) return false
    const form = findComposerInput()?.closest('form')
    if (form) {
      const submitBtn = form.querySelector('button[type="submit"], button#send, button[aria-label*="发"]')
      if (submitBtn && !submitBtn.disabled) {
        submitBtn.click()
        return true
      }
      if (typeof form.requestSubmit === 'function') {
        form.requestSubmit()
        return true
      }
      form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
      return true
    }
    return filled
  }

  function openSession(id) {
    if (!id) return false
    if (typeof openSessionHandler === 'function') {
      openSessionHandler(id)
      return true
    }
    const row = doc?.querySelector(`[data-row-key="session:${id}"]`)
    if (row) {
      row.click()
      return true
    }
    return false
  }

  function getConversationMessages() {
    return latestChat === undefined ? extractDomMessages(doc, state.sessionId) : extractChatMessages(latestChat)
  }

  function getLatestAssistantMessage() {
    const msgs = getConversationMessages()
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'assistant') return msgs[i].text
    }
    return ''
  }

  return {
    getSnapshot,
    update,
    setLegacy(legacy) { latestChat = { legacy } },
    setInputController(ctrl) {
      inputController = ctrl
      return () => {
        if (inputController === ctrl) inputController = null
      }
    },
    setOpenSessionHandler(fn) { openSessionHandler = fn },
    setSendMessageHandler(fn) { sendMessageHandler = fn },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    onTransition(fn) {
      transitionListeners.add(fn)
      return () => transitionListeners.delete(fn)
    },
    openSession,
    getHostDraft,
    fillHostDraft,
    sendHostMessage,
    getConversationMessages,
    getLatestAssistantMessage,
  }
}

export function normalizeSessions(list, workspaces, statuses) {
  if (!list || list.phase !== 'ready') return []
  const archived = new Set(workspaces?.archivedSessionIds || [])
  const pinned = new Set(workspaces?.pinnedSessionIds || [])
  const rows = []
  for (const id of list.ids || []) {
    const row = list.byId?.[id]
    if (!row || row.blank || row.origin === 'subagent' || archived.has(id)) continue
    const live = statuses?.get?.(id)
    const waiting = Boolean(live?.pendingInteraction)
    const running = Boolean(live?.running ?? row.running)
    const failed = list.projectionsBySession?.[id]?.values?.conversationContinuation != null
    const status = waiting ? 'waiting' : running ? 'busy' : failed ? 'error' : 'idle'
    rows.push({
      id,
      title: row.title?.trim() || row.displayTitle?.trim() || '未命名会话',
      updatedAt: Number.isFinite(row.updatedAt) ? row.updatedAt : 0,
      pinned: pinned.has(id),
      running,
      waiting,
      status,
    })
  }
  rows.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  return rows
}
