import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { OFFICIAL_SOFTDISK_CATALOG } from '../src/kernel/store-catalog.js'

const rootDir = fileURLToPath(new URL('../', import.meta.url))
const registryDir = new URL('../registry/', import.meta.url)
const appsDir = new URL('../registry/apps/', import.meta.url)

await mkdir(appsDir, { recursive: true })

const entries = []
for (const app of OFFICIAL_SOFTDISK_CATALOG) {
  const manifest = {
    schema: 'h84/v1',
    id: app.id,
    name: app.name,
    version: app.version || '1.0.0',
    icon: app.icon || 'floppy',
    description: app.description || '',
    permissions: app.permissions || ['ui'],
    fileTypes: app.fileTypes || [],
    width: app.width || 340,
    height: app.height || 300,
  }
  const pkg = {
    format: 'h84-package/v1',
    manifest,
    html: app.html,
  }
  const fileName = `${app.id}.h84.json`
  await writeFile(new URL(fileName, appsDir), JSON.stringify(pkg, null, 2) + '\n', 'utf8')

  entries.push({
    ...manifest,
    // Relative URL so the exact same registry/ tree works on any mirror (self-hosted CN domain, jsDelivr, GitHub Raw)
    url: `./apps/${fileName}`,
  })
}

const registry = {
  schema: 'h84-registry/v1',
  name: "Hello '84 Official SoftDisk Registry",
  updatedAt: new Date().toISOString(),
  apps: entries,
}

await writeFile(new URL('registry.json', registryDir), JSON.stringify(registry, null, 2) + '\n', 'utf8')
console.log(`Generated ${entries.length} .h84 packages in ${rootDir}registry/`)
