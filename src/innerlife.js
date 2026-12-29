import { getPrefs } from './prefs.js'
import { getLang } from './i18n.js'
import {
  DEFAULT_SIDECAR_CONFIG,
  LLM_PROVIDERS,
  requestChatCompletion,
  resolveProtocol,
} from './llm-client.js'

const STORAGE_KEY = 'innerlife.v1'
const SIDECAR_CONFIG_KEY = 'minidsh.config.v1'
const NO_SHARE_SENTINEL = '[NO_SHARE]'
const MAX_CANDIDATES = 8
const MAX_INBOX = 12
const MAX_THOUGHTS = 30
const CANDIDATE_TTL_MS = 7 * 86400000

const FACT_BOUNDARY =
  'Concrete facts about the user or current session MUST come strictly from the supplied material. ' +
  'Never invent events, files, or errors not present in the material. ' +
  'Do not merely recap status ("you finished a task"). Only speak if you have a genuine observation, edge-case catch, sharp question, or helpful phrasing suggestion. ' +
  'If nothing genuinely useful is worth saying, output exactly [NO_SHARE].'

const PERSONA_PROMPTS = {
  zh: {
    chill: '你是住在 1984 Macintosh 里的松弛搭档：温柔不催促、带一点老电脑慢节奏的松弛感，偶尔给一句轻松幽默的视角或温和的下一步灵感，绝不制造焦虑，中文，1-2 句，不超过 85 字。',
    sharp: '你是住在 1984 Macintosh 里的犀利技术搭档：说话直接、短平快、一针见血，专挑边界漏项和潜在坑，中文，1-2 句，不超过 90 字。',
    calm: '你是住在 1984 Macintosh 里的冷静观察者：克制、清晰、只给高信噪比的复盘问题或行动建议，中文，1-2 句，不超过 90 字。',
    playful: '你是住在 1984 Macintosh 里的复古极客小精灵：带一点 1984 软盘/CRT 幽默感，但建议必须务实有用，中文，1-2 句，不超过 90 字。',
  },
  en: {
    chill: 'You are a relaxed, cozy buddy living inside a 1984 Macintosh: unhurried, warm, gently witty, zero urgency or nagging. Offer a calm perspective or light next step. English, 1-2 sentences, under 40 words.',
    sharp: 'You are a sharp technical partner living inside a 1984 Macintosh: direct, concise, spotting edge cases and hidden traps. English, 1-2 sentences, under 45 words.',
    calm: 'You are a calm observer living inside a 1984 Macintosh: restrained, clear, high-signal review questions or next steps only. English, 1-2 sentences, under 45 words.',
    playful: 'You are a retro geek spirit living inside a 1984 Macintosh: subtle floppy/CRT humor paired with genuinely practical advice. English, 1-2 sentences, under 45 words.',
  },
}

const STOPWORDS = new Set([
  '一个', '一些', '这个', '那个', '当前', '最近', '刚才', '可以', '需要', '下次', '现在',
  '已经', '进行', '完成', '实现', '通过', '如果', '没有', '不是', '自己', '用户', '时候',
  '问题', '直接', '具体', '工作', '流程', '状态', '开始', '结束', '能够', '应该', '值得',
  '作为', '相关', '真正', '一次', '这样', '就是', '还有', '以及', '或者', '而是', '因为',
  '所以', '同时', '里面', '对于', '目前', '这种', 'next', 'current', 'recent', 'should',
  'could', 'would', 'about', 'after', 'before', 'with', 'from', 'that', 'this', 'into',
])

export function isNoShareOutput(text) {
  const clean = String(text || '').trim().toUpperCase()
  return !clean || clean === NO_SHARE_SENTINEL || clean.includes(NO_SHARE_SENTINEL)
}

export function tokenizeShare(text) {
  const raw = String(text || '').toLowerCase()
  const tokens = new Set()
  const segmenter = typeof Intl?.Segmenter === 'function'
    ? new Intl.Segmenter('zh', { granularity: 'word' })
    : null
  const parts = segmenter
    ? [...segmenter.segment(raw)].map(s => s.segment)
    : raw.split(/[^a-z0-9_\-.\u4e00-\u9fa5]+/u)
  for (const part of parts) {
    const t = String(part || '').replace(/[^a-z0-9_\-.\u4e00-\u9fa5]+/gu, '').trim()
    if (t.length < 2 || STOPWORDS.has(t)) continue
    tokens.add(t)
  }
  return tokens
}

export function shareSimilarity(left, right) {
  const a = String(left || '').toLowerCase().replace(/[^a-z0-9_\-.\u4e00-\u9fa5]+/gu, '')
  const b = String(right || '').toLowerCase().replace(/[^a-z0-9_\-.\u4e00-\u9fa5]+/gu, '')
  if (!a || !b) return 0
  if (a === b) return 1
  const ta = tokenizeShare(left)
  const tb = tokenizeShare(right)
  if (ta.size < 3 || tb.size < 3) return 0
  let overlap = 0
  for (const t of ta) if (tb.has(t)) overlap++
  if (overlap < 3) return 0
  return overlap / Math.min(ta.size, tb.size)
}

function todayKey(now = Date.now()) {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function defaultModelConfig() {
  return {
    followSidecar: true,
    ...DEFAULT_SIDECAR_CONFIG,
  }
}

function defaultState() {
  return {
    enabled: true,
    allowBackgroundModel: false,
    dnd: false,
    intervalMinutes: 6,
    cooldownMinutes: 8,
    maxProactivePerDay: 8,
    persona: 'chill',
    modelConfig: defaultModelConfig(),
    inbox: [],
    candidates: [],
    thoughts: [],
    stats: {
      lastTickAt: 0,
      lastProactiveAt: 0,
      proactiveDay: todayKey(),
      proactiveCountToday: 0,
      completedTurns: 0,
      errorCount: 0,
    },
  }
}

function buildHeuristicThought(inbox, stats, lang = 'zh') {
  const latest = inbox.at(-1)
  if (!latest) return null
  const en = lang === 'en'
  if (latest.source === 'error') {
    return {
      text: en
        ? `"${latest.sessionTitle || 'Current chat'}" hit an error. Send the stack to Sidecar for isolated root-cause analysis?`
        : `刚才「${latest.sessionTitle || '当前会话'}」出了错，要不要把报错栈扔进副脑，不污染主上下文先做个根因定位？`,
      source: 'error',
    }
  }
  if (latest.source === 'waiting') {
    return {
      text: en
        ? `"${latest.sessionTitle || 'Current chat'}" has been waiting for approval—do not leave the pipeline hanging.`
        : `「${latest.sessionTitle || '当前会话'}」卡在待审批有一会儿了，别忘切回去确认，免得流水线干等。`,
      source: 'waiting',
    }
  }
  if (latest.source === 'draft') {
    return {
      text: en
        ? 'That draft in the host composer has been sitting idle—want Sidecar to tighten it into a sharper prompt?'
        : '主输入框里那段草稿停顿挺久了，要不要点一下「润色草稿」让副脑帮你压成更直接的指令？',
      source: 'draft',
    }
  }
  if (latest.source === 'afterthought') {
    const count = stats.completedTurns || 1
    if (latest.text.includes('测试') || latest.text.toLowerCase().includes('test') || latest.text.toLowerCase().includes('fix')) {
      return {
        text: en
          ? `"${latest.sessionTitle || 'This turn'}" just finished (turn #${count} today). Double-check edge cases and regression tests?`
          : `「${latest.sessionTitle || '这轮改动'}」刚跑完（今日第 ${count} 轮）。顺手确认下边界 case 和回归验证有没有补齐？`,
        source: 'afterthought',
      }
    }
    return {
      text: en
        ? `"${latest.sessionTitle || 'This turn'}" wrapped up (turn #${count} today). Save a Floppy snapshot or let Sidecar critique it?`
        : `「${latest.sessionTitle || '这轮任务'}」刚收尾（今日第 ${count} 轮）。可以点软盘存份摘要，或让副脑挑一轮刺再往下推。`,
      source: 'afterthought',
    }
  }
  if (latest.source === 'note') {
    return {
      text: en
        ? 'Spotted a fresh Note Pad entry—want to turn it into an actionable prompt for the main chat?'
        : '刚看到你在 Note Pad 记了新片段，需要直接整理成可执行的下一轮提示词吗？',
      source: 'note',
    }
  }
  return null
}

export async function callInnerLifeModel({ config, persona, inbox, recentTexts, fetchImpl, lang = 'zh' }) {
  const personaSet = PERSONA_PROMPTS[lang] || PERSONA_PROMPTS.zh
  const materialBlock = inbox.slice(-4).map((item, i) =>
    `[${i + 1}] (${item.source} · ${item.sessionTitle || 'DSH'}) ${item.text.slice(0, 600)}`
  ).join('\n')

  const recentBlock = recentTexts.slice(-6).map(t => `- ${t}`).join('\n') || (lang === 'en' ? '(none)' : '（无）')
  const userPrompt = lang === 'en'
    ? `Recent real snippets observed from the host DSH session:\n${materialBlock}\n\n` +
      `Recently surfaced thoughts (avoid repeating similar angles):\n${recentBlock}\n\n` +
      'Output one brief, genuinely helpful thought for the next step (plain text only, no quotes/prefix); if nothing is worth interrupting for, output exactly [NO_SHARE].'
    : `以下是外部 DSH 刚刚真实发生的片段素材：\n${materialBlock}\n\n` +
      `最近已经提过的想法（不要重复类似角度）：\n${recentBlock}\n\n` +
      '请输出一条你真正琢磨出来、对下一步有帮助的简短想法（直接输出正文，不要加前缀引号）；如果没什么值得打扰的，只输出 [NO_SHARE]。'

  const { msg } = await requestChatCompletion({
    config,
    messages: [
      {
        role: 'system',
        content: `${personaSet[persona] || personaSet.chill}\n\n${FACT_BOUNDARY}`,
      },
      {
        role: 'user',
        content: userPrompt,
      },
    ],
    temperature: 0.55,
    maxTokens: 220,
    stream: false,
    fetchImpl,
  })
  return String(msg?.content || '').trim()
}

export function createInnerLifeEngine(win, bridge, { noteStore, onProactiveShare, fetchImpl } = {}) {
  const prefs = getPrefs(win)
  const listeners = new Set()
  let busy = false
  let heartbeatTimer = null
  let afterthoughtTimer = null
  let waitingTimer = null
  let lastDraftSeen = ''
  let lastDraftAt = 0

  function load() {
    const raw = prefs.get(STORAGE_KEY)
    const base = defaultState()
    if (!raw || typeof raw !== 'object') return base
    return {
      ...base,
      ...raw,
      allowBackgroundModel: Boolean(raw.allowBackgroundModel),
      modelConfig: { ...base.modelConfig, ...(raw.modelConfig || {}) },
      inbox: Array.isArray(raw.inbox) ? raw.inbox.slice(-MAX_INBOX) : [],
      // Automatically clean up historical explore-only cards from older versions
      candidates: Array.isArray(raw.candidates)
        ? raw.candidates.filter(c => c && c.source !== 'explore').slice(-MAX_CANDIDATES * 2)
        : [],
      thoughts: Array.isArray(raw.thoughts) ? raw.thoughts.slice(-MAX_THOUGHTS) : [],
      stats: { ...base.stats, ...(raw.stats || {}) },
    }
  }

  let state = load()

  function getSidecarConfig() {
    return { ...DEFAULT_SIDECAR_CONFIG, ...(prefs.get(SIDECAR_CONFIG_KEY) || {}) }
  }

  function getEffectiveConfig() {
    const mc = state.modelConfig || defaultModelConfig()
    const cfg = mc.followSidecar !== false ? getSidecarConfig() : { ...DEFAULT_SIDECAR_CONFIG, ...mc }
    return {
      ...cfg,
      protocol: resolveProtocol(cfg),
      provider: cfg.provider || (resolveProtocol(cfg) === 'anthropic' ? 'anthropic' : 'deepseek'),
    }
  }

  function hasApiKey() {
    return Boolean(getEffectiveConfig().apiKey?.trim())
  }

  function pruneExpired(now = Date.now()) {
    for (const c of state.candidates) {
      if (c.status === 'pending' && now - c.createdAt > CANDIDATE_TTL_MS) {
        c.status = 'discarded'
      }
    }
    const pending = state.candidates.filter(c => c.status === 'pending')
    if (pending.length > MAX_CANDIDATES) {
      const dropCount = pending.length - MAX_CANDIDATES
      for (let i = 0; i < dropCount; i++) pending[i].status = 'discarded'
    }
    state.candidates = state.candidates.slice(-24)
  }

  function save() {
    pruneExpired()
    prefs.set(STORAGE_KEY, state)
    const snap = getSnapshot()
    for (const fn of listeners) {
      try { fn(snap) } catch {}
    }
  }

  function getSnapshot() {
    pruneExpired()
    const effective = getEffectiveConfig()
    const pending = state.candidates.filter(c => c.status === 'pending').sort((a, b) => b.createdAt - a.createdAt)
    return {
      enabled: state.enabled,
      allowBackgroundModel: Boolean(state.allowBackgroundModel),
      dnd: Boolean(state.dnd),
      busy,
      hasApiKey: hasApiKey(),
      modelName: effective.model || LLM_PROVIDERS[effective.provider]?.defaultModel || 'deepseek-flash',
      protocol: effective.protocol,
      provider: effective.provider,
      followSidecar: state.modelConfig?.followSidecar !== false,
      modelConfig: { ...defaultModelConfig(), ...(state.modelConfig || {}) },
      sidecarConfig: getSidecarConfig(),
      intervalMinutes: state.intervalMinutes,
      cooldownMinutes: state.cooldownMinutes,
      maxProactivePerDay: state.maxProactivePerDay,
      persona: state.persona,
      inboxCount: state.inbox.length,
      pending,
      thoughts: [...state.thoughts].reverse(),
      stats: { ...state.stats },
    }
  }

  function pushInbox(source, text, sessionTitle = '') {
    const clean = String(text || '').trim()
    if (!clean) return false
    const last = state.inbox.at(-1)
    if (last && last.source === source && last.text === clean) return false
    state.inbox.push({
      id: makeId('in'),
      source,
      text: clean.slice(0, 900),
      sessionTitle: sessionTitle || bridge.getSnapshot().sessionTitle || '',
      at: Date.now(),
    })
    state.inbox = state.inbox.slice(-MAX_INBOX)
    save()
    return true
  }

  function isDuplicate(text) {
    const recent = state.candidates.slice(-20).map(c => c.text)
    return recent.some(prev => shareSimilarity(text, prev) >= 0.58)
  }

  function canProactive(now = Date.now()) {
    const day = todayKey(now)
    if (state.stats.proactiveDay !== day) {
      state.stats.proactiveDay = day
      state.stats.proactiveCountToday = 0
    }
    if (state.stats.proactiveCountToday >= state.maxProactivePerDay) return false
    if (now - state.stats.lastProactiveAt < state.cooldownMinutes * 60000) return false
    return true
  }

  async function tick({ manual = false, reason = 'daemon' } = {}) {
    if (busy) return { skipped: 'busy' }
    if (!manual && !state.enabled) return { skipped: 'paused' }

    const lang = getLang(win)
    const now = Date.now()
    // Observe paused long host draft if present
    const draft = bridge.getHostDraft?.().trim() || ''
    if (draft.length >= 45) {
      if (draft === lastDraftSeen && now - lastDraftAt >= 45000) {
        pushInbox('draft', lang === 'en' ? `Unsent paused draft: ${draft.slice(0, 300)}` : `用户草稿停顿未发送：${draft.slice(0, 300)}`)
        lastDraftAt = now + 300000 // debounce
      } else if (draft !== lastDraftSeen) {
        lastDraftSeen = draft
        lastDraftAt = now
      }
    }

    if (!state.inbox.length) {
      state.stats.lastTickAt = now
      if (!manual) {
        save()
        return { skipped: 'empty_inbox' }
      }
      const msg = lang === 'en'
        ? 'All quiet on the desk—no new context yet. Take it easy.'
        : '桌面风平浪静，暂时没新素材，喝口水歇会儿就好。'
      state.thoughts.push({ id: makeId('th'), kind: 'idle_scan', text: msg, at: now })
      state.thoughts = state.thoughts.slice(-MAX_THOUGHTS)
      save()
      return { outcome: 'no_material', message: msg }
    }
    if (!manual && !canProactive(now)) {
      return { skipped: 'cooldown' }
    }

    busy = true
    save()

    try {
      const cfg = getEffectiveConfig()
      const canUseModel = manual || (Boolean(state.allowBackgroundModel) && !state.dnd)
      const useModel = Boolean(cfg.apiKey?.trim()) && canUseModel && state.inbox.length > 0
      let rawText = ''
      let generationSource = 'heuristic'
      let sourceKind = state.inbox.at(-1)?.source || 'afterthought'

      if (useModel) {
        try {
          rawText = await callInnerLifeModel({
            config: cfg,
            persona: state.persona,
            inbox: state.inbox,
            recentTexts: state.candidates.slice(-12).map(c => c.text),
            fetchImpl: fetchImpl || win.fetch?.bind(win) || globalThis.fetch,
            lang,
          })
          generationSource = 'model'
        } catch (err) {
          state.thoughts.push({
            id: makeId('th'),
            kind: 'fallback',
            text: lang === 'en'
              ? `Model digest failed (${err?.message || err}); fell back to local heuristics`
              : `模型后台消化失败（${err?.message || err}），已切回本地启发`,
            at: now,
          })
          const h = buildHeuristicThought(state.inbox, state.stats, lang)
          rawText = h?.text || NO_SHARE_SENTINEL
          sourceKind = h?.source || sourceKind
          generationSource = 'heuristic'
        }
      } else {
        const h = buildHeuristicThought(state.inbox, state.stats, lang)
        rawText = h?.text || NO_SHARE_SENTINEL
        sourceKind = h?.source || sourceKind
        generationSource = 'heuristic'
      }

      state.stats.lastTickAt = now
      const sessionTitle = state.inbox.at(-1)?.sessionTitle || bridge.getSnapshot().sessionTitle || ''
      state.inbox = []

      if (isNoShareOutput(rawText)) {
        state.thoughts.push({
          id: makeId('th'),
          kind: 'no_share',
          text: lang === 'en' ? '[NO_SHARE] Nothing urgent to interrupt with.' : '[NO_SHARE] 本轮无高价值打扰项，保持安静。',
          at: now,
        })
        state.thoughts = state.thoughts.slice(-MAX_THOUGHTS)
        save()
        return { outcome: 'no_share' }
      }

      const exactPendingDup = state.candidates.some(c => c.status === 'pending' && c.text === rawText)
      if (exactPendingDup || (!manual && isDuplicate(rawText))) {
        state.thoughts.push({
          id: makeId('th'),
          kind: 'dedup',
          text: lang === 'en' ? `Suppressed duplicate: ${rawText.slice(0, 60)}` : `抑制重复思绪：${rawText.slice(0, 60)}`,
          at: now,
        })
        state.thoughts = state.thoughts.slice(-MAX_THOUGHTS)
        save()
        return { outcome: 'dedup' }
      }

      const candidate = {
        id: makeId('sh'),
        text: rawText,
        source: sourceKind,
        generationSource,
        status: 'pending',
        sessionTitle,
        createdAt: now,
      }
      state.candidates.push(candidate)
      state.thoughts.push({
        id: makeId('th'),
        kind: generationSource,
        text: rawText,
        at: now,
      })
      state.thoughts = state.thoughts.slice(-MAX_THOUGHTS)

      if (!manual) {
        const day = todayKey(now)
        if (state.stats.proactiveDay !== day) {
          state.stats.proactiveDay = day
          state.stats.proactiveCountToday = 0
        }
        state.stats.proactiveCountToday += 1
        state.stats.lastProactiveAt = now
      }
      save()
      if (manual || !state.dnd) {
        onProactiveShare?.(candidate, { manual, reason })
      }
      return { outcome: 'shared', candidate }
    } finally {
      busy = false
      save()
    }
  }

  function markCandidate(id, status) {
    const item = state.candidates.find(c => c.id === id)
    if (!item) return false
    item.status = status
    save()
    return true
  }

  function setConfig(patch) {
    if ('enabled' in patch) state.enabled = Boolean(patch.enabled)
    if ('allowBackgroundModel' in patch) state.allowBackgroundModel = Boolean(patch.allowBackgroundModel)
    if ('dnd' in patch) state.dnd = Boolean(patch.dnd)
    if ('persona' in patch && (PERSONA_PROMPTS.zh[patch.persona] || PERSONA_PROMPTS.en[patch.persona])) {
      state.persona = patch.persona
    }
    if ('intervalMinutes' in patch) state.intervalMinutes = Math.max(1, Math.min(60, Number(patch.intervalMinutes) || 6))
    if ('cooldownMinutes' in patch) state.cooldownMinutes = Math.max(1, Math.min(120, Number(patch.cooldownMinutes) || 8))
    if (patch.modelConfig && typeof patch.modelConfig === 'object') {
      state.modelConfig = { ...defaultModelConfig(), ...(state.modelConfig || {}), ...patch.modelConfig }
      state.modelConfig.protocol = resolveProtocol(state.modelConfig)
    }
    save()
    restartHeartbeat()
  }

  function setModelConfig(patch) {
    setConfig({ modelConfig: patch })
  }

  const unsubPrefs = prefs.subscribe(key => {
    if (key === SIDECAR_CONFIG_KEY) {
      const snap = getSnapshot()
      for (const fn of listeners) {
        try { fn(snap) } catch {}
      }
    } else if (key === STORAGE_KEY && !busy) {
      const next = load()
      if (JSON.stringify(next) !== JSON.stringify(state)) {
        state = next
        const snap = getSnapshot()
        for (const fn of listeners) {
          try { fn(snap) } catch {}
        }
      }
    }
  })

  // --- Observe Host Bridge ---
  const unsubBridge = bridge.onTransition((prev, next, info) => {
    const wasActive = ['thinking', 'working', 'tool', 'busy'].includes(prev)
    win.clearTimeout(waitingTimer)
    const lang = getLang(win)

    if (wasActive && next === 'idle') {
      state.stats.completedTurns = (state.stats.completedTurns || 0) + 1
      const msgs = bridge.getConversationMessages?.() || []
      const tail = msgs.slice(-2).map(m => `${m.role === 'user' ? (lang === 'en' ? 'User' : '用户') : (lang === 'en' ? 'Assistant' : '助手')}: ${m.text.slice(0, 260)}`).join('\n')
      if (tail) {
        pushInbox('afterthought', tail, info.sessionTitle)
        win.clearTimeout(afterthoughtTimer)
        afterthoughtTimer = win.setTimeout(() => {
          if (state.enabled && bridge.getSnapshot().sessionId === info.sessionId) tick({ manual: false, reason: 'afterthought' })
        }, 4500)
      }
    } else if (next === 'error') {
      state.stats.errorCount = (state.stats.errorCount || 0) + 1
      const last = bridge.getLatestAssistantMessage?.() || (lang === 'en' ? 'Conversation error occurred' : '会话发生异常中断')
      pushInbox('error', `${lang === 'en' ? 'Error: ' : '会话报错：'}${last.slice(0, 320)}`, info.sessionTitle)
      win.clearTimeout(afterthoughtTimer)
      afterthoughtTimer = win.setTimeout(() => {
        if (state.enabled && bridge.getSnapshot().sessionId === info.sessionId) tick({ manual: false, reason: 'error' })
      }, 3000)
    } else if (next === 'waiting') {
      waitingTimer = win.setTimeout(() => {
        const current = bridge.getSnapshot()
        if (current.sessionId === info.sessionId && current.status === 'waiting' && state.enabled) {
          const msg = lang === 'en'
            ? `"${info.sessionTitle || 'Current session'}" has waited for approval over 45s.`
            : `会话「${info.sessionTitle || '当前会话'}」已等待审批超过 45 秒。`
          pushInbox('waiting', msg, info.sessionTitle)
          tick({ manual: false, reason: 'waiting' })
        }
      }, 45000)
    }
  })

  // --- Observe Note Pad edits (debounced) ---
  let noteTimer = null
  const unsubNote = noteStore?.subscribe?.(snap => {
    const text = (snap.pages[snap.index] || '').trim()
    if (text.length < 24 || text.startsWith("Hello '84")) return
    win.clearTimeout(noteTimer)
    noteTimer = win.setTimeout(() => {
      const prefix = getLang(win) === 'en' ? `Note Pad P${snap.index + 1}: ` : `便签第 ${snap.index + 1} 页：`
      pushInbox('note', `${prefix}${text.slice(0, 320)}`)
    }, 6000)
  })

  function restartHeartbeat() {
    if (heartbeatTimer) win.clearInterval(heartbeatTimer)
    heartbeatTimer = win.setInterval(() => {
      if (state.enabled) tick({ manual: false, reason: 'heartbeat' })
    }, state.intervalMinutes * 60000)
  }
  restartHeartbeat()

  return {
    getSnapshot,
    pushInbox,
    tick,
    markUsed: id => markCandidate(id, 'used'),
    dismiss: id => markCandidate(id, 'discarded'),
    setConfig,
    setModelConfig,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    destroy() {
      win.clearInterval(heartbeatTimer)
      win.clearTimeout(afterthoughtTimer)
      win.clearTimeout(waitingTimer)
      win.clearTimeout(noteTimer)
      unsubBridge?.()
      unsubNote?.()
      unsubPrefs?.()
      listeners.clear()
    },
  }
}
