# 诗幕（HymnFlow）

基于 **Vue 3 + Vite + 纯前端矢量简谱引擎** 的极简、轻量、纯静态诗歌阅读与大屏沉浸式投影系统。全站采用相对路径静态部署，已托管至 [https://hymnflow.org](https://hymnflow.org)。

> 完整设计规范、UI 控件标准、架构与部署文档请查阅 **[doc/README.md](./doc/README.md)**。

## 设计哲学

- **少字重图标**：能用清晰矢量 SVG 图标传达的控件不堆砌文字，保持界面纯净克制。
- **极简轻量化**：零第三方 UI 组件库，全站矢量优先（SVG 站标、SVG 图标、SVG 简谱），按诗集与模式懒加载，位图严格按需单页优先加载。
- **全局 UI 统一**：基于 [ui-tokens.css](./src/styles/ui-tokens.css) 与 [ui-primitives.css](./src/styles/ui-primitives.css) 收敛有限 6 类统一控件（4 类按钮 / 分段步进 / 搜索输入 / 下拉选择 / 模态弹窗 / 层级钻取行），全面适配五套全站主题（`白 / 粉 / 纸 / 夜 / 幕`）。
- **沉浸式投影放映与演讲者视图**：投影支持单屏「全屏」与双窗「演讲者视图」——单屏全屏零干扰、PPT 级翻页；演讲者视图区分唯一主控窗口与纯被控演示窗口（支持双屏自动投放、当前页/下一页实时预览、底部全页缩略图与一键纯黑屏），配置统一在主界面本地保存并全局实时同步。

## 核心特性

- **双列百首网格目录**：桌面端默认两列按左至右递增排布（`1–100`、`101–200`…），同编号多曲调自动合并、点击选调；延时悬浮仅展示大号诗歌题目；搭配半透明毛玻璃粘性顶栏、右侧悬浮变形大纲与右上角变形胶囊控制台（`[⛶ | ☰]`）。
- **纯前端矢量简谱 & 低带宽位图双引擎**：
  - `常规`（regular）/ `大字`（big）/ `投影`（projection）三套独立解析与排版预设。
  - 实时半音移调（`[` / `]`，同步移调号与和弦）、和弦开关（`C`）、按段歌词高亮、字号缩放（`-` / `+`）。
  - 扫描位图支持严格单页优先按需加载与深色智能反色。
- **端后台彻底解耦**：本地管理后台（`admin/`，`npm run admin`）严格与客户端隔离、不参与发布，支持多数据源扫描、按歌本与分类型体积统计、歌谱管理、前端默认配置可视化编辑与一键构建。

## 文档索引（`doc/`）

| 文档 | 内容 |
| :--- | :--- |
| [doc/README.md](./doc/README.md) | 文档总览、目录规划与自动同步规范 |
| [doc/01-design-philosophy.md](./doc/01-design-philosophy.md) | 七大设计哲学与产品原则 |
| [doc/02-architecture.md](./doc/02-architecture.md) | 系统架构、技术栈、路由与双层配置体系 |
| [doc/03-ui-design-system.md](./doc/03-ui-design-system.md) | 五套全局主题 Token 与有限分类统一控件规范 |
| [doc/04-features-and-interactions.md](./doc/04-features-and-interactions.md) | 目录页、阅读页、沉浸式投影状态机与快捷键总表 |
| [doc/05-score-engine-and-data.md](./doc/05-score-engine-and-data.md) | 简谱矢量引擎、低带宽位图渲染与静态资源契约 |
| [doc/06-admin-and-deployment.md](./doc/06-admin-and-deployment.md) | 本地管理后台 API、GitHub Pages 与 `hymnflow.org` 部署运维 |
| [doc/CHANGELOG.md](./doc/CHANGELOG.md) | 架构与设计演进记录 |

> 注意：`doc/` 为手写工程文档目录；`docs/` 为 GitHub Pages 静态发布输出目录（每次构建会被清空覆盖），两者严格区分。

## 开发与构建

环境要求：**Node.js `^20.19.0` 或 `>= 22.12.0`**。

```bash
# 安装依赖
npm install

# 启动前端开发服务器（http://localhost:5173）
npm run dev

# 启动本地管理后台（http://127.0.0.1:5179，仅本地使用）
npm run admin

# 构建本地静态产物至 dist/
npm run build

# 构建并同步至 GitHub Pages 发布目录 docs/
npm run build:docs

# 本地预览 dist/ 构建产物
npm run preview
```
