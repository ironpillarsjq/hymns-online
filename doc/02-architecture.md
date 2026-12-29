# 02 · 系统架构与技术栈

## 1. 整体架构图

诗幕采用 **“本地离线治理 + 纯静态客户端运行”** 的双域解耦架构。生产部署只包含纯静态构建产物（`docs/`），零服务端运行时成本。

```mermaid
flowchart LR
  subgraph LocalSource["本地离线数据源（只读）"]
    PU["pu.db (AES+GZIP 矢量简谱)"]
    BOOKS["books.db (诗集与曲目元数据)"]
    BMP["本地扫描位图目录"]
  end

  subgraph LocalAdmin["本地管理后台 admin/（不发布）"]
    SRV["Node.js HTTP Server :5179"]
    IMP["dbImporter.mjs (扫描/解密/体积计算/导入)"]
    STO["resourceStore.mjs (歌谱CRUD/孤儿清理)"]
    CFG["configSchema.mjs (默认配置管理)"]
  end

  subgraph StaticAssets["项目静态资源 public/"]
    CJSON["config.json (站点默认配置)"]
    MAN["scores/manifest.json"]
    BUNDLES["scores/book-{id}-{mode}.json"]
    BMPS["scores/bitmaps/book-{id}/*"]
  end

  subgraph ClientApp["纯静态客户端 src/ (Vue 3 + Vite)"]
    UI["统一设计令牌与控件层<br/>ui-tokens.css / ui-primitives.css"]
    PREFS["双层配置系统<br/>siteConfig.js + userPrefs.js"]
    TOC["目录页 TocPage.vue"]
    VIEW["阅读/放映页 ScoreViewerPage.vue"]
    PRES["演讲者控制页 PresenterPage.vue"]
    STAGE["被控演示页 StagePage.vue"]
    GUIDE["使用指南页 GuidePage.vue"]
    ENG["纯前端渲染引擎<br/>Jianpu SVG + Bitmap On-Demand"]
  end

  subgraph Deploy["静态托管发布"]
    GHP["GitHub Pages (master /docs)<br/>https://hymnflow.org"]
  end

  PU --> IMP
  BOOKS --> IMP
  BMP --> IMP
  SRV --> IMP
  SRV --> STO
  SRV --> CFG
  IMP --> MAN
  IMP --> BUNDLES
  IMP --> BMPS
  CFG --> CJSON
  CJSON --> PREFS
  MAN --> TOC
  BUNDLES --> ENG
  BMPS --> ENG
  UI --> TOC
  UI --> VIEW
  UI --> PRES
  UI --> GUIDE
  PREFS --> TOC
  PREFS --> VIEW
  PREFS --> PRES
  PREFS --> STAGE
  PREFS --> GUIDE
  ClientApp -->|"npm run build:docs"| GHP
```

---

## 2. 技术栈选型与体积边界

| 层级 | 技术选型 | 说明与约束 |
| :--- | :--- | :--- |
| 前端框架 | `Vue 3.5`（Composition API `<script setup>`） | 轻量响应式，单文件组件组织清晰 |
| 路由管理 | `vue-router 4`（`createWebHashHistory`） | Hash 路由天然兼容 GitHub Pages 与任意子路径相对部署 |
| 构建工具 | `Vite 8`（`base: './'`） | 极速冷启动与生产打包，双输出 `dist/` 与 `docs/` |
| 样式体系 | 原生 CSS Custom Properties + 统一原子类 | **零第三方 UI 框架**；全站 CSS gzip 控制在 `15 KB` 以内 |
| 简谱引擎 | 零依赖纯 ESM 模块（`src/jianpu/`） | 浏览器端毫秒级 DSL 解析 + SVG 字符串生成 + 实时移调 |
| 本地后台 | Node.js 原生 `http` + `node:sqlite` + 原生前端 | 零额外后端依赖，与客户端物理隔离 |
| 节点环境 | Node.js `^20.19.0 \|\| >=22.12.0` | 管理端依赖内置 `node:sqlite`（`DatabaseSync`） |

---

## 3. 仓库目录职责划分

```text
hymns-online/
├── AGENTS.md                        # 常驻研发规则与文档自动同步协议
├── README.md                        # 仓库入口概览
├── TODO.md                          # 近期功能待办清单
├── doc/                             # ★ 工程与设计文档中心（手写 MD，纳入 Git）
├── docs/                            # ★ GitHub Pages 静态发布产物（自动清空覆盖，禁放手写文件）
├── dist/                            # 本地标准构建产物（gitignored）
├── public/                          # 随构建原样复制的静态资源
│   ├── CNAME                        # 自定义域名声明（hymnflow.org）
│   ├── .nojekyll                    # 禁用 GitHub Pages Jekyll 处理
│   ├── favicon.svg                  # 极简矢量站标
│   ├── config.json                  # 前端默认全局配置
│   └── scores/                      # 导出的静态歌谱索引与数据包
├── src/
│   ├── styles/
│   │   ├── ui-tokens.css            # ★ 五套主题 10 色种子声明与 color-mix() 语义派生层
│   │   └── ui-primitives.css        # ★ 全局有限分类统一 UI 控件样式
│   ├── config/
│   │   ├── themes.js                # ★ 五套全局主题单一数据源（10 色种子 + SVG 谱色自动派生）
│   │   ├── siteConfig.js            # ./config.json 读取与合法性归一化
│   │   └── userPrefs.js             # 浏览器本地全局偏好响应式仓库（localStorage）
│   ├── jianpu/                      # 纯前端简谱解析与 SVG 渲染引擎
│   │   ├── parsers/                 # regularParser / bigParser / projectionParser
│   │   ├── svgRenderer.js           # ScoreIR -> 出版级 SVG 渲染器
│   │   ├── projectionLayout.js      # 投影版大屏排版辅助
│   │   ├── transpose.js             # 调号与和弦移调器
│   │   ├── scoreStore.js            # 清单、数据包与位图 URL 按需加载/缓存
│   │   ├── offlineCache.js          # IndexedDB 浏览器本地离线缓存引擎（矢量/位图分策略）
│   │   └── DSL_SPEC.md              # 源简谱 DSL 词法规范
│   ├── components/                  # 业务展示组件
│   │   ├── JianpuRenderer.vue       # 矢量简谱容器
│   │   ├── BitmapRenderer.vue       # 低带宽按需位图渲染器
│   │   ├── PagePreviewBar.vue       # 阅读态左缘悬浮缩略图预览栏
│   │   ├── FullscreenButton.vue     # 阅读态顶部悬浮全屏圆钮
│   │   └── LoadingSpinner.vue       # 轻量加载指示器
│   ├── presenter/
│   │   └── presenterChannel.js      # 双窗演讲者视图跨窗口同步、唯一主控选举与多屏投放
│   ├── views/
│   │   ├── TocPage.vue              # 首页：诗集目录与右侧变形控制台
│   │   ├── ScoreViewerPage.vue      # 详情页：歌谱阅读与单屏沉浸式投影放映
│   │   ├── PresenterPage.vue        # 演讲者控制页：实时镜像、下一页预览、全页缩略图与遥控
│   │   ├── StagePage.vue            # 被控演示页：纯受控投影窗（锁死路由、无返回入口）
│   │   └── GuidePage.vue            # 使用指南页：平台快速上手、快捷键与联系方式
│   ├── router/index.js              # Hash 路由配置
│   ├── App.vue                      # 根容器与主题属性同步
│   └── main.js                      # 入口（按序挂载 tokens -> primitives -> App）
└── admin/                           # 本地管理后台（gitignored，永不发布）
```

> 注：`src/components/NavControls.vue` 与 `src/components/PageIndicator.vue` 为早期版本遗留组件，当前沉浸式放映已不再引用，保留或按需清理前须确认无外部依赖。

---

## 4. 路由与状态流

### 4.1 路由表（Hash 模式）

| 路径 | 路由名 | 页面组件 | 参数与说明 |
| :--- | :--- | :--- | :--- |
| `/#/` | `toc` | `TocPage.vue` | 诗集目录、百首网格、控制台配置与放映状态条 |
| `/#/score/:id` | `score` | `ScoreViewerPage.vue` | 歌谱详情；可选 `?mode=regular\|big\|projection` 临时覆盖本次打开模式 |
| `/#/presenter/:id` | `presenter` | `PresenterPage.vue` | 演讲者控制页（主窗口）：实时镜像、下一页预览、全页缩略图与演示窗遥控 |
| `/#/stage` | `stage` | `StagePage.vue` | 被控演示窗口（副窗口）：由主窗口创建并锁死路由，仅受控投影，永不退回主界面 |
| `/#/guide` | `guide` | `GuidePage.vue` | 平台使用指南、常用快捷键与联系反馈方式 |
| 其余路径 | 重定向 | `TocPage.vue` | 兜底回跳首页（被控演示窗由路由守卫强制锁定回 `/#/stage`） |

### 4.2 双层全局配置体系

```text
public/config.json（管理员在本地后台设定的站点出厂默认值，含 configVersion）
        │
        ▼ 启动时由 siteConfig.js 拉取并归一化
userPrefs.js（localStorage 键：hymns-online:global-prefs）
        │
        ├── 首次访问 / configVersion 升级 → 采用 config.json 新默认值
        ├── 用户在主界面调整任意项 → 实时写入 localStorage 并跨标签页 storage 事件同步
        └── 启动首屏前 bootstrapInitialTheme() 同步写入 <html data-theme="..."> 防止主题闪烁
```

全局持久化字段清单：
- `activeBookId`：当前选中的诗歌本 ID
- `layoutMode`：目录布局（`grid` / `list`）
- `openMode`：默认打开模式（`regular` / `big` / `projection`）
- `projectionMode`：投影子方式（`fullscreen` 全屏 / `presenter` 演讲者视图，默认 `fullscreen`）
- `theme`：全局配色主题（`light` / `pink` / `sepia` / `dark` / `projection`）
- `fontScale`：全局字号缩放（`0.75` – `1.60`）
- `showChords`：全局和弦开关（`boolean`）
- `preferredFormat`：混合诗集优先格式（`vector` / `bitmap`）
- `bitmapInvertInDark`：暗色/投影主题下位图是否智能反色（`boolean`）
