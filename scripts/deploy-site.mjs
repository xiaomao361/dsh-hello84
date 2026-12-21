import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const target = process.env.H84_REGISTRY_SSH || 'zhouwei@121.41.214.244'
const remoteDir = process.env.H84_REGISTRY_DIR || '/srv/h84-registry'
const siteUrl = process.env.H84_SITE_PUBLIC_URL || 'https://h84.zhou-wei.com/'
const regUrl = process.env.H84_REGISTRY_PUBLIC_URL || 'https://h84.zhou-wei.com/registry.json'

console.log('1) Building standalone live playground dist/site-index.html ...')
execFileSync('node', ['scripts/build-site.mjs'], { cwd: project, stdio: 'inherit' })

console.log(`2) Uploading dist/site-index.html -> ${target}:${remoteDir}/index.html ...`)
execFileSync(
  'sh',
  [
    '-c',
    `cat dist/site-index.html | ssh ${target} "cat > ${remoteDir}/index.html.tmp && mv ${remoteDir}/index.html.tmp ${remoteDir}/index.html"`,
  ],
  { cwd: project, stdio: 'inherit' },
)

console.log(`3) Verifying ${siteUrl} and ${regUrl} ...`)
const [siteResp, regResp] = await Promise.all([
  fetch(`${siteUrl}?t=${Date.now()}`),
  fetch(`${regUrl}?t=${Date.now()}`),
])
if (!siteResp.ok) throw new Error(`Site HTTP ${siteResp.status}`)
const siteHtml = await siteResp.text()
if (!siteHtml.includes('__hello84Site')) {
  throw new Error('Live index.html missing __hello84Site live bundle')
}
if (!regResp.ok) throw new Error(`Registry HTTP ${regResp.status}`)
const reg = await regResp.json()
console.log(`   [OK] Live site verified (${(siteHtml.length / 1024).toFixed(1)} KB), registry untouched (${reg.apps?.length} apps @ ${reg.updatedAt})`)
