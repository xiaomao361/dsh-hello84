# 插件目录资料

**Hello '84 OS（你好 84）** 是 DeepSeek Harness 里的复古 Macintosh 桌面。角落的小 Mac 会显示宿主的任务状态。展开后可用 Mini DSH 浏览会话，用 Finder 和 Terminal 管理同一块虚拟硬盘，或从 SoftDisk 安装应用。

0.6.2 在 0.6.0/0.6.1 之上进一步打磨了窗口交互与微内核底座：
- **桌面与交互**：新增 `1×` / `WIDE` 宽屏机壳切换、窗口边界钳制与位置尺寸记忆、标题栏 Zoom Box 最大化/还原、菜单栏右侧窗口切换器（支持 ``Alt+` ``）、`.h84` iframe 焦点透传与全局拖拽遮罩；SoftDisk 支持搜索、分类筛选、自定义图标与敏感权限标注。
- **MiniOS 内核与 SDK**：`.h84` 沙盒启用 `allow-scripts allow-downloads`（修复 PNG 等导出），补齐 `H84.fs` 二进制与 `mkdir`/`move`/`exists`/`stat`、`H84.ui.pickFile`/`saveFile` 权限隔离弹窗、`H84.clipboard`、`H84.ipc`、安全清洗的自定义 32×32 SVG/PNG 图标，以及带「重载 / 复制 / AI 修」的崩溃恢复条。
- **软盘与联网生态**：DSH `webServer` 正牌挂载的 SSRF 保护 `/hello84/web-proxy` 与 `H84.net.fetch()`；官方源现提供 **22 款**软盘（含 **MacWeb '84**、**NewsWire '84**、**IconEdit '84**、**HyperCard '84**、**DrumBox '84**、**Klondike '84**、**Rogue '84**、**DOOM '84**、**Colossal Cave** / **巨洞冒险 '77**、**MacTracker '84**、**MacDither '84** 与 **App Studio '84**），支持 SoftDisk「填入主 DSH 框 → 从主回复提取安装」与桌面双击 `.h84.json` 秒装。

| 项目 | 内容 |
| --- | --- |
| 市场条目 | [Hello '84](https://awesome-dsh-plugin.com/p/xiaomao361/dsh-hello84/) |
| npm 包 | [`dsh-hello84`](https://www.npmjs.com/package/dsh-hello84) |
| 分类 | `ui`（UI 增强） |
| 图标 | [`icon.png`](../icon.png)，256 × 256 PNG |
| 许可证 | [MIT](../LICENSE) |
| 安装与开发 | [README](../README.md) |

## 更新市场条目

Hello '84 已通过 [PR #19337](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/19337) 收录。市场从 npm 的 `latest` 标签读取插件版本，从本仓库 README 读取详情页的使用指南。目录工作流每天计划在北京时间 10:23 开始同步。[目录同步工作流](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/.github/workflows/build-site.yml)

需要修改分类、图标或双语介绍时，更新[本仓条目](xiaomao361__dsh-hello84.yml)，并向目录仓库的[同名文件](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/xiaomao361__dsh-hello84.yml)提交 PR。[目录贡献指南](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)

## 预览素材

运行 `npm run preview` 生成的 `dist/preview.html` 内置模拟宿主 DSH 环境（含浅/深色宿主切换、状态模拟与 InnerLife 冒泡触发），可直接截屏并用于展示。
