<p align="center">
  <img src="./icon.png" alt="Hello '84 Icon" width="112" height="112">
</p>

<h1 align="center">Hello '84（你好 84 · <code>dsh-hello84</code>）</h1>

<p align="center">
  在 DeepSeek Harness（DSH）窗口角落养一台活着的 1984 复古 Macintosh 微内核小电脑。<br>
  <strong>独立悬浮挂件</strong> · 统一 OPFS 硬盘 · <code>.h84</code> 应用生态 · WASI Worker · 零原生依赖<br>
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

## 0.6.0 Hello '84 OS 升级亮点

从 `0.6.0` 起，`dsh-hello84` 正式升级为 **100% 纯前端沙盒运行的微型操作系统（Hello '84 OS）**——插件本体收敛为稳定的 9 核 ROM 固件 + 浏览器微内核，新软件无需发版即可动态生长：

- **统一 OPFS 硬盘（五端实时共享）**：`/home`（含 `/home/Desktop`）、`/apps`、`/bin`、`/tmp` 持久化于浏览器原生 OPFS，**Terminal + Finder + 桌面 + `.h84` 应用 + WASI 二进制** 共享同一块硬盘（在终端 `echo "hi" > /home/Desktop/note.md`，桌面立刻出现图标）。
- **`.h84` 零构建应用运行时 + Mini DSH App 工厂**：每个 `.h84` 应用运行在 `sandbox="allow-scripts"` 隔离沙盒中，自动注入 System 6 1-bit UI Kit（跟随 Classic / CRT Green / CRT Amber 配色）与权限受控的 `window.H84` SDK（`fs` / `ai` / `host` / `proc` / `ui`）。可直接让 **Mini DSH** 现场生成、安装、热重载与排错 `.h84` 应用。
- **Web Worker WASI 运行时（`/bin/*.wasm`）**：零依赖实现 `wasi_snapshot_preview1`，在 Inline Blob Web Worker 中运行真实 `wasm32-wasip1` 二进制（支持 `wasm install-demo` / `wasm install <name> <url>` / 拖入 `.wasm` 到桌面，直接接入 Terminal 管道如 `cat /page/title | upper`）。
- **真·Macintosh 鼠标桌面 & `Finder '84`**：桌面实时挂载 `/home/Desktop`，支持自由拖拽图标、空白处右键新建、鼠标拉框多选成组移动、窗口右下角经典 1984 拖拽缩放与 System 6 划动菜单栏；`Finder '84` 支持图标/列表双视图、拖拽移动、原地重命名与整盘 `.h84.dsk.json` 备份/恢复。
- **SoftDisk 软盘商店 & 内置开发者指南**：内置 9 款官方 `.h84` 软盘（含 `1-bit Reader`、`Pomodoro`、`Chat Distiller`、`WASM Lab` 及迁出的 `DevKit`、`Calc`、`MacPaint`、`Mines`、`Floppy`），支持远程 `registry.json` 源与桌面拖拽 `.h84.json` 安装。首次展开会在桌面自动放置 `H84-DEV-GUIDE.md`（也可通过 Apple 菜单 → **开发者指南 (.h84 SDK)…** 打开，或直接阅读 [docs/H84_APP_SPEC.md](./docs/H84_APP_SPEC.md)）。

## 0.5.0 使用指南

右击角落的小 Mac，选择 **控制面板（设置）**。展开后也可在桌面打开 **Control Panel**，或在 Terminal 输入 `open settings`。

- **32×32 四阶像素图标与 System 6 精雕**：桌面采用 32×32 无框像素剪影（含 Mini DSH 专属 DeepSeek 像素鲸鱼图标），Classic 1-bit 与暗色 CRT Green / CRT Amber 均配独立四阶调色板与点阵滚动条；激活窗口采用经典 6 道 1px 横纹标题栏。
- **InnerLife 隐私收紧**：新增「允许后台调用模型」（默认关闭，旧版升级同样默认关闭），未勾选时后台仅走本地启发、零网络请求；开启「安静模式（DND）」会同时阻断弹窗气泡与后台模型请求。
- **Terminal 2.0（`h84sh`）**：内置持久化 VFS（`/home/mac`、`/tmp`）、实时虚拟挂载（`/notes/` 双向同步 Note Pad、`/page/`、`/thoughts/`、`/apps/`）、管道 `|` 与重定向 `>`/`>>`、`vim`/`nano` 编辑器、开发者工具（`calc`/`base64`/`json`/`uuid`/`ts`/`hash`/`curl`/`copy`）以及 `matrix` 代码雨彩蛋。
- **新增三款 DSH 本地精品应用（凑齐 2×6 12 宫格）**：
  - **DevKit '84**：纯本地四合一极客工具箱（JSON 格式化/压缩/Key 排序、Base64/URL/JWT 解码/SHA-256、Regex 实时匹配、时间戳互转与 UUID 生成）。
  - **Scrapbook '84**：跨会话 Prompt / 代码 / 链接 / 划词剪贴簿，支持搜索、过滤、置顶与一键填入 DSH 输入框或送入副脑。
  - **Calculator '84**：经典 1984 计算器 + `DEC` / `HEX` / `BIN` 三进制实时互转 + 键盘直敲。
- **外观与松弛**：12 款应用全面支持中英文；右击小 Mac 可选 **摸摸头 · 放空一下**，**Alarm Clock → 深呼吸 60s** 提供一分钟呼吸引导。

## 核心特性

- **1984 Macintosh 128K 机身与 3 套屏幕模式**
  - 默认经典 **Classic 1-bit** 黑白像素（System 6/7 质感），一键切换 **CRT Green（荧光绿屏）** / **CRT Amber（琥珀屏）**。
  - 首次展开播放致敬初代 Mac 的手写体 `hello.` 开机仪式（可跳过/关闭），内置 Web Audio 合成复古提示音（默认静音，一键开关）。
- **活体迷你待机态与边缘吸附**
  - 角落可拖拽的迷你像素小 Mac，拖近屏幕左右边缘自动贴边收起，不遮挡聊天区与发送按钮。
  - 待机态自动轮播 1984 经典微屏（**Happy Mac** / **飞翔烤面包机** / **像素星海** / **实时像素时钟**）；干活时实时映射外部宿主 DSH 状态（转手表 / 滚动代码条 / 软驱红灯狂闪 / 待审批 Happy Mac 跳动 / 出错 Sad Mac `0F0064`）。
- **InnerLife（内心剧场 & 主动冒泡）**
  - 借鉴 ClaraCore InnerLife 的克制设计：静默观察外部 DSH 的任务收尾、报错、卡审批、长草稿停顿与 Note Pad 新记录。
  - **零配置**走确定性本地启发。配置模型并开启「允许后台调用模型」后，可在空闲时调用模型生成思绪。待说思绪可通过 **1-bit 复古思绪气泡**展示，支持一键「填入主框 / 副脑深聊 / 存便签 / 忽略」。
  - 模型可用 `[NO_SHARE]` 保持安静。思绪池最多容纳 8 条待说内容，7 天过期。主动气泡有冷却时间和每日上限。可选性格有松弛搭档、犀利搭档、冷静观察和 84 极客。
- **12 款内置 1-bit 复古桌面应用**
  1. **Mini DSH（宿主驾驶舱 & 旁路副脑）**：
     - *宿主遥控（零配置）*：同步外部 DSH 会话列表、筛选/搜索、实时主会话微预览与 Scrapbook 快捷 Prompt 注入，一键填入或发送外部输入框。
     - *旁路副脑（配 Key）*：支持 OpenAI / Anthropic 双协议、一键附带主会话脱敏上下文、1-bit 代码块渲染、回复直发主 DSH，并可调用 `write_note`、`set_alarm`、`fill_host_draft`、`read_host_chat`、`save_scrapbook`。
  2. **InnerLife（内心剧场）**：管理自动琢磨、后台模型开关、性格与待说思绪。默认仅走本地启发；开启「安静」后，同时阻断主动气泡与后台模型请求。
  3. **Terminal 2.0（`h84sh` 命令行）**：支持持久化 VFS、`/notes`/`/page`/`/thoughts`/`/apps` 挂载、管道与重定向、`vim`/`nano` 编辑器、开发者工具、Tab 路径补全与 `Ctrl+L/C/U/R`。
  4. **DevKit '84（极客瑞士军刀）**：JSON 格式化/压缩/Key 排序、Base64/URL/JWT 本地解析/SHA-256、Regex 正则实时匹配、时间戳互转与 UUID 生成。
  5. **Control Panel（统一控制面板）**：集中管理外观与声音、主模型与 InnerLife 独立模型配置（含测试连通），以及 InnerLife 自动观察、后台模型开关、安静模式、性格与冷却时间。
  6. **Note Pad（经典翻页便签）**：左下角折角翻页，`localStorage` 持久化，支持与 Terminal `/notes/` 双向同步，一键注入外部 DSH 输入框。
  7. **Scrapbook（跨会话剪贴簿）**：收纳常用 Prompt、代码片段、划词与链接，支持搜索、分类、置顶与一键填入主框。
  8. **Floppy Disk（3.5 寸软盘导出）**：将当前会话已加载的内容导出为 Markdown 或 **1984 Macintosh 窗口风格 PNG 长图**。默认遮盖常见用户目录、Bearer 令牌及部分 API 密钥格式。
  9. **Alarm Clock（复古闹钟）**：设置番茄钟、自定义倒计时或 60 秒呼吸练习，刷新后继续尚未到期的计时。可对任务完成、等待审批或出错开启提示音。
  10. **MacPaint Lite**：1-bit 像素画板（画笔 / 喷枪 / 橡皮 / 存 PNG）。
  11. **Minesweeper**：经典 9×9 扫雷（首击必安全，左键翻开、右键插旗）。
  12. **Calculator '84**：经典 1984 计算器 + `DEC` / `HEX` / `BIN` 三进制实时互转 + 键盘直敲。

---

## Terminal 快捷指令速查

按 `Alt+8` 或 `⌘/Ctrl+Shift+8` 展开和收起小 Mac。右击角落的小 Mac 可打开快捷菜单，双击小 Mac 内的窗口标题栏可折叠或展开窗口内容。

| 指令 | 说明 |
| --- | --- |
| `help` | 显示内置命令列表 |
| `status` | 查看外部 DSH 会话状态与 InnerLife 运行概况 |
| `ls [sessions\|notes\|thoughts\|apps]` | 列出外部会话、便签页、InnerLife 思绪或桌面应用 |
| `cd <编号\|关键词>` | 切换外部 DSH 主会话 |
| `open <app>` | 打开小 Mac 应用，如 `open settings`、`open notepad`、`open mines` |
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
- `Proxy` 留空时先直连接口。网络或 CORS 导致直连失败时，插件会尝试宿主的 `/hello84/proxy`，该路由需要 DSH 服务端支持。若使用自定义代理，请填写受信任的地址，因为代理会接收请求内容和 API Key。

---

## 开发与验证

```bash
npm install
npm run build      # 生成单文件 lib/client.js（内联 CSS，零外链）
npm run preview    # 生成离线交互预览 dist/preview.html
npm test           # 运行构建与全部单元测试（node --test + jsdom）
```

## 许可证

[MIT](./LICENSE)
