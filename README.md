# Hymns Online（赞美诗矢量歌谱）

基于 **Vue 3 + Vite + 纯前端矢量简谱引擎** 的在线诗歌阅读与投影系统，纯静态相对路径部署，支持《新编赞美诗》与《选本诗歌712》毫秒级解析与高清晰度 SVG 矢量渲染。

## 核心特性

- **纯矢量 SVG 简谱渲染**：离线静态 JSON 数据包 + 浏览器端零依赖简谱解析与 SVG 渲染引擎，无限清晰且体积轻巧，彻底取代数百 MB 的静态 PDF。
- **三种阅读与放映模式**：
  - `常规`（regular）：完整出版级排版、支持和弦显示与多页打印。
  - `大字`（big）：独立大字换行版式，便于平板/手机与长辈阅读。
  - `投影`（projection）：全屏自适应 PPT 放映体验，支持点击/滚轮/滑动/方向键翻页、左侧悬浮矢量缩略图预览栏、底部可输入跳转页码条、末页二次点击返回目录。
- **实时乐理交互**：
  - 和弦一键开关（`C`）
  - 实时半音移调（`[` / `]`，同步移调号 `1=E♭ → 1=F` 与全部和弦）
  - 矢量缩放（`-` / `+`）、按段歌词高亮、4 套阅读主题（白纸 / 护眼纸 / 夜间 / 投影幕）
  - 同编号多曲调快速切换（如 `第一调` / `第二调`）与打印支持（`Ctrl+P`）
- **高效目录检索与百首网格**：
  - 按 `1–100`、`101–200` 等标准百首分块展示纯数字网格，鼠标停顿悬浮显示歌名与调号。
  - 同编号多曲调自动合并显示，点击后弹出曲调选择窗（支持数字键快捷选择）。
  - 支持编号（如 `128`、`短5`）、歌名、拼音首字母、分类与首句歌词检索，按 `/` 聚焦搜索、按 `Enter` 直达。
- **静态配置驱动**：前端默认配置通过相对路径 `./config.json` 加载，可直接托管在 GitHub Pages 或任意静态服务器。

## 项目结构

```text
hymns-online/
├── public/
│   ├── config.json              # 前端默认展示配置（相对路径加载）
│   ├── favicon.ico
│   └── scores/                  # 离线导出的静态 JSON 歌谱数据包
│       ├── manifest.json        # 诗集目录与检索索引
│       └── book-*-*.json        # 按诗集与视图模式拆分的数据包
├── src/
│   ├── config/
│   │   └── siteConfig.js        # ./config.json 读取器与默认值回退
│   ├── jianpu/                  # 零依赖纯前端简谱引擎（ESM）
│   │   ├── DSL_SPEC.md          # 简谱 DSL 语法规范
│   │   ├── parser.js            # DSL -> ScoreIR 解析器
│   │   ├── transpose.js         # 调号与和弦规范化/实时移调
│   │   ├── svgRenderer.js       # ScoreIR -> 出版级 SVG 渲染器
│   │   ├── scoreStore.js        # 按诗集+模式懒加载、缓存与缺失模式回退
│   │   └── index.js
│   ├── components/
│   │   ├── JianpuRenderer.vue   # 矢量简谱渲染组件（支持视口自适应与打印）
│   │   ├── PagePreviewBar.vue   # 左侧悬浮矢量缩略图预览栏
│   │   ├── PageIndicator.vue    # 底部可点击输入跳转页码条
│   │   ├── NavControls.vue      # 底部半透明翻页与返回目录控制栏
│   │   ├── FullscreenButton.vue # 顶部悬浮全局全屏切换按钮
│   │   └── LoadingSpinner.vue
│   ├── views/
│   │   ├── TocPage.vue          # 诗集目录页（百首网格、悬浮提示、多曲调弹窗、搜索）
│   │   └── ScoreViewerPage.vue  # 矢量歌谱阅读与投影放映页
│   ├── router/index.js
│   ├── App.vue
│   └── main.js
├── docs/                        # GitHub Pages 静态发布产物（npm run build:docs）
├── vite.config.js
└── package.json
```

## 开发与构建

环境要求：**Node.js `>= 20.19.0` 或 `>= 22.12.0`**。

```bash
# 安装依赖
npm install

# 启动本地开发服务器
npm run dev

# 构建静态站点到 dist/
npm run build

# 构建并同步到 GitHub Pages 发布目录 docs/
npm run build:docs

# 本地预览构建产物
npm run preview
```

## GitHub Pages 静态托管

1. 在 GitHub 仓库进入 **Settings → Pages**。
2. **Source** 选择 **Deploy from a branch**。
3. 分支选择 `master`，目录选择 `/docs`，保存即可完成静态网页托管。

## 快捷键一览

| 场景 | 快捷键 | 功能 |
| --- | --- | --- |
| 目录页 | `/` | 聚焦搜索框 |
| 目录页 | `Enter` | 打开编号精确匹配或首个搜索结果 |
| 目录页 | `1`–`9` / `Esc` | 多曲调选择弹窗快捷选择 / 关闭 |
| 阅读/投影页 | `1` / `2` / `3` | 切换 `常规` / `大字` / `投影` 模式 |
| 阅读/投影页 | `←` / `→` / `↑` / `↓` / `Space` | 投影模式下上一页 / 下一页 |
| 阅读/投影页 | `[` / `]` / `0` | 降半音 / 升半音 / 复位原调 |
| 阅读/投影页 | `-` / `+` | 矢量缩小 / 放大 |
| 阅读/投影页 | `C` | 切换和弦显示（常规/大字模式） |
| 阅读/投影页 | `G` | 打开快速跳号弹窗 |
| 阅读/投影页 | `Esc` | 关闭弹窗或返回目录 |
| 全局 | `F11` / 顶部悬浮圆钮 | 进入或退出全屏 |
