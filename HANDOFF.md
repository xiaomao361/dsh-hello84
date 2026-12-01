# Hello '84 维护交接 · v0.4.0

Hello '84 是 DeepSeek Harness（DSH）的悬浮 Macintosh 挂件。安装命令、应用清单和 Terminal 指令见 [README](README.md)。

## 入口与配置

| 位置 | 维护内容 |
| --- | --- |
| [package.json](package.json)、[cordis.patch.yml](cordis.patch.yml)、[src/client.js](src/client.js) | 声明 DSH bundle，注册 Web 客户端并挂载挂件。[宿主桥接](src/host-bridge.js)负责会话和输入框。[构建脚本](scripts/build.mjs)把源码与 CSS 编译为 DSH 加载的 `lib/client.js`。 |
| [桌面](src/desktop.js)、[样式](src/style.css) | 管理 Shadow DOM、子窗口、迷你机身、菜单和快捷键。自 v0.3.1 起宿主和舞台均为零尺寸，只在机身和菜单上接收指针，以保留 DSH 标题栏的原生拖动。 |
| [Control Panel](src/apps/settings-app.js)、[语言资源](src/i18n.js) | 从迷你机身右键菜单或桌面的 Control Panel 进入。通用页管理语言、CRT、声音、开机画面和位置；模型页管理副脑连接；InnerLife 页管理自动琢磨、免打扰、性格和冷却。 |
| [Mini DSH](src/apps/mini-dsh.js)、[模型客户端](src/llm-client.js) | 控制面板模型页和 Mini DSH 的 API 面板共用一份配置。保存后两个窗口同步；控制面板的「测试连通」使用表单当前值发送一次简短请求，保存是单独操作。 |
| [InnerLife](src/innerlife.js)、[InnerLife 应用](src/apps/innerlife-app.js) | 默认跟随副脑配置。要用独立模型，在 InnerLife 自己的「模型/协议」中取消跟随并保存连接参数。无可用 Key 时走本地规则；模型请求出错时留下回退记录。 |

界面默认中文。桌面菜单、控制面板、Mini DSH、InnerLife、闹钟及终端帮助等接入了中英文资源。切换时，控制面板原地更新文字和选中语言，保留打开的页签和未保存字段；其他已开子窗口保留会话、画布或游戏进度，重新打开时读取当前语言。Note Pad、Floppy Disk、MacPaint、扫雷和部分终端输出仍含固定文案。

## 协议与旧版数据

- 副脑和 InnerLife 共用 OpenAI Chat Completions 与 Anthropic Messages 实现。DeepSeek、OpenAI、Gemini 的 OpenAI 兼容端点和 OpenRouter 使用前一种协议；Anthropic 使用后一种。自定义服务可显式选择协议。客户端在该层处理流式回复和工具调用。
- 留空代理时先直连。网络或 CORS 导致直连抛错时，客户端会尝试 DSH 的 `POST /hello84/proxy`。路由依赖宿主提供兼容的 server 服务，目标路径限于 `/chat/completions` 或 `/messages` 结尾，常见私网及回环地址受限。指定代理时，请求内容和认证信息会发往该地址。[服务端入口](index.js)
- [偏好存储](src/prefs.js)沿用当前客户端的 `dsh-hello84.` 前缀。旧副脑配置继续使用 `minidsh.config.v1`，缺少协议字段时按原有 OpenAI 兼容配置读取。InnerLife 继续读取 `innerlife.v1`，载入时过滤历史 `explore` 候选。手动扫描空收件箱只写活动记录，重复材料经过去重才进入待说列表。

## 回归验证

1. 在检出目录运行 `npm ci`、`npm test`。测试会重建客户端，用 jsdom 和模拟响应验证双协议工具调用、流式回复、旧数据清理、模型表单双向同步、连接测试失败状态、语言切换和挂件挂载。相关用例见 [主回归测试](tests/hello84.test.js)与[控制面板测试](tests/settings-sync.test.js)。
2. `npm run preview` 生成模拟宿主页 `dist/preview.html`。桌面版验收时，重启 DSH 并在小 Mac 的 Apple 菜单打开 **About Hello '84…** 核对版本；分别在挂件收起和展开时拖动 DSH 主标题栏，再检查挂件本身仍可拖动、菜单可点击。
3. 实际模型连通性随端点、模型权限及客户端网络而异。需要验证真实服务时，在相应环境用「测试连通」读取实际回复；要验收流式显示和工具调用，还需在副脑完成对应操作。闹钟、提示音和环境音的播放效果需在启用音频的真实客户端试听。
