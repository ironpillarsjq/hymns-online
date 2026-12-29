# 03 · UI 设计系统与全局控件规范

本规范定义了 **诗幕（HymnFlow）** 的全局视觉语言与控件标准。所有客户端界面必须严格基于以下 Design Tokens 与有限控件家族构建，确保**任何页面、任何主题下的交互元素高度统一**。

实现基准文件：
- 主题种子注册表（单一数据源）：[src/config/themes.js](../src/config/themes.js)
- CSS 令牌派生层：[src/styles/ui-tokens.css](../src/styles/ui-tokens.css)
- 控件基础类：[src/styles/ui-primitives.css](../src/styles/ui-primitives.css)
- 全局入口加载顺序：[src/main.js](../src/main.js)（先 `ui-tokens.css`，再 `ui-primitives.css`，最后挂载应用）

---

## 1. 全局五套主题体系（10 色种子 → 全站语义派生）

通过在 `<html>` 上挂载 `data-theme="light | pink | sepia | dark | projection"` 与 `data-scheme="light | dark"` 实现整站实时换肤（首屏渲染前同步注入，零闪白）。

每套主题严格收敛为 **10 个核心种子色**（**7 个 UI 核心色 + 3 个乐谱专色**），所有悬浮态、毛玻璃、柔底高亮、聚焦环、渐变背景、快捷导航、卡片阴影与矢量简谱派生色，均由 `ui-tokens.css`（`color-mix()`）与 `themes.js` 自动统一派生，杜绝跨页面重复手写色号。

### 五套主题 10 色种子总表

| 种子角色 | 含义 | `light`（白） | `pink`（粉） | `sepia`（纸） | `dark`（夜） | `projection`（幕） |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| 1. `--t-bg` | 画布底色 | `#f6faff` | `#fff8fa` | `#f4ede0` | `#0d121c` | `#0a0d14` |
| 2. `--t-surface` | 卡片/面板表面 | `#ffffff` | `#ffffff` | `#fcf9f2` | `#182133` | `#161b28` |
| 3. `--t-border` | 边框与分割线 | `#d5dfee` | `#f0d7e0` | `#dfd2ba` | `#2a3852` | `#293145` |
| 4. `--t-text` | 正文主文字 | `#1e293b` | `#36252c` | `#3b2d1f` | `#e6edf7` | `#f1f5f9` |
| 5. `--t-text-strong` | 强调标题/重字 | `#142c52` | `#4a2535` | `#352516` | `#f1f6ff` | `#fafcff` |
| 6. `--t-text-muted` | 次要辅助文字/图标 | `#64748b` | `#856874` | `#7c6a57` | `#8fa2bf` | `#94a0b8` |
| 7. `--t-accent` | 主题强调色 | `#2b5ea7` | `#c2567c` | `#9c6a37` | `#6aa8ff` | `#ffd166` |
| 8. `--t-score-bg` | 简谱/位图谱纸底 | `#ffffff` | `#fffbfd` | `#faf6ee` | `#141820` | `#0e121a` |
| 9. `--t-score-lyric` | 简谱歌词专色 | `#1b3e94` | `#7a2e4d` | `#2c241b` | `#e3e8f1` | `#fff7e0` |
| 10. `--t-score-accent` | 乐谱重点/反复记号 | `#c62828` | `#c9446b` | `#a33e24` | `#f08c6a` | `#ffd166` |

*(注：强调色反白文字 `--t-accent-contrast` 默认为 `#ffffff`，仅 `projection` 为 `#141820`；网格号块悬浮主色 `--t-tile-hover` 默认取 `--t-accent`，仅 `light` 沿用深藏青 `--t-text-strong`。)*

### 核心派生语义变量速查

- **强调与反馈**：`--ui-accent`、`--ui-accent-hover`、`--ui-accent-contrast`、`--ui-accent-soft-bg`、`--ui-accent-soft-border`、`--ui-focus-ring`
- **文字层级**：`--ui-text-strong`（标题）、`--ui-text`（正文）、`--ui-text-muted`（辅助说明/图标静默态）
- **表面与边框**：`--ui-surface`、`--ui-surface-subtle`（轨道/次级底色）、`--ui-surface-hover`、`--ui-surface-glass`（毛玻璃）、`--ui-surface-card`、`--ui-border`、`--ui-border-strong`、`--ui-divider`
- **页面与浮层**：`--ui-canvas-bg`（光晕画布）、`--ui-header-*`（粘性顶栏）、`--ui-card-*` / `--ui-tile-*`（目录网格）、`--ui-tooltip-*`（磨砂胶囊悬浮提示）、`--ui-modal-*` / `--ui-backdrop`、`--ui-select-*`（变形胶囊下拉）、`--score-bg`（谱纸底色）

---

## 2. 几何标尺与动效规范

| 维度 | Token | 数值 | 应用位置 |
| :--- | :--- | :--- | :--- |
| **大号控件高度** | `--ui-ctrl-h-lg` | `40px` | 控制台主层级钻取行（`.ui-nav-row`）、大号下拉选择器（`<UiSelect size="lg">`）、大号分段器（`.ui-segmented.ui-lg`）与演讲者状态条 |
| **标准控件高度** | `--ui-ctrl-h-md` | `36px` | 侧栏搜索框、默认下拉框、常规按钮、主图标按钮 |
| **紧凑控件高度** | `--ui-ctrl-h-sm` | `30px` | 顶栏紧凑按钮、紧凑下拉框、分段项、弹窗按钮 |
| **小圆角** | `--ui-radius-sm` | `7px` | 紧凑按钮、分段内滑块、小标签 |
| **中圆角（默认）** | `--ui-radius-md` | `9px` | 常规按钮、输入框、下拉框、分段外轨、图标按钮 |
| **大圆角** | `--ui-radius-lg` | `14px` | 模态弹窗、中型卡片 |
| **超大圆角** | `--ui-radius-xl` | `20px` | 百首网格大卡片、展开后的控制面板 |
| **胶囊圆角** | `--ui-radius-pill` | `999px` | 圆形悬浮图标钮、药丸徽章 |
| **标准缓动曲线** | `--ui-ease` | `cubic-bezier(0.22, 1, 0.36, 1)` | 胶囊变形、大纲伸展、按钮按压反馈 |
| **快捷过渡时长** | `--ui-duration-fast` | `0.15s` | 悬浮、选中、焦点边框切换 |

---

## 3. 有限分类的全局统一控件家族

为了彻底杜绝“每个页面按钮/输入框/下拉框长相各异”的问题，**全站所有交互控件严格收敛为以下 6 大家族**。

### 家族一：按钮体系（严格仅分 4 类 × 2 档尺寸）

| 类型 | CSS 类名 | 视觉特征 | 使用约束 |
| :--- | :--- | :--- | :--- |
| **1. 主按钮** | `.ui-btn.ui-btn-primary` | 实心 `--ui-accent` 底色 + 高对比文字 | 高权重唯一主操作（如弹窗“跳转”、错误态“返回目录”、位图“重新加载”）；同区域最多 1 个 |
| **2. 次要/开关按钮** | `.ui-btn.ui-btn-secondary` | `--ui-surface` 底 + `1px` 边框；加 `.active` 变为柔和主题色高亮 | 常规操作与状态切换（如“和弦 开/关”、“暗色反色”、“取消”、“上一首/下一首”、列表“投影”） |
| **3. 幽灵按钮** | `.ui-btn.ui-btn-ghost` | 无边框透明底，悬浮微亮；加 `.is-accent` 使用主题文字色 | 低权重文字辅助操作（如“恢复默认”、“重置”） |
| **4. 纯图标按钮** | `.ui-btn-icon` | 方形圆角（默认 `36×36`，加 `.ui-sm` 为 `30×30`）；可选 `.is-round`（圆形）、`.is-glass`（毛玻璃悬浮）、`.active`（激活态） | **设计哲学首选**：全屏、菜单展开、返回、关闭、收起等一切可由图标表达的操作 |

尺寸修饰符：默认 `md`（高度 `36px`，圆角 `9px`）；工具栏/列表/弹窗底部使用 `.ui-sm`（高度 `30px`，圆角 `7px`）。

---

### 家族二：分段控制器与步进器（1 类统一形态）

- **标准类名**：`.ui-segmented` + 子项 `.ui-seg-item`（步进器中间值使用 `.ui-seg-val`）
- **修饰符**：
  - `.is-block`：撑满父容器宽度（用于控制台内各配置项）
  - `.is-equal`：强制各子项严格等分宽度（`flex: 1 1 0; min-width: 0`，用于项文字长度差异较大或含状态圆点的分段开关，如「全屏 / 演讲者视图」「开启 / 关闭」）
  - `.ui-lg`：大号高度（总高 `40px` / 内项 `32px`，用于目录控制台一级主控区域与 `.ui-nav-row` 齐平）
  - `.ui-sm`：紧凑高度（`26px` 内项，用于阅读页顶栏）
- **视觉规范**：浅凹槽外轨（`--ui-surface-subtle`）+ 浮起高亮内项（`--ui-surface` + `--ui-seg-shadow` + `--ui-accent` 文字）。
- **统一覆盖场景**：打开模式（默认 `常规 / 投影`，支持按配置扩展 `大字`）、配色主题（主显 `白 / 纸 / 幕` + 纯色盘图标分段下拉收纳 `粉 / 夜` 单字主题）、目录布局（`网格 / 列表`）、和弦开关（`开启 / 关闭`）、格式切换（`矢量 / 位图`）、多曲调切换、字号缩放步进（`A- / 100% / A+`）、移调步进（`♭ / 1=E / ♯`）。

---

### 家族三：输入框与搜索框（1 类统一形态）

- **标准类名**：`.ui-field` 包裹 `.ui-input`
- **槽位修饰符**：
  - `.has-leading-icon`：配合 `.ui-field-icon` 放置左侧 `15×15` 线性图标（如放大镜）
  - `.has-trailing`：配合右侧 `.ui-field-clear`（矢量叉号清空钮）或 `.ui-field-kbd`（快捷键提示如 `/`）
- **视觉规范**：高度 `36px`、圆角 `9px`、表面背景 `--ui-surface`、焦点时边框变为 `--ui-accent` 并带 `--ui-focus-ring` 柔和光晕，全面适配 5 套主题。
- **统一覆盖场景**：目录控制台搜索框、阅读页快速跳号弹窗搜索框，以及后续任意输入场景。

---

### 家族四：变形胶囊下拉选择器（1 类统一形态 · 禁用原生 `<select>`）

- **标准组件与类名**：统一使用 [src/components/UiSelect.vue](../src/components/UiSelect.vue)，样式由 `.ui-select-root` / `.ui-select-trigger` / `.ui-select-capsule` / `.ui-select-option` 驱动；支持 `size="lg"`（`40px` 高，与 `.ui-nav-row` 齐平）、`size="md"`（默认，撑满父容器宽，`36px` 高）与 `size="sm"`（紧凑工具栏自适应宽，`30px` 高），并支持 `variant="segment"`（无缝内嵌于 `.ui-segmented` 分段轨道，点击仍变形展开为统一毛玻璃胶囊菜单）、`#placeholder` 纯图标占位槽位（未选中时仅展示矢量图标不显示占位文案与冗余箭头）、`hideMenuHeader`（展开态省略顶部标题栏与分割线、直接紧凑呈现选项列表）与选项色点（`swatch` / `swatchBorder`）。
- **视觉与变形动效规范**：
  - **收起态（胶囊药丸）**：全圆角胶囊外形（`--ui-radius-pill`），配柔和层次阴影（`--ui-select-shadow`）与内联 SVG 细线箭头；悬停时边框点亮并微调箭头位移，按压轻微回弹（`scale(0.98)`）。
  - **展开态（胶囊扩大变形）**：通过 `<Teleport to="body">` 在触发胶囊的原坐标无缝接管，以全局统一缓动曲线（`0.34s var(--ui-ease)`）同步平滑放大宽高、圆角（过渡为 `20px` / `16px` 圆角毛玻璃胶囊卡片，`--ui-select-glass` + `backdrop-filter: blur(20px)` + `--ui-select-open-shadow`），同时横幅轻微外扩呼吸；顶部箭头顺滑旋转 `180°`，细分割线自中心展开，各胶囊选项按索引依次交错浮现（stagger `22ms`），选中项呈柔和主题色胶囊高亮并弹出矢量勾选图标；靠近视口底部时自动向上方展开避免裁切。
  - **选中收起态（胶囊平滑收缩）**：点击选项后给予短暂勾选确认微拍（`85ms`），随后选项轻快淡出上收、箭头回旋 `0°`，外框按新标签对应的目标触发胶囊尺寸平滑收缩回原位（`0.26s`），实现“胶囊扩大 → 选中 → 收缩复原”的连续空间动效。
  - **无障碍与键盘**：完整支持 `combobox` / `listbox` / `option` 语义、`↑`/`↓`/`Home`/`End`/`Enter`/`Space` 选择与 `Esc` 优先收起（拦截冒泡不误触外层面板关闭），并遵循 `prefers-reduced-motion`。
  - **主题令牌**：全部依赖 `--ui-select-glass`、`--ui-select-shadow`、`--ui-select-open-shadow`、`--ui-select-divider` 等语义变量，完整适配 `白 / 粉 / 纸 / 夜 / 幕` 五套主题。
- **统一覆盖场景**：目录控制台诗歌本切换下拉框（`size="lg"`）、阅读页歌词段落高亮下拉框（`size="sm"`）、配色主题扩展主题纯图标无标题下拉选择器（`variant="segment"` + `#placeholder` + `hide-menu-header`），以及后续全站任意下拉选择场景。**严禁在业务页面直接使用浏览器原生 `<select>`**。

---

### 家族五：弹窗与浮层（1 类统一形态）

- **标准类名**：`.ui-modal-backdrop` + `.ui-modal`
- **视觉规范**：半透明遮罩 + `4px` 背景模糊；弹窗容器圆角 `14px`、边框 `--ui-modal-border`、阴影 `--ui-modal-shadow`；右上角统一使用 `.ui-btn-icon.ui-sm` 矢量叉号关闭，底部按钮统一右对齐为 `[次要取消]` + `[主确认]`。
- **统一覆盖场景**：同编号多曲调选择弹窗、快速跳号弹窗。

---

### 家族六：层级钻取行（1 类统一形态）

- **标准类名**：`.ui-nav-row` + 内部槽位 `.ui-nav-row-main`（`.ui-nav-row-icon` + `.ui-nav-row-label`）与 `.ui-nav-row-meta`（可选 `.ui-nav-row-dot` + 摘要文字 + `.ui-nav-row-chevron`）
- **视觉规范**：
  - 最小高度 `--ui-ctrl-h-lg`（`40px`）、圆角 `--ui-radius-md`（`9px`）、表面底色 `--ui-surface` + `1px` `--ui-border`；悬浮时切至 `--ui-surface-hover` 与 `--ui-accent-soft-border`，右侧箭头轻微右移 `2px`。
  - 左侧放置极简矢量图标与 2–4 字短标签；右侧放置右箭头（必要时可按需附带状态摘要或强调色圆点）。
- **统一覆盖场景**：目录控制台第一层通往二级「显示设置」页面的水平滑入入口，以及后续任意多层级设置钻取入口。

---

## 4. 矢量图标规范

1. **格式**：内联 `<svg>`，禁止位图 PNG/ICO 或第三方图标字体库。
2. **画布与线宽**：标准 `viewBox="0 0 24 24"`，`fill="none"`，`stroke="currentColor"`，`stroke-width="1.9"`–`"2.1"`，`stroke-linecap="round"`，`stroke-linejoin="round"`。
3. **尺寸阶梯**：
   - 表单内图标 / 小清除图标：`14px` – `15px`
   - 紧凑图标按钮内图标：`16px`
   - 常规图标按钮内图标：`18px` – `20px`
   - 品牌 Logo（`诗幕` 乐谱书页+音符）：`26px`（侧栏） / `30px`（顶栏）

---

## 5. 开发准入与禁用红线（Do / Don't）

| 允许（Do） | 禁止（Don't） |
| :--- | :--- |
| 新增按钮/搜索框/下拉框时直接使用 `.ui-btn-*` / `.ui-input` / `<UiSelect>` | 在单个 `.vue` 中新写 `.my-btn`、`.custom-select` 或原生 `<select>` |
| 使用 `--ui-*` 语义变量适配全部 5 套主题 | 在组件 CSS 中写死 `#2b5ea7`、`#cbd5e1`、`#ffffff` 等单主题颜色 |
| 用清晰矢量 SVG 图标配合 `title` 与 `aria-label` | 为通用图标按钮附加冗长文字说明（如“进入全屏”“快速跳转”） |
| 确需新控件类别时先更新 `ui-primitives.css` 与本文档 | 绕过设计系统直接在页面叠加一次性样式补丁 |
