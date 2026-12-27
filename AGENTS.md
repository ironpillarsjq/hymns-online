---
description: 诗幕（HymnFlow）项目开发规范、设计哲学、全局统一 UI 控件约束与文档自动同步协议
---

# 诗幕（HymnFlow）工程协作与开发铁律

> 本文件为仓库根目录常驻规则，**每次开发、重构、界面调整或配置变更均须无条件遵守**。

---

## 1. 核心设计哲学（必须优先贯彻）

1. **少字重图标（Icon-First）**：凡是能用清晰矢量图标准确传达的功能，一律不堆砌文字；仅当图标无法独立表意时，辅以 2–4 字极简短标签，并通过 `title` / `aria-label` 提供无障碍与悬浮提示。
2. **极简轻量化**：前端严禁引入重型第三方 UI 组件库（如 Element Plus、Ant Design 等）；保持 `Vue 3 + Vue Router + 原生 CSS 变量` 的轻量技术栈，图标与站标统一采用内联/矢量 SVG。
3. **高审美与视觉克制**：默认以“晴空轻白”为基调，强调通透毛玻璃层次、留白与细腻微动效；全站 5 套主题（`light` / `pink` / `sepia` / `dark` / `projection`）必须全局一致生效。
4. **沉浸式放映零干扰**：进入投影模式（`projection`）后，界面必须极致纯净，严禁出现配置栏、页码提示或冗余按钮；全局配置只能在目录主界面修改，放映期只读锁定。

---

## 2. 全局 UI 控件统一铁律（严禁各自为战）

所有客户端页面与组件中的交互控件，**必须直接复用** [src/styles/ui-tokens.css](src/styles/ui-tokens.css) 与 [src/styles/ui-primitives.css](src/styles/ui-primitives.css) 中定义的**有限标准类**，**禁止**在单个 Vue 文件里另起炉灶重写一套按钮、输入框或下拉框样式（也不得写死单主题色值如 `#cbd5e1`、`#2b5ea7`）：

| 控件家族 | 唯一允许使用的标准类 | 适用场景 |
| :--- | :--- | :--- |
| **主操作按钮** | `.ui-btn.ui-btn-primary`（可选 `.ui-sm`） | 弹窗确认、关键引导等高权重动作（同屏最多 1 个） |
| **次要/开关按钮** | `.ui-btn.ui-btn-secondary`（可选 `.ui-sm`、`.active`） | 常规动作、状态开关（如和弦开关、暗色反色、取消、上一首/下一首） |
| **轻量幽灵按钮** | `.ui-btn.ui-btn-ghost`（可选 `.ui-sm`、`.is-accent`） | 辅助低权重操作（如重置筛选、恢复默认） |
| **纯图标按钮** | `.ui-btn-icon`（可选 `.ui-sm`、`.is-round`、`.is-glass`、`.active`） | 顶栏/胶囊/关闭/返回/全屏等图标优先动作 |
| **分段/步进器** | `.ui-segmented` + `.ui-seg-item`（可选 `.is-block`、`.ui-sm`、`.ui-seg-val`） | 模式切换、主题切换、格式切换、布局切换、缩放/移调步进 |
| **输入/搜索框** | `.ui-field` + `.ui-input`（可选 `.has-leading-icon`、`.has-trailing`） | 所有文本输入与搜索框（目录搜索、快速跳号等） |
| **下拉选择框** | `<UiSelect>`（`src/components/UiSelect.vue`，搭配 `.ui-select-trigger` / `.ui-select-capsule`，支持 `size="md" \| "sm"`） | 所有下拉菜单（诗歌本切换、段落高亮等），**严禁直接使用浏览器原生 `<select>`** |
| **弹窗表面** | `.ui-modal-backdrop` + `.ui-modal` | 所有居中模态框（多曲调选择、快速跳号等） |
| **层级钻取行** | `.ui-nav-row` + `.ui-nav-row-main` / `.ui-nav-row-meta` | 多层控制台的一级 → 二级入口行（带实时状态摘要与右箭头） |

若确实需要扩展新的控件形态，**必须先更新** `ui-tokens.css` / `ui-primitives.css` 与 `doc/03-ui-design-system.md`，再在页面中使用。

---

## 3. 文档自动同步协议（静默强制执行）

> **无论用户是否主动提及文档**，只要本次任务修改了代码、UI 样式、交互逻辑、数据结构、默认配置、简谱引擎、管理后台或部署方案，**必须在同一轮任务结束前主动同步更新对应文档**，并在 `doc/CHANGELOG.md` 追加简明变更记录。

### 改动 → 文档同步映射表

| 改动范围 | 必须同步更新的文档 |
| :--- | :--- |
| 产品定位、设计原则、交互理念调整 | `doc/01-design-philosophy.md` |
| 技术栈、目录结构、路由、双层配置架构变动 | `doc/02-architecture.md`、`README.md` |
| 主题配色、Token、按钮/搜索框/下拉框/弹窗等控件变更 | `doc/03-ui-design-system.md` |
| 目录页、阅读页、投影交互、快捷键、新增视图（如演讲者视图） | `doc/04-features-and-interactions.md` |
| 简谱 DSL、解析器、SVG/位图渲染器、`manifest.json` 或 `config.json` 字段变动 | `doc/05-score-engine-and-data.md`（及 `src/jianpu/DSL_SPEC.md`） |
| 本地管理后台功能、API 接口、体积统计、GitHub Pages / DNS 部署调整 | `doc/06-admin-and-deployment.md` |
| **任意实质性功能或设计变更** | `doc/CHANGELOG.md`（按日期倒序追加条目） |

---

## 4. 工程目录与安全红线

1. **严禁混淆 `doc/` 与 `docs/`**：
   - `doc/` 存放本项目规范的 Markdown 工程文档（纳入 Git 维护）。
   - `docs/` 是 `npm run build:docs`（带 `--emptyOutDir`）生成的 GitHub Pages 静态站点构建产物，**绝不可在 `docs/` 中存放手写文档**！
2. **端后台严格隔离**：`admin/`、`scripts/` 仅本地使用且已被 `.gitignore` 忽略，严禁将其代码、本地数据库绝对路径或 AES 密钥引入 `src/`、`public/`、`dist/`、`docs/` 或 Git 提交。
3. **外部源只读**：对 `pu.db`、`books.db` 及本地扫描位图目录仅执行只读扫描与导入，严禁写入或修改源目录。
4. **静态构建完整性**：保留 `public/CNAME`、`public/.nojekyll`、`public/favicon.svg`，确保相对路径 `base: './'` 部署无破损。
