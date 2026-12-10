// Hello '84 OS Microkernel entry point
import { createKernelVfs } from './vfs.js'
import { createAppRegistry } from './apps.js'
import { createProcManager } from './wasi-worker.js'

export function createHello84Kernel(win = globalThis.window) {
  const vfs = createKernelVfs(win)
  const apps = createAppRegistry(vfs)
  const proc = createProcManager(win, vfs)
  return { vfs, apps, proc }
}
