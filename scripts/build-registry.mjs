import { fileURLToPath } from 'node:url'
import { buildRegistryFiles } from './registry-lib.mjs'

const registryDir = fileURLToPath(new URL('../registry', import.meta.url))
const { registry, dropsCount } = await buildRegistryFiles({ registryDir })
console.log(
  `Generated ${registry.apps.length} .h84 packages (${dropsCount} from registry/drops/) in ${registryDir}`
)
