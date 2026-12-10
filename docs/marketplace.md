# 插件目录资料

**Hello '84 OS（你好 84）** 是 DeepSeek Harness 里的复古 Macintosh 桌面。角落的小 Mac 会显示宿主的任务状态。展开后可用 Mini DSH 浏览会话，用 Finder 和 Terminal 管理同一块虚拟硬盘，或从 SoftDisk 安装应用。

0.6.0 加入共享文件系统、Finder '84、SoftDisk、`.h84` 应用沙盒和 Web Worker WASI 运行时。DevKit、计算器、画板、扫雷和会话导出工具可从 SoftDisk 安装。Scrapbook、Note Pad 和 InnerLife 仍可直接从桌面打开。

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
