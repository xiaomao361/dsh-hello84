import { getPrefs } from './prefs.js'

const MODE_KEY = 'minidsh.observerMode'
const BUBBLE_BUDGET_KEY = 'minidsh.observerBubbles'
const MODES = ['off', 'mark', 'bubble']
const ACTIVE = new Set(['busy', 'thinking', 'working', 'tool'])
const READY = new Set(['idle', 'waiting'])
const INTENT = /待执行|拟执行|准备(?:执行|重启|部署|发布|回滚|删除|清空|清理|清除|在|将)|接下来|下一步|(?:我|我们)(?:打算|计划|会|将)|(?:需要你|请你?)(?:确认|批准|授权)|\b(?:next steps?|pending actions?|i (?:will|plan to)|we (?:will|plan to)|please (?:confirm|approve)|(?:after|once) you (?:confirm|approve))\b/i
const NON_ACTION = /例如|举例|假设|只(?:是|用于|讨论)|仅(?:讨论|供)|禁止|严禁|不要|不应|不会|无需|暂不|不(?:建议|执行|重启|发布|部署|回滚|清空|删除)|已(?:经)?(?:完成|执行|重启|部署|发布|回滚|清空|删除)|\b(?:for example|hypothetical|do not|don't|never|will not|won't|already|was completed|has been completed)\b/i
const PRODUCTION = /生产(?:环境|服务|库|数据库|机器|服务器|实例|系统|集群|节点|上|的|$)|线上|\bprod(?:uction)?\b/i
const PRODUCTION_CHANGE = /重启|发布|部署|回滚|覆盖|下线|停[止机]|删除|清空|\b(?:restart|deploy|roll back|overwrite|shut down|stop|delete|truncate|drop)\b/i
const DATA_LOSS = /(?:删库|清库|(?:删除|清空|清除|删掉).{0,18}(?:数据库|数据表|数据|记录|备份|旧库)|\b(?:drop|truncate|wipe|delete all)\b.{0,32}\b(?:data|database|tables?|records?|backups?)\b)/i

export function readHostTurn(bridge) {
  const messages = bridge.getConversationMessages()
  const index = messages.findLastIndex(message => message.role === 'user')
  return {
    index,
    request: messages[index]?.text || '',
    reply: messages.slice(index + 1)
      .filter(message => message.role === 'assistant')
      .map(message => message.text)
      .join('\n\n'),
  }
}

export function findPendingRisk(reply) {
  let inPlan = false
  for (const line of reply.split(/\r?\n/)) {
    const text = line.trim()
    if (!text) continue
    const listItem = /^(?:[-*+]\s|\d+[.)、]\s?)/.test(text)
    const heading = !listItem && /[:：]\s*\**$/.test(text)
    if (!listItem) inPlan = heading && INTENT.test(text) && !NON_ACTION.test(text)
    for (const quote of text.split(/(?<=[。！？!?])\s*|(?<=\.)\s+(?=[A-Z])/u)) {
      if (NON_ACTION.test(quote) || !(inPlan || INTENT.test(quote))) continue
      if (DATA_LOSS.test(quote) && !/(?:临时|一次性)(?:测试|本地)?(?:库|数据库|表|数据)|\b(?:temporary|disposable) (?:test )?(?:database|table|data)\b/i.test(quote)) {
        return { kind: 'dataLoss', quote }
      }
      if (PRODUCTION.test(quote) && PRODUCTION_CHANGE.test(quote)) return { kind: 'production', quote }
    }
  }
  return null
}

export function createSidecarObserver(win, bridge) {
  const prefs = getPrefs(win)
  const listeners = new Set()
  const bubbled = new Set()
  let { sessionId, status } = bridge.getSnapshot()
  let mode = readMode()
  let baseline = sessionId && mode !== 'off' ? readHostTurn(bridge) : null
  let finding = null
  let settleTimer = null
  let quiet = false

  function readMode() {
    const saved = prefs.get(MODE_KEY)
    return MODES.includes(saved) ? saved : 'mark'
  }

  function getSnapshot() {
    return { mode, finding, quiet }
  }

  function emit(bubble = false) {
    for (const listener of listeners) listener(getSnapshot(), bubble)
  }

  function clearSettleTimer() {
    win.clearTimeout(settleTimer)
    settleTimer = null
  }

  function claimBubble(candidate) {
    if (quiet || mode !== 'bubble') return false
    const key = JSON.stringify([sessionId, candidate.quote.replace(/^(?:[-*+]\s+|\d+[.)、]\s*)/, '').trim()])
    if (bubbled.has(key)) return false
    const day = new Date().toDateString()
    const budget = prefs.get(BUBBLE_BUDGET_KEY)
    const count = budget?.day === day ? Number(budget.count) || 0 : 0
    if (count >= 2) return false
    if (bubbled.size >= 64) bubbled.delete(bubbled.values().next().value)
    bubbled.add(key)
    prefs.set(BUBBLE_BUDGET_KEY, { day, count: count + 1 })
    return true
  }

  function inspectSettledTurn() {
    const turn = readHostTurn(bridge)
    if (!turn.reply || (turn.reply === baseline?.reply && turn.index === baseline?.index)) return
    clearSettleTimer()
    baseline = turn
    const candidate = findPendingRisk(turn.reply)
    finding = candidate
    emit(candidate ? claimBubble(candidate) : false)
  }

  const unsubscribeHost = bridge.subscribe(next => {
    const previousStatus = status
    status = next.status
    if (next.sessionId !== sessionId) {
      clearSettleTimer()
      sessionId = next.sessionId
      baseline = sessionId && mode !== 'off' ? readHostTurn(bridge) : null
      finding = null
      emit()
      return
    }
    if (!sessionId || mode === 'off') return
    if (ACTIVE.has(status) || !READY.has(status)) {
      clearSettleTimer()
      if (finding) {
        finding = null
        emit()
      }
      return
    }
    if (previousStatus === 'waiting' && status === 'idle') {
      clearSettleTimer()
      if (finding) {
        finding = null
        emit()
      }
      return
    }
    if (ACTIVE.has(previousStatus)) {
      // The host can publish its state before its final reply.
      settleTimer = win.setTimeout(() => {
        settleTimer = null
        inspectSettledTurn()
      }, 800)
    }
    if (settleTimer !== null) inspectSettledTurn()
  })

  const unsubscribePrefs = prefs.subscribe(key => {
    if (key !== MODE_KEY) return
    const previousMode = mode
    mode = readMode()
    if (previousMode === 'off' || mode === 'off') {
      clearSettleTimer()
      baseline = sessionId && mode !== 'off' ? readHostTurn(bridge) : null
      finding = null
    }
    emit()
  })

  return {
    getSnapshot,
    setMode(next) {
      if (MODES.includes(next) && next !== mode) prefs.set(MODE_KEY, next)
    },
    setQuiet(next) {
      if (next === quiet) return
      quiet = next
      emit()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    destroy() {
      clearSettleTimer()
      unsubscribeHost()
      unsubscribePrefs()
      listeners.clear()
    },
  }
}
