# Hello '84 OS 维护交接 · v0.6.3

Hello '84 OS（`dsh-hello84`）是 DeepSeek Harness（DSH）的 1984 复古 Macintosh 微内核桌面环境。安装命令、特性总览见 [README](README.md)，`.h84` 应用协议规范见 [docs/H84_APP_SPEC.md](docs/H84_APP_SPEC.md)，项目小官网见 [docs/index.html](docs/index.html)。

## 架构分层

| 模块 | 路径 | 职责 |
| --- | --- | --- |
| DSH 插件入口与打包 | [package.json](package.json)、[cordis.patch.yml](cordis.patch.yml)、[index.js](index.js)、[src/client.js](src/client.js)、[scripts/build.mjs](scripts/build.mjs) | 声明 DSH Web 插件、通过 DSH Cordis `webServer.register` 提供带 SSRF 校验的 `/hello84/proxy` 与只读 `/hello84/web-proxy`、将前端源码与 CSS 编译为单文件 `lib/client.js`（零生产依赖）。 |
| OS 微内核与 OPFS 硬盘 | [src/kernel/vfs.js](src/kernel/vfs.js)、[src/kernel/index.js](src/kernel/index.js)、[src/kernel/probe.js](src/kernel/probe.js) | 统一 OPFS VFS（降级内存持久化），支持文本/二进制读写、`move()` 防自嵌套、事件订阅与 `/home/Desktop` 挂载；`sysprobe` 探测宿主 CSP/Worker/WASM/OPFS 边界。 |
| `.h84` 沙盒运行时与 SDK | [src/kernel/apps.js](src/kernel/apps.js)、[src/kernel/runtime.js](src/kernel/runtime.js)、[src/kernel/kit.js](src/kernel/kit.js)、[src/kernel/dev-guide.js](src/kernel/dev-guide.js) | 管理 `/apps/<id>` 安装/热重载/卸载、软盘包导入导出、`fileTypes` 文件后缀关联；在 `iframe[sandbox="allow-scripts allow-downloads" srcdoc]` 中自动注入 `hello84-kit.css` 与权限受控 `window.H84` SDK（`fs` 含二进制与 `mkdir`/`move`/`exists`/`stat`、`net`、`ai`、`host`、`proc`、`ui` 含 `pickFile`/`saveFile`、`clipboard`、`ipc`、`app.onOpenFile`），支持安全清洗的自定义 32×32 SVG/PNG 图标、iframe 焦点透传与可恢复错误条（重载/复制/AI 修）。 |
| WASI Preview 1 运行时 | [src/kernel/wasi.js](src/kernel/wasi.js)、[src/kernel/wasi-worker.js](src/kernel/wasi-worker.js) | 零依赖实现 `wasi_snapshot_preview1`，在 Inline Blob Web Worker 中执行 `/bin/*.wasm`（带超时强杀与 `/home` 同步），内置 `wasi-hello.wasm` 与 `upper.wasm` 示例二进制。 |
| 桌面与 9 核 ROM 应用 | [src/desktop.js](src/desktop.js)、[src/style.css](src/style.css)、[src/icons.js](src/icons.js) | 9 个内置核心系统应用：`Mini DSH`、`InnerLife`、`Terminal`、`Finder '84`、`SoftDisk`、`Control Panel`、`Note Pad`、`Scrapbook`、`Alarm`。支持自由拖拽、拉框多选、桌面挂载 `/home/Desktop`、`1×` / `WIDE` 宽屏机壳切换、窗口边界钳制与尺寸记忆、Zoom Box 最大化/还原、拖拽全局 iframe 遮罩、菜单栏右侧窗口切换器（``Alt+` ``）、窗口右下角 1984 缩放柄与 System 6 划动菜单栏。 |
| SoftDisk 官方软件源 | [src/kernel/store-catalog.js](src/kernel/store-catalog.js)、[src/kernel/store-macweb.js](src/kernel/store-macweb.js)、[src/kernel/store-classic-apps.js](src/kernel/store-classic-apps.js)、[src/apps/softdisk-store.js](src/apps/softdisk-store.js)、[scripts/registry-lib.mjs](scripts/registry-lib.mjs)、[scripts/registry-add.mjs](scripts/registry-add.mjs)、[scripts/deploy-registry.mjs](scripts/deploy-registry.mjs) | 多源自动容灾 + 按 `id` 合并取新版（不覆写本地新盘）；内置 10 款软盘（含 `MacWeb '84`）+ 12 款云端投放盘（`advent-350`、`advent-350-zh`、`app-studio`、`doom-84`、`mactracker-84`、`macdither-84`、`iconedit-84`、`hypercard-84`、`newswire-84`、`drumbox-84`、`klondike-84`、`rogue-84`，共 22 款），支持「填入主 DSH 框 → 从主回复提取安装」与 `npm run registry:add -- <file> [--bump patch] [--deploy]` 校验上架并验活至 `https://h84.zhou-wei.com/`。 |
| 副脑与宿主观察 | [src/apps/mini-dsh.js](src/apps/mini-dsh.js)、[src/sidecar-observer.js](src/sidecar-observer.js)、[src/innerlife.js](src/innerlife.js)、[src/llm-client.js](src/llm-client.js) | OpenAI / Anthropic 双协议客户端；Mini DSH 除宿主遥控与副脑对话外，内置 `install_h84_app` / `list_h84_apps` / `read_h84_app` / `remove_h84_app` 四项 App 工厂工具；`sidecar-observer.js` 负责主会话风险/审批观察与手动 Turn Review。 |

## DSH 宿主兼容性

- 0.6.3 按 DSH 0.4.0-rc.1 的 `conversation.session.header.utilities`、`conversation.input.left` 和 `conversation.hero.frame` 接入。主视图使用 `useSessionRetainInfo` 判定，旧宿主缺少该钩子时沿用原槽位。会话目录兼容独立的 `uiSession:sessionStatus` 服务和旧版 `uiSession.sessionStatus`。
- `useChat` 订阅顶层快照。流式更新可能复用 `order` 和 `nodes`，仅订阅它们或活动类型会漏掉同状态下的正文变化。按 `order` 查 `nodes.get(key)`，只认 `user`、`steering` 和 `assistant-step`，不拼接 `finalNode` 或 `turn-tail`。无消息时保留空结果，DOM 读取仅用于没有 Chat 钩子的旧环境和离线预览。
- 运行 `npm test` 时会重建 `lib/client.js`。[会话回归](tests/host-chat.test.js) 使用合成快照和隔离的输入动作，覆盖新旧宿主与切会话清理。实际宿主交互仍需另行验收。

## 常用维护命令

```bash
npm test              # 构建 lib/client.js 并运行全量单测
npm run preview       # 构建独立离线预览页 dist/preview.html
npm run registry      # 合并内置软盘 + registry/drops/ 重新生成 registry/
npm run registry:add -- <app.h84.json> [--bump patch] [--deploy]  # 校验并上架/热更云端软盘
npm run registry:deploy  # 校验构建、同步至 https://h84.zhou-wei.com/ 并自动线上验活
```
