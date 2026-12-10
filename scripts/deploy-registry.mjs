import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const target = process.env.H84_REGISTRY_SSH || 'zhouwei@121.41.214.244'
const remoteDir = process.env.H84_REGISTRY_DIR || '/srv/h84-registry'

console.log('1) Rebuilding registry/ from catalog...')
execFileSync('node', ['scripts/build-registry.mjs'], { cwd: project, stdio: 'inherit' })

console.log(`2) Syncing registry/ -> ${target}:${remoteDir} ...`)
execFileSync('sh', ['-c', `tar -czf - -C registry . | ssh ${target} "mkdir -p ${remoteDir} && tar -xzf - -C ${remoteDir}"`], {
  cwd: project,
  stdio: 'inherit',
})
console.log('Done! Live at https://h84.zhou-wei.com/registry.json')
