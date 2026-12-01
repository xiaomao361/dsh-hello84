// DSH loads Hello '84 in the Web client.
// Optional zero-dependency server proxy route for CORS-restricted OpenAI-compatible endpoints.
export const name = 'dsh-hello84'

const PROXY_TIMEOUT_MS = 30000
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

function isPrivateOrLoopbackHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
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

export function apply(ctx) {
  if (typeof ctx?.inject !== 'function') return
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
    } catch {
      // Host Cordis server does not expose Express-style routes; client falls back to direct fetch.
    }
  })
}
