import packageInfo from '../../package.json' with { type: 'json' }
import { sound } from '../sound.js'
import { formatConversationMarkdown } from './floppy.js'
import { runSidecarTurn, DEFAULT_SIDECAR_CONFIG } from './mini-dsh.js'
import { getPrefs } from '../prefs.js'
import { getLang, setLang, t } from '../i18n.js'
import {
  createTerminalVfs,
  evalMathExpr,
  formatPromptPath,
  normalizePath,
  parseShellLine,
} from './terminal-vfs.js'
import { runKernelProbe, formatKernelProbeReport } from '../kernel/probe.js'
import { createHello84Kernel } from '../kernel/index.js'
import { buildStarterAppHtml } from '../kernel/apps.js'

const SIDECAR_CONFIG_KEY = 'minidsh.config.v1'
const HISTORY_KEY = 'terminal.history.v1'
const ALIAS_KEY = 'terminal.aliases.v1'
const MAX_TERM_HISTORY = 80
const HOME_DIR = '/home/mac'
const APP_NAMES = ['mini-dsh', 'innerlife', 'terminal', 'finder', 'store', 'settings', 'notepad', 'scrapbook', 'alarm']

export const COMMANDS = [
  'help', 'clear', 'pwd', 'cd', 'ls', 'cat', 'mkdir', 'touch', 'rm', 'mv', 'cp', 'tree', 'find',
  'edit', 'nano', 'vi', 'vim',
  'echo', 'grep', 'head', 'tail', 'wc', 'sort', 'uniq', 'tr',
  'whoami', 'hostname', 'uname', 'date', 'uptime', 'history', 'env', 'export', 'unset', 'alias', 'unalias', 'which', 'neofetch', 'hello', 'matrix', 'sysprobe', 'h84', 'wasm', 'softdisk',
  'calc', 'base64', 'json', 'uuid', 'ts', 'hash', 'curl', 'copy', 'pbcopy',
  'status', 'open', 'draft', 'send', 'ask', 'think', 'note', 'alarm', 'mode', 'sound', 'ambient', 'lang',
]

const SUB_COMPLETIONS = {
  ls: ['sessions', 'notes', 'thoughts', 'apps'],
  open: APP_NAMES,
  mode: ['classic', 'green', 'amber'],
  sound: ['on', 'off'],
  ambient: ['off', 'rain', 'tape', 'crt'],
  lang: ['zh', 'en'],
  cat: ['note'],
  h84: ['ls', 'new', 'open', 'rm', 'export', 'store'],
  wasm: ['ls', 'install-demo', 'install', 'run', 'rm'],
}

const PATH_COMMANDS = new Set(['cd', 'ls', 'cat', 'rm', 'mv', 'cp', 'touch', 'mkdir', 'tree', 'find', 'grep', 'head', 'tail', 'wc', 'sort', 'uniq', 'edit', 'nano', 'vi', 'vim'])

function longestCommonPrefix(list) {
  if (!list.length) return ''
  let prefix = list[0]
  for (let i = 1; i < list.length; i++) {
    while (prefix && !list[i].toLowerCase().startsWith(prefix.toLowerCase())) {
      prefix = prefix.slice(0, -1)
    }
  }
  return prefix
}

export function completeCommand(rawInput, { vfs, cwd = HOME_DIR } = {}) {
  const raw = String(rawInput || '')
  // Support completion after the last pipe/chain operator (`|`, `&&`, `;`)
  const segMatch = raw.match(/^(.*?(?:\|\s*|&&\s*|;\s*))(.*)$/)
  const leading = segMatch ? segMatch[1] : ''
  const segment = segMatch ? segMatch[2] : raw

  const trimmedLeft = segment.trimStart()
  if (!trimmedLeft) return { next: raw, matches: COMMANDS }

  const parts = trimmedLeft.split(/\s+/)
  const endsWithSpace = /\s$/.test(segment)

  if (parts.length === 1 && !endsWithSpace) {
    const prefix = parts[0].toLowerCase()
    const matches = COMMANDS.filter(c => c.startsWith(prefix))
    if (matches.length === 1) return { next: `${leading}${matches[0]} `, matches }
    const lcp = longestCommonPrefix(matches)
    if (lcp.length > parts[0].length) return { next: `${leading}${lcp}`, matches }
    return { next: raw, matches }
  }

  const cmd = parts[0].toLowerCase()
  const lastArg = endsWithSpace ? '' : (parts.at(-1) || '')
  const prefixWithoutLast = endsWithSpace ? raw : raw.slice(0, raw.length - lastArg.length)

  const candidates = []
  const seen = new Set()
  const addCandidate = item => {
    if (!seen.has(item)) {
      seen.add(item)
      candidates.push(item)
    }
  }

  // 1. VFS path/file completion for all path-taking commands (including `cat`, `ls`, `cd`, etc.)
  if (vfs && PATH_COMMANDS.has(cmd)) {
    const slashIdx = lastArg.lastIndexOf('/')
    const dirPart = slashIdx === -1 ? '' : lastArg.slice(0, slashIdx + 1)
    const namePrefix = slashIdx === -1 ? lastArg : lastArg.slice(slashIdx + 1)
    const searchDir = normalizePath(dirPart || '.', cwd, HOME_DIR)
    const listed = vfs.listDir(searchDir)
    if (!listed.error) {
      for (const e of listed.entries) {
        if (cmd === 'cd' && e.type !== 'dir') continue
        if (e.name.toLowerCase().startsWith(namePrefix.toLowerCase())) {
          addCandidate(`${dirPart}${e.name}${e.type === 'dir' ? '/' : ''}`)
        }
      }
    }
  }

  // 2. Subcommand keyword completions (only when typing the first arg without path chars)
  const nonEmptyParts = trimmedLeft.trimEnd().split(/\s+/)
  const isFirstArg = (nonEmptyParts.length === 1 && endsWithSpace) || (nonEmptyParts.length === 2 && !endsWithSpace)
  const pool = SUB_COMPLETIONS[cmd]
  if (pool && isFirstArg && !lastArg.includes('/') && !lastArg.startsWith('.') && !lastArg.startsWith('~')) {
    const argPrefix = lastArg.toLowerCase()
    for (const item of pool) {
      if (item.startsWith(argPrefix)) addCandidate(item)
    }
  }

  if (candidates.length === 1) {
    const pick = candidates[0]
    const suffix = pick.endsWith('/') ? '' : ' '
    return { next: `${prefixWithoutLast}${pick}${suffix}`, matches: candidates }
  }
  if (candidates.length > 1) {
    const lcp = longestCommonPrefix(candidates)
    if (lcp.length > lastArg.length) {
      return { next: `${prefixWithoutLast}${lcp}`, matches: candidates }
    }
    return { next: raw, matches: candidates }
  }
  return { next: raw, matches: [] }
}

const MAC_ASCII = [
  '  .----------------.',
  '  | .------------. |',
  '  | |  hello.    | |',
  '  | |   ( ^_^ )  | |',
  '  | \'------------\' |',
  '  |  [=]    =====  |',
  '  \'----------------\'',
]

function encodeBase64(str) {
  const bytes = new TextEncoder().encode(str)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

function decodeBase64(b64) {
  const bin = atob(b64.trim())
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

async function sha256Hex(text) {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('Web Crypto subtle unavailable')
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

function makeUuid() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : ((r & 0x3) | 0x8)).toString(16)
  })
}

function resolveJsonPath(obj, pathStr) {
  if (!pathStr || pathStr === '.') return obj
  const segs = pathStr.replace(/^\./, '').split('.').filter(Boolean)
  let cur = obj
  for (const seg of segs) {
    if (cur == null) return undefined
    cur = cur[seg]
  }
  return cur
}

export function createTerminalEngine({ win, bridge, noteStore, alarmStore, innerLife, desktopApi, kernel: providedKernel, fetchImpl }) {
  const kernel = providedKernel || createHello84Kernel(win)
  const prefs = getPrefs(win)
  const startedAt = Date.now()
  let cwd = HOME_DIR
  let prevCwd = HOME_DIR
  const env = {
    USER: 'mac',
    HOME: HOME_DIR,
    SHELL: '/bin/h84sh',
    TERM: 'crt-1984',
    PWD: cwd,
  }
  const defaultAliases = {
    ll: 'ls -l',
    la: 'ls -a',
    cls: 'clear',
  }
  const savedAliases = prefs.get(ALIAS_KEY)
  const aliases = {
    ...defaultAliases,
    ...(savedAliases && typeof savedAliases === 'object' ? savedAliases : {}),
  }
  function saveAliases() {
    prefs.set(ALIAS_KEY, aliases)
  }
  const sessionHistory = []

  const vfs = createTerminalVfs({ prefs, win, bridge, noteStore, innerLife, appNames: APP_NAMES, kernelVfs: kernel.vfs })

  function getPrompt() {
    return `mac@84:${formatPromptPath(cwd, HOME_DIR)}$`
  }

  function resolveFileInput(args, stdin) {
    if (args.length > 0) {
      const chunks = []
      for (const p of args) {
        const abs = normalizePath(p, cwd, HOME_DIR)
        const r = vfs.readFile(abs)
        if (r.error) return { error: r.error }
        chunks.push(r.content)
      }
      return { text: chunks.join('\n') }
    }
    return { text: stdin || '' }
  }

  async function runSingleCommand(argv, { stdin = '', signal } = {}) {
    if (!argv.length) return { output: '', exitCode: 0 }
    const cmd = argv[0].toLowerCase()
    const args = argv.slice(1)
    const arg = args.join(' ').trim()
    const lang = getLang(win)
    env.PWD = cwd

    if (cmd === 'help' || cmd === '?') {
      return { output: t(lang, 'terminal', 'help'), exitCode: 0 }
    }
    if (cmd === 'clear' || cmd === 'cls') {
      return { clear: true, output: '', exitCode: 0 }
    }
    if (cmd === 'pwd') {
      return { output: cwd, exitCode: 0 }
    }
    if (cmd === 'whoami') {
      return { output: env.USER || 'mac', exitCode: 0 }
    }
    if (cmd === 'hostname') {
      return { output: 'hello84', exitCode: 0 }
    }
    if (cmd === 'uname') {
      return {
        output: args.includes('-a')
          ? `System84 hello84 ${packageInfo.version} #1984 m68k Macintosh-128K`
          : 'System84',
        exitCode: 0,
      }
    }
    if (cmd === 'date') {
      return { output: new Date().toLocaleString(), exitCode: 0 }
    }
    if (cmd === 'uptime') {
      const secs = Math.floor((Date.now() - startedAt) / 1000)
      const mins = Math.floor(secs / 60)
      const rem = secs % 60
      return { output: `up ${mins}m ${rem}s · Hello '84 Shell`, exitCode: 0 }
    }
    if (cmd === 'which') {
      if (!args[0]) return { output: 'Usage: which <command>', exitCode: 1 }
      const target = args[0].toLowerCase()
      if (aliases[target]) return { output: `${target}: aliased to '${aliases[target]}'`, exitCode: 0 }
      if (COMMANDS.includes(target)) return { output: `/bin/${target}`, exitCode: 0 }
      return { output: `${target}: not found`, exitCode: 1 }
    }
    if (cmd === 'history') {
      if (!sessionHistory.length) return { output: '(empty history)', exitCode: 0 }
      return {
        output: sessionHistory.map((h, i) => `${String(i + 1).padStart(3, ' ')}  ${h}`).join('\n'),
        exitCode: 0,
      }
    }
    if (cmd === 'env') {
      return {
        output: Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n'),
        exitCode: 0,
      }
    }
    if (cmd === 'unset') {
      for (const k of args) delete env[k]
      return { output: '', exitCode: 0 }
    }
    if (cmd === 'alias') {
      if (!args.length) {
        return {
          output: Object.entries(aliases).map(([k, v]) => `alias ${k}='${v}'`).join('\n'),
          exitCode: 0,
        }
      }
      const eq = arg.indexOf('=')
      if (eq === -1) {
        return aliases[arg]
          ? { output: `alias ${arg}='${aliases[arg]}'`, exitCode: 0 }
          : { output: `alias: ${arg}: not found`, exitCode: 1 }
      }
      const name = arg.slice(0, eq).trim()
      const val = arg.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
      aliases[name] = val
      saveAliases()
      return { output: `alias ${name}='${val}'`, exitCode: 0 }
    }
    if (cmd === 'unalias') {
      if (!args[0]) return { output: 'Usage: unalias <name>', exitCode: 1 }
      if (!(args[0] in aliases)) return { output: `unalias: ${args[0]}: not found`, exitCode: 1 }
      delete aliases[args[0]]
      saveAliases()
      return { output: `unaliased ${args[0]}`, exitCode: 0 }
    }
    if (cmd === 'matrix') {
      return { output: '', matrix: true, exitCode: 0 }
    }
    if (cmd === 'edit' || cmd === 'nano' || cmd === 'vi' || cmd === 'vim') {
      if (!args[0]) return { output: `Usage: ${cmd} <file> (e.g. ${cmd} todo.txt or ${cmd} /notes/p1.txt)`, exitCode: 1 }
      const abs = normalizePath(args[0], cwd, HOME_DIR)
      const node = vfs.stat(abs)
      if (node && node.type === 'dir') return { output: `${cmd}: ${abs}: Is a directory`, exitCode: 1 }
      if (abs.startsWith('/page') || abs.startsWith('/thoughts') || abs.startsWith('/apps')) {
        return { output: `${cmd}: ${abs}: Read-only virtual mount`, exitCode: 1 }
      }
      const content = node ? String(node.content || '') : ''
      return {
        output: '',
        editor: {
          path: abs,
          content,
          mode: (cmd === 'vi' || cmd === 'vim') ? 'vim' : 'nano',
        },
        exitCode: 0,
      }
    }

    if (cmd === 'hello' || cmd === 'neofetch') {
      const snap = bridge.getSnapshot()
      const notesCount = noteStore?.getSnapshot?.().pages?.length || 0
      const info = [
        `mac@hello84`,
        `----------------`,
        `OS     : System '84 (v${packageInfo.version})`,
        `Shell  : h84sh 2.0`,
        `CWD    : ${formatPromptPath(cwd, HOME_DIR)}`,
        `Host   : ${snap.workspaceName || 'DSH'} (${snap.status})`,
        `Notes  : ${notesCount} pages (/notes)`,
      ]
      const lines = MAC_ASCII.map((art, i) => `${art}   ${info[i] || ''}`)
      return { output: lines.join('\n'), exitCode: 0 }
    }

    if (cmd === 'status' || cmd === 'stat') {
      const snap = bridge.getSnapshot()
      const il = innerLife?.getSnapshot?.()
      const lines = [
        `HOST WORKSPACE : ${snap.workspaceName || '默认工作区'}`,
        `HOST SESSION   : ${snap.sessionTitle || '主界面'} (${snap.status.toUpperCase()})`,
        `SYNCED SESSIONS: ${snap.sessions.length}`,
        `CURRENT DIR    : ${cwd}`,
      ]
      if (il) {
        lines.push(`INNERLIFE      : ${il.enabled ? 'ON' : 'PAUSED'} · bgAI=${il.allowBackgroundModel ? 'ON' : 'OFF'} · pending ${il.pending.length}/8`)
      }
      return { output: lines.join('\n'), exitCode: 0 }
    }

    if (cmd === 'ls') {
      const flags = new Set()
      const rest = []
      for (const a of args) {
        if (a.startsWith('-') && a.length > 1) {
          for (const ch of a.slice(1)) flags.add(ch)
        } else {
          rest.push(a)
        }
      }
      const target = rest[0] || ''
      const low = target.toLowerCase()

      // Legacy shortcuts (sessions / notes / thoughts / apps) when not a path
      if (target && !target.includes('/') && !target.startsWith('.')) {
        if (low === 'sessions' || low === 'session') {
          const snap = bridge.getSnapshot()
          if (!snap.sessions.length) return { output: '(暂无同步会话)', exitCode: 0 }
          return {
            output: snap.sessions.map((s, i) => `${s.id === snap.sessionId ? '*' : ' '}[${i + 1}] (${s.status}) ${s.title}`).join('\n'),
            exitCode: 0,
          }
        }
        if (low === 'notes') {
          const snap = noteStore.getSnapshot()
          return {
            output: snap.pages.map((p, i) => `[P${i + 1}] ${(p.split('\n').find(l => l.trim()) || '(空页)').slice(0, 48)}`).join('\n'),
            exitCode: 0,
          }
        }
        if (low === 'thoughts' || low === 'il') {
          const list = innerLife?.getSnapshot?.().pending || []
          if (!list.length) return { output: '(InnerLife 暂无待说思绪)', exitCode: 0 }
          return { output: list.map((item, i) => `[${i + 1}] (${item.source}) ${item.text}`).join('\n'), exitCode: 0 }
        }
        if (low === 'apps') {
          return { output: APP_NAMES.join('  '), exitCode: 0 }
        }
      }

      const abs = target ? normalizePath(target, cwd, HOME_DIR) : cwd
      const listed = vfs.listDir(abs)
      if (listed.error) return { output: `ls: ${listed.error}`, exitCode: 1 }
      let entries = listed.entries
      if (!flags.has('a')) entries = entries.filter(e => !e.name.startsWith('.'))
      if (!entries.length) return { output: '', exitCode: 0 }
      if (flags.has('l')) {
        return {
          output: entries.map(e => {
            const perm = e.type === 'dir' ? 'drwxr-xr-x' : '-rw-r--r--'
            const sz = String(e.size).padStart(5, ' ')
            const suffix = e.type === 'dir' ? '/' : ''
            return `${perm}  ${sz}  ${e.name}${suffix}`
          }).join('\n'),
          exitCode: 0,
        }
      }
      return {
        output: entries.map(e => `${e.name}${e.type === 'dir' ? '/' : ''}`).join('  '),
        exitCode: 0,
      }
    }

    if (cmd === 'cd') {
      if (!args.length || args[0] === '~') {
        prevCwd = cwd
        cwd = HOME_DIR
        env.PWD = cwd
        return { output: '', exitCode: 0 }
      }
      if (args[0] === '-') {
        const tmp = cwd
        cwd = prevCwd
        prevCwd = tmp
        env.PWD = cwd
        return { output: cwd, exitCode: 0 }
      }
      const abs = normalizePath(arg, cwd, HOME_DIR)
      const node = vfs.stat(abs)
      if (node && node.type === 'dir') {
        prevCwd = cwd
        cwd = abs
        env.PWD = cwd
        return { output: '', exitCode: 0 }
      }
      // Fallback: host session switching (backward compatibility for `cd 2` / `cd Beta`)
      const sessions = bridge.getSnapshot().sessions || []
      const idx = Number(arg)
      const hit = Number.isInteger(idx) && idx >= 1 && idx <= sessions.length
        ? sessions[idx - 1]
        : sessions.find(s => s.title.toLowerCase().includes(arg.toLowerCase()) || s.id === arg)
      if (hit) {
        bridge.openSession(hit.id)
        return { output: `已切换外部会话 -> ${hit.title}`, exitCode: 0 }
      }
      return { output: `cd: no such directory or session: ${arg}`, exitCode: 1 }
    }

    if (cmd === 'mkdir') {
      const recursive = args.includes('-p')
      const targets = args.filter(a => a !== '-p')
      if (!targets.length) return { output: 'Usage: mkdir [-p] <dir>', exitCode: 1 }
      for (const tPath of targets) {
        const res = vfs.mkdir(normalizePath(tPath, cwd, HOME_DIR), { recursive })
        if (res.error) return { output: `mkdir: ${res.error}`, exitCode: 1 }
      }
      return { output: '', exitCode: 0 }
    }

    if (cmd === 'touch') {
      if (!args.length) return { output: 'Usage: touch <file>', exitCode: 1 }
      for (const tPath of args) {
        const abs = normalizePath(tPath, cwd, HOME_DIR)
        if (!vfs.stat(abs)) {
          const res = vfs.writeFile(abs, '', { append: false })
          if (res.error) return { output: `touch: ${res.error}`, exitCode: 1 }
        }
      }
      return { output: '', exitCode: 0 }
    }

    if (cmd === 'rm') {
      const recursive = args.some(a => a.startsWith('-') && (a.includes('r') || a.includes('R')))
      const targets = args.filter(a => !a.startsWith('-'))
      if (!targets.length) return { output: 'Usage: rm [-r] <path>', exitCode: 1 }
      for (const tPath of targets) {
        const res = vfs.remove(normalizePath(tPath, cwd, HOME_DIR), { recursive })
        if (res.error) return { output: `rm: ${res.error}`, exitCode: 1 }
      }
      return { output: '', exitCode: 0 }
    }

    if (cmd === 'cp' || cmd === 'mv') {
      if (args.length < 2) return { output: `Usage: ${cmd} <src> <dst>`, exitCode: 1 }
      const src = normalizePath(args[0], cwd, HOME_DIR)
      const dst = normalizePath(args[1], cwd, HOME_DIR)
      const res = cmd === 'mv' ? vfs.move(src, dst) : vfs.copy(src, dst)
      if (res.error) return { output: `${cmd}: ${res.error}`, exitCode: 1 }
      return { output: '', exitCode: 0 }
    }

    if (cmd === 'tree') {
      const rootAbs = args[0] ? normalizePath(args[0], cwd, HOME_DIR) : cwd
      const out = [rootAbs]
      function walk(dirAbs, prefix, depth) {
        if (depth > 3) return
        const listed = vfs.listDir(dirAbs)
        if (listed.error) return
        listed.entries.forEach((e, i) => {
          const last = i === listed.entries.length - 1
          out.push(`${prefix}${last ? '└── ' : '├── '}${e.name}${e.type === 'dir' ? '/' : ''}`)
          if (e.type === 'dir') {
            walk(normalizePath(`${dirAbs}/${e.name}`, cwd, HOME_DIR), `${prefix}${last ? '    ' : '│   '}`, depth + 1)
          }
        })
      }
      if (!vfs.stat(rootAbs)) return { output: `tree: ${rootAbs}: No such directory`, exitCode: 1 }
      walk(rootAbs, '', 0)
      return { output: out.join('\n'), exitCode: 0 }
    }

    if (cmd === 'find') {
      const start = args[0] && (args[0].startsWith('/') || args[0].startsWith('.') || args[0].startsWith('~') || vfs.stat(normalizePath(args[0], cwd, HOME_DIR)))
        ? normalizePath(args[0], cwd, HOME_DIR)
        : cwd
      const keyword = (start === cwd && args[0] && !args[0].startsWith('.')) ? args[0] : (args[1] || '')
      const hits = []
      function scan(dirAbs, depth) {
        if (depth > 4) return
        const listed = vfs.listDir(dirAbs)
        if (listed.error) return
        for (const e of listed.entries) {
          const full = dirAbs === '/' ? `/${e.name}` : `${dirAbs}/${e.name}`
          if (!keyword || full.toLowerCase().includes(keyword.toLowerCase())) hits.push(full)
          if (e.type === 'dir') scan(full, depth + 1)
        }
      }
      scan(start, 0)
      return { output: hits.join('\n'), exitCode: 0 }
    }

    if (cmd === 'cat') {
      // Legacy `cat note [page]` support
      if (args[0] && (args[0].toLowerCase() === 'note' || args[0].toLowerCase() === 'notes')) {
        const snap = noteStore.getSnapshot()
        const pageNum = args[1] ? Number(args[1]) : snap.index + 1
        if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > snap.pages.length) {
          return { output: `ERR: 页码超出范围（1-${snap.pages.length}）`, exitCode: 1 }
        }
        const body = snap.pages[pageNum - 1] || '(空页)'
        return { output: `--- Note Pad P${pageNum}/${snap.pages.length} ---\n${body}`, exitCode: 0 }
      }
      const res = resolveFileInput(args, stdin)
      if (res.error) return { output: `cat: ${res.error}`, exitCode: 1 }
      return { output: res.text, exitCode: 0 }
    }

    if (cmd === 'echo') {
      const noNl = args[0] === '-n'
      const text = (noNl ? args.slice(1) : args).join(' ')
      return { output: text, exitCode: 0 }
    }

    if (cmd === 'grep') {
      let ignoreCase = false
      let invert = false
      let lineNum = false
      const rest = []
      for (const a of args) {
        if (a.startsWith('-') && a.length > 1) {
          if (a.includes('i')) ignoreCase = true
          if (a.includes('v')) invert = true
          if (a.includes('n')) lineNum = true
        } else {
          rest.push(a)
        }
      }
      const pattern = rest[0]
      if (!pattern) return { output: 'Usage: grep [-i] [-v] [-n] <pattern> [file]', exitCode: 1 }
      const src = resolveFileInput(rest.slice(1), stdin)
      if (src.error) return { output: `grep: ${src.error}`, exitCode: 1 }
      const re = new RegExp(pattern, ignoreCase ? 'i' : '')
      const matched = src.text.split('\n')
        .map((line, idx) => ({ line, num: idx + 1 }))
        .filter(({ line }) => (invert ? !re.test(line) : re.test(line)))
        .map(({ line, num }) => (lineNum ? `${num}:${line}` : line))
      return { output: matched.join('\n'), exitCode: matched.length ? 0 : 1 }
    }

    if (cmd === 'head' || cmd === 'tail') {
      let count = 10
      const files = []
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '-n' && args[i + 1]) {
          count = Math.max(1, Number(args[++i]) || 10)
        } else if (/^-\d+$/.test(args[i])) {
          count = Math.max(1, Number(args[i].slice(1)) || 10)
        } else {
          files.push(args[i])
        }
      }
      const src = resolveFileInput(files, stdin)
      if (src.error) return { output: `${cmd}: ${src.error}`, exitCode: 1 }
      const lines = src.text ? src.text.split('\n') : []
      const sliced = cmd === 'head' ? lines.slice(0, count) : lines.slice(-count)
      return { output: sliced.join('\n'), exitCode: 0 }
    }

    if (cmd === 'wc') {
      const flags = new Set()
      const files = []
      for (const a of args) {
        if (a.startsWith('-') && a.length > 1) {
          for (const ch of a.slice(1)) flags.add(ch)
        } else files.push(a)
      }
      const src = resolveFileInput(files, stdin)
      if (src.error) return { output: `wc: ${src.error}`, exitCode: 1 }
      const text = src.text
      const lines = text ? text.split('\n').length : 0
      const words = text.trim() ? text.trim().split(/\s+/).length : 0
      const chars = text.length
      if (flags.has('l')) return { output: String(lines), exitCode: 0 }
      if (flags.has('w')) return { output: String(words), exitCode: 0 }
      if (flags.has('c')) return { output: String(chars), exitCode: 0 }
      return { output: `${lines} lines  ${words} words  ${chars} chars`, exitCode: 0 }
    }

    if (cmd === 'sort') {
      const rev = args.includes('-r')
      const files = args.filter(a => a !== '-r')
      const src = resolveFileInput(files, stdin)
      if (src.error) return { output: `sort: ${src.error}`, exitCode: 1 }
      const lines = src.text.split('\n').sort((a, b) => a.localeCompare(b))
      if (rev) lines.reverse()
      return { output: lines.join('\n'), exitCode: 0 }
    }

    if (cmd === 'uniq') {
      const src = resolveFileInput(args, stdin)
      if (src.error) return { output: `uniq: ${src.error}`, exitCode: 1 }
      const out = []
      for (const line of src.text.split('\n')) {
        if (out.at(-1) !== line) out.push(line)
      }
      return { output: out.join('\n'), exitCode: 0 }
    }

    if (cmd === 'tr') {
      if (args.length < 2) return { output: 'Usage: tr <from> <to> (reads stdin)', exitCode: 1 }
      const from = args[0]
      const to = args[1]
      const text = stdin || ''
      const mapped = [...text].map(ch => {
        const idx = from.indexOf(ch)
        return idx === -1 ? ch : (to[Math.min(idx, to.length - 1)] ?? ch)
      }).join('')
      return { output: mapped, exitCode: 0 }
    }

    // --- Developer Utilities ---
    if (cmd === 'calc') {
      const expr = arg || stdin.trim()
      if (!expr) return { output: 'Usage: calc <(128 + 64) * 2 | 0xff + 1>', exitCode: 1 }
      try {
        const val = evalMathExpr(expr)
        const extra = Number.isInteger(val) && Math.abs(val) <= 0xffffffff
          ? `  (hex: 0x${(val >>> 0).toString(16)})`
          : ''
        return { output: `${val}${extra}`, exitCode: 0 }
      } catch (err) {
        return { output: `calc: ${err.message}`, exitCode: 1 }
      }
    }

    if (cmd === 'base64') {
      const decode = args.includes('-d') || args.includes('--decode')
      const text = args.filter(a => a !== '-d' && a !== '--decode').join(' ') || stdin
      if (!text) return { output: 'Usage: base64 [-d] <text> (or pipe stdin)', exitCode: 1 }
      try {
        return { output: decode ? decodeBase64(text) : encodeBase64(text), exitCode: 0 }
      } catch (err) {
        return { output: `base64: ${err.message}`, exitCode: 1 }
      }
    }

    if (cmd === 'json') {
      const compact = args.includes('-c')
      const pathArg = args.find(a => a !== '-c')
      const raw = stdin.trim() || (!pathArg ? '' : '')
      const sourceText = stdin.trim() ? stdin : (pathArg && pathArg.startsWith('{') || pathArg?.startsWith('[') ? arg : '')
      if (!sourceText) return { output: 'Usage: echo \'{"a":1}\' | json [.path] [-c]', exitCode: 1 }
      try {
        const parsed = JSON.parse(sourceText)
        const target = (stdin.trim() && pathArg) ? resolveJsonPath(parsed, pathArg) : parsed
        if (target === undefined) return { output: 'undefined', exitCode: 1 }
        return {
          output: typeof target === 'string' ? target : JSON.stringify(target, null, compact ? 0 : 2),
          exitCode: 0,
        }
      } catch (err) {
        return { output: `json: ${err.message}`, exitCode: 1 }
      }
    }

    if (cmd === 'uuid') {
      return { output: makeUuid(), exitCode: 0 }
    }

    if (cmd === 'ts') {
      if (!arg || arg === 'now') {
        const now = Date.now()
        return { output: `sec: ${Math.floor(now / 1000)}\nms : ${now}\niso: ${new Date(now).toISOString()}`, exitCode: 0 }
      }
      const num = Number(arg)
      if (Number.isFinite(num)) {
        const ms = Math.abs(num) < 1e11 ? num * 1000 : num
        const d = new Date(ms)
        return { output: `local: ${d.toLocaleString()}\niso  : ${d.toISOString()}`, exitCode: 0 }
      }
      const parsed = Date.parse(arg)
      if (!Number.isNaN(parsed)) {
        return { output: `sec: ${Math.floor(parsed / 1000)}\nms : ${parsed}`, exitCode: 0 }
      }
      return { output: `ts: invalid timestamp/date: ${arg}`, exitCode: 1 }
    }

    if (cmd === 'hash') {
      const text = arg || stdin
      if (!text) return { output: 'Usage: hash <text> (or pipe stdin)', exitCode: 1 }
      try {
        return { output: await sha256Hex(text), exitCode: 0 }
      } catch (err) {
        return { output: `hash: ${err.message}`, exitCode: 1 }
      }
    }

    if (cmd === 'curl') {
      let method = 'GET'
      const headers = {}
      let body
      let includeHeaders = false
      let url = ''
      for (let i = 0; i < args.length; i++) {
        const a = args[i]
        if (a === '-X' && args[i + 1]) method = args[++i].toUpperCase()
        else if (a === '-H' && args[i + 1]) {
          const h = args[++i]
          const sep = h.indexOf(':')
          if (sep > 0) headers[h.slice(0, sep).trim()] = h.slice(sep + 1).trim()
        } else if ((a === '-d' || a === '--data') && args[i + 1]) {
          body = args[++i]
          if (method === 'GET') method = 'POST'
        } else if (a === '-i') {
          includeHeaders = true
        } else if (!a.startsWith('-')) {
          url = a
        }
      }
      if (!url) return { output: 'Usage: curl [-X METHOD] [-H "Key: Val"] [-d body] [-i] <https://url>', exitCode: 1 }
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`
      try {
        const doFetch = fetchImpl || win.fetch?.bind(win) || globalThis.fetch
        const resp = await doFetch(url, { method, headers, body, signal })
        const text = await resp.text()
        const headLine = includeHeaders ? `HTTP ${resp.status} ${resp.statusText || ''}\n\n` : ''
        return { output: `${headLine}${text.slice(0, 8000)}`, exitCode: resp.ok ? 0 : 1 }
      } catch (err) {
        return { output: `curl: ${err?.message || err}`, exitCode: 1 }
      }
    }

    if (cmd === 'copy' || cmd === 'pbcopy') {
      const text = arg || stdin
      if (!text) return { output: 'Usage: copy <text> (or pipe stdin)', exitCode: 1 }
      try {
        await win.navigator?.clipboard?.writeText?.(text)
        return { output: `OK: copied ${text.length} chars to clipboard`, exitCode: 0 }
      } catch {
        return { output: 'ERR: clipboard unavailable', exitCode: 1 }
      }
    }

    // --- Host & Hello '84 App Integrations ---
    if (cmd === 'open') {
      const alias = {
        minidsh: 'mini-dsh', dsh: 'mini-dsh', chat: 'mini-dsh',
        settings: 'settings', config: 'settings', control: 'settings', prefs: 'settings',
        il: 'innerlife',
        note: 'notepad', notes: 'notepad',
        scrap: 'scrapbook', sb: 'scrapbook', clips: 'scrapbook',
        disk: 'floppy',
        clock: 'alarm',
        paint: 'macpaint', pixelpaint: 'macpaint',
        mines: 'minesweeper', mine: 'minesweeper',
        calc: 'calculator',
        dev: 'devkit', tools: 'devkit', jwt: 'devkit', regex: 'devkit',
        term: 'terminal',
      }
      const id = alias[arg.toLowerCase()] || arg.toLowerCase()
      if (!id) return { output: `用法: open <${APP_NAMES.join('|')}>`, exitCode: 1 }
      desktopApi?.openApp?.(id)
      return { output: `已打开应用: ${id}`, exitCode: 0 }
    }

    if (cmd === 'draft' || cmd === 'fill') {
      const text = arg || stdin.trim()
      if (!text) return { output: '用法: draft <要填入外部输入框的文字> (或管道输入)', exitCode: 1 }
      const ok = bridge.fillHostDraft(text, { replace: false })
      return { output: ok ? 'OK: 已写入外部输入框' : 'ERR: 未找到外部输入框', exitCode: ok ? 0 : 1 }
    }

    if (cmd === 'send' || cmd === 'say') {
      const text = arg || stdin.trim()
      if (!text) return { output: '用法: send <要直接发送的消息>', exitCode: 1 }
      const ok = bridge.sendHostMessage(text)
      return { output: ok ? 'OK: 已发送至当前页面' : 'ERR: 发送失败（未找到输入框）', exitCode: ok ? 0 : 1 }
    }

    if (cmd === 'note') {
      const text = arg || stdin.trim()
      if (!text) return { output: '用法: note <便签内容> (或管道输入)', exitCode: 1 }
      const idx = noteStore.appendNote('Terminal', text)
      return { output: `OK: 已写入 Note Pad 第 ${idx + 1} 页`, exitCode: 0 }
    }

    if (cmd === 'alarm') {
      if (arg === 'reset' || arg === 'stop') {
        alarmStore.reset()
        return { output: 'OK: 闹钟已重置', exitCode: 0 }
      }
      const mins = Number(args[0])
      if (!Number.isFinite(mins) || mins <= 0) return { output: '用法: alarm <分钟数> [标签] 或 alarm reset', exitCode: 1 }
      const label = args.slice(1).join(' ') || `${mins}m 倒计时`
      alarmStore.start(mins, label)
      return { output: `OK: 已启动 ${mins} 分钟闹钟 (${label})`, exitCode: 0 }
    }

    if (cmd === 'mode') {
      const m = arg.toLowerCase()
      if (!['classic', 'green', 'amber'].includes(m)) return { output: '用法: mode <classic|green|amber>', exitCode: 1 }
      desktopApi?.applyScreenMode?.(m)
      return { output: `OK: CRT 屏幕已切换为 ${m}`, exitCode: 0 }
    }

    if (cmd === 'sound') {
      if (arg !== 'on' && arg !== 'off') return { output: '用法: sound <on|off>', exitCode: 1 }
      desktopApi?.applySound?.(arg === 'on')
      return { output: `OK: 复古提示音已${arg === 'on' ? '开启' : '静音'}`, exitCode: 0 }
    }

    if (cmd === 'ambient') {
      const m = arg.toLowerCase()
      if (!['off', 'rain', 'tape', 'crt'].includes(m)) return { output: '用法: ambient <off|rain|tape|crt>', exitCode: 1 }
      desktopApi?.applyAmbient?.(m)
      return { output: `OK: 松弛背景音已切换为 ${m}`, exitCode: 0 }
    }

    if (cmd === 'lang') {
      const next = arg.toLowerCase()
      if (next !== 'zh' && next !== 'en') return { output: 'Usage: lang <zh|en>', exitCode: 1 }
      if (desktopApi?.applyLang) desktopApi.applyLang(next)
      else setLang(win, next)
      return { output: next === 'en' ? 'OK: Language switched to English' : 'OK: 语言已切换为中文', exitCode: 0 }
    }

    if (cmd === 'think' || cmd === 'il') {
      if (!innerLife) return { output: 'ERR: InnerLife 未初始化', exitCode: 1 }
      const msgs = bridge.getConversationMessages?.() || []
      if (!innerLife.getSnapshot().inboxCount && msgs.length) {
        const tail = msgs.slice(-2).map(m => `${m.role}: ${m.text.slice(0, 220)}`).join('\n')
        innerLife.pushInbox('afterthought', tail)
      }
      const res = await innerLife.tick({ manual: true, reason: 'terminal' })
      if (res?.outcome === 'shared') return { output: `[InnerLife] ${res.candidate.text}`, exitCode: 0 }
      if (res?.outcome === 'no_material') return { output: res.message || '桌面风平浪静，暂时没新素材。', exitCode: 0 }
      if (res?.outcome === 'no_share') return { output: '[NO_SHARE] 目前没有高价值打扰项。', exitCode: 0 }
      if (res?.outcome === 'dedup') return { output: '[DEDUP] 这条思绪已经在待说列表里了。', exitCode: 0 }
      return { output: `InnerLife tick: ${res?.outcome || res?.skipped || 'done'}`, exitCode: 0 }
    }

    if (cmd === 'export') {
      // POSIX `export KEY=VAL` when argument has `=`
      if (arg && arg.includes('=')) {
        const eq = arg.indexOf('=')
        const k = arg.slice(0, eq).trim()
        const v = arg.slice(eq + 1).trim()
        if (k) env[k] = v
        return { output: '', exitCode: 0 }
      }
      // Legacy `export` dumps sanitized conversation markdown
      const msgs = bridge.getConversationMessages()
      if (!msgs.length) return { output: lang === 'en' ? '(No messages in current session)' : '(当前会话暂无可导出消息)', exitCode: 0 }
      const md = formatConversationMarkdown(msgs, { title: bridge.getSnapshot().sessionTitle, sanitize: true, lang })
      try { await win.navigator?.clipboard?.writeText?.(md) } catch {}
      return { output: `${md.slice(0, 420)}${md.length > 420 ? '\n...(已脱敏并尝试复制到剪贴板)' : '\n(已脱敏并尝试复制到剪贴板)'}`, exitCode: 0 }
    }

    if (cmd === 'ask') {
      const prompt = stdin.trim()
        ? (arg ? `${arg}\n\n---\n${stdin.trim().slice(0, 4000)}` : stdin.trim().slice(0, 4000))
        : arg
      if (!prompt) return { output: lang === 'en' ? 'Usage: ask <question> (supports pipe stdin)' : '用法: ask <问旁路副脑的问题> (支持管道输入)', exitCode: 1 }
      const cfg = { ...DEFAULT_SIDECAR_CONFIG, ...(prefs.get(SIDECAR_CONFIG_KEY) || {}) }
      try {
        const { reply, toolLogs } = await runSidecarTurn({
          config: cfg,
          messages: [{ role: 'user', content: prompt }],
          toolHandlers: {
            write_note: ({ title, content }) => ({ ok: true, page: noteStore.appendNote(title || 'Terminal', content || '') + 1 }),
            set_alarm: ({ minutes, label }) => { alarmStore.start(minutes || 5, label || '终端闹钟'); return { ok: true } },
            fill_host_draft: ({ text, replace }) => ({ ok: bridge.fillHostDraft(text || '', { replace: Boolean(replace) }) }),
          },
          fetchImpl: fetchImpl || win.fetch?.bind(win) || globalThis.fetch,
          signal,
          lang,
        })
        const logs = toolLogs.map(tl => `[TOOL:${tl.name}] ${JSON.stringify(tl.result)}`).join('\n')
        return { output: (logs ? logs + '\n' : '') + reply, exitCode: 0 }
      } catch (err) {
        return { output: `ERR: ${err?.message || err}`, exitCode: 1 }
      }
    }

    if (cmd === 'sysprobe') {
      const report = await runKernelProbe(win)
      if (args.includes('--json')) {
        return { output: JSON.stringify(report, null, 2), exitCode: 0 }
      }
      return { output: formatKernelProbeReport(report), exitCode: 0 }
    }

    if (cmd === 'finder') {
      desktopApi?.openApp?.('finder')
      return { output: 'Opened Finder 84', exitCode: 0 }
    }

    if (cmd === 'store' || cmd === 'softdisk') {
      desktopApi?.openApp?.('store')
      return { output: 'Opened SoftDisk Store', exitCode: 0 }
    }

    if (cmd === 'h84') {
      const sub = (args[0] || 'ls').toLowerCase()
      if (sub === 'store') {
        desktopApi?.openApp?.('store')
        return { output: 'Opened SoftDisk Store', exitCode: 0 }
      }
      if (sub === 'ls' || sub === 'list') {
        const list = await kernel.apps.listApps()
        if (!list.length) return { output: '(no .h84 apps installed — try: h84 new demo "Demo App")', exitCode: 0 }
        return {
          output: list.map(a => `${a.id.padEnd(18)} v${a.version.padEnd(7)} [${a.permissions.join(',')}]  ${a.name}`).join('\n'),
          exitCode: 0,
        }
      }
      if (sub === 'new') {
        const id = args[1]
        const name = args.slice(2).join(' ') || id
        if (!id) return { output: 'Usage: h84 new <app-id> [Display Name]', exitCode: 1 }
        const res = await kernel.apps.installApp({
          manifest: { id, name, description: `Starter .h84 app (${name})`, permissions: ['fs:home', 'ui'] },
          html: buildStarterAppHtml(name),
        })
        if (!res.ok) return { output: `h84 new: ${res.error}`, exitCode: 1 }
        return { output: `Installed .h84 app "${res.manifest.name}" (${res.id}). Run: h84 open ${res.id}`, exitCode: 0 }
      }
      if (sub === 'open') {
        const id = args[1]
        if (!id) return { output: 'Usage: h84 open <app-id>', exitCode: 1 }
        const pkg = await kernel.apps.getApp(id)
        if (!pkg) return { output: `h84 open: app not found: ${id}`, exitCode: 1 }
        desktopApi?.openApp?.(id)
        return { output: `Launched ${pkg.manifest.name} (${id})`, exitCode: 0 }
      }
      if (sub === 'rm' || sub === 'remove') {
        const id = args[1]
        if (!id) return { output: 'Usage: h84 rm <app-id>', exitCode: 1 }
        const res = await kernel.apps.removeApp(id)
        if (!res.ok) return { output: `h84 rm: app not found: ${id}`, exitCode: 1 }
        return { output: `Removed .h84 app: ${id}`, exitCode: 0 }
      }
      if (sub === 'export') {
        const id = args[1]
        if (!id) return { output: 'Usage: h84 export <app-id>', exitCode: 1 }
        const pkgJson = await kernel.apps.exportPackage(id)
        if (!pkgJson) return { output: `h84 export: app not found: ${id}`, exitCode: 1 }
        return { output: pkgJson, exitCode: 0 }
      }
      return { output: 'Usage: h84 <ls|new|open|rm|export> [args]', exitCode: 1 }
    }

    if (cmd === 'wasm') {
      const sub = (args[0] || 'ls').toLowerCase()
      if (sub === 'ls' || sub === 'list') {
        const bins = await kernel.proc.listBins()
        if (!bins.length) return { output: '(no /bin/*.wasm installed — try: wasm install-demo)', exitCode: 0 }
        return {
          output: bins.map(b => `${b.name.padEnd(16)} ${String(b.size).padStart(8)} B   ${b.file}`).join('\n'),
          exitCode: 0,
        }
      }
      if (sub === 'install-demo') {
        const results = await kernel.proc.installDemos()
        const lines = results.map(r => `Installed ${r.path} (${r.size} B)`)
        lines.push('Try: wasi-hello   or   echo "hello 1984 wasi" | upper')
        return { output: lines.join('\n'), exitCode: 0 }
      }
      if (sub === 'install') {
        const name = args[1]
        const url = args[2]
        if (!name || !url) return { output: 'Usage: wasm install <name> <https-url-to-wasm>', exitCode: 1 }
        try {
          const fetcher = fetchImpl || win?.fetch?.bind(win) || globalThis.fetch
          const resp = await fetcher(url, { signal })
          if (!resp.ok) return { output: `wasm install: HTTP ${resp.status}`, exitCode: 1 }
          const bytes = new Uint8Array(await resp.arrayBuffer())
          const res = await kernel.proc.installBin(name, bytes)
          if (!res.ok) return { output: `wasm install: ${res.error}`, exitCode: 1 }
          return { output: `Installed ${res.path} (${res.size} B). Run directly: ${res.name}`, exitCode: 0 }
        } catch (err) {
          return { output: `wasm install failed: ${err?.message || err}`, exitCode: 1 }
        }
      }
      if (sub === 'rm' || sub === 'remove') {
        const name = args[1]
        if (!name) return { output: 'Usage: wasm rm <name>', exitCode: 1 }
        const res = await kernel.proc.removeBin(name)
        if (!res.ok) return { output: `wasm rm: binary not found: ${name}`, exitCode: 1 }
        return { output: `Removed /bin/${name}.wasm`, exitCode: 0 }
      }
      if (sub === 'run') {
        const target = args[1]
        if (!target) return { output: 'Usage: wasm run <cmd|/bin/foo.wasm> [args...]', exitCode: 1 }
        try {
          const res = await kernel.proc.exec(target, args.slice(2), { stdin, signal })
          const out = [res.stdout, res.stderr ? `[stderr] ${res.stderr}` : ''].filter(Boolean).join('\n').replace(/\n$/, '')
          return { output: out, exitCode: res.exitCode }
        } catch (err) {
          return { output: `wasm run: ${err?.message || err}`, exitCode: 1 }
        }
      }
      return { output: 'Usage: wasm <ls|install-demo|install|run|rm> [args]', exitCode: 1 }
    }

    // Check /bin/<cmd>.wasm before falling through to command not found
    if (await kernel.proc.hasBin(cmd)) {
      try {
        const res = await kernel.proc.exec(cmd, args, { stdin, signal })
        const out = [res.stdout, res.stderr ? `[stderr] ${res.stderr}` : ''].filter(Boolean).join('\n').replace(/\n$/, '')
        return { output: out, exitCode: res.exitCode }
      } catch (err) {
        return { output: `h84sh: ${cmd}: ${err?.message || err}`, exitCode: 1 }
      }
    }

    return { output: `h84sh: command not found: ${cmd} (type 'help')`, exitCode: 127 }
  }

  async function execute(rawInput, { signal } = {}) {
    const line = String(rawInput || '').trim()
    if (!line) return { output: '', exitCode: 0 }
    if (!vfs.isHydrated?.()) {
      await vfs.syncFromKernel?.()
    }
    if (sessionHistory.at(-1) !== line) {
      sessionHistory.push(line)
      if (sessionHistory.length > MAX_TERM_HISTORY) sessionHistory.shift()
    }

    // Expand leading alias once
    const firstSpace = line.indexOf(' ')
    const headWord = firstSpace === -1 ? line : line.slice(0, firstSpace)
    const expandedLine = aliases[headWord]
      ? `${aliases[headWord]}${firstSpace === -1 ? '' : line.slice(firstSpace)}`
      : line

    const parsed = parseShellLine(expandedLine, env)
    if (parsed.error) return { output: parsed.error, exitCode: 2 }

    const outputs = []
    let cleared = false
    let editorReq = null
    let matrixReq = false
    let lastExitCode = 0

    for (const chain of parsed.chains) {
      if (chain.op === '&&' && lastExitCode !== 0) continue
      let pipeData = ''
      let pipeExit = 0
      for (let i = 0; i < chain.pipeline.length; i++) {
        const seg = chain.pipeline[i]
        const res = await runSingleCommand(seg.argv, { stdin: pipeData, signal })
        if (res.clear) cleared = true
        if (res.editor) editorReq = res.editor
        if (res.matrix) matrixReq = true
        pipeExit = res.exitCode ?? 0
        pipeData = res.output || ''

        if (seg.redirect) {
          const abs = normalizePath(seg.redirect.target, cwd, HOME_DIR)
          const wr = vfs.writeFile(abs, pipeData, { append: seg.redirect.mode === 'append' })
          if (wr.error) {
            pipeData = `h84sh: ${wr.error}`
            pipeExit = 1
          } else {
            pipeData = ''
          }
        }
      }
      lastExitCode = pipeExit
      if (pipeData) outputs.push(pipeData)
    }

    await vfs.flushPendingWrites?.()
    return {
      clear: cleared,
      editor: editorReq,
      matrix: matrixReq,
      output: outputs.join('\n'),
      exitCode: lastExitCode,
      cwd,
      prompt: getPrompt(),
    }
  }

  return {
    execute,
    getCwd: () => cwd,
    getPrompt,
    complete: raw => completeCommand(raw, { vfs, cwd }),
    vfs,
  }
}

export function renderTerminal(doc, ctx) {
  const { win } = ctx
  const prefs = getPrefs(win)
  const lang = getLang(win)
  const engine = createTerminalEngine(ctx)
  const savedHist = prefs.get(HISTORY_KEY)
  const history = Array.isArray(savedHist) ? savedHist.filter(x => typeof x === 'string').slice(-MAX_TERM_HISTORY) : []
  let histPos = history.length
  let running = false
  let activeAbort = null
  let searchMode = false
  let editorState = null
  let matrixTimer = null

  const root = doc.createElement('div')
  root.className = 'h84-term'
  root.innerHTML = `
    <div class="h84-term-out" data-out></div>
    <div class="h84-term-search" data-search hidden>
      <span class="h84-term-prompt">(reverse-i-search):</span>
      <input type="text" class="h84-term-input" data-search-in autocomplete="off" spellcheck="false">
      <span class="h84-term-search-hit" data-search-hit></span>
    </div>
    <div class="h84-term-in" data-in-row>
      <span class="h84-term-prompt" data-prompt>${engine.getPrompt()}</span>
      <input type="text" class="h84-term-input" data-in placeholder="${t(lang, 'terminal', 'placeholder')}" autocomplete="off" spellcheck="false">
    </div>
    <div class="h84-term-editor" data-editor hidden>
      <div class="h84-term-ed-head">
        <span data-ed-title></span>
        <span data-ed-hint></span>
      </div>
      <textarea class="h84-term-ed-area" data-ed-area spellcheck="false"></textarea>
      <div class="h84-term-ed-bar">
        <span data-ed-status></span>
        <input type="text" class="h84-term-ed-cmd" data-ed-cmd hidden autocomplete="off" spellcheck="false">
      </div>
    </div>
    <pre class="h84-term-matrix" data-matrix tabindex="0" hidden></pre>
  `

  const outEl = root.querySelector('[data-out]')
  const inRowEl = root.querySelector('[data-in-row]')
  const promptEl = root.querySelector('[data-prompt]')
  const inEl = root.querySelector('[data-in]')
  const searchBar = root.querySelector('[data-search]')
  const searchIn = root.querySelector('[data-search-in]')
  const searchHit = root.querySelector('[data-search-hit]')
  const edWrap = root.querySelector('[data-editor]')
  const edTitle = root.querySelector('[data-ed-title]')
  const edHint = root.querySelector('[data-ed-hint]')
  const edArea = root.querySelector('[data-ed-area]')
  const edStatus = root.querySelector('[data-ed-status]')
  const edCmd = root.querySelector('[data-ed-cmd]')
  const matrixEl = root.querySelector('[data-matrix]')

  function appendLine(text, kind = 'out') {
    if (!text) return
    const pre = doc.createElement('pre')
    pre.className = `h84-term-line is-${kind}`
    pre.textContent = text
    outEl.append(pre)
    outEl.scrollTop = outEl.scrollHeight
  }

  function syncPrompt() {
    promptEl.textContent = engine.getPrompt()
  }

  function setShellVisible(visible) {
    outEl.hidden = !visible
    inRowEl.hidden = !visible
    if (!visible) closeSearch(false)
  }

  // --- Built-in Vim / Nano Editor ---
  function updateEditorUi(msg = '') {
    if (!editorState) return
    const dirtyMark = editorState.dirty ? ' [+]' : ''
    edTitle.textContent = `${editorState.mode === 'vim' ? 'VIM' : 'NANO'} · ${editorState.path}${dirtyMark}`
    if (editorState.mode === 'vim') {
      edHint.textContent = editorState.vimMode === 'insert' ? 'Esc: NORMAL · ^S: save' : 'i/a/o: INSERT · :wq · ^S'
      edArea.readOnly = editorState.vimMode !== 'insert'
      edStatus.textContent = msg || (editorState.vimMode === 'insert' ? '-- INSERT --' : '-- NORMAL --')
    } else {
      edHint.textContent = '^S: Save · Esc: Exit'
      edArea.readOnly = false
      edStatus.textContent = msg || 'NANO · Ctrl+S save · Esc quit'
    }
  }

  function saveEditorFile() {
    if (!editorState) return false
    const res = engine.vfs.writeFile(editorState.path, edArea.value, { append: false })
    if (res.error) {
      updateEditorUi(`ERR: ${res.error}`)
      return false
    }
    editorState.dirty = false
    sound.click(win)
    updateEditorUi(`"${editorState.path}" written (${edArea.value.length}B)`)
    return true
  }

  function closeEditor(noteMsg = '') {
    if (!editorState) return
    editorState = null
    edWrap.hidden = true
    edCmd.hidden = true
    edCmd.value = ''
    setShellVisible(true)
    if (noteMsg) appendLine(noteMsg, 'sys')
    inEl.focus()
  }

  function openEditor({ path, content, mode }) {
    editorState = {
      path,
      mode,
      vimMode: mode === 'vim' ? 'normal' : 'insert',
      dirty: false,
      pendingKey: '',
    }
    setShellVisible(false)
    edWrap.hidden = false
    edCmd.hidden = true
    edCmd.value = ''
    edArea.value = content || ''
    edArea.selectionStart = edArea.selectionEnd = 0
    updateEditorUi()
    edArea.focus()
  }

  edArea.addEventListener('input', () => {
    if (editorState) {
      editorState.dirty = true
      updateEditorUi()
    }
  })

  edCmd.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      edCmd.hidden = true
      edCmd.value = ''
      edArea.focus()
      updateEditorUi()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      const raw = edCmd.value.trim().replace(/^:/, '')
      edCmd.hidden = true
      edCmd.value = ''
      if (raw === 'w') {
        saveEditorFile()
        edArea.focus()
      } else if (raw === 'wq' || raw === 'x') {
        if (saveEditorFile()) closeEditor(`Saved ${editorState?.path || ''}`)
      } else if (raw === 'q!') {
        closeEditor('Closed without saving')
      } else if (raw === 'q') {
        if (editorState?.dirty) {
          updateEditorUi('E37: Unsaved changes (use :q! or :wq)')
          edArea.focus()
        } else {
          closeEditor()
        }
      } else {
        updateEditorUi(`E492: Unknown command :${raw}`)
        edArea.focus()
      }
    }
  })

  edArea.addEventListener('keydown', e => {
    if (!editorState) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      e.stopPropagation()
      saveEditorFile()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (editorState.mode === 'vim') {
        editorState.vimMode = 'normal'
        editorState.pendingKey = ''
        updateEditorUi()
      } else {
        closeEditor(editorState.dirty ? 'Closed (unsaved changes discarded)' : '')
      }
      return
    }
    if (editorState.mode !== 'vim' || editorState.vimMode === 'insert') return

    // Vim NORMAL mode key handling
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const k = e.key
    if (k === 'i') {
      e.preventDefault()
      editorState.vimMode = 'insert'
      editorState.pendingKey = ''
      updateEditorUi()
    } else if (k === 'a') {
      e.preventDefault()
      const pos = Math.min(edArea.value.length, edArea.selectionStart + 1)
      edArea.selectionStart = edArea.selectionEnd = pos
      editorState.vimMode = 'insert'
      updateEditorUi()
    } else if (k === 'o') {
      e.preventDefault()
      const v = edArea.value
      const pos = edArea.selectionStart
      const nl = v.indexOf('\n', pos)
      const insertAt = nl === -1 ? v.length : nl
      edArea.value = v.slice(0, insertAt) + '\n' + v.slice(insertAt)
      edArea.selectionStart = edArea.selectionEnd = insertAt + 1
      editorState.dirty = true
      editorState.vimMode = 'insert'
      updateEditorUi()
    } else if (k === ':') {
      e.preventDefault()
      edCmd.hidden = false
      edCmd.value = ':'
      edStatus.textContent = ''
      edCmd.focus()
    } else if (k === 'x') {
      e.preventDefault()
      const p = edArea.selectionStart
      if (p < edArea.value.length) {
        edArea.value = edArea.value.slice(0, p) + edArea.value.slice(p + 1)
        edArea.selectionStart = edArea.selectionEnd = p
        editorState.dirty = true
        updateEditorUi()
      }
    } else if (k === 'd') {
      e.preventDefault()
      if (editorState.pendingKey === 'd') {
        const v = edArea.value
        const p = edArea.selectionStart
        const start = v.lastIndexOf('\n', p - 1) + 1
        const endNl = v.indexOf('\n', p)
        const end = endNl === -1 ? v.length : endNl + 1
        edArea.value = v.slice(0, start) + v.slice(end)
        edArea.selectionStart = edArea.selectionEnd = Math.min(start, edArea.value.length)
        editorState.dirty = true
        editorState.pendingKey = ''
        updateEditorUi('1 line deleted')
      } else {
        editorState.pendingKey = 'd'
      }
    } else if (k === 'g') {
      e.preventDefault()
      if (editorState.pendingKey === 'g') {
        edArea.selectionStart = edArea.selectionEnd = 0
        editorState.pendingKey = ''
      } else {
        editorState.pendingKey = 'g'
      }
    } else if (k === 'G') {
      e.preventDefault()
      edArea.selectionStart = edArea.selectionEnd = edArea.value.length
      editorState.pendingKey = ''
    } else if (k === 'h' || k === 'l' || k === '0' || k === '$') {
      e.preventDefault()
      const v = edArea.value
      const p = edArea.selectionStart
      let next = p
      if (k === 'h') next = Math.max(0, p - 1)
      else if (k === 'l') next = Math.min(v.length, p + 1)
      else if (k === '0') next = v.lastIndexOf('\n', p - 1) + 1
      else if (k === '$') {
        const nl = v.indexOf('\n', p)
        next = nl === -1 ? v.length : nl
      }
      edArea.selectionStart = edArea.selectionEnd = next
      editorState.pendingKey = ''
    } else if (k.length === 1) {
      e.preventDefault()
      editorState.pendingKey = ''
    }
  })

  // --- Retro Matrix Rain Easter Egg ---
  function stopMatrix() {
    if (!matrixTimer) return
    win.clearInterval(matrixTimer)
    matrixTimer = null
    matrixEl.hidden = true
    matrixEl.textContent = ''
    setShellVisible(true)
    inEl.focus()
  }

  function startMatrix() {
    stopMatrix()
    setShellVisible(false)
    matrixEl.hidden = false
    const cols = 42
    const rows = 13
    const glyphs = '01ABCDEF84MACｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ'
    const drops = Array.from({ length: cols }, () => Math.floor(Math.random() * rows))
    const grid = Array.from({ length: rows }, () => Array(cols).fill(' '))

    function renderFrame() {
      for (let c = 0; c < cols; c++) {
        const r = drops[c]
        if (r >= 0 && r < rows) {
          grid[r][c] = glyphs[Math.floor(Math.random() * glyphs.length)]
        }
        const clearRow = (r - 5 + rows) % rows
        if (Math.random() > 0.35) grid[clearRow][c] = ' '
        drops[c] = (drops[c] + 1) % (rows + Math.floor(Math.random() * 6))
      }
      matrixEl.textContent = grid.map(line => line.join('')).join('\n') + '\n[MATRIX 1984 · Press q / Esc / Ctrl+C to exit]'
    }
    renderFrame()
    matrixTimer = win.setInterval(renderFrame, 95)
    matrixEl.focus()
  }

  matrixEl.addEventListener('keydown', e => {
    if (e.key === 'Escape' || e.key.toLowerCase() === 'q' || (e.ctrlKey && e.key.toLowerCase() === 'c')) {
      e.preventDefault()
      e.stopPropagation()
      stopMatrix()
    }
  })
  matrixEl.addEventListener('click', stopMatrix)

  function closeSearch(apply = false) {
    if (!searchMode) return
    const matched = searchHit.dataset.match || ''
    searchMode = false
    searchBar.hidden = true
    searchIn.value = ''
    searchHit.textContent = ''
    searchHit.dataset.match = ''
    if (apply && matched) inEl.value = matched
    inEl.focus()
  }

  function updateSearch() {
    const q = searchIn.value.trim().toLowerCase()
    const hit = q ? [...history].reverse().find(h => h.toLowerCase().includes(q)) : history.at(-1)
    searchHit.dataset.match = hit || ''
    searchHit.textContent = hit ? `→ ${hit}` : '(no match)'
  }

  appendLine(t(lang, 'terminal', 'welcome'), 'sys')

  async function submit() {
    const val = inEl.value.trim()
    if (!val || running) return
    sound.click(win)
    if (history.at(-1) !== val) {
      history.push(val)
      if (history.length > MAX_TERM_HISTORY) history.shift()
      prefs.set(HISTORY_KEY, history)
    }
    histPos = history.length
    const curPrompt = engine.getPrompt()
    inEl.value = ''
    appendLine(`${curPrompt} ${val}`, 'cmd')
    running = true
    activeAbort = new AbortController()
    try {
      const res = await engine.execute(val, { signal: activeAbort.signal })
      if (res.clear) outEl.replaceChildren()
      if (res.output) appendLine(res.output, res.exitCode ? 'err' : 'out')
      syncPrompt()
      if (res.editor) {
        openEditor(res.editor)
        return
      }
      if (res.matrix) {
        startMatrix()
        return
      }
    } finally {
      activeAbort = null
      running = false
      if (!editorState && !matrixTimer) inEl.focus()
    }
  }

  searchIn.addEventListener('input', updateSearch)
  searchIn.addEventListener('keydown', e => {
    if (e.key === 'Escape' || (e.ctrlKey && e.key.toLowerCase() === 'c')) {
      e.preventDefault()
      closeSearch(false)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      closeSearch(true)
      submit()
    } else if (e.key === 'Tab') {
      e.preventDefault()
      closeSearch(true)
    }
  })

  inEl.addEventListener('keydown', e => {
    if (e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = e.key.toLowerCase()
      if (k === 'l') {
        e.preventDefault()
        outEl.replaceChildren()
        return
      }
      if (k === 'c') {
        e.preventDefault()
        if (running && activeAbort) {
          activeAbort.abort()
          appendLine('^C', 'sys')
        } else {
          if (inEl.value) appendLine(`${engine.getPrompt()} ${inEl.value}^C`, 'sys')
          inEl.value = ''
        }
        return
      }
      if (k === 'u') {
        e.preventDefault()
        inEl.value = ''
        return
      }
      if (k === 'r') {
        e.preventDefault()
        searchMode = true
        searchBar.hidden = false
        updateSearch()
        searchIn.focus()
        return
      }
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      submit()
    } else if (e.key === 'Tab') {
      e.preventDefault()
      const res = engine.complete(inEl.value)
      if (res.next !== inEl.value) {
        inEl.value = res.next
      } else if (res.matches.length > 1) {
        appendLine(res.matches.join('  '), 'sys')
      }
    } else if (e.key === 'ArrowUp') {
      if (!history.length) return
      e.preventDefault()
      histPos = Math.max(0, histPos - 1)
      inEl.value = history[histPos] || ''
    } else if (e.key === 'ArrowDown') {
      if (!history.length) return
      e.preventDefault()
      histPos = Math.min(history.length, histPos + 1)
      inEl.value = history[histPos] || ''
    }
  })

  root.addEventListener('click', e => {
    if (editorState || matrixTimer) return
    if (e.target !== searchIn) {
      if (searchMode) searchIn.focus()
      else inEl.focus()
    }
  })

  return {
    element: root,
    destroy() {
      stopMatrix()
      activeAbort?.abort()
    },
  }
}
