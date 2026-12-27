# 设计演进与变更记录

按时间倒序记录 **诗幕（HymnFlow）** 的功能迭代、界面精修与架构演进。

---

## 2026-12-27

### 扩展主题入口图标化、展开去标题与单字短名精简
- **`<UiSelect>` 支持纯图标占位与无标题紧凑菜单**：在 [UiSelect.vue](../src/components/UiSelect.vue) 与 [ui-primitives.css](../src/styles/ui-primitives.css) 新增 `#placeholder` 图标插槽（未选中时仅展示矢量图标并隐藏冗余箭头）、`hideMenuHeader` 开关（展开胶囊省略顶栏与分割线、直接贴合右缘紧凑展开选项列表）以及选项悬浮 `title` 支持。
- **全站扩展主题选择器极简化**：
  - [TocPage.vue](../src/views/TocPage.vue) 与 [ScoreViewerPage.vue](../src/views/ScoreViewerPage.vue) 的扩展主题触发位去掉「其他」文字，改为极简矢量调色盘图标；点击后去掉展开顶部的「其他主题」标题栏。
  - 下拉主题列表选项由四字全名（`淡樱浅粉` / `深邃海蓝`）统一精简为单字短名（`粉` / `夜`，与 `白 / 纸 / 幕` 完全一致，悬停通过原生提示展示全称）。
- **文档与构建同步**：同步更新 [doc/03-ui-design-system.md](./03-ui-design-system.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 主题选择器精简分层（主显白/纸/幕 + 其他下拉）与和弦开关独立项重构
- **主题注册表分层**：在 [themes.js](../src/config/themes.js) 为主题新增 `primary` 标识并导出 `PRIMARY_THEME_LIST`（`白 / 纸 / 幕`）与 `EXTRA_THEME_LIST`（`粉 / 夜`），后续新增扩展主题自动归入下拉列表。
- **`<UiSelect>` 增强分段下拉与色点能力**：在 [UiSelect.vue](../src/components/UiSelect.vue) 与 [ui-primitives.css](../src/styles/ui-primitives.css) 中新增 `variant="segment"`（无缝融入 `.ui-segmented` 轨道并在展开时平滑变形为毛玻璃胶囊菜单）、`swatch` 选项色点、`triggerLabel` 与 `menuTitle` 支持。
- **全站精简主题栏与独立和弦开关**：
  - [TocPage.vue](../src/views/TocPage.vue) 二级「显示设置」与 [ScoreViewerPage.vue](../src/views/ScoreViewerPage.vue) 顶栏统一外显 `白 / 纸 / 幕` 三大常用主题 +「其他」下拉按钮（点击展开 `淡樱浅粉`、`深邃海蓝`，选中后触发位高亮显示对应主题短名与色点）。
  - [TocPage.vue](../src/views/TocPage.vue) 将原先合并的「字号缩放与和弦」拆分为独立通栏「字号缩放」步进器，并在「目录布局」下方新增独立通栏分段项「和弦开关（`开启 / 关闭`）」。
- **文档与构建同步**：同步更新 [doc/03-ui-design-system.md](./03-ui-design-system.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 调整控制台「显示设置」位置为紧随「打开模式」的常规项
- 在 [TocPage.vue](../src/views/TocPage.vue) 中移除一级控制台「显示设置」入口的吸底容器（`.sidebar-footer-entry` 及 `margin-top: auto` / 顶部分割线），改为标准 `.sidebar-section` 紧跟在「诗歌本」「打开模式」下方排布，操作动线更紧凑自然。
- 同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md) 并重新构建 `dist/` 与 `docs/`。

### 五套全局主题色系彻底统一（10 色种子 → 全站语义派生重构）
- **新增全局主题单一数据源 [src/config/themes.js](../src/config/themes.js)**：将全部 5 套主题（`light` 白 / `pink` 粉 / `sepia` 纸 / `dark` 夜 / `projection` 幕）统一收敛为「**7 个 UI 核心种子色 + 3 个乐谱专色**」共 10 个核心色号，集中导出 `THEME_LIST`、`THEME_MAP`、`VALID_THEMES`、`VALID_READING_THEMES` 与自动派生的矢量简谱配色表 `SCORE_THEMES`；[userPrefs.js](../src/config/userPrefs.js) 同步向 `<html>` 写入 `data-scheme="light | dark"`。
- **重构 [src/styles/ui-tokens.css](../src/styles/ui-tokens.css) 为「种子声明层 + `color-mix()` 语义派生层」**：每套主题仅需声明 10 个 `--t-*` 核心色号，所有毛玻璃、悬停底、柔和选中、聚焦光晕、顶部氛围渐变、卡片/弹窗阴影、`<UiSelect>` 胶囊与投影返回钮配色均按亮/暗模式各写一套公式自动派生。
- **大幅瘦身各视图与渲染器重复配色**：
  - [TocPage.vue](../src/views/TocPage.vue) 移除 5 套主题重复手写的 ~500 行 `--toc-*` 声明，改为统一映射 `--ui-*` 令牌并复用 `THEME_LIST`；同步将多曲调/位图徽章接入 `--ui-badge-warn-*` 暗色友好令牌。
  - [ScoreViewerPage.vue](../src/views/ScoreViewerPage.vue) 移除所有硬编码分主题背景、顶栏与投影返回钮色值，改用 `THEME_LIST` 与统一令牌，彻底消除与目录页的微色差。
  - [svgRenderer.js](../src/jianpu/svgRenderer.js) 直接复用 `SCORE_THEMES`，移除 70 行重复硬编码色板；[BitmapRenderer.vue](../src/components/BitmapRenderer.vue) 与 [PagePreviewBar.vue](../src/components/PagePreviewBar.vue) 统一改用 `--score-bg` / `--ui-*` 令牌。
- **文档与构建同步**：更新 [doc/02-architecture.md](./02-architecture.md) 与 [doc/03-ui-design-system.md](./03-ui-design-system.md)，并重新构建 `dist/` 与 `docs/`。

### 修复选本诗歌附录版附录歌曲与正编误合并为“多曲调”的 Bug
- **根因定位**：`books.db` 的 `Image` 表通过 `a = 1` 标识附录/短歌等次级独立编号区（如选本诗歌附录版正编 `1–353` 为 `a = 0`，附录 `1–229` 为 `a = 1` 且 `category = '附录'`），此前导入器仅判断 `category === '短歌'`，导致附录 229 首均落为无前缀 `displayNo: "1"–"229"` 并与正编 `1–229` 碰撞合并。
- **全链路修复**：
  - 在本地导入器与脚本中统一引入 `a != 0` / `短歌` / `附录` 次级分区判定：短歌类前缀为 `短{no}`，附录及其他 `a = 1` 分区前缀为 `附{no}`，并置 `isShort: true` 自动归入正编之后的独立百首分区卡片（`附1 – 附100`、`附101 – 附200`、`附201 – 附229`）。
  - 保留并按 `mt` 字段排序（空值优先于 `'b'`），修复选本诗歌附录版 7 组同号双首（如 `33(1)` / `33(2)`）主次倒序问题。
  - 升级 [TocPage.vue](../src/views/TocPage.vue) 与 [ScoreViewerPage.vue](../src/views/ScoreViewerPage.vue)，智能区分“同歌多曲调”与“同号不同诗歌”的悬浮提示、弹窗文案与顶栏切换标签。
- **重新导出数据并构建**：已重新导出 `public/scores/manifest.json` 并重新构建 `dist/` 与 `docs/`，同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md) 与 [doc/05-score-engine-and-data.md](./05-score-engine-and-data.md)。

### 新增淡樱浅粉简约主题（`pink`）
- **扩展全局第五套主题 `pink`（短标签 `粉`）**：在 [ui-tokens.css](../src/styles/ui-tokens.css) 中新增 `:root[data-theme='pink']` 完整设计令牌（含 `<UiSelect>` 胶囊毛玻璃与阴影令牌），以极浅淡樱雾白（`#fff8fa`）为画布、纯白卡片与柔和干枯玫瑰粉（`#c2567c`）为克制强调色，搭配温润梅子炭文字色（`#36252c`），延续全站简约通透的高审美风格。
- **全端联动适配**：
  - [siteConfig.js](../src/config/siteConfig.js) 与本地后台 [configSchema.mjs](../admin/lib/configSchema.mjs)、[app.js](../admin/web/app.js)、[index.html](../admin/web/index.html) 同步将 `pink` 纳入合法主题与默认/预览主题选项。
  - [TocPage.vue](../src/views/TocPage.vue) 与 [ScoreViewerPage.vue](../src/views/ScoreViewerPage.vue) 在主题切换分段器中新增「粉」选项（`白 / 粉 / 纸 / 夜 / 幕`），并完成目录光晕背景、百首网格卡片、胶囊控制台、右侧快捷大纲、阅谱顶栏与投影返回钮的全量适配。
  - [svgRenderer.js](../src/jianpu/svgRenderer.js) 新增 `THEMES.pink` 矢量简谱配色（浅瓷粉纸面 + 梅子炭音符 + 深玫瑰木歌词 + 干枯玫瑰和弦）；[BitmapRenderer.vue](../src/components/BitmapRenderer.vue) 新增 `.theme-pink` 卡片底色与柔和淡粉滤镜。
- **文档与构建同步**：更新 `doc/01`–`04`、`AGENTS.md`、`README.md`，并重新构建 `dist/` 与 `docs/`。

### 全局下拉框升级为「变形胶囊下拉选择器（`<UiSelect>`）」并制定统一规范
- **全新 `<UiSelect>` 变形胶囊组件**：新增 [src/components/UiSelect.vue](../src/components/UiSelect.vue)，并在 [src/styles/ui-tokens.css](../src/styles/ui-tokens.css) 与 [src/styles/ui-primitives.css](../src/styles/ui-primitives.css) 中新增四主题毛玻璃与阴影令牌（`--ui-select-glass` / `--ui-select-shadow` / `--ui-select-open-shadow` / `--ui-select-divider`）及家族四 `.ui-select-*` 全局原语：
  - 收起态为全圆角胶囊药丸（`md=36px` / `sm=30px`）；点击后通过 `<Teleport to="body">` 在原位无缝变形，平滑扩大为毛玻璃胶囊菜单（伴随微幅水平呼吸、箭头 `180°` 旋转、分割线由中心展开与选项胶囊逐项交错淡入、视口边缘自动翻转避让）。
  - 选择任意项后呈现短暂勾选反馈，再自动重测新标签尺寸并丝滑收缩回原胶囊；完整支持键盘方向键导航与 `Esc` 优先收起（不误触外层控制台或返回目录）。
- **全站替换原生 `<select>`**：将 [TocPage.vue](../src/views/TocPage.vue) 控制台「诗歌本」切换与 [ScoreViewerPage.vue](../src/views/ScoreViewerPage.vue) 顶栏「段落高亮」全部替换为 `<UiSelect>`，并在控制台外部点击白名单中放行 `.ui-select-capsule`，防止点击选项时误收起控制台。
- **规范同步**：同步更新 [AGENTS.md](../AGENTS.md)（明确全站下拉菜单统一使用 `<UiSelect>`、禁用原生 `<select>`）、[doc/03-ui-design-system.md](./03-ui-design-system.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 显示设置精简去冗余与恢复默认图标化
- **精简「显示设置」入口行**：移除 [TocPage.vue](../src/views/TocPage.vue) 一级控制台「显示设置」行右侧的 `主题 · 缩放 · 布局` 摘要文字、状态圆点及 `settingsSummary` 计算属性，仅保留干净的右箭头。
- **去掉「本地自动保存」并将「恢复默认」图标化**：移除二级显示设置页底部的「本地自动保存」提示栏，将「恢复默认」改为纯矢量重置图标按钮（`.ui-btn-icon.ui-sm`，`↺`）并收纳至二级顶栏右侧与关闭按钮并列（默认配置时弱化禁用，有修改时自动点亮可点击），使标题更居中、界面更纯净。
- 同步更新 [doc/03-ui-design-system.md](./03-ui-design-system.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 控制台歌本选择改为下拉框并精简搜索框
- **诗歌本切换改为统一 `.ui-select` 下拉框**：将 [TocPage.vue](../src/views/TocPage.vue) 右侧控制台第一层的诗歌本列表按钮替换为标准 `.ui-select` 下拉选择框（位图/混合诗集自动附带格式标识），完整复用四套主题样式并清理冗余列表样式。
- **移除搜索框内提示元素**：去掉目录搜索框内的 `placeholder` 占位文字与右侧 `/` 快捷键提示徽章，仅保留左侧放大镜图标与有输入时的清空按钮（保留 `aria-label` 无障碍标签及 `/` 键盘快捷聚焦功能）。
- 同步更新 [doc/03-ui-design-system.md](./03-ui-design-system.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/` 静态产物。

### 移除控制台诗歌本右侧数量徽章
- 在 [TocPage.vue](../src/views/TocPage.vue) 中移除控制台诗歌本列表项右侧的诗歌数量徽章（`.book-nav-count`）及不再使用的 `bookUniqueCounts` 计算属性，列表更简洁克制。
- 同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md) 并重新构建 `dist/` 与 `docs/`。

### 控制台点击外部空白自动收起
- 在 [TocPage.vue](../src/views/TocPage.vue) 为展开状态的右侧控制台（`.control-capsule`）增加外部空白点击自动收起交互：点击顶栏、画布留白或分区卡片空隙时平滑缩回右上角胶囊；同时避让歌号方格、列表项与弹窗交互（避免布局提前位移误点），并通过 `pointerdown`/`pointerup` 位移阈值过滤拖拽框选与触控滚动，防止误收起。
- 同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md) 控制台交互说明，并重新构建 `dist/` 与 `docs/` 静态产物。

### 右侧快捷导航彻底无胶囊化与重展交互修复
- **全态零胶囊外壳**：重构 [TocPage.vue](../src/views/TocPage.vue) 右侧快捷跳转（`.block-toc-rail`），不仅静默态无外壳，**展开态也彻底移除胶囊背景、边框、阴影与行底色块**，仅轻盈呈现右对齐紧贴短横的页码范围文字与短横指示条（间距缩紧至 `5px`，并配四主题柔和文字微光晕确保清晰可读）。
- **修复点击收缩后停留在短横上无法再次展开的 Bug**：点击区间项改用 `@click.stop` 防冒泡并记录收起坐标；收缩后若鼠标仍停留在短横区域，**直接点击短横即可立刻重新展开**，或在收缩动画结束后于短横上轻微移动鼠标即可自动顺滑重新展开，无需先移出再移入。

### 全局隐藏滚动条（保留正常滚动体验）
- 在 [App.vue](../src/App.vue) 添加全局隐藏滚动条规则（`scrollbar-width: none`、`-ms-overflow-style: none`、`*::-webkit-scrollbar { display: none; width: 0; height: 0; }`），并移除 [TocPage.vue](../src/views/TocPage.vue) 与 [PagePreviewBar.vue](../src/components/PagePreviewBar.vue) 中局部 `scrollbar-width: thin` 覆盖；全站所有滚动容器保持可滚但视觉完全无滚动条。

### 控制台双层水平滑入钻取重构与功能精简
- **双层水平滑入钻取式控制台**：重构 [TocPage.vue](../src/views/TocPage.vue) 右侧变形胶囊控制台为两层架构：
  - **第一层（高频核心）**：仅保留搜索框、诗歌本列表、打开模式分段器，以及底部带实时状态摘要（如 `白 · 100% · 网格`）的「显示设置」钻取入口，零滚动条且视觉克制。
  - **第二层（低频显示与排版设置）**：点击入口整屏向左平滑推入，收纳配色主题、字号缩放、和弦开关、目录布局、位图/格式偏好及「恢复默认」；支持左上返回按钮与 `Esc` 逐层回退，关闭面板后自动复位回第一层。
- **新增统一原语 `.ui-nav-row`**：在 [src/styles/ui-primitives.css](../src/styles/ui-primitives.css) 新增第 6 类全局控件原语（层级钻取行），完整适配 4 套主题并同步至 [doc/03-ui-design-system.md](./03-ui-design-system.md)。
- **移除目录页分类功能**：从前端目录移除分类筛选下拉框、分类过滤逻辑及列表分类徽章，搜索聚焦于编号、歌名、拼音首字母与首句歌词。
- **默认停用「大字模式」（保留渲染器）**：将 [public/config.json](../public/config.json)（`configVersion: 6`）与 [src/config/siteConfig.js](../src/config/siteConfig.js) 默认 `enabledModes` 调整为 `["regular", "projection"]`，并优化 [ScoreViewerPage.vue](../src/views/ScoreViewerPage.vue) 模式数字快捷键为按已启用模式动态映射；底层 `bigParser.js` 与 `renderer.presets.big` 完整保留，后续在配置中加回 `"big"` 即可启用。

### 目录页精简与右侧悬浮快捷导航体验升级
- **移除控制台重复「快速分区」**：从 [TocPage.vue](../src/views/TocPage.vue) 右侧变形胶囊控制台移除冗余的「快速分区」按钮区，保留主界面右侧独立悬浮快捷跳转。
- **右侧快捷跳转改为纯短横无胶囊形态**：
  - 静默态彻底移除背景底框、边框、阴影与毛玻璃外框，仅在页面右侧悬浮一列克制的小短横（当前所在区间加宽并主题色高亮）。
  - 鼠标悬停（或触屏轻点）时，就地平滑展开为通透毛玻璃浮层并显现各百首区间页码范围（如 `1 – 100`、`101 – 200`）。
  - 点击任意区间后立即平滑滚动跳转，同时**即刻收缩回纯短横状态**（带短时防误触冷却，即使鼠标停留在原处也不会滞留放大态）。
- **静态构建同步**：已重新构建 `dist/` 与 `docs/` 静态产物。
