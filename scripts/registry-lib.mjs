import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { OFFICIAL_SOFTDISK_CATALOG, compareVersions } from '../src/kernel/store-catalog.js'
import { validateH84Manifest } from '../src/kernel/apps.js'

export function bumpSemver(version, level = 'patch') {
  const parts = String(version || '1.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map(n => parseInt(n, 10) || 0)
  while (parts.length < 3) parts.push(0)
  if (level === 'major') return `${parts[0] + 1}.0.0`
  if (level === 'minor') return `${parts[0]}.${parts[1] + 1}.0`
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
}

export function validateInlineScripts(html, label = 'app') {
  const src = String(html || '')
  const re = /<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi
  let m
  let idx = 0
  while ((m = re.exec(src)) !== null) {
    idx++
    const body = m[1].trim()
    if (!body) continue
    try {
      new Function(body)
    } catch (err) {
      return { ok: false, error: `${label} inline <script #${idx}> syntax error: ${err.message}` }
    }
  }
  return { ok: true }
}

export function validateRegistryPackage(pkg, sourceLabel = 'package') {
  if (!pkg || typeof pkg !== 'object') {
    return { ok: false, error: `${sourceLabel}: package must be a JSON object` }
  }
  if (pkg.format && pkg.format !== 'h84-package/v1') {
    return { ok: false, error: `${sourceLabel}: unsupported format "${pkg.format}"` }
  }
  const check = validateH84Manifest(pkg.manifest)
  if (!check.ok) {
    return { ok: false, error: `${sourceLabel}: ${check.error}` }
  }
  const html = String(pkg.html || '').trim()
  if (!html) {
    return { ok: false, error: `${sourceLabel}: html cannot be empty` }
  }
  if (html.length > 512 * 1024) {
    return { ok: false, error: `${sourceLabel}: html exceeds 512KB limit` }
  }
  const scriptCheck = validateInlineScripts(html, check.manifest.id)
  if (!scriptCheck.ok) return scriptCheck

  const { updatedAt: _ignored, ...cleanManifest } = check.manifest
  return {
    ok: true,
    manifest: cleanManifest,
    html,
  }
}

export async function loadDropPackages(dropsDir) {
  let files = []
  try {
    files = await readdir(dropsDir)
  } catch {
    return []
  }
  const pkgs = []
  for (const name of files.sort()) {
    if (!name.endsWith('.h84.json')) continue
    const fullPath = join(dropsDir, name)
    const raw = await readFile(fullPath, 'utf8')
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch (err) {
      throw new Error(`Invalid JSON in drops/${name}: ${err.message}`)
    }
    const checked = validateRegistryPackage(parsed, `drops/${name}`)
    if (!checked.ok) throw new Error(checked.error)
    pkgs.push({
      manifest: checked.manifest,
      html: checked.html,
      source: `drops/${name}`,
    })
  }
  return pkgs
}

export function mergeBuiltInAndDrops(builtInCatalog, dropPackages) {
  const byId = new Map()
  const order = []

  for (const app of builtInCatalog) {
    const checked = validateRegistryPackage({ format: 'h84-package/v1', manifest: app, html: app.html }, `built-in:${app.id}`)
    if (!checked.ok) throw new Error(checked.error)
    byId.set(checked.manifest.id, { manifest: checked.manifest, html: checked.html, source: 'built-in' })
    order.push(checked.manifest.id)
  }

  for (const drop of dropPackages) {
    const id = drop.manifest.id
    const existing = byId.get(id)
    if (!existing) {
      byId.set(id, drop)
      order.push(id)
    } else if (compareVersions(drop.manifest.version, existing.manifest.version) >= 0) {
      byId.set(id, drop)
    }
  }

  return order.map(id => byId.get(id))
}

export async function buildRegistryFiles({
  registryDir,
  dropsDir = join(registryDir, 'drops'),
  builtInCatalog = OFFICIAL_SOFTDISK_CATALOG,
} = {}) {
  const appsDir = join(registryDir, 'apps')
  const drops = await loadDropPackages(dropsDir)
  const merged = mergeBuiltInAndDrops(builtInCatalog, drops)

  await mkdir(appsDir, { recursive: true })
  const expectedFiles = new Set()
  const entries = []

  for (const item of merged) {
    const pkg = {
      format: 'h84-package/v1',
      manifest: item.manifest,
      html: item.html,
    }
    const fileName = `${item.manifest.id}.h84.json`
    expectedFiles.add(fileName)
    const serialized = JSON.stringify(pkg, null, 2) + '\n'
    const sha256 = createHash('sha256').update(serialized, 'utf8').digest('hex')
    await writeFile(join(appsDir, fileName), serialized, 'utf8')

    entries.push({
      ...item.manifest,
      sha256,
      source: item.source === 'built-in' ? 'official' : 'drop',
      // Relative URL with version query so Electron/browser HTTP caches never serve stale .h84.json on hot-update
      url: `./apps/${fileName}?v=${encodeURIComponent(item.manifest.version)}`,
    })
  }

  // Clean stale generated files in registry/apps/
  for (const existing of await readdir(appsDir)) {
    if (existing.endsWith('.h84.json') && !expectedFiles.has(existing)) {
      await rm(join(appsDir, existing), { force: true })
    }
  }

  const registry = {
    schema: 'h84-registry/v1',
    name: "Hello '84 Official SoftDisk Registry",
    updatedAt: new Date().toISOString(),
    apps: entries,
  }

  await writeFile(join(registryDir, 'registry.json'), JSON.stringify(registry, null, 2) + '\n', 'utf8')
  return { registry, dropsCount: drops.length }
}
