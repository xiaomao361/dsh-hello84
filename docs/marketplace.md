# 插件目录资料

**Hello '84（你好 84）** 在 DeepSeek Harness 窗口角落放置一台 1984 Macintosh。它用像素表情显示宿主任务状态，展开后可用 Mini DSH 聊天、查看 InnerLife 思绪、记便签，或将已加载的会话导出为 Markdown 和 PNG。桌面还内置终端、闹钟、MacPaint Lite 与扫雷。

0.5.0 新增 DevKit、Scrapbook 和 Calculator。Terminal 2.0 支持虚拟文件、管道和重定向，Mini DSH 可筛选和预览宿主会话。InnerLife 的后台模型调用默认关闭，可在控制面板开启。

| 项目 | 内容 |
| --- | --- |
| 市场条目 | [Hello '84](https://awesome-dsh-plugin.com/p/xiaomao361/dsh-hello84/) |
| npm 包 | [`dsh-hello84`](https://www.npmjs.com/package/dsh-hello84) |
| 分类 | `ui`（UI 增强） |
| 图标 | [`icon.png`](../icon.png)，256 × 256 PNG |
| 许可证 | [MIT](../LICENSE) |
| 安装与开发 | [README](../README.md) |

## 更新市场条目

Hello '84 已通过 [PR #19337](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/19337) 收录。市场从 npm 的 `latest` 标签读取插件版本，目录工作流每天计划在北京时间 10:23 开始同步。发布新版本后，市场在同步完成时显示新版本号。[目录同步工作流](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/.github/workflows/build-site.yml)

需要修改分类、图标或双语介绍时，更新[本仓条目](xiaomao361__dsh-hello84.yml)，并向目录仓库的[同名文件](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/xiaomao361__dsh-hello84.yml)提交 PR。[目录贡献指南](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)

## 预览素材

运行 `npm run preview` 生成的 `dist/preview.html` 内置模拟宿主 DSH 环境（含浅/深色宿主切换、状态模拟与 InnerLife 冒泡触发），可直接截屏并用于展示。
