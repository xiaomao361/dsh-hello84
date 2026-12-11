// DSH loads Hello '84 in the Web client.
// Optional zero-dependency server proxy route for CORS-restricted OpenAI-compatible endpoints.
export const name = 'dsh-hello84'

const PROXY_TIMEOUT_MS = 30000
const WEB_PROXY_TIMEOUT_MS = 15000
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_WEB_PROXY_BYTES = 1536 * 1024
const MAX_WEB_PROXY_REDIRECTS = 5

function isPrivateOrLoopbackHost(hostname) {
  let host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) return true
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice(7)
    if (mapped.includes('.')) host = mapped
    else {
      const hex = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
      if (hex) {
        const hi = parseInt(hex[1], 16)
        const lo = parseInt(hex[2], 16)
        host = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`
      }
    }
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return true
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 192 && b === 168) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 100 && b >= 64 && b <= 127) return true
  }
  return false
}

export function validateProxyTarget(rawUrl) {
  const str = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!str) return { ok: false, error: 'Missing target URL' }
  let parsed
  try {
    parsed = new URL(str)
  } catch {
    return { ok: false, error: 'Invalid target URL' }
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http/https targets are allowed' }
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { ok: false, error: 'Private or loopback target is blocked' }
  }
  if (!/(\/chat\/completions|\/messages)\/?$/i.test(parsed.pathname)) {
    return { ok: false, error: 'Only /chat/completions or /messages endpoints are allowed' }
  }
  return { ok: true, url: parsed.toString() }
}

export function validateWebProxyTarget(rawUrl) {
  const str = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!str) return { ok: false, error: 'Missing target URL' }
  let parsed
  try {
    parsed = new URL(str)
  } catch {
    return { ok: false, error: 'Invalid target URL' }
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http/https targets are allowed' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded URL credentials are not allowed' }
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { ok: false, error: 'Private or loopback target is blocked' }
  }
  return { ok: true, url: parsed.toString() }
}

function isAllowedWebContentType(contentType) {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase()
  if (!ct) return true
  if (ct.startsWith('text/')) return true
  if (
    ct === 'application/xhtml+xml' ||
    ct === 'application/json' ||
    ct === 'application/xml' ||
    ct === 'application/rss+xml' ||
    ct === 'application/atom+xml' ||
    ct === 'application/ld+json' ||
    ct.endsWith('+json') ||
    ct.endsWith('+xml')
  ) {
    return true
  }
  return false
}

function decodeWebBody(buf, contentType) {
  let charset = ''
  const ctMatch = String(contentType || '').match(/charset\s*=\s*["']?([a-zA-Z0-9._-]+)/i)
  if (ctMatch) charset = ctMatch[1]
  if (!charset) {
    const headLatin = buf.subarray(0, 2048).toString('latin1')
    const metaMatch = headLatin.match(/<meta[^>]+charset\s*=\s*["']?([a-zA-Z0-9._-]+)/i)
    if (metaMatch) charset = metaMatch[1]
  }
  const normalized = charset.trim().toLowerCase()
  if (normalized && normalized !== 'utf-8' && normalized !== 'utf8') {
    try {
      return new TextDecoder(normalized).decode(buf)
    } catch {}
  }
  return buf.toString('utf8')
}

export async function fetchViaWebProxyServer(rawUrl, {
  fetchImpl = globalThis.fetch,
  timeoutMs = WEB_PROXY_TIMEOUT_MS,
  maxBytes = MAX_WEB_PROXY_BYTES,
  maxRedirects = MAX_WEB_PROXY_REDIRECTS,
} = {}) {
  let check = validateWebProxyTarget(rawUrl)
  if (!check.ok) return { ok: false, status: 400, error: check.error }

  let currentUrl = check.url
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let upstream = null
    for (let hop = 0; hop <= maxRedirects; hop++) {
      upstream = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json,application/xml,text/xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        signal: controller.signal,
      })

      const isRedirect = upstream.status >= 300 && upstream.status < 400
      const location = upstream.headers?.get?.('location')
      if (isRedirect && location) {
        if (hop >= maxRedirects) {
          return { ok: false, status: 502, error: 'Too many redirects' }
        }
        let nextUrl
        try {
          nextUrl = new URL(location, currentUrl).toString()
        } catch {
          return { ok: false, status: 502, error: 'Invalid redirect URL' }
        }
        check = validateWebProxyTarget(nextUrl)
        if (!check.ok) {
          return { ok: false, status: 400, error: `Redirect blocked: ${check.error}` }
        }
        currentUrl = check.url
        continue
      }
      break
    }

    const contentType = upstream?.headers?.get?.('content-type') || 'text/plain; charset=utf-8'
    if (!isAllowedWebContentType(contentType)) {
      return { ok: false, status: 415, error: `Unsupported content-type: ${contentType}` }
    }

    let truncated = false
    let buf
    if (upstream?.body && typeof upstream.body.getReader === 'function') {
      const reader = upstream.body.getReader()
      const chunks = []
      let total = 0
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          const chunk = Buffer.from(value)
          if (total + chunk.byteLength > maxBytes) {
            chunks.push(chunk.subarray(0, Math.max(0, maxBytes - total)))
            truncated = true
            try { await reader.cancel() } catch {}
            break
          }
          chunks.push(chunk)
          total += chunk.byteLength
        }
      } finally {
        try { reader.releaseLock() } catch {}
      }
      buf = Buffer.concat(chunks)
    } else if (typeof upstream?.arrayBuffer === 'function') {
      const full = Buffer.from(await upstream.arrayBuffer())
      if (full.byteLength > maxBytes) {
        buf = full.subarray(0, maxBytes)
        truncated = true
      } else {
        buf = full
      }
    } else {
      const text = typeof upstream?.text === 'function' ? await upstream.text() : ''
      const full = Buffer.from(String(text || ''), 'utf8')
      if (full.byteLength > maxBytes) {
        buf = full.subarray(0, maxBytes)
        truncated = true
      } else {
        buf = full
      }
    }

    return {
      ok: true,
      status: Number(upstream?.status) || 200,
      url: currentUrl,
      contentType,
      body: decodeWebBody(buf, contentType),
      truncated,
    }
  } catch (error) {
    const status = error?.name === 'AbortError' ? 504 : 502
    return { ok: false, status, error: String(error?.message || error) }
  } finally {
    clearTimeout(timer)
  }
}

const ALLOWED_PROXY_HEADERS = new Set(['authorization', 'x-api-key', 'anthropic-version'])

export function buildUpstreamProxyHeaders(body = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (body.authorization) {
    headers.Authorization = String(body.authorization)
  }
  if (body.headers && typeof body.headers === 'object') {
    for (const [k, v] of Object.entries(body.headers)) {
      const lower = String(k).toLowerCase()
      if (ALLOWED_PROXY_HEADERS.has(lower) && v != null && String(v).trim()) {
        headers[lower === 'authorization' ? 'Authorization' : lower] = String(v)
      }
    }
  }
  return headers
}

function sendNodeJson(response, status, data) {
  const body = JSON.stringify(data)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(body)
}

function readNodeJsonBody(request, maxBytes = MAX_RESPONSE_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    request.on('data', chunk => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buf.byteLength
      if (total > maxBytes) {
        reject(new Error('Request body too large'))
        return
      }
      chunks.push(buf)
    })
    request.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        resolve(text ? JSON.parse(text) : {})
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    request.on('error', reject)
  })
}

export function apply(ctx) {
  if (typeof ctx?.inject !== 'function') return

  // Official DSH Cordis webServer service (Node http.IncomingMessage / http.ServerResponse)
  ctx.inject(['webServer'], scope => {
    const webServer = typeof scope?.get === 'function' ? scope.get('webServer') : scope?.webServer
    if (!webServer || typeof webServer.register !== 'function') return
    const disposers = []
    try {
      disposers.push(webServer.register({
        kind: 'exact',
        path: '/hello84/web-proxy',
        handler: async (request, response) => {
          if (request.method !== 'GET') {
            response.writeHead(405, { Allow: 'GET' })
            response.end()
            return
          }
          let targetUrl = ''
          try {
            targetUrl = new URL(request.url || '/', 'http://localhost').searchParams.get('url') || ''
          } catch {}
          const result = await fetchViaWebProxyServer(targetUrl)
          if (!result.ok) {
            sendNodeJson(response, result.status || 400, { ok: false, error: result.error })
            return
          }
          sendNodeJson(response, 200, result)
        },
      }))

      disposers.push(webServer.register({
        kind: 'exact',
        path: '/hello84/proxy',
        handler: async (request, response) => {
          if (request.method !== 'POST') {
            response.writeHead(405, { Allow: 'POST' })
            response.end()
            return
          }
          try {
            const body = await readNodeJsonBody(request)
            const check = validateProxyTarget(body.url)
            if (!check.ok) {
              sendNodeJson(response, 400, { error: check.error })
              return
            }
            const payload = body.payload ?? {}
            const wantsStream = Boolean(payload?.stream)
            const controller = new AbortController()
            const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS)
            let upstream
            try {
              upstream = await fetch(check.url, {
                method: 'POST',
                headers: buildUpstreamProxyHeaders(body),
                body: JSON.stringify(payload),
                signal: controller.signal,
              })
            } finally {
              clearTimeout(timer)
            }

            const contentType = upstream.headers.get('content-type') || 'application/json'
            response.writeHead(upstream.status, { 'Content-Type': contentType, 'Cache-Control': 'no-store' })

            if (wantsStream && upstream.body) {
              const reader = upstream.body.getReader()
              let total = 0
              try {
                while (true) {
                  const { done, value } = await reader.read()
                  if (done) break
                  total += value.byteLength
                  if (total > MAX_RESPONSE_BYTES) break
                  response.write(Buffer.from(value))
                }
              } finally {
                response.end()
              }
              return
            }

            const buf = Buffer.from(await upstream.arrayBuffer())
            if (buf.byteLength > MAX_RESPONSE_BYTES) {
              response.end(JSON.stringify({ error: 'Upstream response too large' }))
              return
            }
            response.end(buf)
          } catch (error) {
            const status = error?.name === 'AbortError' ? 504 : 502
            sendNodeJson(response, status, { error: String(error?.message || error) })
          }
        },
      }))
    } catch {
      for (const dispose of disposers) {
        try { dispose?.() } catch {}
      }
      return
    }

    if (typeof scope?.effect === 'function') {
      scope.effect(() => () => {
        for (const dispose of disposers) {
          try { dispose?.() } catch {}
        }
      })
    }
  })

  // Legacy Express-style server fallback
  ctx.inject(['server'], scope => {
    const server = typeof scope?.get === 'function' ? scope.get('server') : null
    if (!server || typeof server.post !== 'function') return
    try {
      server.post('/hello84/proxy', async (req, res) => {
        try {
          const body = req?.body ?? {}
          const check = validateProxyTarget(body.url)
          if (!check.ok) {
            res?.status?.(400)?.json?.({ error: check.error })
            return
          }
          const payload = body.payload ?? {}
          const wantsStream = Boolean(payload?.stream)
          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS)
          let upstream
          try {
            upstream = await fetch(check.url, {
              method: 'POST',
              headers: buildUpstreamProxyHeaders(body),
              body: JSON.stringify(payload),
              signal: controller.signal,
            })
          } finally {
            clearTimeout(timer)
          }

          res?.status?.(upstream.status)
          const contentType = upstream.headers.get('content-type') || 'application/json'
          if (typeof res?.setHeader === 'function') {
            res.setHeader('Content-Type', contentType)
          }

          if (wantsStream && upstream.body && typeof res?.write === 'function' && typeof res?.end === 'function') {
            const reader = upstream.body.getReader()
            let total = 0
            try {
              while (true) {
                const { done, value } = await reader.read()
                if (done) break
                total += value.byteLength
                if (total > MAX_RESPONSE_BYTES) break
                res.write(Buffer.from(value))
              }
            } finally {
              res.end()
            }
            return
          }

          const buf = Buffer.from(await upstream.arrayBuffer())
          if (buf.byteLength > MAX_RESPONSE_BYTES) {
            res?.status?.(502)?.json?.({ error: 'Upstream response too large' })
            return
          }
          if (typeof res?.send === 'function') res.send(buf.toString('utf8'))
        } catch (error) {
          const status = error?.name === 'AbortError' ? 504 : 502
          res?.status?.(status)?.json?.({ error: String(error?.message || error) })
        }
      })

      if (typeof server.get === 'function') {
        server.get('/hello84/web-proxy', async (req, res) => {
          let targetUrl = req?.query?.url
          if (!targetUrl && typeof req?.url === 'string') {
            try {
              targetUrl = new URL(req.url, 'http://localhost').searchParams.get('url') || ''
            } catch {}
          }
          const result = await fetchViaWebProxyServer(targetUrl)
          if (!result.ok) {
            res?.status?.(result.status || 400)?.json?.({ ok: false, error: result.error })
            return
          }
          res?.status?.(200)?.json?.(result)
        })
      }
    } catch {
      // Host Cordis server does not expose Express-style routes; client falls back to direct fetch.
    }
  })
}
