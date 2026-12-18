// Hello '84 OS .h84 App Package Registry & Validator
// Each installed app lives in /apps/<id>/manifest.json and /apps/<id>/index.html

const APP_ID_RE = /^[a-z0-9][a-z0-9-]{1,31}$/
const RESERVED_IDS = new Set([
  'mini-dsh', 'innerlife', 'terminal', 'finder', 'store', 'softdisk',
  'devkit', 'settings', 'notepad', 'scrapbook', 'floppy', 'alarm',
  'macpaint', 'minesweeper', 'calculator', 'system', 'kernel',
])

export const ALLOWED_PERMISSIONS = new Set([
  'fs:home',
  'ai',
  'net',
  'host:read',
  'host:write',
  'proc',
  'ui',
])

export function validateH84Manifest(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Manifest must be an object' }
  }
  const id = String(raw.id || '').trim().toLowerCase()
  if (!APP_ID_RE.test(id)) {
    return { ok: false, error: 'Invalid app id (use 2-32 lowercase letters, digits, hyphens)' }
  }
  if (RESERVED_IDS.has(id)) {
    return { ok: false, error: `App id "${id}" is reserved by built-in ROM apps` }
  }
  const name = String(raw.name || id).trim().slice(0, 28)
  if (!name) return { ok: false, error: 'App name is required' }

  const version = String(raw.version || '0.1.0').trim().slice(0, 16)
  const description = String(raw.description || '').trim().slice(0, 160)
  const width = Math.max(220, Math.min(540, Number(raw.width) || 340))
  const height = Math.max(180, Math.min(460, Number(raw.height) || 300))
  const icon = typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim().slice(0, 8192) : 'floppy'

  const rawPerms = Array.isArray(raw.permissions) ? raw.permissions : ['fs:home', 'ui']
  const permissions = [...new Set(rawPerms.map(p => String(p || '').trim()).filter(p => ALLOWED_PERMISSIONS.has(p)))]
  if (!permissions.includes('ui')) permissions.push('ui')

  const rawTypes = Array.isArray(raw.fileTypes) ? raw.fileTypes : []
  const fileTypes = [...new Set(
    rawTypes
      .map(t => String(t || '').trim().toLowerCase())
      .filter(t => /^\.[a-z0-9]{1,12}$/.test(t))
  )]

  return {
    ok: true,
    manifest: {
      schema: 'h84/v1',
      id,
      name,
      version,
      description,
      width,
      height,
      icon,
      permissions,
      fileTypes,
      updatedAt: Date.now(),
    },
  }
}

export function createAppRegistry(vfs) {
  const listeners = new Set()
  const runtimeErrors = new Map() // appId -> { message, ts }

  function emit(event) {
    for (const fn of listeners) {
      try { fn(event) } catch {}
    }
  }

  return {
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },

    recordError(appId, message) {
      const entry = { message: String(message || 'Unknown error'), ts: Date.now() }
      runtimeErrors.set(appId, entry)
      emit({ type: 'error', appId, error: entry })
    },

    clearError(appId) {
      runtimeErrors.delete(appId)
    },

    getLastError(appId) {
      return runtimeErrors.get(appId) || null
    },

    async listApps() {
      const entries = await vfs.list('/apps')
      const apps = []
      for (const entry of entries) {
        if (entry.kind !== 'directory') continue
        try {
          const raw = await vfs.readText(`/apps/${entry.name}/manifest.json`)
          const parsed = JSON.parse(raw)
          const check = validateH84Manifest({ ...parsed, id: entry.name })
          if (check.ok) {
            apps.push({
              ...check.manifest,
              updatedAt: parsed.updatedAt || check.manifest.updatedAt,
              lastError: runtimeErrors.get(entry.name) || null,
            })
          }
        } catch {}
      }
      return apps.sort((a, b) => a.name.localeCompare(b.name))
    },

    async findAppsForFile(filePath) {
      const lower = String(filePath || '').trim().toLowerCase()
      const dot = lower.lastIndexOf('.')
      if (dot < 0) return []
      const ext = lower.slice(dot)
      const apps = await this.listApps()
      return apps.filter(a => Array.isArray(a.fileTypes) && a.fileTypes.includes(ext))
    },

    async getApp(appId) {
      const id = String(appId || '').trim().toLowerCase()
      if (!APP_ID_RE.test(id)) return null
      try {
        const [manifestRaw, html] = await Promise.all([
          vfs.readText(`/apps/${id}/manifest.json`),
          vfs.readText(`/apps/${id}/index.html`),
        ])
        const parsed = JSON.parse(manifestRaw)
        const check = validateH84Manifest({ ...parsed, id })
        if (!check.ok) return null
        return {
          manifest: { ...check.manifest, updatedAt: parsed.updatedAt || check.manifest.updatedAt },
          html,
          lastError: runtimeErrors.get(id) || null,
        }
      } catch {
        return null
      }
    },

    async installApp({ manifest, html }) {
      const check = validateH84Manifest(manifest)
      if (!check.ok) return { ok: false, error: check.error }
      const body = String(html || '').trim()
      if (!body) return { ok: false, error: 'App HTML source cannot be empty' }
      if (body.length > 512 * 1024) return { ok: false, error: 'App HTML exceeds 512KB limit' }

      const id = check.manifest.id
      const existed = await vfs.exists(`/apps/${id}/manifest.json`)
      await vfs.ensureDir(`/apps/${id}`)
      await vfs.writeText(`/apps/${id}/manifest.json`, JSON.stringify(check.manifest, null, 2))
      await vfs.writeText(`/apps/${id}/index.html`, body)
      runtimeErrors.delete(id)
      emit({ type: existed ? 'updated' : 'installed', appId: id, manifest: check.manifest })
      return { ok: true, id, updated: existed, manifest: check.manifest }
    },

    async removeApp(appId) {
      const id = String(appId || '').trim().toLowerCase()
      if (!APP_ID_RE.test(id)) return { ok: false, error: 'Invalid app id' }
      const removed = await vfs.remove(`/apps/${id}`, { recursive: true })
      runtimeErrors.delete(id)
      if (removed) emit({ type: 'removed', appId: id })
      return { ok: removed, id }
    },

    async exportPackage(appId) {
      const pkg = await this.getApp(appId)
      if (!pkg) return null
      return JSON.stringify({
        format: 'h84-package/v1',
        manifest: pkg.manifest,
        html: pkg.html,
      }, null, 2)
    },

    async importPackage(rawJson) {
      let parsed
      try {
        parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson
      } catch {
        return { ok: false, error: 'Invalid .h84 package JSON' }
      }
      if (!parsed || parsed.format !== 'h84-package/v1') {
        return { ok: false, error: 'Unsupported package format (expected h84-package/v1)' }
      }
      return this.installApp({ manifest: parsed.manifest, html: parsed.html })
    },
  }
}

export function buildStarterAppHtml(name = 'Hello App') {
  const safeName = String(name).replace(/[<>&"]/g, '')
  return `<!doctype html>
<html>
<body>
  <div class="h84-stack">
    <div class="h84-row h84-between">
      <strong>${safeName}</strong>
      <button id="beep-btn">Beep</button>
    </div>
    <fieldset>
      <legend>Quick Note (/home)</legend>
      <textarea id="note" rows="4" placeholder="Write something saved in OPFS..."></textarea>
      <div class="h84-row" style="margin-top:6px;">
        <button id="save-btn" class="primary">Save</button>
        <button id="load-btn">Reload</button>
        <span id="status" class="h84-muted"></span>
      </div>
    </fieldset>
  </div>
  <script>
    const noteEl = document.getElementById('note')
    const statusEl = document.getElementById('status')
    const file = '/home/starter-note.txt'
    async function load() {
      try {
        noteEl.value = await H84.fs.read(file)
        statusEl.textContent = 'Loaded'
      } catch {
        statusEl.textContent = 'New file'
      }
    }
    document.getElementById('save-btn').onclick = async () => {
      await H84.fs.write(file, noteEl.value)
      statusEl.textContent = 'Saved!'
      H84.ui.notify('Saved to ' + file)
    }
    document.getElementById('load-btn').onclick = load
    document.getElementById('beep-btn').onclick = () => H84.ui.beep()
    load()
  </script>
</body>
</html>`
}
