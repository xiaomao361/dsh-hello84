import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { apply as applyPlugin, validateWebProxyTarget, fetchViaWebProxyServer } from '../index.js'
import { createHello84Kernel } from '../src/kernel/index.js'
import { createSyscallDispatcher } from '../src/kernel/runtime.js'
import { OFFICIAL_SOFTDISK_CATALOG } from '../src/kernel/store-catalog.js'
import { createHostBridge } from '../src/host-bridge.js'
import { mountHello84 } from '../src/desktop.js'

function flushAsync() {
  return new Promise(r => setTimeout(r, 30))
}

test('validateWebProxyTarget blocks private/loopback/IPv6-mapped/credentials and allows public HTTP(S)', () => {
  assert.equal(validateWebProxyTarget('https://news.ycombinator.com/').ok, true)
  assert.equal(validateWebProxyTarget('http://example.com/a?b=1').ok, true)

  for (const bad of [
    '',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'http://localhost:3000/secret',
    'http://127.0.0.1/admin',
    'http://10.0.0.1/internal',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::ffff:127.0.0.1]/',
    'https://user:pass@example.com/',
  ]) {
    assert.equal(validateWebProxyTarget(bad).ok, false, `Should reject ${bad}`)
  }
})

test('fetchViaWebProxyServer follows safe redirects, blocks SSRF redirects, and enforces content-type/size', async () => {
  // 1. Safe redirect chain
  const safeFetch = async url => {
    if (url === 'https://example.com/start') {
      return {
        status: 302,
        headers: new Headers({ location: '/final' }),
      }
    }
    return {
      status: 200,
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      text: async () => '<html><title>Hi</title><body><p>Hello 1984</p></body></html>',
    }
  }
  const okRes = await fetchViaWebProxyServer('https://example.com/start', { fetchImpl: safeFetch })
  assert.equal(okRes.ok, true)
  assert.equal(okRes.url, 'https://example.com/final')
  assert.match(okRes.body, /Hello 1984/)

  // 2. Redirect to loopback must be blocked
  const evilRedirectFetch = async () => ({
    status: 302,
    headers: new Headers({ location: 'http://127.0.0.1:8080/secret' }),
  })
  const blockedRes = await fetchViaWebProxyServer('https://example.com/bounce', { fetchImpl: evilRedirectFetch })
  assert.equal(blockedRes.ok, false)
  assert.equal(blockedRes.status, 400)
  assert.match(blockedRes.error, /Redirect blocked/i)

  // 3. Binary content-type rejected with 415
  const binFetch = async () => ({
    status: 200,
    headers: new Headers({ 'content-type': 'application/octet-stream' }),
    text: async () => 'binary',
  })
  const binRes = await fetchViaWebProxyServer('https://example.com/file.bin', { fetchImpl: binFetch })
  assert.equal(binRes.ok, false)
  assert.equal(binRes.status, 415)

  // 4. Truncates oversized text cleanly
  const bigFetch = async () => ({
    status: 200,
    headers: new Headers({ 'content-type': 'text/plain' }),
    text: async () => 'A'.repeat(200),
  })
  const truncRes = await fetchViaWebProxyServer('https://example.com/big.txt', { fetchImpl: bigFetch, maxBytes: 50 })
  assert.equal(truncRes.ok, true)
  assert.equal(truncRes.truncated, true)
  assert.equal(truncRes.body.length, 50)
})

test('Plugin apply() mounts /hello84/web-proxy and /hello84/proxy on DSH webServer.register and disposes cleanly', async () => {
  const registered = []
  let disposedCount = 0
  let cleanupFn = null
  const mockCtx = {
    inject(deps, cb) {
      if (!deps.includes('webServer')) return
      cb({
        get(name) {
          if (name !== 'webServer') return null
          return {
            register(route) {
              registered.push(route)
              return () => { disposedCount++ }
            },
          }
        },
        effect(fn) {
          cleanupFn = fn()
        },
      })
    },
  }

  applyPlugin(mockCtx)
  assert.deepEqual(registered.map(r => r.path), ['/hello84/web-proxy', '/hello84/proxy'])
  assert.equal(registered[0].kind, 'exact')

  // Reject non-GET on /hello84/web-proxy
  let statusCode = 0
  let ended = false
  await registered[0].handler(
    { method: 'POST', url: '/hello84/web-proxy?url=https://example.com' },
    { writeHead(s) { statusCode = s }, end() { ended = true } }
  )
  assert.equal(statusCode, 405)
  assert.equal(ended, true)

  // Reject loopback target on /hello84/web-proxy
  let body = ''
  await registered[0].handler(
    { method: 'GET', url: '/hello84/web-proxy?url=http%3A%2F%2F127.0.0.1%2Fsecret' },
    { writeHead(s) { statusCode = s }, end(chunk) { body = String(chunk || '') } }
  )
  assert.equal(statusCode, 400)
  assert.match(body, /Private or loopback/)

  // Disposer cleans up both routes
  assert.equal(typeof cleanupFn, 'function')
  cleanupFn()
  assert.equal(disposedCount, 2)
})

test('H84.net.fetch syscall enforces net permission, prefers /hello84/web-proxy, and falls back to direct', async () => {
  const kernel = createHello84Kernel({})

  // Denied without net permission
  const noNetDispatch = createSyscallDispatcher({
    win: { location: { protocol: 'https:' } },
    manifest: { id: 'no-net', name: 'NoNet', version: '1.0.0', permissions: ['ui'] },
    kernel,
  })
  await assert.rejects(() => noNetDispatch('net.fetch', { url: 'https://example.com/' }), /Permission denied/)

  // Proxy-first success
  const proxyFetch = async url => {
    if (String(url).startsWith('/hello84/web-proxy?url=')) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          ok: true,
          status: 200,
          url: 'https://example.com/',
          contentType: 'text/html',
          body: '<h1>Proxied</h1>',
          truncated: false,
        }),
      }
    }
    throw new Error('Should not hit direct when proxy succeeds')
  }
  const netDispatch = createSyscallDispatcher({
    win: { location: { protocol: 'https:' } },
    manifest: { id: 'macweb-84', name: "MacWeb '84", version: '1.0.0', permissions: ['net', 'ui'] },
    kernel,
    fetchImpl: proxyFetch,
  })
  const res1 = await netDispatch('net.fetch', { url: 'https://example.com/' })
  assert.equal(res1.ok, true)
  assert.equal(res1.via, 'proxy')
  assert.equal(res1.text, '<h1>Proxied</h1>')

  // Fallback to direct when proxy route returns 404 HTML
  const fallbackFetch = async url => {
    if (String(url).startsWith('/hello84/web-proxy')) {
      return {
        ok: false,
        status: 404,
        headers: new Headers({ 'content-type': 'text/html' }),
        text: async () => 'Not Found',
      }
    }
    return {
      ok: true,
      status: 200,
      url: 'https://example.com/data.json',
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => '{"ok":true}',
    }
  }
  const fallbackDispatch = createSyscallDispatcher({
    win: { location: { protocol: 'https:' } },
    manifest: { id: 'macweb-84', name: "MacWeb '84", version: '1.0.0', permissions: ['net', 'ui'] },
    kernel,
    fetchImpl: fallbackFetch,
  })
  const res2 = await fallbackDispatch('net.fetch', { url: 'https://example.com/data.json' })
  assert.equal(res2.ok, true)
  assert.equal(res2.via, 'direct')
  assert.equal(res2.text, '{"ok":true}')
})

test('MacWeb 84 is in SoftDisk catalog with valid script syntax, .html association, and sandbox launch', async () => {
  const macweb = OFFICIAL_SOFTDISK_CATALOG.find(a => a.id === 'macweb-84')
  assert.ok(macweb, 'macweb-84 should be in OFFICIAL_SOFTDISK_CATALOG')
  assert.equal(macweb.icon, 'browser')
  assert.ok(macweb.permissions.includes('net'))

  // Verify embedded <script> compiles without syntax errors
  const scriptMatch = macweb.html.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(scriptMatch, 'MacWeb HTML should include an inline script')
  assert.doesNotThrow(() => new Function(scriptMatch[1]))

  // Install via kernel and check .html file association + sandboxed window
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://dsh.local/' })
  const win = dom.window
  const bridge = createHostBridge(win)
  const widget = mountHello84(win, bridge, '')
  try {
    widget.setExpanded(true)
    const installRes = await widget.kernel.apps.installApp({ manifest: macweb, html: macweb.html })
    assert.equal(installRes.ok, true)
    assert.ok(installRes.manifest.permissions.includes('net'))

    const handlers = await widget.kernel.apps.findAppsForFile('/home/Desktop/demo.html')
    assert.equal(handlers.length, 1)
    assert.equal(handlers[0].id, 'macweb-84')

    widget.openApp('macweb-84')
    await flushAsync()
    const winEl = widget.shadow.querySelector('.h84-win[data-app="macweb-84"]')
    assert.ok(winEl, 'MacWeb 84 window should open')
    const iframe = winEl.querySelector('iframe.h84-sandbox-frame')
    assert.ok(iframe, 'MacWeb 84 should run in sandboxed iframe')
    assert.match(iframe.srcdoc, /H84\.net\.fetch/)
  } finally {
    widget.destroy()
    dom.window.close()
  }
})
