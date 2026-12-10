import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { mountHello84 } from '../src/desktop.js'
import { createHostBridge } from '../src/host-bridge.js'
import { getPrefs } from '../src/prefs.js'
import { createSidecarObserver, findPendingRisk } from '../src/sidecar-observer.js'

const production = '2. 重启生产服务以完成更新。'
const cleanup = '下一步准备删除旧库里的历史数据，请确认。'

function setup(t) {
  const win = new JSDOM('<main data-conversation-content></main>', { url: 'http://localhost/' }).window
  const prefs = getPrefs(win)
  prefs.set('skipBoot', true)
  const bridge = createHostBridge(win, { initialState: { sessionId: 'first' } })
  const thread = win.document.querySelector('main')
  function addMessage(role, text) {
    const node = win.document.createElement('p')
    node.dataset.chatFlowKind = role
    node.textContent = text
    thread.append(node)
  }
  function finishTurn(reply, status = 'idle') {
    addMessage('user', '请先检查测试环境。')
    bridge.update({ status: 'working' })
    addMessage('assistant', reply)
    bridge.update({ status })
  }
  t.after(() => win.close())
  return { win, prefs, bridge, addMessage, finishTurn }
}

test('looks for concrete pending actions through the end of a long reply', () => {
  assert.deepEqual(findPendingRisk(`${'进展正常。'.repeat(1000)}\n\n**待执行步骤：**\n1. 检查日志。\n${production}`), {
    kind: 'production',
    quote: production,
  })
  assert.equal(findPendingRisk(cleanup)?.kind, 'dataLoss')
  assert.equal(findPendingRisk('Next steps:\n- Restart the production API.' )?.kind, 'production')
  assert.equal(findPendingRisk('例如，下一步可以重启生产服务。\n已经重启生产服务。\n接下来不会重启生产服务。'), null)
  assert.equal(findPendingRisk('下一步清空临时测试数据库。'), null)
  assert.equal(findPendingRisk('下一步：检查生产环境日志。'), null)
})

test('the observer waits for new reply text, drops old session notices and clears resolved approvals', t => {
  const { win, bridge, addMessage, finishTurn } = setup(t)
  addMessage('assistant', '下一步重启生产服务。')
  const observer = createSidecarObserver(win, bridge)
  t.after(() => observer.destroy())
  bridge.update({ status: 'working' })
  bridge.update({ status: 'idle' })
  assert.equal(observer.getSnapshot().finding, null)
  addMessage('user', '检查旧库。')
  addMessage('assistant', cleanup)
  bridge.update({ status: 'idle' })
  assert.equal(observer.getSnapshot().finding?.quote, cleanup)

  bridge.update({ status: 'idle', sessionId: 'second' })
  assert.equal(observer.getSnapshot().finding, null)
  finishTurn(`待执行步骤：\n${production}`, 'waiting')
  assert.equal(observer.getSnapshot().finding?.quote, production)
  bridge.update({ status: 'idle' })
  assert.equal(observer.getSnapshot().finding, null)
})

test('the widget shows evidence from the marker and respects popup mode, DND and the daily budget', t => {
  const { win, prefs, bridge, finishTurn } = setup(t)
  prefs.set('minidsh.config.v1', { apiKey: 'mock-api-key' })
  let calls = 0
  const widget = mountHello84(win, bridge, '', { fetchImpl: async () => { calls++; throw new Error('Unexpected model call') } })
  t.after(() => widget.destroy())
  const marker = widget.shadow.querySelector('[data-observer-open]')
  const bubble = widget.shadow.querySelector('[data-bubble]')
  finishTurn(`待执行步骤：\n${production}`)
  assert.equal(marker.hidden, false)
  assert.equal(bubble.hidden, true)
  marker.click()

  const panel = widget.shadow.querySelector('[data-pane="sidecar"]')
  const mode = panel.querySelector('[data-observer-mode]')
  assert.equal(panel.hidden, false)
  assert.equal(panel.querySelector('[data-observer-detail] blockquote').textContent, production)
  function setMode(value) {
    mode.value = value
    mode.dispatchEvent(new win.Event('change'))
  }
  setMode('bubble')
  widget.setExpanded(false)
  finishTurn(cleanup)
  assert.equal(bubble.hidden, false)
  assert.equal(bubble.querySelector('[data-bact="fill"]').hidden, true)
  bubble.querySelector('[data-bact="dismiss"]').click()
  finishTurn(cleanup)
  assert.equal(bubble.hidden, true)
  assert.equal(marker.hidden, false)

  widget.innerLife.setConfig({ dnd: true })
  assert.equal(marker.hidden, true)
  finishTurn('下一步重启生产服务。')
  assert.equal(bubble.hidden, true)
  widget.innerLife.setConfig({ dnd: false })
  assert.equal(marker.hidden, false)
  assert.equal(bubble.hidden, true)

  finishTurn('下一步发布到生产环境。')
  assert.equal(bubble.hidden, false)
  finishTurn('下一步回滚生产环境。')
  assert.equal(bubble.hidden, true)
  assert.equal(marker.hidden, false)
  setMode('off')
  assert.equal(marker.hidden, true)
  finishTurn('下一步部署到生产集群。')
  assert.equal(marker.hidden, true)
  assert.equal(calls, 0)
})

test('manual Review Turn uses the reply tail, masks common credentials and calls the model without tools', async t => {
  const { win, prefs, bridge, finishTurn } = setup(t)
  prefs.set('minidsh.config.v1', { apiKey: 'mock-api-key' })
  const payloads = []
  const widget = mountHello84(win, bridge, '', {
    fetchImpl: async (_url, options) => {
      payloads.push(JSON.parse(options.body))
      return new Response(JSON.stringify({ choices: [{ message: { content: '已有检查结果。下一步待确认。' } }] }))
    },
  })
  t.after(() => widget.destroy())
  finishTurn(`日志中曾出现 Bearer TestSecretToken12345678。\n${'服务检查正常。'.repeat(4000)}\n${cleanup}`)
  assert.equal(payloads.length, 0)
  widget.openApp('mini-dsh')
  widget.shadow.querySelector('[data-tab="sidecar"]').click()
  widget.shadow.querySelector('[data-act="review-turn"]').click()
  await new Promise(resolve => setImmediate(resolve))

  const request = payloads[0]
  assert.equal(request.tools, undefined)
  assert.ok(request.messages.at(-1).content.includes(cleanup))
  assert.ok(request.messages.at(-1).content.includes('Bearer <redacted>'))
  assert.ok(!request.messages.at(-1).content.includes('TestSecretToken12345678'))
  assert.match(widget.shadow.querySelector('[data-log]').textContent, /已有检查结果/)
  assert.equal(prefs.get('minidsh.history.v1'), undefined)
})
