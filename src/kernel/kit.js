// Hello '84 OS — System 6 1-bit UI Kit & AI App Authoring Spec
// Automatically injected into every .h84 sandboxed iframe.

export const HELLO84_KIT_CSS = `
:root {
  --bg: #ffffff;
  --fg: #111111;
  --surface: #f4f4f2;
  --border: #111111;
  --muted: #555555;
  --accent-bg: #111111;
  --accent-fg: #ffffff;
}
:root[data-mode="green"] {
  --bg: #07140a;
  --fg: #66ff88;
  --surface: #0c2111;
  --border: #33cc55;
  --muted: #3ea858;
  --accent-bg: #66ff88;
  --accent-fg: #07140a;
}
:root[data-mode="amber"] {
  --bg: #160e04;
  --fg: #ffbb44;
  --surface: #241707;
  --border: #cc8822;
  --muted: #b87c24;
  --accent-bg: #ffbb44;
  --accent-fg: #160e04;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: var(--bg);
  color: var(--fg);
  font: 12px/1.45 "Geneva", "Chicago", ui-monospace, SFMono-Regular, Menlo, monospace;
  -webkit-font-smoothing: none;
}
body { padding: 8px; overflow: auto; }
.h84-stack { display: flex; flex-direction: column; gap: 8px; }
.h84-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.h84-between { justify-content: space-between; }
.h84-muted { color: var(--muted); font-size: 11px; }
.h84-card { border: 1px solid var(--border); background: var(--surface); padding: 6px 8px; }
button {
  appearance: none;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--fg);
  font: inherit;
  padding: 3px 9px;
  cursor: pointer;
  box-shadow: 1px 1px 0 var(--border);
}
button:hover { background: var(--surface); }
button:active { transform: translate(1px, 1px); box-shadow: none; }
button.primary { background: var(--accent-bg); color: var(--accent-fg); }
button:disabled { opacity: 0.45; cursor: not-allowed; }
input, textarea, select {
  width: 100%;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--fg);
  font: inherit;
  -webkit-font-smoothing: antialiased;
  padding: 4px 6px;
}
input[type="checkbox"], input[type="radio"] { width: auto; }
fieldset { border: 1px solid var(--border); padding: 6px 8px; margin: 0; }
legend { padding: 0 4px; font-weight: bold; }
table { width: 100%; border-collapse: collapse; font-size: 11px; }
th, td { border: 1px solid var(--border); padding: 3px 6px; text-align: left; }
th { background: var(--surface); }
pre, code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background: var(--surface);
  border: 1px solid var(--border);
  padding: 1px 4px;
}
pre { padding: 6px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
hr { border: 0; border-top: 1px solid var(--border); margin: 6px 0; }
`

export const H84_APP_SPEC_SUMMARY = `
You can create, inspect, update, and remove native Hello '84 OS apps (.h84) via tools:
- install_h84_app({ id, name, description, permissions, width, height, html })
- list_h84_apps()
- read_h84_app({ id })  // also returns lastError if the app crashed
- remove_h84_app({ id })

Rules for writing .h84 HTML apps:
1. Single self-contained HTML document (no external CDN scripts/CSS, no bundler needed).
2. System 6 1-bit CSS (hello84-kit.css) is auto-injected. Use semantic HTML (<button>, <button class="primary">, <input>, <textarea>, <fieldset>, <table>) and layout helpers (.h84-stack, .h84-row, .h84-between, .h84-card, .h84-muted).
3. window.H84 SDK is auto-injected (all methods return Promises):
   - H84.fs.read(path), H84.fs.write(path, text), H84.fs.readBytes(path), H84.fs.writeBytes(path, bytes), H84.fs.list(dir), H84.fs.mkdir(dir), H84.fs.move(src, dst), H84.fs.exists(path), H84.fs.stat(path), H84.fs.rm(path)  (paths under /home/... require permission "fs:home")
   - H84.ai.complete(prompt, { system })  (requires permission "ai"; reuses user's configured model)
   - H84.host.getChat(limit)  (requires permission "host:read")
   - H84.host.fillDraft(text, replace)  (requires permission "host:write")
   - H84.proc.exec(cmd, args, { stdin }), H84.proc.listBins()  (requires permission "proc"; runs /bin/*.wasm in Web Worker)
   - H84.ui.notify(msg), H84.ui.beep(), H84.ui.setTitle(title), H84.ui.pickFile(opts), H84.ui.saveFile(opts)
   - H84.clipboard.readText(), H84.clipboard.writeText(text)
   - H84.ipc.emit(topic, payload), H84.ipc.on(topic, cb)
   - H84.app.info() (includes launchFile when opened via file association), H84.app.onOpenFile(cb)
4. Keep UI compact (default 340x300), crisp, and functional. Always handle errors gracefully.
`.trim()
