// Unified OpenAI & Anthropic protocol client + mainstream model presets.

export const DEFAULT_SIDECAR_CONFIG = {
  provider: 'deepseek',
  protocol: 'openai',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-flash',
  proxyUrl: '',
}

export const LLM_PROVIDERS = {
  deepseek: {
    id: 'deepseek',
    label: { zh: 'DeepSeek', en: 'DeepSeek' },
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner', 'deepseek-flash'],
  },
  openai: {
    id: 'openai',
    label: { zh: 'OpenAI', en: 'OpenAI' },
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o4-mini'],
  },
  anthropic: {
    id: 'anthropic',
    label: { zh: 'Anthropic (Claude)', en: 'Anthropic (Claude)' },
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-3-7-sonnet-latest'],
  },
  gemini: {
    id: 'gemini',
    label: { zh: 'Google Gemini (OpenAI 兼容)', en: 'Google Gemini (OpenAI-compat)' },
    protocol: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  openrouter: {
    id: 'openrouter',
    label: { zh: 'OpenRouter', en: 'OpenRouter' },
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat',
    models: ['deepseek/deepseek-chat', 'openai/gpt-4o-mini', 'anthropic/claude-sonnet-4'],
  },
  custom: {
    id: 'custom',
    label: { zh: '自定义 (OpenAI / Anthropic)', en: 'Custom (OpenAI / Anthropic)' },
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5',
    models: [],
  },
}

function safeJsonParse(raw, fallback = {}) {
  try { return JSON.parse(raw) } catch { return fallback }
}

export function resolveProtocol(config = {}) {
  const explicit = String(config.protocol || '').toLowerCase()
  if (explicit === 'openai' || explicit === 'anthropic') return explicit
  if (config.provider === 'anthropic') return 'anthropic'
  const baseUrl = String(config.baseUrl || '').toLowerCase()
  const model = String(config.model || '').toLowerCase()
  if (baseUrl.includes('anthropic.com') || /\/messages\/?$/.test(baseUrl)) return 'anthropic'
  if (model.startsWith('claude-') && !baseUrl.includes('openrouter.ai')) return 'anthropic'
  return 'openai'
}

export function buildEndpoint(config = {}, protocol = resolveProtocol(config)) {
  const raw = String(config.baseUrl || DEFAULT_SIDECAR_CONFIG.baseUrl).trim().replace(/\/+$/, '')
  if (protocol === 'anthropic') {
    if (/\/messages$/i.test(raw)) return raw
    if (/\/v\d+(?:beta)?$/i.test(raw)) return `${raw}/messages`
    return `${raw}/v1/messages`
  }
  if (/\/chat\/completions$/i.test(raw)) return raw
  return `${raw}/chat/completions`
}

export function buildProtocolHeaders(protocol, apiKey) {
  const key = String(apiKey || '').trim()
  if (protocol === 'anthropic') {
    return {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    }
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${key}`,
  }
}

export function toAnthropicPayload({ model, messages = [], tools = [], temperature = 0.4, maxTokens = 1024, stream = false }) {
  const systemParts = []
  const converted = []

  const pushMessage = (role, contentBlocks) => {
    const prev = converted.at(-1)
    if (prev && prev.role === role && role === 'user') {
      const prevArr = Array.isArray(prev.content) ? prev.content : [{ type: 'text', text: String(prev.content || '') }]
      const nextArr = Array.isArray(contentBlocks) ? contentBlocks : [{ type: 'text', text: String(contentBlocks || '') }]
      prev.content = [...prevArr, ...nextArr]
      return
    }
    converted.push({ role, content: contentBlocks })
  }

  for (const m of messages) {
    if (!m) continue
    if (m.role === 'system') {
      if (m.content) systemParts.push(String(m.content))
      continue
    }
    if (m.role === 'user') {
      pushMessage('user', String(m.content ?? ''))
      continue
    }
    if (m.role === 'assistant') {
      if (Array.isArray(m.tool_calls) && m.tool_calls.length) {
        const blocks = []
        if (m.content) blocks.push({ type: 'text', text: String(m.content) })
        for (const tc of m.tool_calls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id || `toolu_${blocks.length}`,
            name: tc.function?.name || '',
            input: safeJsonParse(tc.function?.arguments || '{}', {}),
          })
        }
        pushMessage('assistant', blocks)
      } else {
        pushMessage('assistant', String(m.content ?? ''))
      }
      continue
    }
    if (m.role === 'tool') {
      pushMessage('user', [{
        type: 'tool_result',
        tool_use_id: m.tool_call_id,
        content: String(m.content ?? ''),
      }])
    }
  }

  const payload = {
    model: model || 'claude-sonnet-4-5',
    max_tokens: maxTokens,
    messages: converted,
    ...(typeof temperature === 'number' ? { temperature } : {}),
    ...(stream ? { stream: true } : {}),
  }
  if (systemParts.length) payload.system = systemParts.join('\n\n')
  if (Array.isArray(tools) && tools.length) {
    payload.tools = tools.map(t => ({
      name: t.function?.name || t.name,
      description: t.function?.description || t.description || '',
      input_schema: t.function?.parameters || t.input_schema || { type: 'object', properties: {} },
    }))
  }
  return payload
}

export function fromAnthropicResponse(data) {
  const blocks = Array.isArray(data?.content) ? data.content : []
  if (!blocks.length) return null
  const textParts = []
  const toolCalls = []
  for (const b of blocks) {
    if (b?.type === 'text' && typeof b.text === 'string') {
      textParts.push(b.text)
    } else if (b?.type === 'tool_use') {
      toolCalls.push({
        id: b.id || `call_${toolCalls.length}`,
        type: 'function',
        function: {
          name: b.name || '',
          arguments: JSON.stringify(b.input ?? {}),
        },
      })
    }
  }
  return {
    role: 'assistant',
    content: textParts.join('') || null,
    ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
  }
}

export async function readOpenAiSseMessage(res, onDelta) {
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let reasoningContent = ''
  const toolMap = new Map()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''
    for (const raw of lines) {
      const line = raw.trim()
      if (!line.startsWith('data:')) continue
      const dataStr = line.slice(5).trim()
      if (!dataStr || dataStr === '[DONE]') continue
      let chunk
      try { chunk = JSON.parse(dataStr) } catch { continue }
      const delta = chunk?.choices?.[0]?.delta
      if (!delta) continue
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
        reasoningContent += delta.reasoning_content
      }
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content
        onDelta?.(delta.content, content)
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0
          if (!toolMap.has(idx)) {
            toolMap.set(idx, {
              id: tc.id || `call_${idx}`,
              type: 'function',
              function: { name: '', arguments: '' },
            })
          }
          const entry = toolMap.get(idx)
          if (tc.id) entry.id = tc.id
          if (tc.function?.name) entry.function.name += tc.function.name
          if (tc.function?.arguments) entry.function.arguments += tc.function.arguments
        }
      }
    }
  }

  const toolCalls = [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
  return {
    role: 'assistant',
    content: content || null,
    ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
    ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
  }
}

export async function readAnthropicSseMessage(res, onDelta) {
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  const blockMap = new Map()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''
    for (const raw of lines) {
      const line = raw.trim()
      if (!line.startsWith('data:')) continue
      const dataStr = line.slice(5).trim()
      if (!dataStr || dataStr === '[DONE]') continue
      let evt
      try { evt = JSON.parse(dataStr) } catch { continue }
      if (evt.type === 'error') {
        throw new Error(evt.error?.message || 'Anthropic stream error')
      }
      if (evt.type === 'content_block_start' && evt.content_block) {
        const idx = evt.index ?? blockMap.size
        const blk = evt.content_block
        if (blk.type === 'text') {
          blockMap.set(idx, { type: 'text' })
          if (blk.text) {
            content += blk.text
            onDelta?.(blk.text, content)
          }
        } else if (blk.type === 'tool_use') {
          blockMap.set(idx, {
            type: 'tool_use',
            id: blk.id || `call_${idx}`,
            name: blk.name || '',
            inputJson: '',
          })
        }
      } else if (evt.type === 'content_block_delta' && evt.delta) {
        const idx = evt.index ?? 0
        if (evt.delta.type === 'text_delta' && typeof evt.delta.text === 'string') {
          content += evt.delta.text
          onDelta?.(evt.delta.text, content)
        } else if (evt.delta.type === 'input_json_delta' && typeof evt.delta.partial_json === 'string') {
          const entry = blockMap.get(idx)
          if (entry && entry.type === 'tool_use') {
            entry.inputJson += evt.delta.partial_json
          }
        }
      }
    }
  }

  const toolCalls = [...blockMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v)
    .filter(v => v.type === 'tool_use')
    .map(v => ({
      id: v.id,
      type: 'function',
      function: {
        name: v.name,
        arguments: v.inputJson || '{}',
      },
    }))

  return {
    role: 'assistant',
    content: content || null,
    ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
  }
}

export async function fetchWithProxyFallback({
  endpoint,
  apiKey,
  proxyUrl,
  payload,
  protocol = 'openai',
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const explicitProxy = String(proxyUrl || '').trim()
  const directHeaders = buildProtocolHeaders(protocol, apiKey)
  const makeDirectOpts = () => ({
    method: 'POST',
    headers: directHeaders,
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  })
  const makeProxyOpts = () => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: endpoint,
      ...(protocol === 'openai'
        ? { authorization: `Bearer ${String(apiKey || '').trim()}` }
        : {
          headers: {
            'x-api-key': String(apiKey || '').trim(),
            'anthropic-version': '2023-06-01',
          },
        }),
      payload,
    }),
    ...(signal ? { signal } : {}),
  })

  if (explicitProxy) {
    return await fetchImpl(explicitProxy, makeProxyOpts())
  }

  try {
    return await fetchImpl(endpoint, makeDirectOpts())
  } catch (err) {
    if (err?.name === 'AbortError' || err?.name === 'PermissionError') throw err
    // Auto-fallback to local DSH server proxy when browser CORS blocks direct fetch
    try {
      const proxyRes = await fetchImpl('/hello84/proxy', makeProxyOpts())
      if (proxyRes && proxyRes.status !== 404 && proxyRes.status !== 405) {
        return proxyRes
      }
    } catch {
      // Ignore fallback error and surface original failure
    }
    throw err
  }
}

export async function requestChatCompletion({
  config,
  messages,
  tools = [],
  temperature = 0.4,
  maxTokens = 1024,
  stream = false,
  onDelta,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const protocol = resolveProtocol(config)
  const endpoint = buildEndpoint(config, protocol)
  const payload = protocol === 'anthropic'
    ? toAnthropicPayload({
      model: config.model || LLM_PROVIDERS.anthropic.defaultModel,
      messages,
      tools,
      temperature,
      maxTokens,
      stream,
    })
    : {
      model: config.model || DEFAULT_SIDECAR_CONFIG.model,
      messages,
      ...(tools.length ? { tools } : {}),
      temperature,
      ...(maxTokens ? { max_tokens: maxTokens } : {}),
      ...(stream ? { stream: true } : {}),
    }

  const res = await fetchWithProxyFallback({
    endpoint,
    apiKey: config.apiKey,
    proxyUrl: config.proxyUrl,
    payload,
    protocol,
    fetchImpl,
    signal,
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 180)}`)
  }

  const contentType = res.headers?.get?.('content-type') || ''
  if (stream && res.body && contentType.includes('text/event-stream')) {
    const msg = protocol === 'anthropic'
      ? await readAnthropicSseMessage(res, onDelta)
      : await readOpenAiSseMessage(res, onDelta)
    return { msg, protocol }
  }

  const data = await res.json()
  const msg = protocol === 'anthropic'
    ? fromAnthropicResponse(data)
    : data?.choices?.[0]?.message
  if (msg?.content && stream) onDelta?.(msg.content, msg.content)
  return { msg, protocol }
}
