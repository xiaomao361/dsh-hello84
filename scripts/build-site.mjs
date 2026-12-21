import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const options = {
  absWorkingDir: project,
  bundle: true,
  minify: true,
  loader: { '.webp': 'dataurl', '.png': 'dataurl', '.svg': 'text' },
  target: 'es2022',
  write: false,
  legalComments: 'none',
}

function mountLiveSite({ createHostBridge, mountHello84 }, css) {
  const sessions = [
    {
      id: 'demo-welcome',
      title: "Hello '84 OS 在线沙盒",
      status: 'idle',
      pinned: true,
      updatedAt: Date.now() - 30000,
    },
    {
      id: 'demo-floppies',
      title: 'SoftDisk 22 款软盘试玩',
      status: 'idle',
      pinned: false,
      updatedAt: Date.now() - 120000,
    },
  ]

  const bridge = createHostBridge(window)
  bridge.update({
    workspaceName: "Hello '84 Live Playground",
    sessionId: sessions[0].id,
    sessionTitle: sessions[0].title,
    status: 'idle',
    sessions: sessions.map(s => ({ ...s, running: false, waiting: false })),
  })

  const widget = mountHello84(window, bridge, css)

  const expand = () => widget.setExpanded(true)
  const toggle = () => {
    const mac = widget.shadow.querySelector('.h84-mac-wrap')
    widget.setExpanded(Boolean(mac?.hidden))
  }

  async function tryFloppy(appId, url) {
    expand()
    const installed = await widget.kernel.apps.getApp(appId)
    if (!installed) {
      const resp = await fetch(url, { cache: 'no-store' })
      if (!resp.ok) throw new Error('HTTP ' + resp.status)
      const raw = await resp.text()
      const res = await widget.kernel.apps.importPackage(raw)
      if (!res.ok) throw new Error(res.error || 'Install failed')
    }
    widget.openApp(appId)
  }

  window.__hello84Site = {
    widget,
    expand,
    toggle,
    tryFloppy,
    setScreenMode(mode) {
      widget.applyScreenMode(mode)
    },
  }

  // On desktop viewports, auto-expand the Macintosh so visitors touch it immediately
  if ((window.innerWidth || 0) >= 960) {
    setTimeout(() => {
      const mac = widget.shadow.querySelector('.h84-mac-wrap')
      if (mac?.hidden) widget.setExpanded(true)
    }, 350)
  }
}

const [css, template] = await Promise.all([
  build({ ...options, entryPoints: ['src/style.css'] }),
  readFile(new URL('../docs/index.html', import.meta.url), 'utf8'),
])

const js = await build({
  ...options,
  stdin: {
    resolveDir: project,
    contents: `import { createHostBridge } from './src/host-bridge.js';
import { mountHello84 } from './src/desktop.js';
(${mountLiveSite.toString()})({ createHostBridge, mountHello84 }, ${JSON.stringify(css.outputFiles[0].text)});`,
  },
  format: 'iife',
})

const html = template.replace(
  '<!-- hello84-live-script -->',
  () => `<script>${js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`,
)

const outputDir = new URL('../dist/', import.meta.url)
await mkdir(outputDir, { recursive: true })
const outFile = new URL('site-index.html', outputDir)
await writeFile(outFile, html, 'utf8')
console.log(`dist/site-index.html built (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`)
