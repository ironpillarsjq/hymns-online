# 诗幕（HymnFlow）工程文档中心

欢迎查阅 **诗幕（HymnFlow）** 的系统设计与研发规范文档。本目录采用模块化编号的 Markdown 结构，作为前端展示系统、矢量简谱引擎与本地管理后台的**唯一权威设计基准**。

> [!IMPORTANT]
> **为什么工程文档放在 `doc/` 而不是 `docs/`？**
> 本项目使用 GitHub Pages 的 `/docs` 分支目录发布静态站点，构建命令 `npm run build:docs` 包含 `--emptyOutDir`，每次构建都会清空 `docs/` 目录。因此所有手写 Markdown 工程文档统一放置在 **`doc/`** 目录下，安全隔离且纳入 Git 长期维护。

---

## 文档目录导航

| 编号 | 文档 | 核心内容 | 适用读者 |
| :---: | :--- | :--- | :--- |
| 01 | [设计哲学与产品原则](./01-design-philosophy.md) | 少字重图标、极简轻量化、全局 UI 统一、沉浸式放映与解耦原则 | 产品 / 设计 / 全体开发 |
| 02 | [系统架构与技术栈](./02-architecture.md) | 整体分层架构、纯静态相对路径策略、路由、双层配置（`config.json` + `localStorage`） | 前端 / 架构 |
| 03 | [UI 设计系统与全局控件规范](./03-ui-design-system.md) | 4 套全局主题 Token、有限分类的统一控件库（按钮/搜索/下拉/分段/弹窗）、图标与禁用红线 | UI / 前端开发 |
| 04 | [页面功能与交互设计规范](./04-features-and-interactions.md) | 目录页双列百首网格、变形胶囊控制台、悬浮大纲、阅读页、PPT 沉浸式放映与快捷键总表 | 产品 / 前端 / 测试 |
| 05 | [简谱矢量引擎与静态资源契约](./05-score-engine-and-data.md) | 三模式独立解析器、SVG 渲染、按需低带宽位图渲染、`manifest.json` / `config.json` 数据格式 | 引擎开发 / 数据维护 |
| 06 | [本地管理后台与静态部署运维](./06-admin-and-deployment.md) | 本地 `admin/` 架构、API 速查、歌本按类型体积统计、GitHub Pages 与 `hymnflow.org` DNS 配置 | 运维 / 后台维护 |
| — | [设计演进与变更记录](./CHANGELOG.md) | 项目各阶段架构重构、视觉改版与功能迭代日志 | 全体成员 |

补充专项规范：
- 简谱源数据词法与对齐细节：[src/jianpu/DSL_SPEC.md](../src/jianpu/DSL_SPEC.md)
- 待办路线图：[TODO.md](../TODO.md)
- 自动化研发与同步规则：[AGENTS.md](../AGENTS.md)

---

## 文档写作与同步规范

### 1. 格式与排版约定
- **语言**：简体中文为主，专业术语、文件路径、CSS 类名与键名使用反引号（如 `ui-btn-secondary`、`public/config.json`）。
- **结构清晰**：优先使用对比表格、状态清单与 Mermaid 架构图，避免大段散文化描述。
- **单一数据源**：同一项规范只在最归属的文档中详述，其他文档使用相对 Markdown 链接交叉引用，防止多处描述漂移。
- **代码即文档**：文档中的 CSS 类名、文件路径、配置字段与快捷键必须与代码仓库保持 100% 一致。

### 2. 自动同步机制
项目根目录的 [AGENTS.md](../AGENTS.md) 已将**文档自动同步协议**写入常驻规则：
- 每次修改产品交互、UI 控件、主题 Token、数据结构、简谱引擎、管理后台或部署配置时，研发/AI 助手须**主动同步更新对应的 `doc/0x-*.md`**，并在 [CHANGELOG.md](./CHANGELOG.md) 中追加变更记录。
- 涉及全局目录或入口变动时，同步刷新根目录 [README.md](../README.md)。
