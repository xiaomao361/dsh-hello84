import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistryFiles, bumpSemver, validateRegistryPackage } from './registry-lib.mjs'

const args = process.argv.slice(2)
let fileArg = ''
let bumpLevel = ''
let shouldDeploy = false

for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--deploy') {
    shouldDeploy = true
  } else if (a === '--bump') {
    bumpLevel = args[++i] || 'patch'
  } else if (a.startsWith('--bump=')) {
    bumpLevel = a.slice(7) || 'patch'
  } else if (!a.startsWith('-')) {
    fileArg = a
  }
}

if (!fileArg) {
  console.error('Usage: npm run registry:add -- <path/to/app.h84.json> [--bump patch|minor|major] [--deploy]')
  process.exit(1)
}

const projectDir = fileURLToPath(new URL('../', import.meta.url))
const registryDir = join(projectDir, 'registry')
const dropsDir = join(registryDir, 'drops')

const raw = await readFile(resolve(fileArg), 'utf8')
const parsed = JSON.parse(raw)
const checked = validateRegistryPackage(parsed, fileArg)
if (!checked.ok) {
  console.error(`Validation failed: ${checked.error}`)
  process.exit(1)
}

const manifest = { ...checked.manifest }
if (bumpLevel) {
  const nextVer = bumpSemver(manifest.version, bumpLevel)
  console.log(`Bumping ${manifest.id}: v${manifest.version} -> v${nextVer}`)
  manifest.version = nextVer
}

await mkdir(dropsDir, { recursive: true })
const dropPath = join(dropsDir, `${manifest.id}.h84.json`)
const pkg = {
  format: 'h84-package/v1',
  manifest,
  html: checked.html,
}
await writeFile(dropPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
console.log(`Saved drop-in floppy: ${dropPath}`)

const { registry } = await buildRegistryFiles({ registryDir })
console.log(`Rebuilt registry.json (${registry.apps.length} apps, updatedAt=${registry.updatedAt})`)

if (shouldDeploy) {
  execFileSync('node', ['scripts/deploy-registry.mjs'], { cwd: projectDir, stdio: 'inherit' })
}
