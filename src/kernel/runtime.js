// Hello '84 OS — .h84 Sandboxed App Runtime & Syscall Bridge
// Runs each .h84 app inside <iframe sandbox="allow-scripts allow-downloads" srcdoc="..."> with permission-checked syscalls.

import { HELLO84_KIT_CSS } from './kit.js'
import { normalizeVfsPath } from './vfs.js'
import { sound } from '../sound.js'
import { requestChatCompletion, DEFAULT_SIDECAR_CONFIG } from '../llm-client.js'
import { getPrefs } from '../prefs.js'

const SIDECAR_CONFIG_KEY = 'minidsh.config.v1'

function makeNonce() {
  return `h84app_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

function escapeScriptClose(text) {
  return String(text || '').replace(/<\/script/gi, '<\\/script')
}

export function isPathAllowedForApp(appId, permissions, rawPath) {
  const norm = normalizeVfsPath(rawPath)
  const privateRoot = `/home/data/${appId}`
  if (norm === privateRoot || norm.startsWith(`${privateRoot}/`)) return true
  if (permissions.includes('fs:home') && (norm === '/home' || norm.startsWith('/home/'))) return true
  return false
}

export function buildSandboxedSrcdoc({ html, appId, nonce, screenMode = 'classic' }) {
  const bootstrap = `
(function() {
  const NONCE = ${JSON.stringify(nonce)};
  const pending = new Map();
  let seq = 0;

  function call(method, args) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Syscall timeout: ' + method));
      }, 30000);
      pending.set(id, { resolve, reject, timer });
      parent.postMessage({ __h84Nonce: NONCE, type: 'syscall', id, method, args }, '*');
    });
  }

  const openFileListeners = [];
  window.addEventListener('message', (ev) => {
    const msg = ev && ev.data;
    if (!msg || msg.__h84Nonce !== NONCE) return;
    if (msg.type === 'reply') {
      const slot = pending.get(msg.id);
      if (!slot) return;
      clearTimeout(slot.timer);
      pending.delete(msg.id);
      if (msg.ok) slot.resolve(msg.result);
      else slot.reject(new Error(msg.error || 'Syscall failed'));
    } else if (msg.type === 'theme') {
      document.documentElement.dataset.mode = msg.mode || 'classic';
    } else if (msg.type === 'openFile' && msg.path) {
      for (const fn of openFileListeners) {
        try { fn(msg.path); } catch {}
      }
    }
  });

  function reportError(message) {
    try {
      parent.postMessage({ __h84Nonce: NONCE, type: 'error', message: String(message || 'Unknown error') }, '*');
    } catch {}
  }
  function notifyFocus() {
    try {
      parent.postMessage({ __h84Nonce: NONCE, type: 'focus' }, '*');
    } catch {}
  }
  window.addEventListener('pointerdown', notifyFocus, true);
  window.addEventListener('focus', notifyFocus);
  window.addEventListener('error', (ev) => reportError(ev.message || (ev.error && ev.error.message) || 'Script error'));
  window.addEventListener('unhandledrejection', (ev) => reportError((ev.reason && ev.reason.message) || String(ev.reason || 'Unhandled rejection')));

  window.H84 = Object.freeze({
    fs: Object.freeze({
      read: (path) => call('fs.read', { path }),
      write: (path, content) => call('fs.write', { path, content }),
      list: (path) => call('fs.list', { path: path || '/home' }),
      rm: (path) => call('fs.rm', { path }),
    }),
    ai: Object.freeze({
      complete: (prompt, opts) => call('ai.complete', { prompt, ...(opts || {}) }),
    }),
    net: Object.freeze({
      fetch: (url, opts) => call('net.fetch', { url, ...(opts || {}) }),
    }),
    host: Object.freeze({
      getChat: (limit) => call('host.getChat', { limit }),
      fillDraft: (text, replace) => call('host.fillDraft', { text, replace }),
    }),
    ui: Object.freeze({
      notify: (message) => call('ui.notify', { message }),
      beep: () => call('ui.beep', {}),
      setTitle: (title) => call('ui.setTitle', { title }),
    }),
    proc: Object.freeze({
      exec: (cmd, args, opts) => call('proc.exec', { cmd, args: args || [], ...(opts || {}) }),
      listBins: () => call('proc.listBins', {}),
    }),
    app: Object.freeze({
      info: () => call('app.info', {}),
      onOpenFile: (cb) => { if (typeof cb === 'function') openFileListeners.push(cb); },
    }),
  });
  document.documentElement.dataset.mode = ${JSON.stringify(screenMode)};
})();
`
  const headInject = `<meta charset="utf-8"><style id="h84-kit">${HELLO84_KIT_CSS}</style><script id="h84-sdk">${escapeScriptClose(bootstrap)}</script>`
  const src = String(html || '')
  if (/<head[\s>]/i.test(src)) {
    return src.replace(/<head([^>]*)>/i, `<head$1>${headInject}`)
  }
  if (/<html[\s>]/i.test(src)) {
    return src.replace(/<html([^>]*)>/i, `<html$1><head>${headInject}</head>`)
  }
  return `<!doctype html><html data-mode="${screenMode}"><head>${headInject}</head><body>${src}</body></html>`
}

export function createSyscallDispatcher({ win, manifest, kernel, bridge, getScreenMode, getLaunchFile, onTitleChange, notify, fetchImpl }) {
  const perms = Array.isArray(manifest.permissions) ? manifest.permissions : []
  const appId = manifest.id

  function requirePerm(perm) {
    if (!perms.includes(perm)) {
      throw new Error(`Permission denied: "${perm}" not declared in manifest for ${appId}`)
    }
  }

  return async function dispatch(method, args = {}) {
    switch (method) {
      case 'app.info':
        return {
          id: manifest.id,
          name: manifest.name,
          version: manifest.version,
          permissions: [...perms],
          screenMode: getScreenMode?.() || 'classic',
          launchFile: getLaunchFile?.() || null,
        }

      case 'ui.notify':
        notify?.(`[${manifest.name}] ${String(args.message || '').slice(0, 160)}`)
        return true

      case 'ui.beep':
        sound.click(win)
        return true

      case 'ui.setTitle':
        onTitleChange?.(String(args.title || manifest.name).slice(0, 48))
        return true

      case 'fs.read': {
        const p = normalizeVfsPath(args.path)
        if (!isPathAllowedForApp(appId, perms, p)) throw new Error(`FS permission denied for ${p}`)
        return kernel.vfs.readText(p)
      }

      case 'fs.write': {
        const p = normalizeVfsPath(args.path)
        if (!isPathAllowedForApp(appId, perms, p)) throw new Error(`FS permission denied for ${p}`)
        await kernel.vfs.writeText(p, String(args.content ?? ''))
        return true
      }

      case 'fs.list': {
        const p = normalizeVfsPath(args.path || '/home')
        if (!isPathAllowedForApp(appId, perms, p)) throw new Error(`FS permission denied for ${p}`)
        return kernel.vfs.list(p)
      }

      case 'fs.rm': {
        const p = normalizeVfsPath(args.path)
        if (!isPathAllowedForApp(appId, perms, p)) throw new Error(`FS permission denied for ${p}`)
        return kernel.vfs.remove(p, { recursive: true })
      }

      case 'host.getChat': {
        requirePerm('host:read')
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 6))
        const msgs = bridge?.getConversationMessages?.() || []
        return msgs.slice(-limit)
      }

      case 'host.fillDraft': {
        requirePerm('host:write')
        return Boolean(bridge?.fillHostDraft?.(String(args.text || ''), { replace: Boolean(args.replace) }))
      }

      case 'ai.complete': {
        requirePerm('ai')
        const prompt = String(args.prompt || '').trim()
        if (!prompt) throw new Error('Prompt cannot be empty')
        const prefs = getPrefs(win)
        const cfg = { ...DEFAULT_SIDECAR_CONFIG, ...(prefs.get(SIDECAR_CONFIG_KEY) || {}) }
        if (!cfg.apiKey?.trim()) {
          throw new Error('Model API key not configured in Control Panel')
        }
        const messages = []
        if (args.system) messages.push({ role: 'system', content: String(args.system).slice(0, 2000) })
        messages.push({ role: 'user', content: prompt.slice(0, 8000) })
        const res = await requestChatCompletion({
          config: cfg,
          messages,
          fetchImpl: fetchImpl || win?.fetch?.bind(win) || globalThis.fetch,
          maxTokens: Math.max(64, Math.min(2048, Number(args.maxTokens) || 800)),
        })
        return String(res?.content || '')
      }

      case 'net.fetch': {
        requirePerm('net')
        const rawUrl = String(args.url || '').trim()
        let parsed
        try {
          parsed = new URL(rawUrl)
        } catch {
          throw new Error('Invalid URL')
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('Only http:// and https:// URLs are allowed')
        }
        const targetUrl = parsed.toString()
        const fetcher = fetchImpl || win?.fetch?.bind(win) || globalThis.fetch
        if (typeof fetcher !== 'function') {
          throw new Error('Fetch API is unavailable in this environment')
        }
        const timeoutMs = Math.max(1000, Math.min(25000, Number(args.timeoutMs) || 15000))
        const maxChars = Math.max(1024, Math.min(1536 * 1024, Number(args.maxChars) || 1024 * 1024))
        const canTryProxy = !args.direct && win?.location?.protocol !== 'file:'

        if (canTryProxy) {
          const ctrl = typeof AbortController === 'function' ? new AbortController() : null
          const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
          try {
            const baseHref = win?.document?.baseURI || ''
            const proxyBase = baseHref && !baseHref.startsWith('file:')
              ? new URL('hello84/web-proxy', baseHref).toString()
              : '/hello84/web-proxy'
            const proxyUrl = `${proxyBase}?url=${encodeURIComponent(targetUrl)}`
            const proxyResp = await fetcher(proxyUrl, ctrl ? { method: 'GET', signal: ctrl.signal } : { method: 'GET' })
            const ct = String(proxyResp?.headers?.get?.('content-type') || '').toLowerCase()
            if (ct.includes('application/json')) {
              const data = await proxyResp.json()
              if (data && data.ok === true && typeof data.body === 'string') {
                const truncated = Boolean(data.truncated) || data.body.length > maxChars
                return {
                  ok: Number(data.status || 200) < 400,
                  status: Number(data.status || 200),
                  url: String(data.url || targetUrl),
                  contentType: String(data.contentType || 'text/plain'),
                  text: data.body.slice(0, maxChars),
                  truncated,
                  via: 'proxy',
                }
              }
              if (data && data.ok === false && data.error) {
                throw new Error(String(data.error))
              }
            }
          } catch (err) {
            if (err && /blocked|credentials|Unsupported content-type|Too many redirects|Invalid target URL/i.test(String(err.message || ''))) {
              throw err
            }
            // Proxy route unavailable or returned non-JSON (e.g. SPA fallback / offline preview) — fall back to direct fetch
          } finally {
            if (timer) clearTimeout(timer)
          }
        }

        const ctrl = typeof AbortController === 'function' ? new AbortController() : null
        const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
        try {
          const resp = await fetcher(targetUrl, ctrl ? { method: 'GET', signal: ctrl.signal } : { method: 'GET' })
          const rawText = await resp.text()
          const truncated = rawText.length > maxChars
          return {
            ok: Boolean(resp.ok),
            status: Number(resp.status || 200),
            url: String(resp.url || targetUrl),
            contentType: String(resp.headers?.get?.('content-type') || 'text/plain'),
            text: rawText.slice(0, maxChars),
            truncated,
            via: 'direct',
          }
        } catch (err) {
          throw new Error(`Fetch failed (CORS or network error; DSH /hello84/web-proxy unavailable): ${err?.message || err}`)
        } finally {
          if (timer) clearTimeout(timer)
        }
      }

      case 'proc.listBins': {
        requirePerm('proc')
        return kernel.proc.listBins()
      }

      case 'proc.exec': {
        requirePerm('proc')
        const res = await kernel.proc.exec(args.cmd, Array.isArray(args.args) ? args.args : [], {
          stdin: String(args.stdin || ''),
          timeoutMs: Math.max(500, Math.min(20000, Number(args.timeoutMs) || 10000)),
        })
        return res
      }

      default:
        throw new Error(`Unknown syscall: ${method}`)
    }
  }
}

export function renderH84SandboxApp(doc, { win, pkg, kernel, bridge, getScreenMode, launchFile: initialFile = null, onTitleChange, onFocus, notify, fetchImpl }) {
  const wrap = doc.createElement('div')
  wrap.className = 'h84-sandbox-wrap'
  wrap.style.cssText = 'position:relative;width:100%;height:100%;display:flex;flex-direction:column;'

  const errBar = doc.createElement('div')
  errBar.className = 'h84-sandbox-err'
  errBar.hidden = true
  errBar.style.cssText = 'padding:4px 6px;font-size:11px;border-bottom:1px solid currentColor;background:#111;color:#fff;'

  const iframe = doc.createElement('iframe')
  iframe.className = 'h84-sandbox-frame'
  iframe.setAttribute('sandbox', 'allow-scripts allow-downloads')
  iframe.style.cssText = 'flex:1;width:100%;height:100%;border:0;background:transparent;'

  wrap.append(errBar, iframe)

  let currentPkg = pkg
  let currentLaunchFile = initialFile || null
  let nonce = makeNonce()
  let dispatch = createSyscallDispatcher({
    win,
    manifest: currentPkg.manifest,
    kernel,
    bridge,
    getScreenMode,
    getLaunchFile: () => currentLaunchFile,
    onTitleChange,
    notify,
    fetchImpl,
  })

  function loadIframe() {
    errBar.hidden = true
    errBar.textContent = ''
    nonce = makeNonce()
    iframe.srcdoc = buildSandboxedSrcdoc({
      html: currentPkg.html,
      appId: currentPkg.manifest.id,
      nonce,
      screenMode: getScreenMode?.() || 'classic',
    })
  }

  async function onMessage(ev) {
    if (!iframe.contentWindow || ev.source !== iframe.contentWindow) return
    const msg = ev.data
    if (!msg || msg.__h84Nonce !== nonce) return

    if (msg.type === 'focus') {
      try { onFocus?.() } catch {}
      return
    }

    if (msg.type === 'error') {
      const text = String(msg.message || 'App runtime error')
      kernel.apps.recordError(currentPkg.manifest.id, text)
      errBar.textContent = `ERR: ${text}`
      errBar.hidden = false
      return
    }

    if (msg.type === 'syscall') {
      try {
        const result = await dispatch(msg.method, msg.args)
        iframe.contentWindow?.postMessage({ __h84Nonce: nonce, type: 'reply', id: msg.id, ok: true, result }, '*')
      } catch (err) {
        iframe.contentWindow?.postMessage({
          __h84Nonce: nonce,
          type: 'reply',
          id: msg.id,
          ok: false,
          error: String(err?.message || err),
        }, '*')
      }
    }
  }

  win.addEventListener('message', onMessage)
  loadIframe()

  return {
    element: wrap,
    setScreenMode(mode) {
      try {
        iframe.contentWindow?.postMessage({ __h84Nonce: nonce, type: 'theme', mode }, '*')
      } catch {}
    },
    openFile(filePath) {
      currentLaunchFile = filePath || null
      if (!currentLaunchFile) return
      try {
        iframe.contentWindow?.postMessage({ __h84Nonce: nonce, type: 'openFile', path: currentLaunchFile }, '*')
      } catch {}
    },
    reload(nextPkg) {
      currentPkg = nextPkg
      dispatch = createSyscallDispatcher({
        win,
        manifest: currentPkg.manifest,
        kernel,
        bridge,
        getScreenMode,
        getLaunchFile: () => currentLaunchFile,
        onTitleChange,
        notify,
        fetchImpl,
      })
      loadIframe()
    },
    destroy() {
      win.removeEventListener('message', onMessage)
    },
  }
}
