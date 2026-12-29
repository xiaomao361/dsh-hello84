import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { createHostBridge, selectActivity } from '../src/host-bridge.js'
import { formatConversationMarkdown } from '../src/apps/floppy.js'
import { createInnerLifeEngine } from '../src/innerlife.js'
import { readHostTurn } from '../src/sidecar-observer.js'

const text = value => ({ kind: 'text', text: value })
const thought = { kind: 'reasoning', text: 'private thought' }
const call = { kind: 'tool-call', argsRaw: 'private arguments' }
const step = (blocks, status = 'running') => ({
  kind: 'assistant-step', data: { turn: 2, step: 1, status, blocks },
})

function snapshot(entries) {
  const order = Object.keys(entries)
  const nodes = new Map(Object.entries(entries).reverse())
  return {
    order, nodes,
    locations: { getTurn: turn => turn === 2 ? order : [] },
    timeline: { turnOrder: [1, 2], turns: new Map([[2, { status: 'open' }]]) },
    navigation: { items: () => [{ response: 'truncated preview' }] },
  }
}

test('DSH 0.4 exports the ordered loaded window once and excludes process data', () => {
  const answer = step([thought, text('reply'), call, { kind: 'other', block: text('private') }], 'settled')
  answer.data.finalNode = { kind: 'assistant', blocks: answer.data.blocks }
  const chat = snapshot({
    first: { kind: 'user', data: { content: [{ type: 'text', text: '/Users/alice/old' }] } },
    hidden: { ...step([text('private')]), visibility: 'hidden' },
    context: { kind: 'context', data: { content: [text('private')] } },
    system: { kind: 'system-prompt', data: { text: 'private' } },
    steer: { kind: 'steering', data: { content: [
      { type: 'text', text: 'more' }, { type: 'file', attachment: { name: 'a.txt', path: 'private' } },
      { type: 'image', attachment: { url: 'private' } },
    ] } },
    answer,
    tool: { kind: 'tool-call', data: { root: { kind: 'tool-result', content: [text('private')] } } },
    tail: { kind: 'turn-tail', data: { closing: answer.data } },
  })
  chat.nodes.set('outside', step([text('private')]))
  const bridge = createHostBridge(null)
  bridge.update({ sessionId: 'a', chat })
  assert.equal('chat' in bridge.getSnapshot(), false)
  assert.deepEqual(bridge.getConversationMessages(), [
    { role: 'user', text: '/Users/alice/old' },
    { role: 'user', text: 'more\n\n[文件：a.txt]\n\n[图片]' },
    { role: 'assistant', text: 'reply' },
  ])
  assert.equal(bridge.getLatestAssistantMessage(), 'reply')
  assert.equal(readHostTurn(bridge).reply, 'reply')
  const md = formatConversationMarkdown(bridge.getConversationMessages())
  assert.match(md, /\/Users\/<user>\/old/)
  assert.doesNotMatch(md, /private|truncated|alice/)
  assert.equal(md.match(/reply/g).length, 1)
})

test('activity follows the live turn and distinguishes tool roots from settled results', () => {
  const chat = snapshot({ answer: step([thought]), tool: { kind: 'tool-call', data: {} } })
  const tool = chat.nodes.get('tool')
  assert.equal(selectActivity(chat), 'thinking')
  for (const phase of ['preparing', 'start']) {
    tool.data.root = { phase, argsRaw: 'private' }
    assert.equal(selectActivity(chat), 'tool')
  }
  tool.data.root = { kind: 'tool-result' }
  chat.nodes.set('answer', step([call]))
  assert.equal(selectActivity(chat), 'tool')
  chat.nodes.set('answer', step([{ kind: 'image' }]))
  assert.equal(selectActivity(chat), 'working')
  chat.nodes.set('answer', step([text('ok')], 'settled'))
  assert.equal(selectActivity(chat), 'busy')
  chat.timeline.turns.set(2, { status: 'closed' })
  tool.data.root = { phase: 'start' }
  assert.equal(selectActivity(chat), 'busy')
})

test('legacy messages retain partial step deduplication and tool precedence', () => {
  const legacy = {
    nodes: [{ kind: 'user', content: [text('q')] }, { kind: 'steering', content: [text('extra')] }],
    partial: { turn: 1, step: 2, blocks: [thought, text('partial')] },
  }
  const bridge = createHostBridge(null)
  bridge.setLegacy(legacy)
  assert.equal(bridge.getLatestAssistantMessage(), 'partial')
  assert.equal(selectActivity({ legacy }), 'working')
  legacy.runningCalls = [{}]
  assert.equal(selectActivity({ legacy }), 'tool')
  legacy.nodes.push({ kind: 'assistant', turn: 1, step: 2, blocks: [thought, call, text('final')] })
  bridge.update({ chat: { legacy } })
  assert.deepEqual(bridge.getConversationMessages().map(m => m.text), ['q', 'extra', 'final'])
})

test('empty, private-only and switched sessions never read the rendered fallback or fire completion', t => {
  const { window } = new JSDOM('<main data-conversation-content><p data-chat-flow-kind="assistant">other</p></main>')
  t.after(() => window.close())
  const bridge = createHostBridge(window)
  const endings = []
  bridge.onTransition(() => endings.push(bridge.getLatestAssistantMessage()))
  bridge.update({ sessionId: 'a', status: 'working', chat: snapshot({ a: step([text('one')]) }) })
  bridge.update({ sessionId: 'b', status: 'idle' })
  assert.deepEqual(bridge.getConversationMessages(), [])
  for (const chat of [null, snapshot({}), snapshot({ a: step([thought, call]) }), { legacy: { nodes: [] } }]) {
    bridge.update({ chat })
    assert.deepEqual(bridge.getConversationMessages(), [])
  }
  assert.deepEqual(endings, [])
  bridge.update({ status: 'working', chat: snapshot({ a: step([text('two')]) }) })
  assert.deepEqual(endings, ['two'])
})

test('DOM-only hosts scope the transcript and composer to the selected session', t => {
  const { window } = new JSDOM(`
    <main data-conversation-session="a"><p data-chat-flow-kind="assistant">other</p><textarea>A</textarea></main>
    <main data-conversation-session="b"><p data-chat-flow-kind="assistant">selected</p><textarea>B</textarea></main>`)
  t.after(() => window.close())
  const bridge = createHostBridge(window)
  bridge.update({ sessionId: 'b' })
  assert.equal(bridge.getLatestAssistantMessage(), 'selected')
  assert.equal(bridge.getHostDraft(), 'B')
  bridge.update({ sessionId: 'c' })
  assert.deepEqual(bridge.getConversationMessages(), [])
  assert.equal(bridge.fillHostDraft('wrong'), false)
})

test('delayed InnerLife callbacks cannot inspect another session’s draft', t => {
  const { window } = new JSDOM()
  let reminder
  window.setTimeout = fn => { reminder = fn }
  const bridge = createHostBridge(window, { initialState: { sessionId: 'a' } })
  let reads = 0
  bridge.setInputController({ getDraft: () => { reads++; return '' } })
  const engine = createInnerLifeEngine(window, bridge)
  t.after(() => { engine.destroy(); window.close() })
  for (const status of ['waiting', 'idle', 'error']) {
    bridge.update({ sessionId: 'a', status: 'working', chat: snapshot({ a: step([text('reply')]) }) })
    bridge.update({ status })
    bridge.update({ sessionId: 'b', status })
    reminder()
    assert.equal(reads, 0)
  }
})

test('rejected and stale input actions never write into a fallback composer', t => {
  const { window } = new JSDOM('<textarea data-composer-input>untouched</textarea>')
  t.after(() => window.close())
  const bridge = createHostBridge(window, { initialState: { sessionId: 'a' } })
  const release = bridge.setInputController({
    sessionId: 'a', getDraft: () => 'draft',
    captureInsertion: () => ({ start: 1, end: 1, draftRev: 2 }), insertText: () => false,
  })
  assert.equal(bridge.fillHostDraft('new'), false)
  bridge.update({ sessionId: 'b' })
  assert.equal(bridge.getHostDraft(), '')
  assert.equal(bridge.fillHostDraft('wrong'), false)
  let submits = 0
  let rev = 4
  bridge.setInputController({
    sessionId: 'b', getDraft: () => 'new draft', getDraftRev: () => rev,
    captureInsertion: () => ({ start: 2, end: 2, draftRev: 5 }),
    insertText(value, range) {
      assert.deepEqual(range, { start: 0, end: 9, draftRev: 5 })
      return value === 'valid'
    },
    submit: () => { submits++ },
  })
  release()
  assert.equal(bridge.sendHostMessage('valid'), false)
  assert.equal(submits, 0)
  rev = 5
  assert.equal(bridge.sendHostMessage('valid'), true)
  assert.equal(submits, 1)
  assert.equal(window.document.querySelector('textarea').value, 'untouched')
})

test('built Mini DSH observes same-key deltas, status changes, main-session input and teardown', t => {
  const { window } = new JSDOM('<div id="slots"></div><main data-conversation-content><p data-chat-flow-kind="assistant">stale</p></main>',
    { url: 'https://example.test/', runScripts: 'outside-only' })
  globalThis.window = window
  const slots = new Map()
  let subscriptions = 0
  const observable = value => ({
    getSnapshot: () => value,
    subscribe: () => { subscriptions++; return () => { subscriptions-- } },
  })
  const services = {
    sessions: { list: observable({ phase: 'ready', ids: ['a'], byId: { a: { title: 'Primary' } } }) },
    workspaces: { list: observable({}) },
    'uiSession:sessionStatus': observable(new Map([['a', { pendingInteraction: {} }]])),
  }
  const disposers = []
  const root = createRoot(window.document.querySelector('#slots'))
  t.after(() => {
    root.unmount()
    for (const dispose of disposers.reverse()) dispose()
    window.close()
    delete globalThis.window
    assert.equal(subscriptions, 0)
  })
  window.__ModuleLoader__ = {
    load: mod => mod.factory(() => React).apply({
      inject: (_, fn) => fn({ get: key => services[key], effect: fn => disposers.push(fn()) }),
      slots: { inject: (_, fn) => fn(), register: ({ name }, component) => slots.set(name, component) },
      effect: fn => disposers.push(fn()),
    }),
  }
  window.eval(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'))
  const Header = slots.get('conversation.session.header.utilities')
  const Input = slots.get('conversation.input.left')
  const Hero = slots.get('conversation.hero.frame')
  const shadow = window.document.querySelector('#dsh-hello84-host').shadowRoot
  shadow.querySelector('.h84-mini-mac').click()
  assert.match(shadow.querySelector('.h84-session-row.is-waiting .h84-session-title').textContent, /Primary/)
  const peek = () => shadow.querySelector('[data-peek-head]').textContent
  const status = () => shadow.querySelector('.h84-mini-wrap').dataset.status
  let chat = snapshot({ a: step([thought]) })
  const listeners = new Set()
  const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn) }
  const useChat = select => React.useSyncExternalStore(subscribe, () => select(chat))
  const session = { running: true, openState: 'open' }
  const statuses = new Map()
  const writes = []
  const props = {
    sessionId: 'a', useChat, useSession: select => select(session), useSessionStatus: select => select(statuses),
    useSessionRetainInfo: select => select({ retainedBy: { mainView: 1 } }),
    useInput: select => select({ draft: 'first', draftRev: 3 }),
    inputActions: {
      captureInsertion: () => ({ start: 1, end: 4, draftRev: 3 }),
      insertText: (value, range) => { writes.push([value, { ...range }]); return true },
      submit: () => writes.push('unexpected submit'),
    },
  }
  const render = () => flushSync(() => root.render(React.createElement(React.Fragment, null,
    React.createElement(Header, props), React.createElement(Input, props),
    React.createElement(Input, { ...props, sessionId: 'embedded', useSessionRetainInfo: select => select({ retainedBy: {} }) }),
  )))
  render()
  assert.equal(status(), 'thinking')
  assert.doesNotMatch(peek(), /private|stale/)
  for (const value of ['first', 'second']) {
    chat.nodes.set('a', step([thought, text(value)]))
    chat = { ...chat }
    flushSync(() => { for (const fn of listeners) fn() })
    assert.equal(status(), 'working')
    assert.match(peek(), new RegExp(value))
  }
  shadow.querySelector('[data-remote-input]').value = 'fill'
  shadow.querySelector('[data-act="fill"]').click()
  assert.deepEqual(writes, [['fill', { start: 1, end: 4, draftRev: 3 }]])
  statuses.set('a', { pendingInteraction: {} })
  render()
  assert.equal(status(), 'waiting')
  statuses.clear()
  session.running = false
  chat = { ...chat, timeline: { turnOrder: [2], turns: new Map([[2, { end: { data: { reason: { kind: 'interrupted' } } } }]]) } }
  render()
  assert.equal(status(), 'error')
  props.sessionId = 'b'
  chat = snapshot({})
  render()
  assert.doesNotMatch(peek(), /second|stale/)
  chat = { legacy: { nodes: [{ kind: 'assistant', blocks: [text('legacy answer')] }] } }
  render()
  assert.match(peek(), /legacy answer/)
  flushSync(() => root.render(React.createElement(Hero, { hero: true })))
  assert.equal(listeners.size, 0)
  assert.doesNotMatch(peek(), /legacy answer|stale/)
  delete props.useSessionRetainInfo
  render()
  assert.match(peek(), /legacy answer/)
  delete props.useChat
  window.document.querySelector('main p').textContent = 'dom only'
  render()
  assert.match(peek(), /dom only/)
  assert.equal(subscriptions, 3)
})
