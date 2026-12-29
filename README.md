<p align="center">
  <img src="./icon.png" alt="Hello '84 Icon" width="112" height="112">
</p>

<h1 align="center">Hello '84 OS（你好 84 · <code>dsh-hello84</code>）</h1>

<p align="center">
  在 DeepSeek Harness（DSH）窗口角落展开一台 1984 风格的 Macintosh。<br>
  用 Finder 和 Terminal 管理文件，从 SoftDisk 安装应用，在 Mini DSH 浏览宿主会话。<br>
  <a href="https://h84.zhou-wei.com/">项目官网</a> · <a href="./docs/H84_APP_SPEC.md">.h84 开发规范</a> · <a href="https://h84.zhou-wei.com/registry.json">官方软件源</a>
</p>

---

## 安装或升级

从 npm 安装或升级 `dsh-hello84`。以下命令使用 npm 的 `latest` 版本，按使用的 DSH 客户端选一条执行。

**桌面版**首次安装前，先启动一次 DeepSeek Harness 以初始化 profile，再完全退出应用。用桌面版自带的 CLI 执行以下命令。

```sh
dsh plugin --profile desktop add dsh-hello84
```

在 macOS 上，若终端找不到 `dsh`，标准安装位置的 CLI 是 `"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"`。用这个带引号的路径替换命令开头的 `dsh` 即可。

**Web 版**在运行 DSH 的机器上执行以下命令。

```sh
dsh plugin --profile web add dsh-hello84
```

重新启动相应的 DSH，点击角落的小 Mac，在它的 Apple 菜单中选择 **About Hello '84…**，可查看已加载的插件版本。

## 0.6.3 使用指南

Hello '84 OS 把桌面、Finder 和 Terminal 接到了同一块虚拟硬盘。展开角落的小 Mac，可以先从桌面文件、应用安装和 Mini DSH 开始。

### DSH 会话兼容性

0.6.3 支持 DSH 0.4 的 Chat 快照，并保留旧版 `legacy` 会话读取。Mini DSH、Terminal 和导出工具按主会话已加载的顺序读取用户消息、追加指令与助手正文。滚出屏幕的已加载消息仍可读取，更早的未加载历史不会自动拉取。只保留图片和文件占位，不提取思考内容、工具参数、工具结果或系统提示。

Mini DSH 的「填入」只写草稿。若宿主拒绝编辑，内容会留在 Mini DSH，待主输入框恢复可编辑后可重试。

### 在桌面与 Terminal 之间管理文件

在 **Terminal** 输入下面的命令，桌面会出现 `hello.txt`。在 **Finder '84** 中打开 `/home/Desktop` 也能看到同一份文件。

```sh
echo "Hello '84" > /home/Desktop/hello.txt
```

桌面支持拖动图标、拉框多选和右键新建。Finder 可以在图标和列表视图间切换，拖拽移动文件，也可以把 `/home` 文件与 `/apps` 下的已安装应用导出为 `.h84.dsk.json` 备份。

### 从 SoftDisk 安装应用

打开桌面的 **SoftDisk → 官方软盘**，支持搜索与分类筛选，选择应用并点击 **安装**，桌面就会出现应用图标。点击 **检查官方源更新** 可从官方软件源（`https://h84.zhou-wei.com/registry.json`）按版本合并同步最新软盘，不会覆盖本地内置的新应用。

当前官方源提供 **22 款**免构建 `.h84` 软盘：
- **网络与阅读**：**MacWeb '84**（无状态 1-bit 复古浏览器，支持站内搜索表单、RSS/Atom、JSON、本地 OPFS、一键存 `.md` 与 AI 摘要）、**NewsWire '84**（零后台轮询 1-bit RSS/Atom/JSON Feed 电报阅读器，支持 OPML 导入、AI 三条摘要与发给主 DSH）、**1-bit Reader**（`.md`/`.txt` 阅读器）。
- **复古经典与游戏**：**DOOM '84**（经典 3D FPS 软盘）、**Klondike '84**（1-bit 经典纸牌接龙）、**Rogue '84**（5 层随机房间 + 迷雾视野 1-bit 地牢）、**Colossal Cave**（1977 350 分英文原版《巨洞冒险》）、**巨洞冒险 '77**（完整离线汉化版，支持中英双语指令与 OPFS 存档）、**Mines**。
- **创作与开发**：**IconEdit '84**（32×32/16×16 像素图标工坊，支持 `.ico84`、压缩 1-bit SVG 与 PNG 导出）、**HyperCard '84**（经典超卡片堆栈，支持 `.hc84` 与 `H84.ai` 一句话生成卡组）、**MacDither '84**（1-bit 复古暗房与像素抖动冲印机）、**MacTracker '84**（复古 4 轨芯片音乐工作站）、**DrumBox '84**（16 步复古鼓机 + 8-bit 音效捏脸器，支持 `.db84` 与离线导出 WAV）、**App Studio '84**（1-bit `.h84` 可视化开发工坊）、**MacPaint**、**WASM Lab**、**DevKit**。
- **效率与工具**：**Pomodoro**、**Chat Distiller**、**Calc**、**Floppy**（脱敏导出 `/home/chat-export.md`）。

也可以把任意 `.h84.json` 软盘拖入桌面，或双击桌面/Finder 里的 `.h84.json` 直接安装并启动。

### 使用内置应用

| 应用 | 用途 |
| --- | --- |
| Mini DSH | 搜索、预览和切换宿主会话，或把内容填入主输入框。配置模型后可使用旁路副脑和 `.h84` App 工厂。 |
| InnerLife | 查看宿主任务收尾、出错和等待审批时产生的思绪，可填入主框、存便签或继续与副脑对话。 |
| Terminal | 用 `h84sh` 管理文件，使用管道、重定向、`vim` / `nano` 和 Tab 补全。`/notes/` 与 Note Pad 双向同步。 |
| Finder '84 | 浏览、移动和重命名虚拟硬盘上的文件，备份个人文件和已安装应用。 |
| SoftDisk | 安装、更新和导出 `.h84` 应用。 |
| Control Panel | 管理外观、声音、模型连接和 InnerLife 设置。也可右击角落的小 Mac 或在 Terminal 输入 `open settings` 打开。 |
| Note Pad | 翻页记便签，把内容填入 DSH 主输入框。 |
| Scrapbook | 收藏、搜索和置顶常用提示词、代码片段及链接，随时填回主输入框。 |
| Alarm | 设置番茄钟、自定义计时和任务状态提醒，也可做 60 秒呼吸练习。 |

InnerLife 的「允许后台调用模型」默认关闭，后台观察使用本地规则。打开「安静模式（DND）」会暂停主动气泡和后台模型调用。小 Mac 仍会用像素表情显示宿主状态，支持 Classic 1-bit、CRT Green 和 CRT Amber 三套配色。

### 开发 `.h84` 应用与运行 WASI

`.h84` 应用用 HTML 和 manifest 打包，无需构建。应用在沙盒 iframe（`allow-scripts allow-downloads`）中运行，支持自定义 32×32 安全内联 SVG/PNG 图标，并可通过权限受控的 `window.H84` SDK 使用文件（`fs`，含二进制读写、`mkdir`/`move`/`exists`/`stat`）、系统文件选择/保存弹窗（`ui.pickFile`/`saveFile`）、共享剪贴板与 IPC（`clipboard`/`ipc`）、只读联网（`net`，经 DSH 服务端带 SSRF 校验的 `/hello84/web-proxy`）、宿主（`host`）、WASI（`proc`）和模型（`ai`）能力。

现在有 **3 种零门槛方式**开发自己的 `.h84` 应用：
1. **用主 DSH 大模型一键生成（推荐）**：打开 **SoftDisk → 远程源 / 导入**，输入一句点子 → 点 **「填入主 DSH 框」**（自动附带完整防踩坑 `.h84` 开发规范）→ 主大模型回复后，点 **「从主回复提取安装」** 秒装秒开。
2. **用 Mini DSH 旁路副脑**：直接让副脑生成、读取 `/home` 文档并热更应用，安装后聊天流内会直接给出 **打开** 按钮。
3. **用 App Studio '84**：从 SoftDisk 安装开发工坊，内置 4 套模板、JS 语法检查、AI 局部改代码与一键存软盘到桌面。

桌面的 `H84-DEV-GUIDE.md` 介绍了开发流程，也可从 Apple 菜单打开 **开发者指南 (.h84 SDK)…**。[.h84 应用规范](./docs/H84_APP_SPEC.md)

虚拟硬盘优先使用浏览器的 OPFS。WASI 程序存放在 `/bin`，在 Web Worker 中运行，可接入 Terminal 管道。用下面的命令安装并运行内置示例。

```sh
wasm install-demo
echo "hello 1984" | upper
```

---

## Terminal 快捷指令速查

按 `Alt+8` 或 `⌘/Ctrl+Shift+8` 展开和收起小 Mac，``Alt+` `` 在已打开窗口间切换。机壳顶部可切换 `1×` / `WIDE` 宽屏尺寸；右击角落的小 Mac 可打开快捷菜单，双击窗口标题栏可折叠或展开窗口内容，点击标题栏右侧 Zoom Box 可最大化/还原，菜单栏右侧 `◫` 可快速管理全部打开窗口。

| 指令 | 说明 |
| --- | --- |
| `help` | 显示内置命令列表 |
| `status` | 查看外部 DSH 会话状态与 InnerLife 运行概况 |
| `ls [sessions\|notes\|thoughts\|apps]` | 列出外部会话、便签页、InnerLife 思绪或桌面应用 |
| `cd <编号\|关键词>` | 切换外部 DSH 主会话 |
| `open <app>` | 打开内置应用，如 `open settings`、`open finder`、`open store` |
| `h84 ls` / `h84 open <id>` | 查看或打开已安装的 `.h84` 应用 |
| `draft <文本>` / `send <文本>` | 填入外部输入框 / 直接发给外部 DSH |
| `ask <问题>` | 在终端内直连旁路副脑（需配 Key，支持工具调用） |
| `think` | 立即触发一次 InnerLife 琢磨 |
| `note <内容>` | 记一条新便签到 Note Pad |
| `cat note [页码]` | 读取指定便签页，省略页码时读取当前页 |
| `alarm <分钟> [标签]` | 启动复古闹钟（`alarm reset` 重置） |
| `mode <classic\|green\|amber>` | 切换 CRT 屏幕模式 |
| `sound <on\|off>` | 开关复古提示音 |
| `ambient <off\|rain\|tape\|crt>` | 关闭背景音或选择细雨、磁带、CRT 环境音 |
| `lang <zh\|en>` | 切换中文或英文 |
| `export` | 脱敏导出当前会话 Markdown 并尝试复制 |
| `hello` / `clear` | 1984 Macintosh ASCII 彩蛋 / 清屏 |

---

## 模型连接与数据

- 在 **Control Panel → 模型与协议** 或 **Mini DSH → 旁路副脑 → ⚙ API** 填写 Base URL、模型名和 API Key。初始配置为 `https://api.deepseek.com/v1` 和 `deepseek-flash`。内置 DeepSeek、OpenAI、Anthropic、Gemini（OpenAI 兼容接口）、OpenRouter 和自定义预设，可按服务商账户实际可用的模型修改。
- 两种协议分别使用 `/chat/completions` 和 `/messages`。副脑支持流式回复。由副脑设闹钟、写便签和填入主输入框需要所选模型支持工具调用。控制面板的「测试连通」会向所填接口发出一次简短的模型请求。
- API 配置（含密钥）保存在当前客户端的本地存储。使用模型时，服务商会收到请求内容。启用附带会话上下文，或副脑调用 `read_host_chat` 时，最近的主会话片段也会随模型请求发送。两种方式都会遮盖常见用户目录及部分凭据格式。InnerLife 调用模型时会发送观察片段和近期思绪，手动触发与后台开关独立。未配置密钥时仍可使用本地观察、便签、闹钟与宿主遥控。
- `Proxy` 留空时先直连接口。网络或 CORS 导致直连失败时，插件会通过 DSH Cordis `webServer` 挂载的 `/hello84/proxy` 转发（同时挂载只读 `/hello84/web-proxy` 供 `H84.net.fetch` 与 MacWeb '84 使用，均带内网/回环 SSRF 拦截）。若使用自定义代理，请填写受信任的地址，因为代理会接收请求内容和 API Key。

---

## 开发与验证

```bash
npm install
npm run build      # 生成单文件 lib/client.js（内联 CSS，零外链）
npm run preview    # 生成离线交互预览 dist/preview.html
npm run registry   # 合并内置软盘 + registry/drops/ 重新生成官方软件源
npm run registry:add -- <app.h84.json> [--bump patch] [--deploy]  # 校验并上架/热更云端软盘
npm test           # 运行构建与全部 60 项单元测试（node --test + jsdom）
```

## 许可证

[MIT](./LICENSE)
