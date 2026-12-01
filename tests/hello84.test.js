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
  widget.setExpanded(true)
  widget.applyScreenMode('green')
  assert.equal(widget.getScreenMode(), 'green')
  widget.openApp('notepad')
  widget.openApp('innerlife')
  widget.openApp('minesweeper')
  assert.ok(widget.shadow.querySelector('[data-app="notepad"]'))
  assert.ok(widget.shadow.querySelector('[data-app="innerlife"]'))
  assert.ok(widget.shadow.querySelector('[data-app="minesweeper"]'))
  widget.destroy()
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

  // Duplicate suppression on non-manual tick
  il.setConfig({ cooldownMinutes: 0 })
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
