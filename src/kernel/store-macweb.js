// Hello '84 OS — Official MacWeb '84 (.h84) 1-bit Retro Browser App

export const MACWEB_HTML = `<!doctype html>
<html>
<head>
<style>
  html, body { height: 100%; overflow: hidden; }
  body { display: flex; flex-direction: column; gap: 5px; padding: 6px; }
  .mw-bar { display: flex; gap: 3px; align-items: center; }
  .mw-bar button { padding: 2px 6px; min-width: 24px; }
  .mw-url { flex: 1; min-width: 80px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; -webkit-font-smoothing: antialiased; }
  .mw-view {
    flex: 1;
    min-height: 0;
    border: 1px solid var(--border);
    background: var(--bg);
    padding: 8px 10px;
    overflow: auto;
    line-height: 1.5;
  }
  .mw-view h1 { font-size: 15px; margin: 0 0 6px; border-bottom: 2px solid var(--border); padding-bottom: 3px; }
  .mw-view h2 { font-size: 13px; margin: 10px 0 4px; border-bottom: 1px dotted var(--border); padding-bottom: 2px; }
  .mw-view h3 { font-size: 12px; margin: 8px 0 3px; }
  .mw-view p { margin: 5px 0; }
  .mw-view ul { margin: 5px 0; padding-left: 18px; }
  .mw-view li { margin: 3px 0; }
  .mw-view blockquote { margin: 6px 0; padding: 4px 8px; border-left: 3px solid var(--border); background: var(--surface); }
  .mw-view pre { margin: 6px 0; padding: 6px; font-size: 11px; border: 1px solid var(--border); background: var(--surface); overflow-x: auto; white-space: pre-wrap; word-break: break-word; }
  .mw-link { color: inherit; text-decoration: underline; cursor: pointer; background: none; border: 0; padding: 0; font: inherit; text-align: left; }
  .mw-link:hover { background: var(--fg); color: var(--bg); }
  .mw-meta { font-size: 10px; opacity: 0.78; margin-bottom: 6px; word-break: break-all; }
  .mw-digest { border: 1px dashed var(--border); background: var(--surface); padding: 6px 8px; margin-bottom: 8px; font-size: 11px; }
  .mw-digest-hd { display: flex; justify-content: space-between; align-items: center; font-weight: bold; margin-bottom: 4px; }
  .mw-bm-grid { display: grid; grid-template-columns: 1fr; gap: 4px; margin-top: 6px; }
  .mw-bm-item { display: flex; justify-content: space-between; align-items: center; gap: 6px; border: 1px solid var(--border); padding: 4px 6px; background: var(--surface); }
  .mw-links-box { margin-top: 10px; padding-top: 6px; border-top: 1px dashed var(--border); }
  .mw-form { display: flex; gap: 4px; align-items: center; margin: 8px 0; padding: 6px; border: 1px solid var(--border); background: var(--surface); }
  .mw-form input { flex: 1; min-width: 80px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; -webkit-font-smoothing: antialiased; }
  .mw-foot { display: flex; justify-content: space-between; align-items: center; gap: 4px; flex-wrap: wrap; }
  .mw-actions { display: flex; gap: 3px; align-items: center; }
  .mw-status { font-size: 10px; opacity: 0.8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 80px; }
</style>
</head>
<body>
  <div class="mw-bar">
    <button id="back-btn" title="Back" disabled>&#9664;</button>
    <button id="fwd-btn" title="Forward" disabled>&#9654;</button>
    <button id="reload-btn" title="Reload">&#8635;</button>
    <button id="home-btn" title="Home">&#8962;</button>
    <input id="url-input" class="mw-url" type="text" placeholder="https://... or search or /home/file.html" />
    <button id="go-btn" class="primary">Go</button>
    <button id="star-btn" title="Bookmark">&#9734;</button>
  </div>

  <main id="view" class="mw-view"></main>

  <div class="mw-foot">
    <span id="status" class="mw-status">MacWeb '84 ready</span>
    <div class="mw-actions">
      <button id="save-md-btn" title="Save page as Markdown to /home/Desktop">Save .md</button>
      <button id="ai-btn" class="primary" title="Summarize page with Control Panel AI">AI Digest</button>
      <button id="dsh-btn" title="Send page summary to DSH chat draft">&#8594; DSH</button>
    </div>
  </div>

  <script>
    const BOOKMARKS_FILE = '/home/data/macweb-84/bookmarks.json'
    const DEFAULT_BOOKMARKS = [
      { title: 'Hacker News', url: 'https://news.ycombinator.com/' },
      { title: 'Wikipedia: Macintosh 128K', url: 'https://en.wikipedia.org/wiki/Macintosh_128K' },
      { title: 'Example Domain', url: 'https://example.com/' },
      { title: 'SoftDisk Official Registry (JSON)', url: 'https://h84.zhou-wei.com/registry.json' },
      { title: 'Local: H84 Dev Guide', url: '/home/Desktop/H84-DEV-GUIDE.md' },
    ]

    const backBtn = document.getElementById('back-btn')
    const fwdBtn = document.getElementById('fwd-btn')
    const reloadBtn = document.getElementById('reload-btn')
    const homeBtn = document.getElementById('home-btn')
    const urlInput = document.getElementById('url-input')
    const goBtn = document.getElementById('go-btn')
    const starBtn = document.getElementById('star-btn')
    const viewEl = document.getElementById('view')
    const statusEl = document.getElementById('status')
    const saveMdBtn = document.getElementById('save-md-btn')
    const aiBtn = document.getElementById('ai-btn')
    const dshBtn = document.getElementById('dsh-btn')

    let bookmarks = [...DEFAULT_BOOKMARKS]
    const historyStack = []
    let historyIdx = -1
    let currentPage = { title: "MacWeb '84 Home", url: 'mac://home', plainText: '', markdown: '', digest: '' }

    function esc(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    }

    function normalizeUrl(raw) {
      const s = String(raw || '').trim()
      if (!s) return 'mac://home'
      if (/^mac:\\/\\//i.test(s)) return s.toLowerCase()
      if (/^file:\\/\\/\\/home\\//i.test(s)) return s.replace(/^file:\\/\\//i, '')
      if (s.startsWith('/home/')) return s
      if (/^https?:\\/\\//i.test(s)) return s
      if (/^[a-z0-9-]+(\\.[a-z0-9-]+)+([/?#].*)?$/i.test(s) && !/\\s/.test(s)) return 'https://' + s
      return 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(s)
    }

    function resolveHref(href, baseUrl) {
      const raw = String(href || '').trim()
      if (!raw || raw.startsWith('#') || /^(javascript|data|mailto):/i.test(raw)) return ''
      try {
        const resolved = new URL(raw, baseUrl || 'https://example.com/').href
        return /^https?:\\/\\//i.test(resolved) ? resolved : ''
      } catch {
        return ''
      }
    }

    async function loadBookmarks() {
      try {
        const raw = await H84.fs.read(BOOKMARKS_FILE)
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed) && parsed.length) bookmarks = parsed
      } catch {}
    }

    async function saveBookmarks() {
      try {
        await H84.fs.write(BOOKMARKS_FILE, JSON.stringify(bookmarks, null, 2))
      } catch {}
    }

    function updateNavButtons() {
      backBtn.disabled = historyIdx <= 0
      fwdBtn.disabled = historyIdx >= historyStack.length - 1
      const isStarred = bookmarks.some(b => b.url === currentPage.url)
      starBtn.innerHTML = isStarred ? '&#9733;' : '&#9734;'
    }

    function extractRssFeed(xmlText, baseUrl) {
      const doc = new DOMParser().parseFromString(xmlText, 'application/xml')
      if (doc.querySelector('parsererror')) return null
      const items = [...doc.querySelectorAll('item, entry')]
      if (!items.length) return null
      const feedTitle = (doc.querySelector('channel > title, feed > title')?.textContent || baseUrl).trim()
      const blocks = []
      const links = []
      for (const item of items.slice(0, 40)) {
        const title = (item.querySelector('title')?.textContent || 'Untitled').trim()
        const linkEl = item.querySelector('link')
        const rawHref = (linkEl?.getAttribute('href') || linkEl?.textContent || '').trim()
        const href = resolveHref(rawHref, baseUrl)
        const descRaw = item.querySelector('description, summary')?.textContent || ''
        const desc = descRaw.replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 260)
        blocks.push({ type: 'li', text: desc ? (title + ' — ' + desc) : title, href })
        if (href) links.push({ text: title.slice(0, 80), href })
      }
      const plainText = [feedTitle, ...blocks.map(b => '- ' + b.text)].join('\\n').slice(0, 8000)
      const markdown = ['# ' + feedTitle, '', '> Source: ' + baseUrl, '', ...blocks.map(b => b.href ? ('- [' + b.text + '](' + b.href + ')') : ('- ' + b.text))].join('\\n')
      return { title: feedTitle, url: baseUrl, blocks, topLinks: links.slice(0, 20), plainText, markdown }
    }

    function looksLikeRawCodeDump(text) {
      const s = String(text || '').trim()
      if (!s) return true
      if (/^<(?:style|script|link|meta|div|span|!doctype)\b/i.test(s)) return true
      const braces = (s.match(/[{}]/g) || []).length
      if (braces >= 8 && /(?:font-size|background|display|position|margin|padding)\\s*:/i.test(s)) return true
      return false
    }

    function extractReadableHtml(html, baseUrl) {
      const doc = new DOMParser().parseFromString(String(html || ''), 'text/html')
      const title = (doc.querySelector('title')?.textContent || '').trim() || baseUrl
      const metaRefresh = doc.querySelector('meta[http-equiv="refresh" i]')?.getAttribute('content') || ''
      const refreshMatch = metaRefresh.match(/url\\s*=\\s*['"]?([^'";\\s]+)/i)
      const refreshUrl = refreshMatch ? resolveHref(refreshMatch[1], baseUrl) : ''

      // Extract primary GET search form (e.g. Baidu / DuckDuckGo / Wikipedia) before stripping controls
      let searchForm = null
      for (const form of doc.querySelectorAll('form')) {
        const method = String(form.getAttribute('method') || 'get').toLowerCase()
        if (method !== 'get') continue
        const input = form.querySelector('input[type="search"], input[type="text"], input:not([type]), input[name="wd"], input[name="q"], input[name="s"]')
        const name = input?.getAttribute('name')
        if (!name) continue
        const action = resolveHref(form.getAttribute('action') || baseUrl, baseUrl) || baseUrl
        const placeholder = input.getAttribute('placeholder') || input.getAttribute('aria-label') || 'Search...'
        const submitLabel = (form.querySelector('input[type="submit"]')?.getAttribute('value')
          || form.querySelector('button[type="submit"], button')?.textContent
          || 'Search').trim().slice(0, 16)
        searchForm = { action, name, placeholder: placeholder.slice(0, 48), submitLabel: submitLabel || 'Search' }
        break
      }

      for (const sel of [
        'script', 'style', 'noscript', 'svg', 'iframe', 'template',
        'textarea', 'select', 'option', 'canvas', 'video', 'audio', 'object', 'embed',
        '[hidden]', '[aria-hidden="true"]', '[style*="display:none" i]', '[style*="display: none" i]',
      ]) {
        for (const el of doc.querySelectorAll(sel)) el.remove()
      }
      const articleRoot = doc.querySelector('article, main, [role="main"]')
      if (articleRoot) {
        for (const sel of ['nav', 'footer', 'aside']) {
          for (const el of articleRoot.querySelectorAll(sel)) el.remove()
        }
      }
      const root = articleRoot || doc.body || doc.documentElement
      const blocks = []
      const seenText = new Set()
      const topLinks = []
      const seenHref = new Set()

      if (root) {
        const nodes = root.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, pre, dt, dd')
        for (const node of nodes) {
          const tag = node.tagName.toLowerCase()
          const text = String(node.textContent || '').replace(/\\s+/g, ' ').trim()
          if (!text || text.length < 2) continue
          if (tag !== 'pre' && looksLikeRawCodeDump(text)) continue
          if (tag === 'li' && text.length < 4) continue
          const key = text.slice(0, 120)
          if (seenText.has(key)) continue
          seenText.add(key)

          const links = []
          for (const a of node.querySelectorAll('a[href]')) {
            const href = resolveHref(a.getAttribute('href'), baseUrl)
            const label = String(a.textContent || '').replace(/\\s+/g, ' ').trim()
            if (href && label && label.length >= 2 && !looksLikeRawCodeDump(label)) {
              links.push({ text: label.slice(0, 80), href })
              if (!seenHref.has(href) && topLinks.length < 36) {
                seenHref.add(href)
                topLinks.push({ text: label.slice(0, 76), href })
              }
            }
          }

          const type = tag === 'h1' ? 'h1'
            : tag === 'h2' ? 'h2'
            : (tag === 'h3' || tag === 'h4' || tag === 'dt') ? 'h3'
            : tag === 'blockquote' ? 'quote'
            : tag === 'pre' ? 'pre'
            : tag === 'li' ? 'li' : 'p'

          blocks.push({ type, text: text.slice(0, 1600), links: links.slice(0, 4) })
          if (blocks.length >= 100) break
        }

        if (topLinks.length < 16) {
          for (const a of root.querySelectorAll('a[href]')) {
            const href = resolveHref(a.getAttribute('href'), baseUrl)
            const label = String(a.textContent || '').replace(/\\s+/g, ' ').trim()
            if (href && label && label.length >= 2 && !looksLikeRawCodeDump(label) && !seenHref.has(href)) {
              seenHref.add(href)
              topLinks.push({ text: label.slice(0, 76), href })
              if (topLinks.length >= 36) break
            }
          }
        }

        if (!blocks.length && !topLinks.length) {
          const fallback = String(root.textContent || '').replace(/\\s+/g, ' ').trim()
          if (fallback && !looksLikeRawCodeDump(fallback)) {
            blocks.push({ type: 'p', text: fallback.slice(0, 5000), links: [] })
          }
        }
      }

      if (!blocks.length && refreshUrl) {
        blocks.push({ type: 'p', text: 'This page requests a redirect:', links: [{ text: refreshUrl, href: refreshUrl }] })
      } else if (!blocks.length && !topLinks.length && !searchForm) {
        blocks.push({ type: 'p', text: '(No readable text extracted — this page may require client-side JavaScript or returned an empty shell.)', links: [] })
      }

      const mdLines = ['# ' + title, '', '> Source: ' + baseUrl, '']
      for (const b of blocks) {
        if (b.type === 'h1') mdLines.push('# ' + b.text, '')
        else if (b.type === 'h2') mdLines.push('## ' + b.text, '')
        else if (b.type === 'h3') mdLines.push('### ' + b.text, '')
        else if (b.type === 'quote') mdLines.push('> ' + b.text, '')
        else if (b.type === 'pre') mdLines.push('\`\`\`\\n' + b.text + '\\n\`\`\`', '')
        else if (b.type === 'li') mdLines.push('- ' + b.text)
        else mdLines.push(b.text, '')
      }
      const plainText = [title, ...blocks.map(b => b.text)].join('\\n\\n').slice(0, 8000)
      return { title, url: baseUrl, blocks, topLinks, searchForm, plainText, markdown: mdLines.join('\\n') }
    }

    function renderHome() {
      currentPage = {
        title: "MacWeb '84",
        url: 'mac://home',
        plainText: "MacWeb '84 — 1-bit retro browser for Hello '84 OS.",
        markdown: "# MacWeb '84\\n\\n1-bit retro browser powered by H84.net.fetch.",
        digest: '',
      }
      urlInput.value = 'mac://home'
      H84.ui.setTitle("MacWeb '84")
      let html = '<h1>MacWeb \\'84</h1>'
      html += '<p class="mw-meta">1-bit Stateless Reader (v1) · Public Web, RSS/Atom, JSON &amp; Local OPFS (no cookies / login sessions)</p>'
      html += '<p>Enter any public URL, search keywords, RSS/Atom feed, JSON endpoint, or local <code>/home/...</code> path above.</p>'
      html += '<h2>Bookmarks</h2><div class="mw-bm-grid">'
      for (let i = 0; i < bookmarks.length; i++) {
        const b = bookmarks[i]
        html += '<div class="mw-bm-item">'
          + '<button class="mw-link" data-nav="' + esc(b.url) + '">' + esc(b.title) + '</button>'
          + '<button data-del-bm="' + i + '" title="Remove">&#215;</button>'
          + '</div>'
      }
      html += '</div>'
      html += '<p class="mw-meta" style="margin-top:10px;">Tip: Click <strong>Save .md</strong> to clip any webpage onto your Desktop for 1-bit Reader, or <strong>AI Digest</strong> to summarize it.</p>'
      viewEl.innerHTML = html
      statusEl.textContent = 'Ready · ' + bookmarks.length + ' bookmarks'
      updateNavButtons()
    }

    function renderAbout() {
      currentPage = {
        title: "About MacWeb '84",
        url: 'mac://about',
        plainText: "MacWeb '84 v1.0.0 — Official .h84 app for Hello '84 OS.",
        markdown: "# About MacWeb '84\\n\\nOfficial .h84 app running in sandboxed iframe via H84.net.fetch.",
        digest: '',
      }
      urlInput.value = 'mac://about'
      viewEl.innerHTML = '<h1>About MacWeb \\'84</h1>'
        + '<p>Official <code>.h84</code> stateless 1-bit browser (v1) for Hello \\'84 OS.</p>'
        + '<ul>'
        + '<li><strong>Scope</strong>: Stateless read-only GET browser — no cookies, login sessions, or site JS execution</li>'
        + '<li><strong>Network</strong>: <code>H84.net.fetch()</code> via SSRF-guarded <code>/hello84/web-proxy</code></li>'
        + '<li><strong>Formats</strong>: HTML Reader, 1-bit Search Forms, RSS/Atom Feeds, JSON, Plaintext, Local OPFS</li>'
        + '<li><strong>OS Actions</strong>: Save .md to <code>/home/Desktop</code>, AI Digest, Send to DSH</li>'
        + '</ul>'
      statusEl.textContent = 'mac://about'
      updateNavButtons()
    }

    function renderArticle(page, viaLabel) {
      currentPage = { ...page, digest: '' }
      urlInput.value = page.url
      H84.ui.setTitle((page.title || "MacWeb '84").slice(0, 32))

      let html = '<div id="digest-slot"></div>'
      html += '<h1>' + esc(page.title) + '</h1>'
      html += '<div class="mw-meta">' + esc(page.url) + (viaLabel ? ' · ' + esc(viaLabel) : '') + '</div>'
      if (page.httpStatus === 401 || page.httpStatus === 403) {
        html += '<div class="mw-digest"><strong>Auth Required (HTTP ' + page.httpStatus + ')</strong><br>MacWeb \\'84 v1 is a stateless read-only browser (no cookies or login sessions).</div>'
      }

      if (page.searchForm) {
        html += '<form class="mw-form" data-search-action="' + esc(page.searchForm.action) + '" data-search-name="' + esc(page.searchForm.name) + '">'
          + '<input type="text" placeholder="' + esc(page.searchForm.placeholder) + '" />'
          + '<button type="submit" class="primary">' + esc(page.searchForm.submitLabel) + '</button>'
          + '</form>'
      }

      let inList = false
      for (const b of page.blocks || []) {
        if (b.type === 'li') {
          if (!inList) { html += '<ul>'; inList = true }
          if (b.href) {
            html += '<li><button class="mw-link" data-nav="' + esc(b.href) + '">' + esc(b.text) + '</button></li>'
          } else {
            html += '<li>' + esc(b.text)
            if (b.links && b.links.length) {
              html += ' ' + b.links.map(l => '[<button class="mw-link" data-nav="' + esc(l.href) + '">' + esc(l.text) + '</button>]').join(' ')
            }
            html += '</li>'
          }
          continue
        }
        if (inList) { html += '</ul>'; inList = false }
        if (b.type === 'h1') html += '<h1>' + esc(b.text) + '</h1>'
        else if (b.type === 'h2') html += '<h2>' + esc(b.text) + '</h2>'
        else if (b.type === 'h3') html += '<h3>' + esc(b.text) + '</h3>'
        else if (b.type === 'quote') html += '<blockquote>' + esc(b.text) + '</blockquote>'
        else if (b.type === 'pre') html += '<pre>' + esc(b.text) + '</pre>'
        else {
          html += '<p>' + esc(b.text)
          if (b.links && b.links.length) {
            html += ' ' + b.links.map(l => '[<button class="mw-link" data-nav="' + esc(l.href) + '">' + esc(l.text) + '</button>]').join(' ')
          }
          html += '</p>'
        }
      }
      if (inList) html += '</ul>'

      if (page.topLinks && page.topLinks.length) {
        html += '<div class="mw-links-box"><h3>Links (' + page.topLinks.length + ')</h3><ul>'
        for (const l of page.topLinks) {
          html += '<li><button class="mw-link" data-nav="' + esc(l.href) + '">' + esc(l.text) + '</button></li>'
        }
        html += '</ul></div>'
      }

      viewEl.innerHTML = html
      viewEl.scrollTop = 0
      updateNavButtons()
    }

    async function navigate(rawTarget, pushHistory = true) {
      const target = normalizeUrl(rawTarget)
      if (pushHistory) {
        historyStack.splice(historyIdx + 1)
        historyStack.push(target)
        historyIdx = historyStack.length - 1
      }
      urlInput.value = target
      updateNavButtons()

      if (target === 'mac://home') { renderHome(); return }
      if (target === 'mac://about') { renderAbout(); return }

      if (target.startsWith('/home/')) {
        statusEl.textContent = 'Reading OPFS ' + target + '...'
        try {
          const text = await H84.fs.read(target)
          const isHtml = /\\.html?$/i.test(target)
          const page = isHtml
            ? extractReadableHtml(text, target)
            : {
                title: target.split('/').pop() || target,
                url: target,
                blocks: [{ type: 'pre', text: text.slice(0, 12000), links: [] }],
                topLinks: [],
                plainText: text.slice(0, 8000),
                markdown: text,
              }
          renderArticle(page, 'OPFS')
          statusEl.textContent = 'Loaded local ' + target
        } catch (err) {
          viewEl.innerHTML = '<h1>OPFS Read Error</h1><pre>' + esc(err.message) + '</pre>'
          statusEl.textContent = 'ERR: ' + err.message
        }
        return
      }

      statusEl.textContent = 'Fetching ' + target + '...'
      viewEl.innerHTML = '<p class="h84-muted">Loading ' + esc(target) + '...</p>'
      try {
        const res = await H84.net.fetch(target)
        const ct = String(res.contentType || '').toLowerCase()
        let page
        if (ct.includes('json')) {
          let pretty = res.text
          try { pretty = JSON.stringify(JSON.parse(res.text), null, 2) } catch {}
          page = {
            title: new URL(res.url).hostname + ' (JSON)',
            url: res.url,
            blocks: [{ type: 'pre', text: pretty.slice(0, 12000), links: [] }],
            topLinks: [],
            plainText: pretty.slice(0, 8000),
            markdown: '# ' + res.url + '\\n\\n\`\`\`json\\n' + pretty.slice(0, 12000) + '\\n\`\`\`',
          }
        } else if (ct.includes('xml') || ct.includes('rss') || ct.includes('atom')) {
          page = extractRssFeed(res.text, res.url) || {
            title: res.url,
            url: res.url,
            blocks: [{ type: 'pre', text: res.text.slice(0, 12000), links: [] }],
            topLinks: [],
            plainText: res.text.slice(0, 8000),
            markdown: res.text.slice(0, 12000),
          }
        } else if (ct.includes('text/plain') || ct.includes('markdown')) {
          page = {
            title: res.url.split('/').pop() || res.url,
            url: res.url,
            blocks: [{ type: 'pre', text: res.text.slice(0, 12000), links: [] }],
            topLinks: [],
            plainText: res.text.slice(0, 8000),
            markdown: res.text.slice(0, 12000),
          }
        } else {
          page = extractReadableHtml(res.text, res.url)
        }
        page.httpStatus = res.status
        renderArticle(page, 'HTTP ' + res.status + ' · ' + (res.via || 'net'))
        statusEl.textContent = 'HTTP ' + res.status + ' (' + (res.via || 'net') + ')' + (res.truncated ? ' [truncated]' : '')
      } catch (err) {
        viewEl.innerHTML = '<h1>Cannot Load Page</h1>'
          + '<p class="mw-meta">' + esc(target) + '</p>'
          + '<pre>' + esc(err.message) + '</pre>'
          + '<p class="h84-muted">Tip: Ensure DSH server is running with /hello84/web-proxy enabled, or try a CORS-friendly URL.</p>'
        statusEl.textContent = 'ERR: ' + err.message
      }
    }

    viewEl.addEventListener('submit', ev => {
      const form = ev.target.closest('form[data-search-action]')
      if (!form) return
      ev.preventDefault()
      const action = form.getAttribute('data-search-action')
      const param = form.getAttribute('data-search-name')
      const q = (form.querySelector('input')?.value || '').trim()
      if (!action || !param || !q) return
      try {
        const u = new URL(action)
        u.searchParams.set(param, q)
        navigate(u.toString())
      } catch {}
    })

    viewEl.addEventListener('click', async ev => {
      const navBtn = ev.target.closest('[data-nav]')
      if (navBtn) {
        navigate(navBtn.getAttribute('data-nav'))
        return
      }
      const delBtn = ev.target.closest('[data-del-bm]')
      if (delBtn) {
        const idx = Number(delBtn.getAttribute('data-del-bm'))
        if (idx >= 0 && idx < bookmarks.length) {
          bookmarks.splice(idx, 1)
          await saveBookmarks()
          renderHome()
        }
      }
    })

    goBtn.onclick = () => navigate(urlInput.value)
    urlInput.addEventListener('keydown', ev => { if (ev.key === 'Enter') navigate(urlInput.value) })
    homeBtn.onclick = () => navigate('mac://home')
    reloadBtn.onclick = () => { if (historyIdx >= 0) navigate(historyStack[historyIdx], false); else renderHome() }
    backBtn.onclick = () => { if (historyIdx > 0) { historyIdx--; navigate(historyStack[historyIdx], false) } }
    fwdBtn.onclick = () => { if (historyIdx < historyStack.length - 1) { historyIdx++; navigate(historyStack[historyIdx], false) } }

    starBtn.onclick = async () => {
      const url = currentPage.url
      if (!url || url.startsWith('mac://')) return
      const idx = bookmarks.findIndex(b => b.url === url)
      if (idx >= 0) {
        bookmarks.splice(idx, 1)
        H84.ui.notify('Removed bookmark')
      } else {
        bookmarks.unshift({ title: (currentPage.title || url).slice(0, 48), url })
        H84.ui.notify('Bookmarked: ' + (currentPage.title || url).slice(0, 32))
      }
      await saveBookmarks()
      updateNavButtons()
      H84.ui.beep()
    }

    saveMdBtn.onclick = async () => {
      if (!currentPage.markdown) return
      const slug = (currentPage.title || 'web-clip')
        .toLowerCase()
        .replace(/[^a-z0-9\\u4e00-\\u9fa5]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 36) || 'web-clip'
      const path = '/home/Desktop/' + slug + '.md'
      try {
        await H84.fs.write(path, currentPage.markdown)
        statusEl.textContent = 'Saved ' + path
        H84.ui.notify('Saved ' + path)
        H84.ui.beep()
      } catch (err) {
        statusEl.textContent = 'Save failed: ' + err.message
      }
    }

    aiBtn.onclick = async () => {
      if (!currentPage.plainText || currentPage.url === 'mac://home') {
        statusEl.textContent = 'Open a page first to run AI Digest'
        return
      }
      statusEl.textContent = 'AI Digest running...'
      aiBtn.disabled = true
      try {
        const digest = await H84.ai.complete(
          'Summarize this webpage concisely in 3-5 crisp bullet points (same language as content):\\n\\nTitle: '
            + currentPage.title + '\\nURL: ' + currentPage.url + '\\n\\n' + currentPage.plainText.slice(0, 5000),
          { maxTokens: 500 }
        )
        currentPage.digest = digest
        const slot = document.getElementById('digest-slot')
        if (slot) {
          slot.innerHTML = '<div class="mw-digest"><div class="mw-digest-hd"><span>AI Digest</span></div><div>'
            + esc(digest).replace(/\\n/g, '<br>') + '</div></div>'
        }
        statusEl.textContent = 'AI Digest ready'
        H84.ui.beep()
      } catch (err) {
        statusEl.textContent = 'AI ERR: ' + err.message
      } finally {
        aiBtn.disabled = false
      }
    }

    dshBtn.onclick = async () => {
      const payload = currentPage.digest
        ? ('[' + currentPage.title + '](' + currentPage.url + ')\\n\\n' + currentPage.digest)
        : ('[' + currentPage.title + '](' + currentPage.url + ')\\n\\n' + (currentPage.plainText || '').slice(0, 1200))
      try {
        await H84.host.fillDraft(payload, false)
        statusEl.textContent = 'Sent to DSH draft'
        H84.ui.notify('Sent page to DSH draft')
        H84.ui.beep()
      } catch (err) {
        statusEl.textContent = 'DSH ERR: ' + err.message
      }
    }

    H84.app.onOpenFile(path => {
      if (path) navigate(path)
    })

    ;(async () => {
      await loadBookmarks()
      const info = await H84.app.info()
      if (info && info.launchFile) {
        navigate(info.launchFile)
      } else {
        navigate('mac://home')
      }
    })()
  </script>
</body>
</html>`

export const MACWEB_CATALOG_ENTRY = {
  id: 'macweb-84',
  name: "MacWeb '84",
  icon: 'browser',
  version: '1.0.3',
  description: 'Stateless 1-bit retro browser (v1, no login/cookies) with RSS/JSON/OPFS, Save-as-MD & AI Digest.',
  permissions: ['net', 'fs:home', 'ai', 'host:write', 'ui'],
  fileTypes: ['.html', '.htm'],
  width: 460,
  height: 360,
  html: MACWEB_HTML,
}
