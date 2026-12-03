import { sound } from '../sound.js'
import { getPrefs } from '../prefs.js'
import { getLang, t } from '../i18n.js'

const STORAGE_KEY = 'scrapbook.v1'
const MAX_ITEMS = 60

function makeId() {
  return `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function defaultItems() {
  return [
    {
      id: 'sb_seed_prompt',
      title: 'Sharp Code Review Prompt',
      body: 'Review this diff like a staff engineer: point out edge cases, security/privacy gaps, and unnecessary complexity in concise bullet points.',
      kind: 'prompt',
      sourceUrl: '',
      pinned: true,
      createdAt: Date.now() - 60000,
    },
    {
      id: 'sb_seed_tip',
      title: "Welcome to Scrapbook '84",
      body: 'Collect prompts, code snippets, selections, and links across DSH sessions. Click "Fill" to inject straight into the host composer.',
      kind: 'clip',
      sourceUrl: '',
      pinned: false,
      createdAt: Date.now() - 120000,
    },
  ]
}

export function createScrapbookStore(win) {
  const prefs = getPrefs(win)
  const listeners = new Set()

  function load() {
    const raw = prefs.get(STORAGE_KEY)
    if (Array.isArray(raw) && raw.length) {
      return raw.filter(x => x && typeof x.body === 'string').slice(0, MAX_ITEMS)
    }
    return defaultItems()
  }

  let items = load()

  function sortItems(list) {
    return [...list].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
      return (b.createdAt || 0) - (a.createdAt || 0)
    })
  }

  function emit() {
    const snap = getSnapshot()
    for (const fn of listeners) {
      try { fn(snap) } catch {}
    }
  }

  function save() {
    items = sortItems(items).slice(0, MAX_ITEMS)
    prefs.set(STORAGE_KEY, items)
    emit()
  }

  function getSnapshot() {
    return { items: sortItems(items) }
  }

  function add({ title = '', body = '', kind = 'clip', sourceUrl = '', pinned = false } = {}) {
    const cleanBody = String(body || '').trim()
    if (!cleanBody) return null
    const cleanTitle = String(title || '').trim() || cleanBody.split('\n')[0].slice(0, 42)
    const entry = {
      id: makeId(),
      title: cleanTitle.slice(0, 64),
      body: cleanBody.slice(0, 4000),
      kind: ['prompt', 'code', 'link', 'clip'].includes(kind) ? kind : 'clip',
      sourceUrl: String(sourceUrl || '').slice(0, 300),
      pinned: Boolean(pinned),
      createdAt: Date.now(),
    }
    items.unshift(entry)
    save()
    return entry
  }

  function remove(id) {
    const next = items.filter(x => x.id !== id)
    if (next.length === items.length) return false
    items = next
    save()
    return true
  }

  function togglePin(id) {
    const target = items.find(x => x.id === id)
    if (!target) return false
    target.pinned = !target.pinned
    save()
    return true
  }

  const unsubPrefs = prefs.subscribe(key => {
    if (key !== STORAGE_KEY) return
    const next = load()
    if (JSON.stringify(next) !== JSON.stringify(items)) {
      items = next
      emit()
    }
  })

  return {
    getSnapshot,
    add,
    remove,
    togglePin,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    destroy() {
      unsubPrefs?.()
      listeners.clear()
    },
  }
}

export function renderScrapbookApp(doc, { win, bridge, scrapbookStore, openSidecarWithPrompt, notify }) {
  const store = scrapbookStore || createScrapbookStore(win)
  const lang = getLang(win)
  const tr = (key, ...args) => t(lang, 'scrapbook', key, ...args)

  let activeKind = 'all'
  let query = ''
  let showComposer = false

  const root = doc.createElement('div')
  root.className = 'h84-sb'
  root.innerHTML = `
    <div class="h84-app-bar">
      <button type="button" class="h84-btn-sm" data-act="grab-sel">${tr('grabSel')}</button>
      <button type="button" class="h84-btn-sm" data-act="grab-link">${tr('grabLink')}</button>
      <button type="button" class="h84-btn-sm" data-act="toggle-new">${tr('newBtn')}</button>
    </div>
    <div class="h84-sb-composer" data-composer hidden>
      <div class="h84-sb-row">
        <input type="text" class="h84-input" data-new-title placeholder="${tr('titlePh')}">
        <select class="h84-select" data-new-kind>
          <option value="prompt">${tr('kindPrompt')}</option>
          <option value="code">${tr('kindCode')}</option>
          <option value="clip">${tr('kindClip')}</option>
          <option value="link">${tr('kindLink')}</option>
        </select>
      </div>
      <textarea class="h84-sb-textarea" data-new-body rows="3" placeholder="${tr('bodyPh')}"></textarea>
      <div class="h84-app-bar">
        <button type="button" class="h84-btn-sm" data-act="save-new">${tr('saveBtn')}</button>
        <button type="button" class="h84-btn-sm" data-act="cancel-new">${tr('cancelBtn')}</button>
      </div>
    </div>
    <div class="h84-sb-filter">
      <input type="text" class="h84-input" data-search placeholder="${tr('searchPh')}">
      <select class="h84-select" data-kind>
        <option value="all">${tr('kindAll')}</option>
        <option value="prompt">${tr('kindPrompt')}</option>
        <option value="code">${tr('kindCode')}</option>
        <option value="link">${tr('kindLink')}</option>
        <option value="clip">${tr('kindClip')}</option>
      </select>
    </div>
    <div class="h84-sb-list" data-list></div>
  `

  const composerEl = root.querySelector('[data-composer]')
  const titleIn = root.querySelector('[data-new-title]')
  const kindIn = root.querySelector('[data-new-kind]')
  const bodyIn = root.querySelector('[data-new-body]')
  const searchIn = root.querySelector('[data-search]')
  const kindSel = root.querySelector('[data-kind]')
  const listEl = root.querySelector('[data-list]')

  function kindTag(k) {
    if (k === 'prompt') return tr('kindPrompt')
    if (k === 'code') return tr('kindCode')
    if (k === 'link') return tr('kindLink')
    return tr('kindClip')
  }

  function render() {
    const snap = store.getSnapshot()
    const q = query.trim().toLowerCase()
    const filtered = snap.items.filter(item => {
      if (activeKind !== 'all' && item.kind !== activeKind) return false
      if (!q) return true
      return (item.title + '\n' + item.body + '\n' + item.sourceUrl).toLowerCase().includes(q)
    })

    listEl.replaceChildren()
    if (!filtered.length) {
      const empty = doc.createElement('div')
      empty.className = 'h84-empty'
      empty.textContent = tr('empty')
      listEl.append(empty)
      return
    }

    for (const item of filtered) {
      const card = doc.createElement('div')
      card.className = 'h84-sb-card'

      const head = doc.createElement('div')
      head.className = 'h84-sb-head'
      let hostLabel = ''
      if (item.sourceUrl) {
        try { hostLabel = ` · ${new URL(item.sourceUrl).hostname}` } catch {}
      }
      head.textContent = `${item.pinned ? '★ ' : ''}[${kindTag(item.kind)}] ${item.title}${hostLabel}`

      const body = doc.createElement('pre')
      body.className = 'h84-sb-body'
      body.textContent = item.body.length > 260 ? `${item.body.slice(0, 260)}…` : item.body

      const acts = doc.createElement('div')
      acts.className = 'h84-il-acts'
      acts.innerHTML = `
        <button type="button" class="h84-btn-sm" data-item-act="copy" data-id="${item.id}">${tr('btnCopy')}</button>
        <button type="button" class="h84-btn-sm" data-item-act="fill" data-id="${item.id}">${tr('btnFill')}</button>
        <button type="button" class="h84-btn-sm" data-item-act="chat" data-id="${item.id}">${tr('btnChat')}</button>
        <button type="button" class="h84-btn-sm" data-item-act="pin" data-id="${item.id}">${item.pinned ? '★' : '☆'}</button>
        <button type="button" class="h84-btn-sm" data-item-act="del" data-id="${item.id}">×</button>
      `

      card.append(head, body, acts)
      listEl.append(card)
    }
  }

  const unsub = store.subscribe(render)
  render()

  searchIn.addEventListener('input', () => {
    query = searchIn.value
    render()
  })

  kindSel.addEventListener('change', () => {
    sound.click(win)
    activeKind = kindSel.value
    render()
  })

  root.addEventListener('click', async e => {
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act) {
      sound.click(win)
      if (act === 'toggle-new') {
        showComposer = !showComposer
        composerEl.hidden = !showComposer
        if (showComposer) bodyIn.focus()
        return
      }
      if (act === 'cancel-new') {
        showComposer = false
        composerEl.hidden = true
        return
      }
      if (act === 'save-new') {
        const body = bodyIn.value.trim()
        if (!body) return
        store.add({
          title: titleIn.value.trim(),
          body,
          kind: kindIn.value,
          sourceUrl: String(win?.location?.href || ''),
        })
        titleIn.value = ''
        bodyIn.value = ''
        showComposer = false
        composerEl.hidden = true
        notify?.(tr('saved'))
        return
      }
      if (act === 'grab-sel') {
        const sel = String(win?.getSelection?.()?.toString?.() || '').trim()
        if (!sel) {
          notify?.(tr('noSel'))
          return
        }
        store.add({
          title: win?.document?.title || bridge?.getSnapshot?.().sessionTitle || 'Selection',
          body: sel,
          kind: 'clip',
          sourceUrl: String(win?.location?.href || ''),
        })
        notify?.(tr('savedSel'))
        return
      }
      if (act === 'grab-link') {
        const url = String(win?.location?.href || '').trim()
        const title = String(bridge?.getSnapshot?.().sessionTitle || win?.document?.title || url).trim()
        store.add({
          title,
          body: `${title}\n${url}`,
          kind: 'link',
          sourceUrl: url,
        })
        notify?.(tr('savedLink'))
        return
      }
    }

    const btn = e.target.closest('[data-item-act]')
    if (!btn) return
    sound.click(win)
    const id = btn.dataset.id
    const itemAct = btn.dataset.itemAct
    const item = store.getSnapshot().items.find(x => x.id === id)
    if (!item) return

    if (itemAct === 'copy') {
      try {
        await win.navigator?.clipboard?.writeText?.(item.body)
        notify?.(tr('copied'))
      } catch {
        notify?.(tr('noClip'))
      }
    } else if (itemAct === 'fill') {
      const ok = bridge?.fillHostDraft?.(item.body, { replace: false })
      notify?.(ok ? tr('filled') : tr('noInput'))
    } else if (itemAct === 'chat') {
      openSidecarWithPrompt?.(item.body, { autoSend: false })
    } else if (itemAct === 'pin') {
      store.togglePin(id)
    } else if (itemAct === 'del') {
      store.remove(id)
    }
  })

  return {
    element: root,
    destroy() {
      unsub?.()
      if (!scrapbookStore) store.destroy()
    },
  }
}
