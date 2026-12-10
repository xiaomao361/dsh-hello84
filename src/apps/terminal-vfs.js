const VFS_STORAGE_KEY = 'terminal.vfs.v1'

function defaultVfsTree() {
  return {
    type: 'dir',
    children: {
      home: {
        type: 'dir',
        children: {
          Desktop: {
            type: 'dir',
            children: {},
          },
          mac: {
            type: 'dir',
            children: {
              'README.txt': {
                type: 'file',
                content: [
                  "Welcome to Hello '84 Shell (v2.0)",
                  '',
                  'Virtual Mounts:',
                  '  /notes/     -> Note Pad pages (read & write)',
                  '  /page/      -> Current webpage (url, title, selection, draft, text, chat)',
                  '  /thoughts/  -> InnerLife pending thoughts',
                  '  /apps/      -> Installed Hello 84 apps',
                  '',
                  'Try:',
                  '  ls /notes && cat /notes/p1.txt',
                  '  cat /page/text | grep -i "ai" | head -n 5',
                  '  echo "Hello 1984" | base64',
                ].join('\n'),
              },
              'todo.txt': {
                type: 'file',
                content: '- Explore /page and /notes\n- Try pipes: cat todo.txt | wc -l\n',
              },
            },
          },
        },
      },
      tmp: {
        type: 'dir',
        children: {},
      },
    },
  }
}

export function normalizePath(inputPath, cwd = '/home/mac', home = '/home/mac') {
  let raw = String(inputPath || '').trim()
  if (!raw || raw === '~') return home
  if (raw.startsWith('~/')) raw = `${home}/${raw.slice(2)}`
  const combined = raw.startsWith('/') ? raw : `${cwd}/${raw}`
  const parts = []
  for (const seg of combined.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return '/' + parts.join('/')
}

export function formatPromptPath(cwd, home = '/home/mac') {
  if (cwd === home) return '~'
  if (cwd.startsWith(home + '/')) return '~' + cwd.slice(home.length)
  return cwd
}

function splitParent(absPath) {
  const clean = absPath.replace(/\/+$/, '') || '/'
  if (clean === '/') return { parent: '/', name: '' }
  const idx = clean.lastIndexOf('/')
  return {
    parent: idx === 0 ? '/' : clean.slice(0, idx),
    name: clean.slice(idx + 1),
  }
}

export function createTerminalVfs({ prefs, win, bridge, noteStore, innerLife, appNames = [], kernelVfs = null }) {
  function loadTree() {
    const saved = prefs.get(VFS_STORAGE_KEY)
    if (saved && saved.type === 'dir' && saved.children) {
      if (saved.children.home?.children && !saved.children.home.children.Desktop) {
        saved.children.home.children.Desktop = { type: 'dir', children: {} }
      }
      if (!saved.children.bin) saved.children.bin = { type: 'dir', children: {} }
      return saved
    }
    const fresh = defaultVfsTree()
    fresh.children.bin = { type: 'dir', children: {} }
    return fresh
  }

  let tree = loadTree()
  let hydrated = false
  let pendingOps = []

  function enqueueKernelOp(fn) {
    if (!kernelVfs) return
    const p = Promise.resolve().then(fn).catch(() => {})
    pendingOps.push(p)
    p.finally(() => {
      pendingOps = pendingOps.filter(x => x !== p)
    })
  }

  async function hydrateSubtree(absDir, targetNode, preserveBuiltIn = false) {
    if (!kernelVfs) return
    let entries = []
    try {
      entries = await kernelVfs.list(absDir)
    } catch {
      return
    }
    const nextChildren = {}
    if (preserveBuiltIn && targetNode?.children) {
      for (const [k, v] of Object.entries(targetNode.children)) {
        if (k === 'mac') nextChildren[k] = v
      }
    }
    for (const entry of entries) {
      const full = absDir === '/' ? `/${entry.name}` : `${absDir}/${entry.name}`
      if (entry.kind === 'directory') {
        const subNode = { type: 'dir', children: {} }
        await hydrateSubtree(full, subNode, false)
        nextChildren[entry.name] = subNode
      } else if (entry.name.endsWith('.wasm')) {
        nextChildren[entry.name] = { type: 'file', content: `[WASM binary: ${entry.size} B]` }
      } else {
        let content = ''
        try {
          content = await kernelVfs.readText(full)
        } catch {}
        nextChildren[entry.name] = { type: 'file', content }
      }
    }
    if (absDir === '/home' && !nextChildren.Desktop) {
      nextChildren.Desktop = { type: 'dir', children: {} }
    }
    targetNode.children = nextChildren
  }

  async function syncFromKernel() {
    if (!kernelVfs) return
    if (!tree.children.home) tree.children.home = { type: 'dir', children: {} }
    if (!tree.children.tmp) tree.children.tmp = { type: 'dir', children: {} }
    if (!tree.children.bin) tree.children.bin = { type: 'dir', children: {} }
    await Promise.all([
      hydrateSubtree('/home', tree.children.home, true),
      hydrateSubtree('/tmp', tree.children.tmp, false),
      hydrateSubtree('/bin', tree.children.bin, false),
    ])
    hydrated = true
  }

  async function flushPendingWrites() {
    if (!pendingOps.length) return
    await Promise.all([...pendingOps])
  }

  if (kernelVfs?.subscribe) {
    kernelVfs.subscribe(() => {
      syncFromKernel().catch(() => {})
    })
  }

  function saveTree() {
    prefs.set(VFS_STORAGE_KEY, tree)
  }

  function getPageText() {
    try {
      const body = win?.document?.body
      if (!body) return ''
      return String(body.innerText || body.textContent || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 12000)
    } catch {
      return ''
    }
  }

  function getSelectionText() {
    try {
      return String(win?.getSelection?.()?.toString?.() || '').trim()
    } catch {
      return ''
    }
  }

  function getMountedNode(absPath) {
    if (absPath === '/notes') {
      const pages = noteStore?.getSnapshot?.().pages || []
      const children = {}
      pages.forEach((content, i) => {
        children[`p${i + 1}.txt`] = { type: 'file', content: String(content || ''), mount: 'notes', pageIndex: i }
      })
      return { type: 'dir', children, mount: 'notes' }
    }
    const noteMatch = absPath.match(/^\/notes\/p(\d+)\.txt$/i)
    if (noteMatch) {
      const idx = Number(noteMatch[1]) - 1
      const pages = noteStore?.getSnapshot?.().pages || []
      if (idx >= 0 && idx < pages.length) {
        return { type: 'file', content: String(pages[idx] || ''), mount: 'notes', pageIndex: idx }
      }
      return null
    }

    if (absPath === '/page') {
      return {
        type: 'dir',
        mount: 'page',
        children: {
          url: { type: 'file', content: String(win?.location?.href || '') },
          title: { type: 'file', content: String(win?.document?.title || bridge?.getSnapshot?.().sessionTitle || '') },
          selection: { type: 'file', content: getSelectionText() },
          draft: { type: 'file', content: String(bridge?.getHostDraft?.() || '') },
          text: { type: 'file', content: getPageText() },
          chat: {
            type: 'file',
            content: (bridge?.getConversationMessages?.() || [])
              .map(m => `[${m.role}] ${m.text}`)
              .join('\n\n'),
          },
        },
      }
    }
    if (absPath.startsWith('/page/')) {
      const name = absPath.slice('/page/'.length)
      const dir = getMountedNode('/page')
      return dir.children[name] || null
    }

    if (absPath === '/thoughts') {
      const list = innerLife?.getSnapshot?.().pending || []
      const children = {}
      list.forEach((item, i) => {
        children[`${i + 1}.txt`] = {
          type: 'file',
          content: `[${item.generationSource || 'local'} · ${item.source}]\n${item.text}`,
        }
      })
      return { type: 'dir', children, mount: 'thoughts' }
    }
    const thMatch = absPath.match(/^\/thoughts\/(\d+)\.txt$/)
    if (thMatch) {
      const list = innerLife?.getSnapshot?.().pending || []
      const item = list[Number(thMatch[1]) - 1]
      if (!item) return null
      return {
        type: 'file',
        content: `[${item.generationSource || 'local'} · ${item.source}]\n${item.text}`,
      }
    }

    if (absPath === '/apps') {
      const children = {}
      for (const name of appNames) {
        children[name] = { type: 'file', content: `Hello '84 App: ${name}\nRun: open ${name}` }
      }
      return { type: 'dir', children, mount: 'apps' }
    }
    if (absPath.startsWith('/apps/')) {
      const name = absPath.slice('/apps/'.length)
      if (appNames.includes(name)) {
        return { type: 'file', content: `Hello '84 App: ${name}\nRun: open ${name}` }
      }
      return null
    }

    return undefined
  }

  function getStaticNode(absPath) {
    if (absPath === '/') return tree
    const segs = absPath.split('/').filter(Boolean)
    let cur = tree
    for (const seg of segs) {
      if (!cur || cur.type !== 'dir' || !cur.children[seg]) return null
      cur = cur.children[seg]
    }
    return cur
  }

  function stat(absPath) {
    if (absPath === '/') {
      const children = {
        ...tree.children,
        notes: { type: 'dir', mount: 'notes' },
        page: { type: 'dir', mount: 'page' },
        thoughts: { type: 'dir', mount: 'thoughts' },
        apps: { type: 'dir', mount: 'apps' },
      }
      return { type: 'dir', children }
    }
    const mounted = getMountedNode(absPath)
    if (mounted !== undefined) return mounted
    return getStaticNode(absPath)
  }

  function listDir(absPath) {
    const node = stat(absPath)
    if (!node) return { error: `No such file or directory: ${absPath}` }
    if (node.type !== 'dir') return { error: `Not a directory: ${absPath}` }
    const entries = Object.entries(node.children || {}).map(([name, child]) => ({
      name,
      type: child.type,
      size: child.type === 'file' ? String(child.content || '').length : Object.keys(child.children || {}).length,
      mount: child.mount || '',
    }))
    entries.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    return { entries }
  }

  function readFile(absPath) {
    const node = stat(absPath)
    if (!node) return { error: `No such file: ${absPath}` }
    if (node.type !== 'file') return { error: `Is a directory: ${absPath}` }
    return { content: String(node.content || '') }
  }

  function writeFile(absPath, content, { append = false } = {}) {
    const noteMatch = absPath.match(/^\/notes\/p(\d+)\.txt$/i)
    if (noteMatch) {
      if (!noteStore) return { error: 'Note Pad store unavailable' }
      const idx = Number(noteMatch[1]) - 1
      const snap = noteStore.getSnapshot()
      if (idx < 0) return { error: `Invalid note page: ${absPath}` }
      while (noteStore.getSnapshot().pages.length <= idx) {
        noteStore.addPage()
      }
      noteStore.goTo(idx)
      const prev = noteStore.getSnapshot().pages[idx] || ''
      const next = append ? (prev ? `${prev.replace(/\n$/, '')}\n${content}` : content) : content
      noteStore.setPageText(next)
      return { ok: true, path: absPath }
    }

    if (absPath.startsWith('/page') || absPath.startsWith('/thoughts') || absPath.startsWith('/apps')) {
      return { error: `Read-only virtual mount: ${absPath}` }
    }

    const { parent, name } = splitParent(absPath)
    if (!name) return { error: `Invalid file path: ${absPath}` }
    const parentNode = getStaticNode(parent)
    if (!parentNode || parentNode.type !== 'dir') {
      return { error: `Parent directory does not exist: ${parent}` }
    }
    const existing = parentNode.children[name]
    if (existing && existing.type === 'dir') {
      return { error: `Is a directory: ${absPath}` }
    }
    const nextContent = append && existing
      ? `${existing.content}${existing.content && !existing.content.endsWith('\n') ? '\n' : ''}${content}`
      : String(content)
    parentNode.children[name] = { type: 'file', content: nextContent }
    saveTree()
    if (absPath.startsWith('/home/') || absPath.startsWith('/tmp/')) {
      enqueueKernelOp(() => kernelVfs.writeText(absPath, nextContent))
    }
    return { ok: true, path: absPath }
  }

  function mkdir(absPath, { recursive = false } = {}) {
    if (absPath === '/' || absPath.startsWith('/notes') || absPath.startsWith('/page') || absPath.startsWith('/thoughts') || absPath.startsWith('/apps')) {
      return { error: `Cannot create directory here: ${absPath}` }
    }
    const segs = absPath.split('/').filter(Boolean)
    let cur = tree
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i]
      const isLast = i === segs.length - 1
      if (!cur.children[seg]) {
        if (!isLast && !recursive) {
          return { error: `No such parent directory: /${segs.slice(0, i + 1).join('/')}` }
        }
        cur.children[seg] = { type: 'dir', children: {} }
      } else if (cur.children[seg].type !== 'dir') {
        return { error: `File exists: /${segs.slice(0, i + 1).join('/')}` }
      } else if (isLast && !recursive) {
        return { error: `Directory already exists: ${absPath}` }
      }
      cur = cur.children[seg]
    }
    saveTree()
    if (absPath.startsWith('/home/') || absPath.startsWith('/tmp/')) {
      enqueueKernelOp(() => kernelVfs.ensureDir(absPath))
    }
    return { ok: true }
  }

  function remove(absPath, { recursive = false } = {}) {
    if (absPath === '/' || absPath === '/home' || absPath === '/home/mac' || absPath.startsWith('/notes') || absPath.startsWith('/page') || absPath.startsWith('/thoughts') || absPath.startsWith('/apps')) {
      return { error: `Permission denied or protected path: ${absPath}` }
    }
    const { parent, name } = splitParent(absPath)
    const parentNode = getStaticNode(parent)
    if (!parentNode || parentNode.type !== 'dir' || !parentNode.children[name]) {
      return { error: `No such file or directory: ${absPath}` }
    }
    const target = parentNode.children[name]
    if (target.type === 'dir' && Object.keys(target.children || {}).length > 0 && !recursive) {
      return { error: `Directory not empty (use rm -r): ${absPath}` }
    }
    delete parentNode.children[name]
    saveTree()
    if (absPath.startsWith('/home/') || absPath.startsWith('/tmp/')) {
      enqueueKernelOp(() => kernelVfs.remove(absPath, { recursive: true }))
    }
    return { ok: true }
  }

  function copyOrMove(srcAbs, dstAbs, move = false) {
    const srcNode = stat(srcAbs)
    if (!srcNode) return { error: `No such file or directory: ${srcAbs}` }
    if (srcNode.type !== 'file') return { error: `Only file ${move ? 'mv' : 'cp'} is supported for now: ${srcAbs}` }
    let finalDst = dstAbs
    const dstNode = stat(dstAbs)
    if (dstNode && dstNode.type === 'dir') {
      const { name } = splitParent(srcAbs)
      finalDst = normalizePath(`${dstAbs}/${name}`)
    }
    const wr = writeFile(finalDst, srcNode.content, { append: false })
    if (wr.error) return wr
    if (move) {
      const rm = remove(srcAbs, { recursive: false })
      if (rm.error) return rm
    }
    return { ok: true, path: finalDst }
  }

  return {
    stat,
    listDir,
    readFile,
    writeFile,
    mkdir,
    remove,
    copy: (src, dst) => copyOrMove(src, dst, false),
    move: (src, dst) => copyOrMove(src, dst, true),
    syncFromKernel,
    flushPendingWrites,
    isHydrated: () => hydrated,
  }
}

// Tokenize a shell command line into chains (;, &&) -> pipelines (|) -> command + args + redirections
export function tokenizeShell(rawLine, env = {}) {
  const tokens = []
  let cur = ''
  let quote = null
  let hasToken = false

  function pushWord() {
    if (hasToken || cur.length) {
      tokens.push({ type: 'word', value: cur })
      cur = ''
      hasToken = false
    }
  }

  const s = String(rawLine || '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quote === "'") {
      if (ch === "'") quote = null
      else cur += ch
      continue
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null
      } else if (ch === '\\' && i + 1 < s.length) {
        cur += s[++i]
      } else if (ch === '$') {
        const m = s.slice(i + 1).match(/^([A-Za-z_][A-Za-z0-9_]*|\{[A-Za-z_][A-Za-z0-9_]*\})/)
        if (m) {
          const key = m[1].replace(/^\{|\}$/g, '')
          cur += env[key] ?? ''
          i += m[1].length
        } else {
          cur += '$'
        }
      } else {
        cur += ch
      }
      continue
    }

    if (ch === '\\' && i + 1 < s.length) {
      hasToken = true
      cur += s[++i]
      continue
    }
    if (ch === "'" || ch === '"') {
      hasToken = true
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      pushWord()
      continue
    }
    if (ch === '$' && i + 1 < s.length) {
      const m = s.slice(i + 1).match(/^([A-Za-z_][A-Za-z0-9_]*|\{[A-Za-z_][A-Za-z0-9_]*\})/)
      if (m) {
        hasToken = true
        const key = m[1].replace(/^\{|\}$/g, '')
        cur += env[key] ?? ''
        i += m[1].length
        continue
      }
    }
    if (ch === '|' || ch === ';' || ch === '>') {
      pushWord()
      if (ch === '>' && s[i + 1] === '>') {
        tokens.push({ type: 'op', value: '>>' })
        i++
      } else {
        tokens.push({ type: 'op', value: ch })
      }
      continue
    }
    if (ch === '&' && s[i + 1] === '&') {
      pushWord()
      tokens.push({ type: 'op', value: '&&' })
      i++
      continue
    }
    hasToken = true
    cur += ch
  }
  pushWord()
  return tokens
}

export function parseShellLine(rawLine, env = {}) {
  const tokens = tokenizeShell(rawLine, env)
  const chains = [] // [{ op: null | ';' | '&&', pipeline: [{ argv, redirect }] }]
  let curPipeline = []
  let curArgv = []
  let curRedirect = null
  let nextChainOp = null

  function flushCmd() {
    if (curArgv.length) {
      curPipeline.push({ argv: curArgv, redirect: curRedirect })
      curArgv = []
      curRedirect = null
    }
  }

  function flushPipeline() {
    flushCmd()
    if (curPipeline.length) {
      chains.push({ op: nextChainOp, pipeline: curPipeline })
      curPipeline = []
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    if (tok.type === 'op') {
      if (tok.value === '|') {
        flushCmd()
      } else if (tok.value === ';' || tok.value === '&&') {
        flushPipeline()
        nextChainOp = tok.value
      } else if (tok.value === '>' || tok.value === '>>') {
        const target = tokens[i + 1]
        if (!target || target.type !== 'word') {
          return { error: `Syntax error: missing redirect target after ${tok.value}` }
        }
        curRedirect = { mode: tok.value === '>>' ? 'append' : 'overwrite', target: target.value }
        i++
      }
    } else {
      curArgv.push(tok.value)
    }
  }
  flushPipeline()
  return { chains }
}

// Safe recursive-descent math evaluator (zero eval/Function)
export function evalMathExpr(input) {
  const src = String(input || '').trim()
  if (!src) throw new Error('Empty expression')
  let pos = 0

  function skipWs() {
    while (pos < src.length && /\s/.test(src[pos])) pos++
  }

  function parseExpr() {
    let val = parseTerm()
    while (true) {
      skipWs()
      if (src[pos] === '+') { pos++; val += parseTerm() }
      else if (src[pos] === '-') { pos++; val -= parseTerm() }
      else break
    }
    return val
  }

  function parseTerm() {
    let val = parsePower()
    while (true) {
      skipWs()
      if (src[pos] === '*') { pos++; val *= parsePower() }
      else if (src[pos] === '/') {
        pos++
        const rhs = parsePower()
        if (rhs === 0) throw new Error('Division by zero')
        val /= rhs
      } else if (src[pos] === '%') {
        pos++
        val %= parsePower()
      } else break
    }
    return val
  }

  function parsePower() {
    let base = parseUnary()
    skipWs()
    if (src[pos] === '^' || (src[pos] === '*' && src[pos + 1] === '*')) {
      pos += src[pos] === '^' ? 1 : 2
      base = Math.pow(base, parsePower())
    }
    return base
  }

  function parseUnary() {
    skipWs()
    if (src[pos] === '-') { pos++; return -parseUnary() }
    if (src[pos] === '+') { pos++; return parseUnary() }
    return parsePrimary()
  }

  function parsePrimary() {
    skipWs()
    if (src[pos] === '(') {
      pos++
      const val = parseExpr()
      skipWs()
      if (src[pos] !== ')') throw new Error('Unclosed parenthesis')
      pos++
      return val
    }
    const rest = src.slice(pos)
    const hex = rest.match(/^0x[0-9a-fA-F]+/)
    if (hex) { pos += hex[0].length; return parseInt(hex[0], 16) }
    const bin = rest.match(/^0b[01]+/)
    if (bin) { pos += bin[0].length; return parseInt(bin[0].slice(2), 2) }
    const num = rest.match(/^\d+(?:\.\d+)?/)
    if (num) { pos += num[0].length; return Number(num[0]) }
    const fn = rest.match(/^(sqrt|abs|round|floor|ceil|sin|cos|tan|log|pi|e)\b/i)
    if (fn) {
      const name = fn[1].toLowerCase()
      pos += fn[0].length
      if (name === 'pi') return Math.PI
      if (name === 'e') return Math.E
      skipWs()
      if (src[pos] !== '(') throw new Error(`Expected '(' after ${name}`)
      pos++
      const arg = parseExpr()
      skipWs()
      if (src[pos] !== ')') throw new Error(`Unclosed '(' for ${name}`)
      pos++
      return Math[name](arg)
    }
    throw new Error(`Unexpected token near "${rest.slice(0, 12)}"`)
  }

  const result = parseExpr()
  skipWs()
  if (pos < src.length) throw new Error(`Unexpected trailing "${src.slice(pos)}"`)
  if (!Number.isFinite(result)) throw new Error('Result is not finite')
  return result
}
