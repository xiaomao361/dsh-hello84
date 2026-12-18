// Hello '84 OS Microkernel entry point
import { createKernelVfs } from './vfs.js'
import { createAppRegistry } from './apps.js'
import { createProcManager } from './wasi-worker.js'

const MAX_IPC_BYTES = 262144

function createKernelIpc() {
  const listeners = new Set()
  return {
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    emit(topic, payload = null, from = 'system') {
      const cleanTopic = String(topic || '').trim()
      if (!cleanTopic || cleanTopic.length > 64) {
        throw new Error('IPC topic must be 1-64 characters')
      }
      const serialized = JSON.stringify(payload === undefined ? null : payload)
      if (serialized.length > MAX_IPC_BYTES) {
        throw new Error('IPC payload exceeds 256 KB limit')
      }
      const cloned = JSON.parse(serialized)
      const msg = { topic: cleanTopic, payload: cloned, from: String(from || 'system') }
      for (const fn of listeners) {
        try { fn(msg) } catch {}
      }
      return true
    },
  }
}

function createKernelClipboard(win) {
  let buffer = ''
  return {
    async readText() {
      return buffer
    },
    async writeText(text) {
      buffer = String(text ?? '').slice(0, MAX_IPC_BYTES)
      try {
        await win?.navigator?.clipboard?.writeText?.(buffer)
      } catch {}
      return true
    },
  }
}

export function createHello84Kernel(win = globalThis.window) {
  const vfs = createKernelVfs(win)
  const apps = createAppRegistry(vfs)
  const proc = createProcManager(win, vfs)
  const ipc = createKernelIpc()
  const clipboard = createKernelClipboard(win)
  return { vfs, apps, proc, ipc, clipboard }
}
