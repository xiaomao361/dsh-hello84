# Hello '84 维护交接 · v0.5.0

Hello '84 是 DeepSeek Harness（DSH）的悬浮 Macintosh 挂件。安装命令、应用清单和 Terminal 指令见 [README](README.md)。

## 入口与配置

| 位置 | 维护内容 |
| --- | --- |
| [package.json](package.json)、[cordis.patch.yml](cordis.patch.yml)、[src/client.js](src/client.js) | 声明 DSH bundle，注册 Web 客户端并挂载挂件。[宿主桥接](src/host-bridge.js)负责会话和输入框。[构建脚本](scripts/build.mjs)把源码与 CSS 编译为 DSH 加载的 `lib/client.js`。 |
| [桌面](src/desktop.js)、[样式](src/style.css)、[图标](src/icons.js) | 管理 Shadow DOM、32×32 四阶像素图标（含 Mini DSH 专属 DeepSeek 像素鲸鱼与 DevKit 工具箱图标）、2×6 12 款本地桌面应用、三套 CRT 主题、子窗口与迷你机身。宿主与 `.h84-stage` 保持零尺寸且核心交互区标记 `no-drag`，以保留 DSH 标题栏原生拖动。 |
| [Control Panel](src/apps/settings-app.js)、[语言资源](src/i18n.js) | 统一设置中心（从迷你机身右键或桌面进入）：通用页管理语言、CRT、声音、开机画面和位置；**模型与协议页统一管理 Mini DSH 主模型与 InnerLife 可选独立覆盖模型（均支持测试连通）**；InnerLife 页管理自动琢磨、后台模型权限、免打扰、性格和冷却。 |
| [Mini DSH](src/apps/mini-dsh.js)、[模型客户端](src/llm-client.js) | 宿主桥接驾驶舱（会话筛选/微预览/Scrapbook 快捷注入）+ 上下文感知旁路副脑（附带主会话上下文、1-bit 代码块、`read_host_chat`/`save_scrapbook` 工具）。顶栏模型徽章与 `⚙ API` 直达 Control Panel 模型页，保存后实时同步。 |
| [InnerLife](src/innerlife.js)、[InnerLife 应用](src/apps/innerlife-app.js) | 默认跟随主模型配置，独立覆盖统一在 Control Panel 模型页设置。`allowBackgroundModel` 默认关闭（旧版存储迁移同样默认 `false`），后台 tick 仅走本地启发；`dnd: true` 同时阻断气泡与后台模型请求。 |
| [Terminal 2.0](src/apps/terminal.js)、[虚拟文件系统](src/apps/terminal-vfs.js) | 提供持久化 VFS（`/home/mac`、`/tmp`）、实时挂载（`/notes`、`/page`、`/thoughts`、`/apps`）、管道/重定向、`vim`/`nano` 编辑器、`calc`/`base64`/`json`/`uuid`/`ts`/`hash`/`curl`、及 DSH 宿主联动指令。 |
| [DevKit](src/apps/devkit.js)、[Scrapbook](src/apps/scrapbook.js)、[Calculator](src/apps/calculator.js) | 四合一极客工具箱（JSON/Codec+JWT/Regex/Time+UUID）、跨会话剪贴簿与程序员三进制计算器；DSH 版不内置浏览器（避免无扩展权限下的 CORS/iframe 受限体验），专注 DSH 本地满血效率。 |

界面默认中文，全部 12 款桌面应用均已接入中英文资源。切换语言时，控制面板原地更新文字和选中语言，保留打开的页签和未保存字段；已打开的其他应用保留运行状态，重开后读取当前语言。

## 协议与旧版数据

- 副脑和 InnerLife 共用 OpenAI Chat Completions 与 Anthropic Messages 实现。DeepSeek、OpenAI、Gemini 的 OpenAI 兼容端点和 OpenRouter 使用前一种协议；Anthropic 使用后一种。自定义服务可显式选择协议。客户端在该层处理流式回复和工具调用。
- 留空代理时先直连。网络或 CORS 导致直连抛错时，客户端会尝试 DSH 的 `POST /hello84/proxy`。路由依赖宿主提供兼容的 server 服务，目标路径限于 `/chat/completions` 或 `/messages` 结尾，常见私网及回环地址受限。指定代理时，请求内容和认证信息会发往该地址。[服务端入口](index.js)
- [偏好存储](src/prefs.js)沿用当前客户端的 `dsh-hello84.` 前缀。旧副脑配置继续使用 `minidsh.config.v1`，缺少协议字段时按原有 OpenAI 兼容配置读取。InnerLife 继续读取 `innerlife.v1`，载入时过滤历史 `explore` 候选。手动扫描空收件箱只写活动记录，重复材料经过去重才进入待说列表。

## 回归验证

1. 在检出目录运行 `npm ci`、`npm test`。测试会重建客户端，用 jsdom 和模拟响应验证双协议工具调用、流式回复、旧数据清理、模型表单双向同步、连接测试失败状态、语言切换和挂件挂载。相关用例见 [主回归测试](tests/hello84.test.js)与[控制面板测试](tests/settings-sync.test.js)。
2. `npm run preview` 生成模拟宿主页 `dist/preview.html`。桌面版验收时，重启 DSH 并在小 Mac 的 Apple 菜单打开 **About Hello '84…** 核对版本；分别在挂件收起和展开时拖动 DSH 主标题栏，再检查挂件本身仍可拖动、菜单可点击。
3. 实际模型连通性随端点、模型权限及客户端网络而异。需要验证真实服务时，在相应环境用「测试连通」读取实际回复；要验收流式显示和工具调用，还需在副脑完成对应操作。闹钟、提示音和环境音的播放效果需在启用音频的真实客户端试听。
