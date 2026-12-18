# Hello '84 OS — `.h84` App & WASI Developer Specification

This specification defines how to author, package, distribute, and run zero-build `.h84` applications and `wasm32-wasip1` binaries on **Hello '84 OS** (`dsh-hello84` v0.6.0+).

## 1. Architecture Overview

Hello '84 OS runs 100% inside the browser/DSH sandbox with zero native daemon requirements:
- **Unified OPFS VFS** (`/home`, `/home/Desktop`, `/apps`, `/bin`, `/tmp`): shared live across Terminal (`h84sh`), Finder '84, Desktop, `.h84` apps, and WASI workers.
- **`.h84` Sandbox Runtime**: each app executes inside `<iframe sandbox="allow-scripts allow-downloads" srcdoc="...">` with auto-injected `hello84-kit.css` (theme-synced across Classic / CRT Green / CRT Amber) and `window.H84` Syscall SDK.
- **WASI Preview 1 Worker**: `/bin/*.wasm` binaries run off the main thread in an Inline Blob Web Worker with timeout termination and `/home` file synchronization.

## 2. `.h84.json` Floppy Package Format (`h84-package/v1`)

Save as `<id>.h84.json` and drag directly onto the Hello '84 desktop to install:

```json
{
  "format": "h84-package/v1",
  "manifest": {
    "id": "my-counter",
    "name": "Counter",
    "version": "1.0.0",
    "icon": "floppy",
    "description": "Minimal .h84 app with OPFS persistence",
    "permissions": ["fs:home", "ui"],
    "width": 280,
    "height": 200
  },
  "html": "<!doctype html><html><body>...</body></html>"
}
```

### Manifest Fields
| Field | Required | Notes |
| --- | --- | --- |
| `id` | Yes | 2–32 chars matching `/^[a-z0-9][a-z0-9-]{1,31}$/` (cannot collide with built-in ROM IDs) |
| `name` | Yes | Display name shown under desktop icon and in window title bar |
| `version` | No | Semver string (default `0.1.0`) |
| `icon` | No | Built-in 32×32 pixel icon name (`floppy`, `browser`, `devkit`, `calculator`, `macpaint`, `minesweeper`, `folder`, `doc`, `gear`, `alarm`, `notepad`, `scrapbook`, `terminal`), or a ≤ 8 KB inline `<svg>...</svg>` (strictly sanitized, no scripts/events/external `url()`) or `data:image/png;base64,...` |
| `permissions` | No | Subset of `["fs:home", "ai", "net", "host:read", "host:write", "proc", "ui"]` |
| `width` / `height` | No | Initial window size in px (`220–540` × `180–460`) |

## 3. `window.H84` Syscall SDK

All methods return Promises and are permission-enforced by the host kernel:

- **Filesystem (`fs:home` for `/home/...`; private `/home/data/<app-id>/...` always allowed)**
  - `H84.fs.read(path)` → `Promise<string>`
  - `H84.fs.write(path, content)` → `Promise<boolean>`
  - `H84.fs.readBytes(path)` → `Promise<Uint8Array>`
  - `H84.fs.writeBytes(path, bytes)` → `Promise<boolean>`
  - `H84.fs.list(dirPath)` → `Promise<Array<{ name, kind, size }>>`
  - `H84.fs.mkdir(dirPath)` → `Promise<boolean>`
  - `H84.fs.move(srcPath, dstPath)` → `Promise<boolean>`
  - `H84.fs.exists(path)` → `Promise<boolean>`
  - `H84.fs.stat(path)` → `Promise<{ kind: 'file' | 'directory', size: number } | null>`
  - `H84.fs.rm(path)` → `Promise<boolean>`
- **System AI (`ai`)** — reuses the user's Control Panel model configuration
  - `H84.ai.complete(prompt, { system?, maxTokens? })` → `Promise<string>`
- **Network (`net`)** — read-only HTTP/HTTPS GET via SSRF-guarded `/hello84/web-proxy` (falls back to direct fetch)
  - `H84.net.fetch(url, { timeoutMs?, maxChars?, direct? })` → `Promise<{ ok, status, url, contentType, text, truncated, via }>`
- **Host DSH Bridge (`host:read`, `host:write`)**
  - `H84.host.getChat(limit?)` → `Promise<Array<{ role, text }>>`
  - `H84.host.fillDraft(text, replace?)` → `Promise<boolean>`
- **WASI Processes (`proc`)**
  - `H84.proc.listBins()` → `Promise<Array<{ name, file, size }>>`
  - `H84.proc.exec(cmd, args?, { stdin?, timeoutMs? })` → `Promise<{ exitCode, stdout, stderr, engine }>`
- **UI & App Info (`ui`)**
  - `H84.ui.notify(message)`, `H84.ui.beep()`, `H84.ui.setTitle(title)`, `H84.app.info()`
  - `H84.ui.pickFile({ dir?, accept?, title? })` → `Promise<string | null>` (jailed to `/home` with `fs:home`, or `/home/data/<app-id>`)
  - `H84.ui.saveFile({ dir?, defaultName?, title? })` → `Promise<string | null>`
- **Clipboard & IPC (`ui`)**
  - `H84.clipboard.readText()` → `Promise<string>`, `H84.clipboard.writeText(text)` → `Promise<boolean>`
  - `H84.ipc.emit(topic, payload)` → `Promise<boolean>` (JSON payload ≤ 256 KB), `H84.ipc.on(topic, cb)` → `unsubscribe`

## 4. Remote SoftDisk Registry (`registry.json`)

Host a static JSON file (e.g., on GitHub Raw) and paste its URL into **SoftDisk → Remote / Import**:

```json
{
  "apps": [
    {
      "id": "my-counter",
      "name": "Counter",
      "version": "1.0.0",
      "icon": "calculator",
      "description": "Minimal OPFS counter",
      "permissions": ["fs:home", "ui"],
      "url": "https://raw.githubusercontent.com/<owner>/<repo>/main/my-counter.h84.json"
    }
  ]
}
```
