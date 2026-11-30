# Hello '84 维护交接 · v0.3.1

Hello '84 是 DeepSeek Harness（DSH）的悬浮 Macintosh 挂件。安装、升级和桌面应用的使用方法见 [README](README.md)。

## 从哪里改

| 位置 | 用途 |
| --- | --- |
| [package.json](package.json)、[cordis.patch.yml](cordis.patch.yml) | 声明 DSH bundle、Web 客户端依赖和包入口。About 从包清单读取插件版本。 |
| [src/client.js](src/client.js)、[src/host-bridge.js](src/host-bridge.js) | 注册客户端模块，订阅宿主会话、状态和输入框，向小 Mac 提供读写接口。 |
| [src/desktop.js](src/desktop.js)、[src/style.css](src/style.css) | 挂载 Shadow DOM，控制小 Mac 的位置、窗口、菜单与交互区域。内置应用在 [src/apps/](src/apps/)，后台思绪逻辑在 [src/innerlife.js](src/innerlife.js)。 |
| [index.js](index.js) | Cordis 服务端入口。宿主提供兼容的 server 服务时，注册可选的 `POST /hello84/proxy`。 |

## 桌面版标题栏拖动回归

v0.3.0 使用 `position: fixed; inset: 0` 让挂件的 Shadow DOM 宿主覆盖整个窗口。启用挂件后，拖动 DSH 主窗口标题栏可能失效。v0.3.1 把宿主固定在右下角，宿主和舞台的宽高均为零，允许子元素溢出。迷你机身、展开机身和右键菜单各自在可见范围内接收指针事件，并显式设置 `app-region: no-drag`。

1. 在已安装开发依赖的检出目录运行 `npm test`。命令会重新生成 DSH 加载的 [lib/client.js](lib/client.js)，再执行 [回归用例](tests/hello84.test.js)。挂载用例检查宿主宽高为零、忽略指针且未设顶部定位。
2. 在桌面版重启加载插件，从小 Mac 的 Apple 菜单选择 **About Hello '84…**，确认显示预期版本。
3. 分别在小 Mac 收起和展开时拖动 DSH 主窗口标题栏，确认主窗口随指针移动。再拖动迷你机身并打开右键菜单，确认挂件仍接收操作。

`npm run preview` 会生成模拟宿主页 `dist/preview.html`，可查看挂件外观和交互。Electron 原生标题栏的拖动行为需要在 DSH 桌面版验证。
