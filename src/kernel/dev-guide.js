// Built-in .h84 & WASI Developer Guide seeded onto /home/Desktop/H84-DEV-GUIDE.md

export const H84_DEV_GUIDE_PATH = '/home/Desktop/H84-DEV-GUIDE.md'

export const H84_DEV_GUIDE_MD = `# Hello '84 OS — .h84 应用与 WASI 开发指南

欢迎来到 Hello '84 OS！这是一台运行在浏览器沙盒里的 1984 复古微型计算机：
- **统一硬盘 (OPFS)**：\`/home\`（含 \`/home/Desktop\`）、\`/apps\`、\`/bin\`、\`/tmp\`，Terminal / Finder / 桌面 / \`.h84\` / WASI 五端共享同一块持久化硬盘。
- **零构建 \`.h84\` 应用**：纯文本 HTML/JS，跑在 \`sandbox="allow-scripts allow-downloads"\` 隔离沙盒中，系统自动注入复古 1-bit UI Kit 与 \`window.H84\` 系统调用 SDK。
- **Web Worker WASI**：把任意 \`wasm32-wasip1\` 编译的 \`.wasm\` 拖进桌面或放入 \`/bin/\`，即可直接在 Terminal 管道或 \`.h84\` 中运行。

---

## 1. 最快体验：3 种创建/安装 \`.h84\` 应用的方式

1. **让 Mini DSH 现场帮你写**（最爽）：直接对 Mini DSH 说：
   > “帮我做一个 \`.h84\` 剪藏/倒计时/看板小工具，数据存到 \`/home/\`。”
   Mini DSH 会自动调用 \`install_h84_app\` 落盘并弹窗运行；需要改功能直接让它热更新即可。
2. **拖拽 \`.h84.json\` 软盘文件到桌面**：把下面的模板保存为 \`hello.h84.json\`，直接拖进小 Mac 桌面即可安装。
3. **接入远程软盘商店源**：打开 **SoftDisk → 远程源 / 导入**，填入你的 \`registry.json\` URL。

---

## 2. 最小可运行 \`.h84.json\` 软盘包模板

\`\`\`json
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
  "html": "<!doctype html><html><body><div class='h84-stack'><strong id='n'>Count: 0</strong><div class='h84-row'><button id='add' class='primary'>+1</button><button id='rst'>Reset</button></div></div><script>const FILE='/home/data/my-counter/state.json';let n=0;const el=document.getElementById('n');const draw=()=>el.textContent='Count: '+n;H84.fs.read(FILE).then(t=>{n=JSON.parse(t).n||0;draw()}).catch(()=>{});const save=()=>H84.fs.write(FILE,JSON.stringify({n}));document.getElementById('add').onclick=()=>{n++;draw();save();H84.ui.beep()};document.getElementById('rst').onclick=()=>{n=0;draw();save()}</script></body></html>"
}
\`\`\`

### \`manifest\` 字段说明
- \`id\`：2~32 位小写字母/数字/连字符（不可与内置 ROM 应用重名）
- \`name\`：桌面图标与窗口标题
- \`icon\`：可选内置 32×32 像素图标名（\`floppy\` / \`browser\` / \`devkit\` / \`calculator\` / \`macpaint\` / \`minesweeper\` / \`folder\` / \`doc\` / \`gear\` / \`alarm\` / \`notepad\` / \`scrapbook\` / \`terminal\`），或 ≤ 8 KB 的自定义内联 32×32 \`<svg>...</svg>\`（白名单清洗，禁脚本/事件/外链）与 \`data:image/png;base64,...\`
- \`permissions\`：按需声明权限白名单：
  - \`ui\`：系统提示、蜂鸣音、改窗口标题（默认授予）
  - \`fs:home\`：读写 \`/home/...\`（注意：应用私有目录 \`/home/data/<app-id>/...\` 无需声明即可读写）
  - \`ai\`：调用 \`H84.ai.complete()\`（复用 Control Panel 模型配置，无需自己管 Key）
  - \`net\`：调用 \`H84.net.fetch(url)\` 抓取只读网页/RSS/JSON（自动走 SSRF 保护的 \`/hello84/web-proxy\`，无代理时降级直连）
  - \`host:read\` / \`host:write\`：读取 DSH 当前主会话 / 填充主输入框
  - \`proc\`：在 Web Worker 中运行 \`/bin/*.wasm\` 二进制

---

## 3. \`window.H84\` Syscall SDK 速查（全部返回 Promise）

- \`H84.fs.read(path)\` / \`H84.fs.write(path, text)\` / \`H84.fs.readBytes(path)\` / \`H84.fs.writeBytes(path, bytes)\` / \`H84.fs.list(dir)\` / \`H84.fs.mkdir(dir)\` / \`H84.fs.move(src, dst)\` / \`H84.fs.exists(path)\` / \`H84.fs.stat(path)\` / \`H84.fs.rm(path)\`
- \`H84.ai.complete(prompt, { system, maxTokens })\`
- \`H84.net.fetch(url, { timeoutMs, maxChars })\`
- \`H84.host.getChat(limit)\` / \`H84.host.fillDraft(text, replace)\`
- \`H84.proc.listBins()\` / \`H84.proc.exec(cmd, args, { stdin, timeoutMs })\`
- \`H84.ui.notify(msg)\` / \`H84.ui.beep()\` / \`H84.ui.setTitle(title)\` / \`H84.ui.pickFile({ dir, accept, title })\` / \`H84.ui.saveFile({ dir, defaultName, title })\`
- \`H84.clipboard.readText()\` / \`H84.clipboard.writeText(text)\`
- \`H84.ipc.emit(topic, payload)\` / \`H84.ipc.on(topic, cb)\`（返回取消订阅函数）
- \`H84.app.info()\`

---

## 4. 内置 1-bit UI Kit (\`hello84-kit.css\`)

无需引入任何外部 CSS，系统自动注入并实时跟随 Classic / CRT Green / CRT Amber 屏幕模式：
- 语义化标签自带复古样式：\`<button>\`、\`<button class="primary">\`、\`<input>\`、\`<textarea>\`、\`<select>\`、\`<fieldset>\`、\`<table>\`、\`<pre>\`
- 布局工具类：\`.h84-stack\`（纵向排列）、\`.h84-row\`（横向排列）、\`.h84-between\`（两端对齐）、\`.h84-card\`（1-bit 卡片）、\`.h84-muted\`（次要说明）

---

## 5. 搭建自定义 SoftDisk 远程商店源 (\`registry.json\`)

把如下 JSON 托管到任意静态地址（如 GitHub Raw），在 **SoftDisk → 远程源 / 导入** 填入即可分享你的应用合集：

\`\`\`json
{
  "apps": [
    {
      "id": "my-counter",
      "name": "Counter",
      "version": "1.0.0",
      "icon": "calculator",
      "description": "Minimal OPFS counter",
      "permissions": ["fs:home", "ui"],
      "url": "https://raw.githubusercontent.com/<you>/<repo>/main/my-counter.h84.json"
    }
  ]
}
\`\`\`

---

## 6. WASI 二进制 (\`/bin/*.wasm\`)

- 把任意 \`wasm32-wasip1\` 编译出的 \`.wasm\` 文件直接拖到桌面，或执行 \`wasm install <name> <url>\`。
- 装完后即可在 Terminal 当原生命令直接跑，例如：\`cat /home/note.txt | upper\`。
`
