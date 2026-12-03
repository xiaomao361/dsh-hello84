const PREFIX = 'dsh-hello84.'
const cache = new WeakMap()

export function createPrefs(win) {
  const memory = new Map()
  const listeners = new Set()
  let backend = null

  function storage() {
    if (backend) return null
    try {
      return win?.localStorage ?? null
    } catch {
      return null
    }
  }

  function normalizeKey(key) {
    const raw = String(key || '')
    return raw.startsWith(PREFIX) ? raw.slice(PREFIX.length) : raw
  }

  function notify(shortKey, value) {
    for (const fn of listeners) {
      try { fn(shortKey, value) } catch {}
    }
  }

  function get(key, fallback = undefined) {
    const shortKey = normalizeKey(key)
    const full = PREFIX + shortKey
    if (backend) {
      if (backend.has(full)) return backend.get(full)
      return memory.has(full) ? memory.get(full) : fallback
    }
    const store = storage()
    if (store) {
      try {
        const raw = store.getItem(full)
        if (raw !== null) return JSON.parse(raw)
      } catch {
        // ignore parse/storage errors
      }
    }
    return memory.has(full) ? memory.get(full) : fallback
  }

  function set(key, value) {
    const shortKey = normalizeKey(key)
    const full = PREFIX + shortKey
    memory.set(full, value)
    let persisted = false
    if (backend) {
      persisted = backend.set(full, value) !== false
    } else {
      const store = storage()
      if (store) {
        try {
          store.setItem(full, JSON.stringify(value))
          persisted = true
        } catch {
          persisted = false
        }
      }
    }
    notify(shortKey, value)
    return persisted
  }

  function remove(key) {
    const shortKey = normalizeKey(key)
    const full = PREFIX + shortKey
    memory.delete(full)
    if (backend) {
      backend.remove(full)
      notify(shortKey, undefined)
      return true
    }
    const store = storage()
    if (store) {
      try {
        store.removeItem(full)
        notify(shortKey, undefined)
        return true
      } catch {
        return false
      }
    }
    notify(shortKey, undefined)
    return true
  }

  function applyExternalChange(key, value, removed = false) {
    const shortKey = normalizeKey(key)
    const full = PREFIX + shortKey
    if (removed) {
      memory.delete(full)
    } else {
      memory.set(full, value)
    }
    notify(shortKey, removed ? undefined : value)
  }

  function setBackend(nextBackend) {
    backend = nextBackend || null
  }

  function subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  return { get, set, remove, subscribe, setBackend, applyExternalChange }
}

export function getPrefs(win) {
  if (!win || typeof win !== 'object') return createPrefs(null)
  if (!cache.has(win)) cache.set(win, createPrefs(win))
  return cache.get(win)
}
