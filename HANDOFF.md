# Hello '84 OS 维护交接 · v0.6.0

Hello '84 OS（`dsh-hello84`）是 DeepSeek Harness（DSH）的 1984 复古 Macintosh 微内核桌面环境。安装命令、特性总览见 [README](README.md)，`.h84` 应用协议规范见 [docs/H84_APP_SPEC.md](docs/H84_APP_SPEC.md)，项目小官网见 [docs/index.html](docs/index.html)。

## 架构分层

| 模块 | 路径 | 职责 |
| --- | --- | --- |
| DSH 插件入口与打包 | [package.json](package.json)、[cordis.patch.yml](cordis.patch.yml)、[index.js](index.js)、[src/client.js](src/client.js)、[scripts/build.mjs](scripts/build.mjs) | 声明 DSH Web 插件、提供带 SSRF 校验的 `/hello84/proxy` 可选代理、将前端源码与 CSS 编译为单文件 `lib/client.js`（零生产依赖）。 |
| OS 微内核与 OPFS 硬盘 | [src/kernel/vfs.js](src/kernel/vfs.js)、[src/kernel/index.js](src/kernel/index.js)、[src/kernel/probe.js](src/kernel/probe.js) | 统一 OPFS VFS（降级内存持久化），支持文本/二进制读写、`move()` 防自嵌套、事件订阅与 `/home/Desktop` 挂载；`sysprobe` 探测宿主 CSP/Worker/WASM/OPFS 边界。 |
| `.h84` 沙盒运行时与 SDK | [src/kernel/apps.js](src/kernel/apps.js)、[src/kernel/runtime.js](src/kernel/runtime.js)、[src/kernel/kit.js](src/kernel/kit.js)、[src/kernel/dev-guide.js](src/kernel/dev-guide.js) | 管理 `/apps/<id>` 安装/热重载/卸载、软盘包导入导出、`fileTypes` 文件后缀关联；在 `iframe[sandbox="allow-scripts" srcdoc]` 中自动注入 `hello84-kit.css` 与权限受控 `window.H84` SDK（`fs`/`ai`/`host`/`proc`/`ui`/`app.onOpenFile`）。 |
| WASI Preview 1 运行时 | [src/kernel/wasi.js](src/kernel/wasi.js)、[src/kernel/wasi-worker.js](src/kernel/wasi-worker.js) | 零依赖实现 `wasi_snapshot_preview1`，在 Inline Blob Web Worker 中执行 `/bin/*.wasm`（带超时强杀与 `/home` 同步），内置 `wasi-hello.wasm` 与 `upper.wasm` 示例二进制。 |
| 桌面与 9 核 ROM 应用 | [src/desktop.js](src/desktop.js)、[src/style.css](src/style.css)、[src/icons.js](src/icons.js) | 9 个内置核心系统应用：`Mini DSH`、`InnerLife`、`Terminal`、`Finder '84`、`SoftDisk`、`Control Panel`、`Note Pad`、`Scrapbook`、`Alarm`。支持自由拖拽、拉框多选、桌面挂载 `/home/Desktop`、窗口右下角 1984 缩放柄与 System 6 划动菜单栏。 |
| SoftDisk 官方软件源 | [src/kernel/store-catalog.js](src/kernel/store-catalog.js)、[src/kernel/store-classic-apps.js](src/kernel/store-classic-apps.js)、[src/apps/softdisk-store.js](src/apps/softdisk-store.js)、[scripts/build-registry.mjs](scripts/build-registry.mjs)、[scripts/deploy-registry.mjs](scripts/deploy-registry.mjs) | 多源自动容灾（`https://h84.zhou-wei.com/registry.json` → jsDelivr → GitHub Raw → 离线内置目录），支持语义化版本对比与一键热更。`npm run registry:deploy` 一键构建 `registry/` 并同步至国内镜像服务器 `/srv/h84-registry`。 |
| 副脑与宿主观察 | [src/apps/mini-dsh.js](src/apps/mini-dsh.js)、[src/sidecar-observer.js](src/sidecar-observer.js)、[src/innerlife.js](src/innerlife.js)、[src/llm-client.js](src/llm-client.js) | OpenAI / Anthropic 双协议客户端；Mini DSH 除宿主遥控与副脑对话外，内置 `install_h84_app` / `list_h84_apps` / `read_h84_app` / `remove_h84_app` 四项 App 工厂工具；`sidecar-observer.js` 负责主会话风险/审批观察与手动 Turn Review。 |

## 常用维护命令

```bash
npm test              # 构建 lib/client.js 并运行全量 51 项单测
npm run preview       # 构建独立离线预览页 dist/preview.html
npm run registry      # 从目录重新生成 registry/registry.json 与 registry/apps/*.h84.json
npm run registry:deploy  # 重新生成并同步官方软件源至 https://h84.zhou-wei.com/
```
