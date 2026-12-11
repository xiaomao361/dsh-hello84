import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildRegistryFiles } from './registry-lib.mjs'

const project = fileURLToPath(new URL('../', import.meta.url))
const registryDir = fileURLToPath(new URL('../registry', import.meta.url))
const target = process.env.H84_REGISTRY_SSH || 'zhouwei@121.41.214.244'
const remoteDir = process.env.H84_REGISTRY_DIR || '/srv/h84-registry'
const publicUrl = process.env.H84_REGISTRY_PUBLIC_URL || 'https://h84.zhou-wei.com/registry.json'

console.log('1) Validating & rebuilding registry/ (built-in + drops)...')
const { registry, dropsCount } = await buildRegistryFiles({ registryDir })
console.log(`   -> ${registry.apps.length} apps ready (${dropsCount} drop-ins), updatedAt=${registry.updatedAt}`)

console.log(`2) Syncing registry.json & apps/ -> ${target}:${remoteDir} ...`)
execFileSync(
  'sh',
  [
    '-c',
    `tar -czf - -C registry registry.json apps | ssh ${target} "mkdir -p ${remoteDir}/apps && rm -f ${remoteDir}/apps/*.h84.json && tar -xzf - -C ${remoteDir}"`,
  ],
  { cwd: project, stdio: 'inherit' }
)

console.log(`3) Verifying live endpoint ${publicUrl} ...`)
try {
  const resp = await fetch(`${publicUrl}?t=${Date.now()}`)
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
  const live = await resp.json()
  if (live.updatedAt !== registry.updatedAt || live.apps?.length !== registry.apps.length) {
    console.warn(
      `   [WARN] Live registry mismatch: expected ${registry.apps.length} apps @ ${registry.updatedAt}, got ${live.apps?.length} @ ${live.updatedAt}`
    )
  } else {
    console.log(`   [OK] Verified live: ${live.apps.length} apps @ ${live.updatedAt}`)
  }
} catch (err) {
  console.warn(`   [WARN] Post-deploy live check failed: ${err?.message || err}`)
}
