<p align="center">
  <img src="./icon.png" alt="Hello '84 Icon" width="112" height="112">
</p>

<h1 align="center">Hello '84（你好 84 · <code>dsh-hello84</code>）</h1>

<p align="center">
  在 DeepSeek Harness（DSH）窗口角落养一台活着的 1984 复古 Macintosh。<br>
  <strong>独立悬浮挂件</strong> · Shadow DOM 样式隔离 · 零原生依赖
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

## 0.4.0 使用指南

右击角落的小 Mac，选择 **控制面板（设置）**。展开后也可在桌面打开 **Control Panel**，或在 Terminal 输入 `open settings`。

- **外观与松弛**可以切换中文 / English、选择 CRT 配色、重置挂件位置，也可播放本机合成的细雨、磁带底噪或 CRT 轻嗡。桌面和控制面板立即使用新语言。其他已打开的应用会保留当前状态，重新打开后，Mini DSH、InnerLife 和闹钟等已翻译界面会切换语言。Terminal 的 `help` 随时使用当前语言，便签、软盘和部分终端输出仍保留原文。
- **模型与协议**可以配置副脑、测试连接并保存。InnerLife 默认共用这套配置，也可在自己的「⚙ 模型/协议」中取消「跟随 Mini DSH 配置」，使用单独的模型和密钥。
- **InnerLife** 新增默认性格「松弛搭档」。没有新素材时，手动琢磨只写一条扫描日志。已有相同内容的待说思绪时会跳过重复项。升级时会清理旧版空扫描留下的探索卡片。
- 右击小 Mac 选 **摸摸头 · 放空一下**，可收到一条本地短句。打开 **Alarm Clock → 深呼吸 60s** 可跟着提示做一分钟呼吸练习，吸气、屏息、慢呼各四秒。

## 核心特性

- **1984 Macintosh 128K 机身与 3 套屏幕模式**
  - 默认经典 **Classic 1-bit** 黑白像素（System 6/7 质感），一键切换 **CRT Green（荧光绿屏）** / **CRT Amber（琥珀屏）**。
  - 首次展开播放致敬初代 Mac 的手写体 `hello.` 开机仪式（可跳过/关闭），内置 Web Audio 合成复古提示音（默认静音，一键开关）。
- **活体迷你待机态与边缘吸附**
  - 角落可拖拽的迷你像素小 Mac，拖近屏幕左右边缘自动贴边收起，不遮挡聊天区与发送按钮。
  - 待机态自动轮播 1984 经典微屏（**Happy Mac** / **飞翔烤面包机** / **像素星海** / **实时像素时钟**）；干活时实时映射外部宿主 DSH 状态（转手表 / 滚动代码条 / 软驱红灯狂闪 / 待审批 Happy Mac 跳动 / 出错 Sad Mac `0F0064`）。
- **InnerLife（内心剧场 & 主动冒泡）**
  - 借鉴 ClaraCore InnerLife 的克制设计：静默观察外部 DSH 的任务收尾、报错、卡审批、长草稿停顿与 Note Pad 新记录。
  - **零配置**走确定性本地启发；配 Key 后（默认 `deepseek-flash`）在空闲窗口后台自主琢磨，并弹出 **1-bit 复古思绪气泡**，支持一键「填入主框 / 副脑深聊 / 存便签 / 忽略」。
  - 模型可用 `[NO_SHARE]` 保持安静。思绪池最多容纳 8 条待说内容，7 天过期。主动气泡有冷却时间和每日上限。可选性格有松弛搭档、犀利搭档、冷静观察和 84 极客。
- **9 款内置 1-bit 复古桌面应用**
  1. **Mini DSH（双模套娃客户端）**：
     - *零配置模式*：同步外部 DSH 会话列表与状态，点击直切主会话，终端直接填入/发送外部输入框。
     - *配 Key 模式*：通过 OpenAI Chat Completions 或 Anthropic Messages 独立对话。可选用外部草稿或最近回复进行「润色 / 挑刺 / 翻译 / 总结」，也可调用本地工具（`write_note`、`set_alarm`、`fill_host_draft`）。
  2. **InnerLife（内心剧场）**：管理自动琢磨、性格和待说思绪。开启「安静」后，后台思绪照常入池，主动气泡暂停。
  3. **Terminal（1984 复古命令行）**：用 `Tab` 补全命令，按 `↑` / `↓` 回看历史。最近 50 条命令保存在当前客户端。
  4. **Note Pad（经典翻页便签）**：左下角折角翻页，`localStorage` 持久化，一键注入外部 DSH 输入框。
  5. **Floppy Disk（3.5 寸软盘导出）**：将当前会话已加载的内容导出为 Markdown 或 **1984 Macintosh 窗口风格 PNG 长图**。默认遮盖常见用户目录、Bearer 令牌及部分 API 密钥格式。
  6. **Alarm Clock（复古闹钟）**：设置番茄钟或自定义倒计时，刷新后继续尚未到期的计时。可对任务完成、等待审批或出错开启提示音。
  7. **MacPaint Lite**：1-bit 像素画板（画笔 / 喷枪 / 橡皮 / 存 PNG）。
  8. **Minesweeper**：经典 9×9 扫雷（首击必安全，左键翻开、右键插旗）。
  9. **Control Panel（控制面板）**：集中管理外观与声音、模型连接，以及 InnerLife 的自动观察、安静模式、性格与冷却时间。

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
- API 配置（含密钥）保存在当前客户端的本地存储。使用模型时，选中的服务商会收到请求内容。InnerLife 使用模型时，会发送最近的观察片段和已提示的思绪，用于生成和去重。未配置密钥时仍可使用本地观察、便签、闹钟与宿主遥控。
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
