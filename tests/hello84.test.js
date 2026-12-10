import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

import { createHostBridge, sanitizePaths, normalizeSessions } from '../src/host-bridge.js'
import { createNotePadStore } from '../src/apps/notepad.js'
import { formatConversationMarkdown } from '../src/apps/floppy.js'
import { createAlarmStore, formatDuration } from '../src/apps/alarm.js'
import { runSidecarTurn } from '../src/apps/mini-dsh.js'
import { createMinesweeperGame } from '../src/apps/minesweeper.js'
import { createInnerLifeEngine, isNoShareOutput, shareSimilarity } from '../src/innerlife.js'
import { createTerminalEngine, completeCommand } from '../src/apps/terminal.js'
import { mountHello84 } from '../src/desktop.js'
import { validateProxyTarget, buildUpstreamProxyHeaders } from '../index.js'
import { resolveProtocol, buildEndpoint, toAnthropicPayload } from '../src/llm-client.js'
import { getPrefs } from '../src/prefs.js'
import { getLang } from '../src/i18n.js'

function makeDom() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div data-conversation-content>
      <div data-chat-flow-kind="user">帮我查 /Users/zhouwei/secret/app.js</div>
      <div data-chat-flow-kind="assistant">已检查完成，建议加单测。</div>
    </div>
    <form id="composer"><textarea id="draft" data-composer-input></textarea><button id="send" type="submit">发送</button></form>
  </body></html>`, { url: 'http://localhost/' })
  return dom.window
}

test('sanitizePaths masks macOS, Linux and Windows user paths', () => {
  assert.equal(sanitizePaths('/Users/zhouwei/projects/app'), '/Users/<user>/projects/app')
  assert.equal(sanitizePaths('/home/alice/code/a.ts'), '/home/<user>/code/a.ts')
  assert.equal(sanitizePaths('C:\\Users\\Bob\\Desktop\\x.txt'), 'C:\\Users\\<user>\\Desktop\\x.txt')
})

test('HostBridge reads messages, fills host draft, and emits status transitions', () => {
  const win = makeDom()
  const transitions = []
  const bridge = createHostBridge(win, { initialState: { status: 'idle', sessionId: 's1', sessionTitle: 'Demo' } })
  bridge.onTransition((prev, next) => transitions.push([prev, next]))

  bridge.update({ status: 'thinking' })
  bridge.update({ status: 'waiting' })
  assert.deepEqual(transitions, [['idle', 'thinking'], ['thinking', 'waiting']])

  assert.equal(bridge.fillHostDraft('hello from mac'), true)
  assert.equal(bridge.getHostDraft(), 'hello from mac')

  const msgs = bridge.getConversationMessages()
  assert.equal(msgs.length, 2)
  assert.equal(msgs[0].role, 'user')
  assert.equal(bridge.getLatestAssistantMessage(), '已检查完成，建议加单测。')
})

test('normalizeSessions sorts pinned first and marks waiting/running states', () => {
  const list = {
    phase: 'ready',
    ids: ['a', 'b'],
    byId: {
      a: { id: 'a', title: 'Old Pinned', updatedAt: 100, running: false },
      b: { id: 'b', title: 'New Waiting', updatedAt: 200, running: true },
    },
  }
  const workspaces = { pinnedSessionIds: ['a'], archivedSessionIds: [] }
  const statuses = new Map([['b', { running: true, pendingInteraction: { kind: 'approval' } }]])
  const rows = normalizeSessions(list, workspaces, statuses)
  assert.equal(rows[0].id, 'a')
  assert.equal(rows[1].status, 'waiting')
})

test('NotePadStore persists pages, flips pages, and appends sidecar notes', () => {
  const win = makeDom()
  const store = createNotePadStore(win)
  store.setPageText('First page draft')
  store.nextPage()
  store.setPageText('Second page draft')
  const idx = store.appendNote('Review', 'Fix edge case')
  assert.equal(idx, 2)
  const reloaded = createNotePadStore(win)
  assert.equal(reloaded.getSnapshot().pages[0], 'First page draft')
  assert.match(reloaded.getSnapshot().pages[2], /\[Review\]/)
})

test('Floppy Disk formats sanitized Markdown export', () => {
  const md = formatConversationMarkdown([
    { role: 'user', text: '查看 /Users/zhouwei/file.js' },
    { role: 'assistant', text: '搞定。' },
  ], { title: 'Test Session', sanitize: true })
  assert.match(md, /# Test Session/)
  assert.match(md, /\/Users\/<user>\/file\.js/)
  assert.match(md, /## 助手/)
})

test('AlarmStore triggers callbacks on host task completion and waiting', () => {
  const win = makeDom()
  const rings = []
  const bridge = createHostBridge(win, { initialState: { status: 'working', sessionId: 's1', sessionTitle: 'Build' } })
  const alarm = createAlarmStore(win, bridge, (msg, kind) => rings.push({ msg, kind }))
  bridge.update({ status: 'idle' })
  bridge.update({ status: 'waiting' })
  assert.equal(rings.length, 2)
  assert.equal(rings[0].kind, 'complete')
  assert.equal(rings[1].kind, 'waiting')
  assert.equal(formatDuration(125), '02:05')
  alarm.destroy()
})

test('Mini DSH Sidecar executes OpenAI-compatible tool calls and returns final reply', async () => {
  let step = 0
  let wrote = null
  const fakeFetch = async () => {
    step++
    if (step === 1) {
      return {
        ok: true,
        async json() {
          return {
            choices: [{
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [{
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'write_note', arguments: JSON.stringify({ title: 'TODO', content: 'Ship Hello 84' }) },
                }],
              },
            }],
          }
        },
      }
    }
    return {
      ok: true,
      async json() {
        return { choices: [{ message: { role: 'assistant', content: '已经帮你记到便签里了。' } }] }
      },
    }
  }

  const res = await runSidecarTurn({
    config: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-test', model: 'deepseek-flash' },
    messages: [{ role: 'user', content: '记个便签' }],
    toolHandlers: {
      write_note(args) { wrote = args; return { ok: true, page: 1 } },
    },
    fetchImpl: fakeFetch,
  })

  assert.deepEqual(wrote, { title: 'TODO', content: 'Ship Hello 84' })
  assert.equal(res.toolLogs.length, 1)
  assert.equal(res.reply, '已经帮你记到便签里了。')
})

test('Minesweeper never hits a mine on first click and supports flagging & win', () => {
  const game = createMinesweeperGame(4, 4, 2, () => 0)
  const st1 = game.reveal(0, 0)
  assert.equal(st1, 'playing')
  const board = game.getState().board
  const mineCell = board.flat().find(c => c.mine)
  assert.ok(mineCell)
  game.toggleFlag(mineCell.r, mineCell.c)
  assert.equal(game.getState().minesLeft, 1)
  // Reveal all safe cells
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (!board[r][c].mine && !board[r][c].flagged) game.reveal(r, c)
    }
  }
  assert.equal(game.getState().status, 'won')
})

test('mountHello84 mounts in Shadow DOM, switches screen modes, and opens apps cleanly', () => {
  const win = makeDom()
  const bridge = createHostBridge(win, { initialState: { status: 'idle', sessionId: 's1', sessionTitle: 'Demo', sessions: [] } })
  const widget = mountHello84(win, bridge, '.h84-stage{}')
  const host = win.document.getElementById('dsh-hello84-host')
  assert.ok(host)
  assert.equal(host.style.width, '0px')
  assert.equal(host.style.height, '0px')
  assert.equal(host.style.pointerEvents, 'none')
  assert.equal(host.style.top, '')
  try {
    widget.setExpanded(true)
    widget.applyScreenMode('green')
    assert.equal(widget.getScreenMode(), 'green')
    widget.openApp('notepad')
    widget.openApp('innerlife')
    widget.openApp('alarm')
    assert.ok(widget.shadow.querySelector('[data-app="notepad"]'))
    assert.ok(widget.shadow.querySelector('[data-app="innerlife"]'))
    assert.ok(widget.shadow.querySelector('[data-app="alarm"]'))
  } finally {
    widget.destroy()
  }
  assert.equal(win.document.getElementById('dsh-hello84-host'), null)
})

test('InnerLife honors [NO_SHARE], dedup similarity, and model-backed proactive shares', async () => {
  assert.equal(isNoShareOutput('[NO_SHARE]'), true)
  assert.equal(isNoShareOutput('检查一下边界条件'), false)
  assert.ok(shareSimilarity('刚才修改了接口参数校验逻辑，建议补个空值单测。', '刚才修改了接口参数校验逻辑，建议补个空值单测验证。') >= 0.58)

  const win = makeDom()
  const bridge = createHostBridge(win, { initialState: { status: 'idle', sessionId: 's1', sessionTitle: 'API 重构' } })
  const shared = []
  let callIndex = 0
  const fakeFetch = async () => {
    callIndex++
    const content = callIndex === 1
      ? '[NO_SHARE]'
      : '刚才改了接口参数校验，别忘了把空数组和超时重试的边界单测一起补上。'
    return {
      ok: true,
      async json() { return { choices: [{ message: { content } }] } },
    }
  }

  // Configure API key so model path runs
  win.localStorage.setItem('dsh-hello84.minidsh.config.v1', JSON.stringify({
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-test',
    model: 'deepseek-flash',
  }))

  const il = createInnerLifeEngine(win, bridge, {
    onProactiveShare: item => shared.push(item),
    fetchImpl: fakeFetch,
  })

  il.pushInbox('afterthought', '改完 API 参数校验')
  const r1 = await il.tick({ manual: true })
  assert.equal(r1.outcome, 'no_share')
  assert.equal(shared.length, 0)

  il.pushInbox('afterthought', '改完 API 参数校验，准备提交')
  const r2 = await il.tick({ manual: true })
  assert.equal(r2.outcome, 'shared')
  assert.equal(shared.length, 1)
  assert.equal(il.getSnapshot().pending.length, 1)

  // Duplicate suppression on non-manual tick (requires opt-in allowBackgroundModel)
  assert.equal(il.getSnapshot().allowBackgroundModel, false)
  il.setConfig({ cooldownMinutes: 0, allowBackgroundModel: true })
  il.pushInbox('afterthought', '再次确认参数校验')
  const r3 = await il.tick({ manual: false })
  assert.equal(r3.outcome, 'dedup')
  assert.equal(il.getSnapshot().pending.length, 1)

  il.destroy()
})

test('Retro Terminal executes DSH and Hello 84 commands cleanly', async () => {
  const win = makeDom()
  let openedSession = null
  let switchedMode = null
  const bridge = createHostBridge(win, {
    initialState: {
      status: 'idle',
      sessionId: 's1',
      sessionTitle: 'Alpha',
      sessions: [
        { id: 's1', title: 'Alpha', status: 'idle' },
        { id: 's2', title: 'Beta Deploy', status: 'waiting' },
      ],
    },
    openSession: id => { openedSession = id },
  })
  const noteStore = createNotePadStore(win)
  const alarmStore = createAlarmStore(win, bridge)
  const term = createTerminalEngine({
    win,
    bridge,
    noteStore,
    alarmStore,
    desktopApi: { applyScreenMode: m => { switchedMode = m } },
  })

  const ls = await term.execute('ls sessions')
  assert.match(ls.output, /Beta Deploy/)

  const cd = await term.execute('cd 2')
  assert.equal(openedSession, 's2')
  assert.match(cd.output, /Beta Deploy/)

  await term.execute('draft quick check')
  assert.equal(bridge.getHostDraft(), 'quick check')

  await term.execute('note ship terminal')
  assert.ok(noteStore.getSnapshot().pages.some(p => p.includes('ship terminal')))

  await term.execute('mode amber')
  assert.equal(switchedMode, 'amber')

  const catRes = await term.execute('cat note 2')
  assert.match(catRes.output, /ship terminal/)

  alarmStore.destroy()
})

test('validateProxyTarget blocks SSRF/private hosts and non-completion paths', () => {
  assert.equal(validateProxyTarget('https://api.deepseek.com/v1/chat/completions').ok, true)
  assert.equal(validateProxyTarget('http://127.0.0.1:8080/v1/chat/completions').ok, false)
  assert.equal(validateProxyTarget('http://localhost:11434/v1/chat/completions').ok, false)
  assert.equal(validateProxyTarget('http://169.254.169.254/latest/meta-data').ok, false)
  assert.equal(validateProxyTarget('http://192.168.1.10/v1/chat/completions').ok, false)
  assert.equal(validateProxyTarget('https://api.deepseek.com/v1/models').ok, false)
})

test('sanitizePaths also masks API keys and bearer tokens', () => {
  const raw = 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc KEY=sk-proj-1234567890abcdef1234'
  const clean = sanitizePaths(raw)
  assert.doesNotMatch(clean, /eyJhbGciOiJIUzI1NiJ9/)
  assert.doesNotMatch(clean, /1234567890abcdef1234/)
  assert.match(clean, /Bearer <redacted>/)
  assert.match(clean, /sk-proj-<redacted>/)
})

test('AlarmStore uses absolute timestamps without drift and persists across reloads', () => {
  const win = makeDom()
  const bridge = createHostBridge(win)
  const rings = []
  const alarm1 = createAlarmStore(win, bridge, (msg, kind) => rings.push({ msg, kind }))
  alarm1.start(5, '深潜')
  const endAt = alarm1.getSnapshot().endAt
  assert.ok(endAt > Date.now())

  // Simulate background jump to 10s before end
  alarm1.tick(endAt - 10000)
  assert.equal(alarm1.getSnapshot().remaining, 10)

  // Reload from prefs while running
  alarm1.destroy()
  const alarm2 = createAlarmStore(win, bridge, (msg, kind) => rings.push({ msg, kind }))
  assert.equal(alarm2.getSnapshot().running, true)
  assert.equal(alarm2.getSnapshot().label, '深潜')

  // Jump past endAt -> rings immediately
  alarm2.tick(endAt + 1000)
  assert.equal(alarm2.getSnapshot().running, false)
  assert.equal(rings.at(-1)?.kind, 'alarm')
  alarm2.destroy()
})

test('Mini DSH Sidecar supports SSE streaming and auto-fallback to /hello84/proxy on CORS failure', async () => {
  const seenUrls = []
  const chunks = []
  const encoder = new TextEncoder()
  const sseBody = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"你好，"}}]}\n\n'))
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"1984！"}}]}\n\n'))
      controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      controller.close()
    },
  })

  const fakeFetch = async url => {
    seenUrls.push(url)
    if (seenUrls.length === 1) throw new TypeError('Failed to fetch')
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/event-stream' }),
      body: sseBody,
    }
  }

  const res = await runSidecarTurn({
    config: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-test', model: 'deepseek-flash' },
    messages: [{ role: 'user', content: 'hi' }],
    stream: true,
    onDelta: delta => chunks.push(delta),
    fetchImpl: fakeFetch,
  })

  assert.deepEqual(seenUrls, ['https://api.deepseek.com/v1/chat/completions', '/hello84/proxy'])
  assert.deepEqual(chunks, ['你好，', '1984！'])
  assert.equal(res.reply, '你好，1984！')
})

test('InnerLife respects DND mode and reacts immediately when Sidecar API key is saved', async () => {
  const win = makeDom()
  const bridge = createHostBridge(win)
  const popped = []
  const il = createInnerLifeEngine(win, bridge, {
    onProactiveShare: item => popped.push(item),
  })

  assert.equal(il.getSnapshot().hasApiKey, false)
  let notifiedKey = false
  il.subscribe(snap => { if (snap.hasApiKey) notifiedKey = true })

  // Save API key via prefs -> InnerLife updates reactively
  const { getPrefs } = await import('../src/prefs.js')
  getPrefs(win).set('minidsh.config.v1', { apiKey: 'sk-live-test', model: 'deepseek-flash' })
  assert.equal(notifiedKey, true)

  // DND suppresses proactive popup on automatic tick while still queuing pending share
  il.setConfig({ dnd: true, cooldownMinutes: 0 })
  getPrefs(win).set('minidsh.config.v1', { apiKey: '', model: 'deepseek-flash' })
  il.pushInbox('error', '构建失败')
  const res = await il.tick({ manual: false })
  assert.equal(res.outcome, 'shared')
  assert.equal(il.getSnapshot().pending.length, 1)
  assert.equal(popped.length, 0)
  il.destroy()
})

test('Terminal Tab completion and Desktop hotkeys / WindowShade / context menu work cleanly', () => {
  assert.equal(completeCommand('st').next, 'status ')
  assert.equal(completeCommand('mode gr').next, 'mode green ')
  assert.ok(completeCommand('ls ').matches.includes('sessions'))

  const win = makeDom()
  const bridge = createHostBridge(win)
  const widget = mountHello84(win, bridge, '.h84-stage{}')

  // Alt+8 toggles expanded state
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: '8', altKey: true }))
  assert.equal(widget.shadow.querySelector('.h84-mac-wrap').hidden, false)

  // Double-click titlebar triggers Classic Mac WindowShade
  const winEl = widget.shadow.querySelector('[data-app="mini-dsh"]')
  const bar = winEl.querySelector('.h84-win-bar')
  bar.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true }))
  assert.equal(winEl.classList.contains('is-shaded'), true)

  // Esc closes focused window, second Esc collapses chassis
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }))
  assert.equal(widget.shadow.querySelector('[data-app="mini-dsh"]'), null)
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }))
  assert.equal(widget.shadow.querySelector('.h84-mac-wrap').hidden, true)

  // Right-click mini Mac opens context menu
  const mini = widget.shadow.querySelector('.h84-mini-mac')
  mini.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 }))
  assert.equal(widget.shadow.querySelector('.h84-ctx-menu').hidden, false)

  widget.destroy()
})

test('P0 InnerLife empty inbox does not pollute pending, cleans legacy explore cards, and deduplicates manual ticks', async () => {
  const win = makeDom()
  // Seed legacy explore card in storage before engine initializes
  getPrefs(win).set('innerlife.v1', {
    candidates: [
      { id: 'old_1', text: '旧空扫描卡片', source: 'explore', status: 'pending', createdAt: Date.now() },
      { id: 'keep_1', text: '真实待说思绪', source: 'error', status: 'pending', createdAt: Date.now() },
    ],
  })

  const bridge = createHostBridge(win)
  const il = createInnerLifeEngine(win, bridge)

  // Legacy explore card is filtered out on load()
  assert.equal(il.getSnapshot().pending.length, 1)
  assert.equal(il.getSnapshot().pending[0].id, 'keep_1')

  // Repeated manual ticks with empty inbox never create pending cards
  const r1 = await il.tick({ manual: true, reason: 'manual' })
  const r2 = await il.tick({ manual: true, reason: 'manual' })
  assert.equal(r1.outcome, 'no_material')
  assert.equal(r2.outcome, 'no_material')
  assert.equal(il.getSnapshot().pending.length, 1)
  assert.equal(il.getSnapshot().thoughts[0].kind, 'idle_scan')

  // Exact duplicate pending thought on manual tick is suppressed
  il.pushInbox('error', '构建失败')
  const first = await il.tick({ manual: true, reason: 'manual' })
  assert.equal(first.outcome, 'shared')
  assert.equal(il.getSnapshot().pending.length, 2)

  il.pushInbox('error', '构建失败')
  const dup = await il.tick({ manual: true, reason: 'manual' })
  assert.equal(dup.outcome, 'dedup')
  assert.equal(il.getSnapshot().pending.length, 2)

  il.destroy()
})

test('Proxy validates Anthropic /messages endpoints and strictly whitelists forwarded headers', () => {
  assert.equal(validateProxyTarget('https://api.anthropic.com/v1/messages').ok, true)
  assert.equal(validateProxyTarget('https://api.deepseek.com/v1/chat/completions').ok, true)
  assert.equal(validateProxyTarget('http://127.0.0.1:8080/v1/messages').ok, false)
  assert.equal(validateProxyTarget('https://api.anthropic.com/v1/files').ok, false)

  const headers = buildUpstreamProxyHeaders({
    headers: {
      'x-api-key': 'sk-ant-123',
      'anthropic-version': '2023-06-01',
      Cookie: 'session=evil',
      'X-Custom-Inject': 'nope',
    },
  })
  assert.equal(headers['x-api-key'], 'sk-ant-123')
  assert.equal(headers['anthropic-version'], '2023-06-01')
  assert.equal(headers.Cookie, undefined)
  assert.equal(headers['X-Custom-Inject'], undefined)
})

test('Sidecar and InnerLife support Anthropic dual-protocol, tool_use, SSE, and independent InnerLife model config', async () => {
  assert.equal(resolveProtocol({ provider: 'anthropic' }), 'anthropic')
  assert.equal(buildEndpoint({ baseUrl: 'https://api.anthropic.com', protocol: 'anthropic' }), 'https://api.anthropic.com/v1/messages')

  const antPayload = toAnthropicPayload({
    model: 'claude-sonnet-4-5',
    messages: [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ],
  })
  assert.equal(antPayload.system, 'sys')
  assert.equal(antPayload.messages.length, 1)

  const seen = []
  let wrote = null
  const encoder = new TextEncoder()
  const fakeFetch = async (url, opts) => {
    seen.push({ url, headers: opts.headers, body: JSON.parse(opts.body) })
    if (seen.length === 1) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        async json() {
          return {
            content: [
              { type: 'tool_use', id: 'toolu_1', name: 'write_note', input: { title: 'Claude', content: 'Anthropic OK' } },
            ],
          }
        },
      }
    }
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"已写入"}}\n\n'))
        controller.enqueue(encoder.encode('data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"便签！"}}\n\n'))
        controller.close()
      },
    })
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/event-stream' }),
      body: stream,
    }
  }

  const chunks = []
  const res = await runSidecarTurn({
    config: { provider: 'anthropic', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant-test', model: 'claude-sonnet-4-5' },
    messages: [{ role: 'user', content: '记一下' }],
    toolHandlers: {
      write_note(args) {
        wrote = args
        return { ok: true, page: 1 }
      },
    },
    stream: true,
    onDelta: d => chunks.push(d),
    fetchImpl: fakeFetch,
  })

  assert.equal(seen[0].url, 'https://api.anthropic.com/v1/messages')
  assert.equal(seen[0].headers['x-api-key'], 'sk-ant-test')
  assert.equal(seen[0].headers['anthropic-version'], '2023-06-01')
  assert.deepEqual(wrote, { title: 'Claude', content: 'Anthropic OK' })
  assert.deepEqual(chunks, ['已写入', '便签！'])
  assert.equal(res.reply, '已写入便签！')

  // InnerLife independent model config overrides Sidecar
  const win = makeDom()
  const bridge = createHostBridge(win)
  const il = createInnerLifeEngine(win, bridge)
  il.setModelConfig({
    followSidecar: false,
    provider: 'anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiKey: 'sk-ant-il',
    model: 'claude-haiku-4-5',
  })
  const snap = il.getSnapshot()
  assert.equal(snap.followSidecar, false)
  assert.equal(snap.protocol, 'anthropic')
  assert.equal(snap.modelName, 'claude-haiku-4-5')
  assert.equal(snap.hasApiKey, true)
  il.destroy()
})

test('Control Panel, Pet Mac, Alarm Breathe 60s, and bilingual toggle work without regressing zero-sized host', () => {
  const win = makeDom()
  const bridge = createHostBridge(win)
  const widget = mountHello84(win, bridge, '.h84-stage{}')

  // Default language is Chinese for backward compatibility
  assert.equal(getLang(win), 'zh')
  // Zero-sized host preserved for DSH titlebar dragging
  assert.equal(widget.host.style.width, '0px')
  assert.equal(widget.host.style.height, '0px')

  // Pet Mac in collapsed state shows bubble without share action buttons and allows dismiss
  widget.petMac()
  const bubble = widget.shadow.querySelector('[data-bubble]')
  assert.equal(bubble.hidden, false)
  assert.equal(bubble.querySelector('.h84-bubble-acts').hidden, true)
  bubble.querySelector('[data-bact="dismiss"]').click()
  assert.equal(bubble.hidden, true)

  // Open Control Panel and switch language to English, then back to Chinese
  widget.setExpanded(true)
  const remoteInput = widget.shadow.querySelector('[data-remote-input]')
  remoteInput.value = '草稿还没发出'
  widget.openApp('settings')
  const setWin = widget.shadow.querySelector('[data-app="settings"]')
  assert.ok(setWin)
  setWin.querySelector('[data-set-lang="en"]').click()
  assert.equal(getLang(win), 'en')
  assert.equal(widget.shadow.querySelector('[data-remote-input]'), remoteInput)
  assert.equal(remoteInput.value, '草稿还没发出')
  widget.shadow.querySelector('[data-app="settings"] [data-set-lang="zh"]').click()
  assert.equal(getLang(win), 'zh')

  // Alarm Breathe 60s starts guided breathing countdown
  widget.openApp('alarm')
  const alarmWin = widget.shadow.querySelector('[data-app="alarm"]')
  alarmWin.querySelector('[data-act="breathe"]').click()
  assert.equal(alarmWin.querySelector('[data-cd]').textContent, '01:00')
  assert.match(alarmWin.querySelector('[data-label]').textContent, /吸气/)

  widget.destroy()
})

test('InnerLife keeps background model calls off by default and blocks them in DND mode', async () => {
  async function runScenario({ persistedState, configPatch, source, text }) {
    const win = makeDom()
    if (persistedState) {
      win.localStorage.setItem('dsh-hello84.innerlife.v1', JSON.stringify(persistedState))
    }
    win.localStorage.setItem('dsh-hello84.minidsh.config.v1', JSON.stringify({
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-bg-guard-test',
      model: 'deepseek-flash',
    }))

    const bridge = createHostBridge(win, { initialState: { status: 'idle', sessionTitle: 'Privacy Guard' } })
    const popped = []
    let fetchCalls = 0
    const fakeFetch = async () => {
      fetchCalls++
      return {
        ok: true,
        async json() { return { choices: [{ message: { content: 'AI background insight #' + fetchCalls } }] } },
      }
    }

    const il = createInnerLifeEngine(win, bridge, {
      onProactiveShare: item => popped.push(item),
      fetchImpl: fakeFetch,
    })
    try {
      if (configPatch) il.setConfig(configPatch)
      il.pushInbox(source, text)
      const res = await il.tick({ manual: false })
      return { snap: il.getSnapshot(), res, fetchCalls, poppedCount: popped.length }
    } finally {
      il.destroy()
    }
  }

  // 1. Default off even with Sidecar API key & legacy persisted state
  const s1 = await runScenario({
    persistedState: { enabled: true, dnd: false },
    source: 'draft',
    text: '这是一段还没发出去的草稿内容，绝对不应该在默认情况下被发往外部模型',
  })
  assert.equal(s1.snap.allowBackgroundModel, false)
  assert.equal(s1.res.outcome, 'shared')
  assert.equal(s1.res.candidate.generationSource, 'heuristic')
  assert.equal(s1.fetchCalls, 0)

  // 2. Opt-in enables background model calls when DND is off
  const s2 = await runScenario({
    configPatch: { allowBackgroundModel: true, dnd: false },
    source: 'note',
    text: '便签内容：准备整理 DSH 隐私说明',
  })
  assert.equal(s2.res.outcome, 'shared')
  assert.equal(s2.res.candidate.generationSource, 'model')
  assert.equal(s2.fetchCalls, 1)
  assert.equal(s2.poppedCount, 1)

  // 3. DND blocks both popup bubbles and background model requests even when allowBackgroundModel is true
  const s3 = await runScenario({
    configPatch: { allowBackgroundModel: true, dnd: true },
    source: 'error',
    text: '构建失败：权限校验异常',
  })
  assert.equal(s3.res.outcome, 'shared')
  assert.equal(s3.res.candidate.generationSource, 'heuristic')
  assert.equal(s3.fetchCalls, 0)
  assert.equal(s3.poppedCount, 0)
})

test('Terminal 2.0 supports VFS, virtual mounts (/notes, /page), pipes, redirects, dev tools, and ambient', async () => {
  const win = makeDom()
  win.document.title = 'DSH Workbench'
  win.document.body.innerHTML = '<main><p>Hello 1984 API Reference</p><p>Second line about CRT</p></main>'
  const bridge = createHostBridge(win, { initialState: { status: 'idle', sessionId: 's1', sessionTitle: 'Shell Lab' } })
  const noteStore = createNotePadStore(win)
  const alarmStore = createAlarmStore(win, bridge)
  let ambientMode = 'off'
  const fakeFetch = async url => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    async text() { return JSON.stringify({ ok: true, meta: { url, ver: 84 } }) },
  })
  const term = createTerminalEngine({
    win,
    bridge,
    noteStore,
    alarmStore,
    desktopApi: { applyAmbient: m => { ambientMode = m } },
    fetchImpl: fakeFetch,
  })

  try {
    // 1. VFS navigation, chaining, redirects, cp/mv/rm
    assert.equal((await term.execute('pwd')).output, '/home/mac')
    await term.execute('mkdir -p work/sub && cd work/sub && echo "alpha" > a.txt && echo "beta" >> a.txt')
    assert.equal((await term.execute('pwd')).output, '/home/mac/work/sub')
    assert.equal((await term.execute('cat a.txt')).output, 'alpha\nbeta')
    await term.execute('cp a.txt b.txt && mv b.txt c.txt')
    assert.equal((await term.execute('cat c.txt | wc -l')).output, '2')
    await term.execute('rm a.txt')
    assert.match((await term.execute('ls')).output, /c\.txt/)

    // 2. Virtual mounts: /notes read-write & /page read-only
    await term.execute('echo "synced from shell" > /notes/p1.txt')
    assert.equal(noteStore.getSnapshot().pages[0], 'synced from shell')
    assert.equal((await term.execute('cat /notes/p1.txt')).output, 'synced from shell')
    assert.equal((await term.execute('cat /page/title')).output, 'DSH Workbench')
    assert.match((await term.execute('cat /page/text | grep -i "api"')).output, /Hello 1984 API Reference/)

    // 3. Pipes, env vars, sort/uniq, ambient
    await term.execute('export GREET=hello84')
    assert.equal((await term.execute('echo "$GREET"')).output, 'hello84')
    assert.equal((await term.execute('echo "b\na\nb\na" | sort | uniq')).output, 'a\nb')
    await term.execute('ambient rain')
    assert.equal(ambientMode, 'rain')

    // 4. Dev utilities: calc, base64, json, uuid, ts, hash, curl
    assert.match((await term.execute('calc (128 + 64) * 2')).output, /^384\b/)
    assert.equal((await term.execute('echo "Hello 84" | base64 | base64 -d')).output, 'Hello 84')
    assert.equal((await term.execute('curl https://api.example.com/info | json .meta.ver')).output, '84')
    assert.match((await term.execute('uuid')).output, /^[0-9a-f-]{36}$/i)
    assert.match((await term.execute('ts 0')).output, /1970-01-01T00:00:00\.000Z/)
    assert.equal((await term.execute('echo -n "abc" | hash')).output.length, 64)

    // 5. VFS path Tab completion (local files, mounts, and after pipes)
    assert.equal(term.complete('cat /notes/p1').next, 'cat /notes/p1.txt ')
    assert.equal(term.complete('cat c').next, 'cat c.txt ')
    assert.equal(term.complete('cat c.txt | gr').next, 'cat c.txt | grep ')
    assert.equal(term.complete('ambient r').next, 'ambient rain ')

    // 6. Persistent alias/unalias, built-in vim/nano editor trigger, and matrix easter egg
    await term.execute("alias sum='calc 40 + 44'")
    const term2 = createTerminalEngine({ win, bridge, noteStore, alarmStore, fetchImpl: fakeFetch })
    assert.match((await term2.execute('sum')).output, /^84\b/)
    await term2.execute('unalias sum')
    assert.equal((await term2.execute('sum')).exitCode, 127)

    const vimRes = await term.execute('vim /notes/p1.txt')
    assert.equal(vimRes.editor.mode, 'vim')
    assert.equal(vimRes.editor.path, '/notes/p1.txt')
    assert.equal(vimRes.editor.content, 'synced from shell')
    const nanoRes = await term.execute('nano c.txt')
    assert.equal(nanoRes.editor.mode, 'nano')
    assert.equal((await term.execute('matrix')).matrix, true)
  } finally {
    alarmStore.destroy()
  }
})

test('Scrapbook stores, pins, filters, and injects clips into host composer', async () => {
  const { createScrapbookStore, renderScrapbookApp } = await import('../src/apps/scrapbook.js')
  const win = makeDom()
  win.document.title = 'Docs Page'
  const bridge = createHostBridge(win)
  const store = createScrapbookStore(win)
  const added = store.add({ title: 'SQL Tip', body: 'SELECT 1;', kind: 'code' })
  assert.ok(added.id)
  store.togglePin(added.id)
  assert.equal(store.getSnapshot().items[0].id, added.id)

  const app = renderScrapbookApp(win.document, { win, bridge, scrapbookStore: store })
  app.element.querySelector('[data-act="grab-link"]').click()
  assert.ok(store.getSnapshot().items.some(i => i.kind === 'link' && i.title === 'Docs Page'))

  const fillBtn = app.element.querySelector(`[data-item-act="fill"][data-id="${added.id}"]`)
  fillBtn.click()
  assert.equal(bridge.getHostDraft(), 'SELECT 1;')

  app.destroy()
  store.destroy()
})

test('Calculator supports decimal math, Hex/Bin programmer radix conversion, and zero-division guard', async () => {
  const { createCalculatorEngine } = await import('../src/apps/calculator.js')
  const calc = createCalculatorEngine()
  calc.inputDigit('1')
  calc.inputDigit('2')
  calc.inputOp('+')
  calc.inputDigit('8')
  calc.evaluate()
  assert.equal(calc.getSnapshot().display, '20')
  assert.equal(calc.getSnapshot().hex, '14')
  assert.equal(calc.getSnapshot().bin, '10100')

  calc.setBase(16)
  calc.clear()
  calc.inputDigit('F')
  calc.inputDigit('F')
  calc.inputOp('+')
  calc.inputDigit('1')
  calc.evaluate()
  assert.equal(calc.getSnapshot().display, '100')
  assert.equal(calc.getSnapshot().dec, '256')

  calc.setBase(10)
  calc.inputOp('/')
  calc.inputDigit('0')
  calc.evaluate()
  assert.equal(calc.getSnapshot().display, 'ERR')
})

test('Desktop renders 9 core OS ROM apps with 32px 4-tone icons (including Finder, SoftDisk, Mini DSH)', () => {
  const win = makeDom()
  const bridge = createHostBridge(win)
  const widget = mountHello84(win, bridge, '.h84-stage{}')
  const icons = widget.shadow.querySelectorAll('.h84-desk-icon')
  assert.equal(icons.length, 9)
  assert.equal(icons[0].dataset.openApp, 'mini-dsh')
  assert.ok(widget.shadow.querySelector('.h84-desk-icon[data-open-app="finder"]'))
  assert.ok(widget.shadow.querySelector('.h84-desk-icon[data-open-app="store"]'))
  const firstSvg = icons[0].querySelector('svg')
  assert.equal(firstSvg.getAttribute('width'), '32')
  assert.equal(firstSvg.getAttribute('viewBox'), '0 0 32 32')

  try {
    widget.setExpanded(true)
    widget.openApp('finder')
    widget.openApp('store')
    widget.openApp('scrapbook')
    assert.ok(widget.shadow.querySelector('[data-app="finder"]'))
    assert.ok(widget.shadow.querySelector('[data-app="store"]'))
    assert.ok(widget.shadow.querySelector('[data-app="scrapbook"]'))
    assert.equal(widget.shadow.querySelector('[data-open-app="macweb"]'), null)
  } finally {
    widget.destroy()
  }
})

test('DevKit 84 formats/sorts JSON, decodes UTF-8 Base64 & JWT, matches Regex, and converts timestamps', async () => {
  const {
    formatJsonText,
    encodeBase64Utf8,
    decodeBase64Utf8,
    decodeJwtPayload,
    testRegexMatches,
    convertTimestamp,
    renderDevKitApp,
  } = await import('../src/apps/devkit.js')

  const sorted = formatJsonText('{"b":1,"a":{"z":2,"c":3}}', { indent: 2, sortKeys: true })
  assert.equal(sorted.kind, 'Object (2 keys)')
  assert.ok(sorted.output.indexOf('"a"') < sorted.output.indexOf('"b"'))

  const b64 = encodeBase64Utf8('你好 1984!')
  assert.equal(decodeBase64Utf8(b64), '你好 1984!')

  const fakeJwt = `${encodeBase64Utf8('{"alg":"HS256","typ":"JWT"}')}.${encodeBase64Utf8('{"sub":"mac84","exp":4102444800}')}.sig`
  const decoded = decodeJwtPayload(`Bearer ${fakeJwt}`)
  assert.equal(decoded.header.alg, 'HS256')
  assert.equal(decoded.payload.sub, 'mac84')
  assert.match(decoded.meta.join('\n'), /VALID/)

  const reRes = testRegexMatches('(\\w+)=(\\d+)', 'gm', 'a=12 b=34')
  assert.equal(reRes.matches.length, 2)
  assert.deepEqual(reRes.matches[0].groups, ['a', '12'])

  const tsRes = convertTimestamp('0')
  assert.equal(tsRes.sec, 0)
  assert.equal(tsRes.iso, '1970-01-01T00:00:00.000Z')

  const win = makeDom()
  const noteStore = createNotePadStore(win)
  const app = renderDevKitApp(win.document, { win, noteStore })
  app.element.querySelector('[data-json-in]').value = '{"k":84}'
  app.element.querySelector('[data-dkact="json-fmt"]').click()
  assert.match(app.element.querySelector('[data-json-status]').textContent, /^OK · Object/)
  app.element.querySelector('[data-dkact="json-note"]').click()
  assert.ok(noteStore.getSnapshot().pages.some(p => p.includes('"k": 84')))
  app.destroy()
})

test('Mini DSH cockpit supports session filtering, live peek, Scrapbook quick-pick, context-attached sidecar, code blocks, and DSH tools', async () => {
  const { parseCodeSegments, buildHostContextSnippet, renderMiniDsh } = await import('../src/apps/mini-dsh.js')
  const { createScrapbookStore } = await import('../src/apps/scrapbook.js')

  // 1. Code block parser
  const segs = parseCodeSegments('Look:\n```js\nconst x = 1\n```\nDone.')
  assert.equal(segs.length, 3)
  assert.equal(segs[1].type, 'code')
  assert.equal(segs[1].lang, 'js')
  assert.equal(segs[1].content, 'const x = 1')

  // 2. Host context snippet sanitizes paths
  const win = makeDom()
  const sentToHost = []
  const bridge = createHostBridge(win, {
    initialState: {
      status: 'waiting',
      sessionId: 's1',
      sessionTitle: 'Deploy Check',
      sessions: [
        { id: 's1', title: 'Deploy Check', status: 'waiting', waiting: true, running: true, pinned: true, updatedAt: Date.now() },
        { id: 's2', title: 'Idle Chat', status: 'idle', waiting: false, running: false, pinned: false, updatedAt: Date.now() - 120000 },
      ],
    },
    sendMessage: txt => { sentToHost.push(txt); return true },
  })
  const ctxText = buildHostContextSnippet(bridge, 4)
  assert.match(ctxText, /\/Users\/<user>\/secret\/app\.js/)

  const noteStore = createNotePadStore(win)
  const scrapbookStore = createScrapbookStore(win)
  const alarmStore = createAlarmStore(win, bridge)

  // Save API key & mock fetch to verify context attachment + code block render + tools
  getPrefs(win).set('minidsh.config.v1', {
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-test-cockpit',
    model: 'deepseek-flash',
  })
  const seenPayloads = []
  const fakeFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body)
    seenPayloads.push(body)
    if (seenPayloads.length === 1) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        async json() {
          return {
            choices: [{
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  { id: 'c1', type: 'function', function: { name: 'read_host_chat', arguments: '{"limit":2}' } },
                  { id: 'c2', type: 'function', function: { name: 'save_scrapbook', arguments: '{"title":"Fixed SQL","body":"SELECT 84;","kind":"code","pinned":true}' } },
                ],
              },
            }],
          }
        },
      }
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      async json() {
        return {
          choices: [{
            message: {
              role: 'assistant',
              content: '建议这样改：\n```sql\nSELECT 84;\n```',
            },
          }],
        }
      },
    }
  }

  const mini = renderMiniDsh(win.document, {
    win,
    bridge,
    noteStore,
    scrapbookStore,
    alarmStore,
    fetchImpl: fakeFetch,
  })
  win.document.body.append(mini.element)

  // 3. Session filter pills & search
  assert.equal(mini.element.querySelectorAll('.h84-session-row').length, 2)
  mini.element.querySelector('[data-sfilter="waiting"]').click()
  assert.equal(mini.element.querySelectorAll('.h84-session-row').length, 1)
  mini.element.querySelector('[data-sfilter="all"]').click()
  const sSearch = mini.element.querySelector('[data-ssearch]')
  sSearch.value = 'Idle'
  sSearch.dispatchEvent(new win.Event('input'))
  assert.equal(mini.element.querySelectorAll('.h84-session-row').length, 1)

  // 4. Live Thread Peek toggle
  const peekBody = mini.element.querySelector('[data-peek-body]')
  assert.equal(peekBody.hidden, true)
  mini.element.querySelector('[data-act="toggle-peek"]').click()
  assert.equal(peekBody.hidden, false)
  assert.equal(peekBody.querySelectorAll('.h84-peek-row').length, 2)

  // 5. Scrapbook quick-pick fills remote input
  mini.element.querySelector('[data-act="toggle-sb"]').click()
  const firstPick = mini.element.querySelector('[data-sb-pick]')
  assert.ok(firstPick)
  firstPick.click()
  assert.ok(mini.element.querySelector('[data-remote-input]').value.length > 0)

  // 6. Sidecar with attached host context + read_host_chat & save_scrapbook tools + code block + sendMain
  mini.element.querySelector('[data-tab="sidecar"]').click()
  const ctxToggle = mini.element.querySelector('[data-ctx-toggle]')
  ctxToggle.checked = true
  ctxToggle.dispatchEvent(new win.Event('change'))
  mini.element.querySelector('[data-sidecar-input]').value = '帮我看下当前会话'
  mini.element.querySelector('[data-act="ask"]').click()
  await new Promise(resolve => setTimeout(resolve, 30))

  assert.match(seenPayloads[0].messages.at(-1).content, /\[Attached Host DSH Context\]/)
  assert.ok(scrapbookStore.getSnapshot().items.some(i => i.title === 'Fixed SQL'))
  assert.equal(mini.element.querySelector('.h84-code-pre')?.textContent, 'SELECT 84;')

  // One-click send assistant reply to host DSH
  mini.element.querySelector('[data-mact="send"]').click()
  assert.equal(sentToHost.length, 1)
  assert.match(sentToHost[0], /SELECT 84;/)

  mini.destroy()
  scrapbookStore.destroy()
  alarmStore.destroy()
})
