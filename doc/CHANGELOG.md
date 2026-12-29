# 设计演进与变更记录

按时间倒序记录 **诗幕（HymnFlow）** 的功能迭代、界面精修与架构演进。

---

## 2026-12-29

### 精简重构使用指南页（`GuidePage.vue`），提升扫读效率与视觉统一性
- **去冗提效**：移除 [GuidePage.vue](../src/views/GuidePage.vue) 顶部冗余导语区与重复文字返回钮，将品牌标识收进粘性毛玻璃顶栏右侧胶囊；「快速上手」2×2 卡片由长段落改为图标标题 + 3 条极短要点（同步补入实时预览、右键退出、演讲者分栏拖动与离线缓存能力）；「快捷键」升级为「目录 / 阅谱 / 投影 · 演讲者」三栏等高对称速查矩阵；底部收束为单行极简联系反馈卡，全部控件与色彩严格复用全站 `ui-tokens.css` / `ui-primitives.css` 五套主题体系。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 统一分段控件等宽修饰符，修正「投影方式」与「演示屏」按钮等宽对齐
- 在 [ui-primitives.css](../src/styles/ui-primitives.css) 为 `.ui-segmented` 新增 `.is-equal` 等分修饰符（`flex: 1 1 0; min-width: 0`），并在 [TocPage.vue](../src/views/TocPage.vue) 的「投影方式（`全屏 / 演讲者视图`）」与「演示屏（`开启 / 关闭`）」分段器启用，同时将 `.seg-item-wrap` 同步改为 `flex: 1 1 0`，彻底消除按钮字数或状态圆点差异导致的左右不等宽；同步更新 [doc/03-ui-design-system.md](./03-ui-design-system.md)，并重新构建 `dist/` 与 `docs/`。

### 演讲者控制页顶栏取消「聚焦」功能，合并为「关闭」按钮
- 在 [PresenterPage.vue](../src/views/PresenterPage.vue) 顶栏右侧取消原「聚焦」演示窗口功能并移除旁边的独立叉号图标按钮（`.ui-btn-icon`），当演示屏处于连接态时直接呈现统一风格的次要按钮「关闭」（`.ui-btn.ui-btn-secondary.ui-sm`，点击关闭演示窗口），未连接时仍显示「打开演示屏」；同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 重构「显示设置」演示屏控件为同级极简分段开关
- **统一排版与精简信息**：在 [TocPage.vue](../src/views/TocPage.vue) 二级「显示设置」卡片中移除原「投影方式」下方的嵌套卡片框（`.presenter-console-box`）、聚焦按钮及「当前单屏 / 待接副屏」等冗余副屏状态行，改为与「和弦开关」「打开模式」完全同级的独立「演示屏」通栏分段开关（`● 打开 / 关闭`，复用 `.ui-segmented.is-block`；多主控冲突时优雅切换为「接管主控」按钮），视觉节奏与全站五套主题高度一致。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 精简一级控制台「离线缓存」入口，移除外显占用体积提示
- 在 [TocPage.vue](../src/views/TocPage.vue) 一级控制台的「离线缓存」入口行移除右侧占用空间数字（`cache-nav-size`），保持与「显示设置」「使用指南」一致的极简视觉，占用体积仅在进入二级「离线缓存」页内展示；同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 演讲者视图新增上下分栏拖动调高与底栏缩略图等比缩放
- **上下拖动调整高度**：在 [PresenterPage.vue](../src/views/PresenterPage.vue) 主工作区与底部全页缩略图栏之间新增与左右手柄视觉统一的横向分栏手柄（`.presenter-h-splitter`，跨接底栏顶边不额外占高），支持鼠标与触屏指针捕获上下拖动、双击恢复默认高度（`112px`）及键盘聚焦 `↑`/`↓` 微调，安全钳制范围（`76px`–`320px` 且主工作区保留不少于 `240px`）并自动持久化至 `localStorage`。
- **缩略图随高度实时等比缩放**：底部缩略图卡片随拖动高度动态计算 `--thumb-h` 与 `--thumb-w`（保持约 `16:10` 比例），拉高时可放大看清每页缩略谱面，压低时为上方主画面释放更多纵向空间。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 「显示设置」恢复默认配置新增二次确认弹窗
- **防误触确认弹窗**：在 [TocPage.vue](../src/views/TocPage.vue) 二级「显示设置」点击右上角 `↺`（恢复默认配置）图标按钮时，改为弹出统一风格确认模态框（复用 `.ui-modal-backdrop` + `.ui-modal`、右上角关闭钮与底部右对齐 `[取消]` + `[确认恢复]`，完整适配五套全局主题并支持 `Esc` / 点击遮罩取消），避免误点直接覆盖当前偏好设置。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 演讲者切歌控件改为控制卡片内下拉展开，仅支持按诗歌序号精确跳转
- **保持预览与控制常驻**：调整 [PresenterPage.vue](../src/views/PresenterPage.vue) 切歌交互，点击「切歌」（或顶栏歌号 / `G` 键）时不再隐藏「下一页预览」卡片与控制按钮，而是在控制卡片内「切歌」按钮下方平滑展开内嵌数字序号跳转控件（序号输入框 + 诗集前缀快捷钮 + 3×4 紧凑数字键盘），再次点击「切歌」或按 `Esc` 即可收起。
- **严格限定按序号精确跳转**：移除切歌控件的歌名匹配逻辑，仅支持按诗歌精确序号（纯数字如 `49`，或诗集前缀+数字如 `短1`/`附12`）跳转；超出序号范围、序号不存在或输入非序号文本时通过顶部自动消失悬浮提示条（Message Toast）反馈。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 将「投影方式与演示屏控制」移入控制台二级「显示设置」
- **一级控制台收简**：将 [TocPage.vue](../src/views/TocPage.vue) 一级控制台「打开模式」下方的投影子选项（`全屏 / 演讲者视图` 分段器、演示屏连接/打开/聚焦/关闭状态框、主控接管与多屏副屏授权/投放控制）整体移入二级「显示设置」配置卡片中的「投影方式」区块，保持一级控制台简洁稳定、不因切换投影模式而发生高度展开跳动。
- **二级配置统一对齐**：新迁入「显示设置」的「投影方式」控件与配色主题、字号缩放、目录布局、和弦开关保持统一的 `36px` 控件高度节奏，并在站点启用投影模式时随时可调。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 演示窗口支持无控件翻页/Esc 退出，演讲者右栏升级内联精确切歌数字键盘
- **演示窗口双向同步控制（零按钮零提示）**：在 [src/presenter/presenterChannel.js](../src/presenter/presenterChannel.js) 新增 `STAGE_CMD` 反向指令通道与 `exitStageWindow()`，在 [StagePage.vue](../src/views/StagePage.vue) 保持画面绝对纯净（无按钮、无提示、禁右键）的前提下，支持方向键（`↑`/`↓`/`←`/`→`、`PageUp`/`PageDown`、`Space`/`Enter`）、鼠标单击、滚轮与触控滑动翻页，以及 `B` 键纯黑屏、`F11` 全屏和 `Esc` 退出全屏/关闭演示窗口，所有操作实时反向同步至演讲者主控页。
- **演讲者右侧栏精简与内联精确切歌面板**：在 [PresenterPage.vue](../src/views/PresenterPage.vue) 中保持「下一页预览」与「控制按钮」两张独立卡片，移除「上一首 / 下一首」按钮、冗余快捷键文字提示及原模态切歌弹窗，将「纯黑屏 / 恢复画面」与「切歌」并排等宽布局；点击「切歌」（或顶栏歌号 / `G` 键）时，右侧两张卡片整体替换为内联切歌面板（精确搜索输入框 + 诗集前缀快捷钮 + 3×4 数字按钮跳转键盘），严格执行精确跳转（不支持模糊搜索，同号多曲调一步点选），超出范围或未命中时在顶部弹出自动消失的无关闭按钮提示条（Message Toast）。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 「打开模式」迁入目录控制台二级「显示设置」并精简目录放映状态条
- **一级控制台进一步极简**：将 [TocPage.vue](../src/views/TocPage.vue) 右侧控制台第一层的「打开模式（`常规 / 投影`）」移入第二层「显示设置」配置卡片中（位于「和弦开关」与「投影方式」之间），第一层仅保留搜索框、诗歌本下拉框及「显示设置 / 离线缓存 / 使用指南」三个入口；同时在「显示设置」实时预览中切换打开模式可立即联动刷新预览画面。
- **投影专属设置按需显隐**：在 [TocPage.vue](../src/views/TocPage.vue) 二级「显示设置」中，仅当打开模式为 `投影` 时才展示「投影方式（`全屏 / 演讲者视图`）」及「演示屏」开关控制项，切换至 `常规` 模式时自动隐藏，避免无关配置干扰。
- **精简目录顶栏放映状态条**：移除 [TocPage.vue](../src/views/TocPage.vue) 顶部放映状态条中的「黑屏」按钮，仅保留「回到控制」与「关闭演示屏」操作。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 演讲者视图修正末尾纯黑屏误触发「恢复画面」的状态机逻辑
- **区分中途手动黑屏与首尾流程黑屏**：在 [src/presenter/presenterChannel.js](../src/presenter/presenterChannel.js) 新增 `isManualBlackout` 与 `canToggleBlackout` 状态派生，收紧 `presenterToggleBlackout()` 仅在放映中途（`playing ↔ manual-blackout`）生效；当放映到达末尾纯黑屏（`after` /「放映已结束」）或首页前纯黑屏（`before`）时，点击黑屏按钮或按 `B` 键不再恢复画面（需通过「上一页」或底部缩略图显式返回）。
- **按钮文案与禁用态同步**：同步更新 [PresenterPage.vue](../src/views/PresenterPage.vue) 与 [TocPage.vue](../src/views/TocPage.vue) 顶栏放映条的黑屏按钮，末尾/首页前纯黑屏时保持显示「纯黑屏 / 黑屏」并置灰禁用，仅中途手动黑屏时高亮显示「恢复画面」。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 演讲者视图新增左右分栏拖动调宽手柄并精简主画面顶栏提示
- **可拖动分栏调整宽度**：在 [PresenterPage.vue](../src/views/PresenterPage.vue) 主工作区的「演示屏实时画面」与右侧「下一页预览与控制栏」之间新增可拖动竖向分栏手柄（`.presenter-splitter`），支持指针捕获平滑拖动（兼容鼠标与触屏）、双击恢复默认宽度（`316px`）、键盘聚焦 `←`/`→` 微调，并按视口宽度自动安全钳制上下限（右侧 `240px`～`680px` 且左侧主画面保留不少于 `320px`），用户自定义宽度自动持久化至 `localStorage`。
- **精简实时画面上方冗余提示**：移除 [PresenterPage.vue](../src/views/PresenterPage.vue) 左侧主画面顶部的 `.col-head`（「演示屏实时画面 · 状态」与「未连接演示屏，可点击右上角打开」提示），使实时画面镜像向上齐平右侧「下一页预览」卡片、进一步扩大预览面积。
- **全主题联动与窄屏适配**：分栏手柄完全复用 `--ui-border-strong`、`--ui-divider`、`--ui-accent`、`--ui-focus-ring` 等语义令牌适配五套全局主题；`≤ 920px` 窄屏堆叠布局下自动隐藏手柄并恢复默认间距。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 演讲者视图移除待机界面，统一以纯黑屏代替
- **状态机与演示窗口精简**：在 [src/presenter/presenterChannel.js](../src/presenter/presenterChannel.js) 与 [StagePage.vue](../src/views/StagePage.vue) 中彻底移除 Logo 待机态（`standby`）及待机画面元素，演示窗口收敛为「纯黑屏（`#000000`）」与「纯净歌谱投影」两态；预开演示屏、首页前翻、末页播完、主控全部关闭或切换回非演讲者模式均直接呈现绝对纯黑，播完停驻纯黑永不退回主界面。
- **控制界面精简**：在 [PresenterPage.vue](../src/views/PresenterPage.vue)、[TocPage.vue](../src/views/TocPage.vue) 顶部状态条与 [GuidePage.vue](../src/views/GuidePage.vue) 中移除「待机」按钮、底部缩略图「待机」格及 `S` 快捷键，保留一键「纯黑屏 / 恢复画面」（`B`）控制；同步更新 [README.md](../README.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 统一目录控制台一级控件高度与视觉节奏
- **新增大号控件高度标尺**：在 [src/styles/ui-tokens.css](../src/styles/ui-tokens.css) 新增 `--ui-ctrl-h-lg: 40px`，并在 [src/styles/ui-primitives.css](../src/styles/ui-primitives.css) 与 [src/components/UiSelect.vue](../src/components/UiSelect.vue) 中扩展 `.ui-segmented.ui-lg`、`size="lg"` 下拉选择器，同时将 `.ui-nav-row` 的最小高度统一绑定至 `--ui-ctrl-h-lg`。
- **目录控制台一级控件对齐**：在 [TocPage.vue](../src/views/TocPage.vue) 中保持顶部搜索框 `36px` 轻盈高度不变，将诗歌本下拉框、打开模式分段器（`常规 / 投影`）、投影子模式分段器（`全屏 / 演讲者视图`）及单行演示屏状态卡片统一调整为与底部「显示设置 / 离线缓存 / 使用指南」一致的 `40px` 高度（演示屏卡片含副屏提示行时仍自适应向下扩展）。
- **文档与构建同步**：同步更新 [doc/03-ui-design-system.md](./03-ui-design-system.md)，并重新构建 `dist/` 与 `docs/`。

### 优化演讲者视图多屏授权、副屏自动投放与加载后全屏链路
- **多屏权限状态监测与先授权后开窗**：在 [src/presenter/presenterChannel.js](../src/presenter/presenterChannel.js) 新增 `multiScreenPermission`（`unsupported / prompt / granted / denied`）、`secondaryScreenLabel`、`authorizeMultiScreen()` 与 `moveStageToSecondaryScreen()`，实时订阅 `window-management` 权限变化及外接显示器热插拔（`screenschange`）；首次点击「打开演示屏」时先在主窗口完成权限请求，避免新弹窗遮挡浏览器授权框并确保演示窗首次打开即按副屏坐标直落副屏；若用户操作耗时超出浏览器手势窗口导致弹窗被拦截，展示清晰可操作的「已获取副屏权限，请再次点击打开演示屏」提示。
- **页面加载后定位与全屏时机修正**：修正原 `window.open()` 后立即对 `about:blank` 调用 `requestFullscreen({ screen })` 易在导航到 `#/stage` 时失效的问题，改为在演示窗口 `load` 与 `STAGE_HELLO` 就绪后精准校准副屏尺寸并尝试全屏；同时在 [TocPage.vue](../src/views/TocPage.vue) 控制台投影卡片与 [PresenterPage.vue](../src/views/PresenterPage.vue) 顶栏补充极简多屏状态与「授权 / 移至副屏」快捷入口。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 新增双窗口「演讲者视图（Presenter View）」与受控演示屏
- **控制台投影方式细分**：在 [TocPage.vue](../src/views/TocPage.vue) 控制台「打开模式」选择 `投影` 时，新增二级分段器 `全屏 / 演讲者视图`（持久化于 [userPrefs.js](../src/config/userPrefs.js) `projectionMode` 字段）；选择 `演讲者视图` 后展示演示窗口连接状态与「打开演示屏 / 聚焦 / 关闭」控制条，支持提前预开演示窗或在点击诗歌时自动弹出并推送。
- **跨窗口同步引擎、兼容性降级、唯一主控选举与多屏自动投放**：新增 [src/presenter/presenterChannel.js](../src/presenter/presenterChannel.js)，提供运行时兼容性检测（校验 `BroadcastChannel` 实例化可用性、`window.open`、非移动端及非应用内置 WebView；不支持环境下自动置灰禁用「演讲者视图」按钮、悬浮提示原因并回落至全屏投影，路由守卫亦自动兜底回退）；基于 `BroadcastChannel` 与本地心跳协议确保同一浏览器默认仅有一个活跃主窗口控制演示屏（新开第二个主窗口提示冲突并支持显式接管）；支持调用浏览器 Window Management API（`window.getScreenDetails()`）自动识别外接副屏投放并尝试全屏，单屏或不支持环境优雅降级为独立弹窗。
- **纯被控演示窗口（`/#/stage`）**：新增 [StagePage.vue](../src/views/StagePage.vue) 并在 [router/index.js](../src/router/index.js) 配置前置路由守卫与窗口标识锁，彻底禁止演示窗口退回主界面或进入控制台、禁用一切翻页与右键菜单（仅保留双击或 `F11` 全屏）；支持大号浅色诗幕 Logo 待机屏（未全屏时底部显示极淡全屏提示）、纯净歌谱投影态（实时跟随目录显示设置）与绝对纯黑屏三种状态；主窗口全部关闭或切换回非演讲者模式时自动回落 Logo 待机屏。
- **独立演讲者控制页（`/#/presenter/:id`）与目录放映联动**：新增 [PresenterPage.vue](../src/views/PresenterPage.vue)（全站五套主题与 `.ui-*` 统一控件规范），提供实时画面镜像、下一页预演（含黑屏/待机预演）、底部全页缩略图条（含末尾黑屏/待机格）、一键黑屏（`B`）/ 待机（`S`）与快速搜歌切歌（`G`）；实现严格线性翻页路径（`首页前 Logo 待机 ← 第 1 页 ↔ 末页 → 纯黑屏 → 播完 Logo 待机`，永不退回主界面）；返回目录查歌时演示窗保持当前画面，目录顶部浮现轻量毛玻璃「正在放映」状态条。
- **使用指南、文档与构建同步**：同步更新 [GuidePage.vue](../src/views/GuidePage.vue)、[README.md](../README.md)、[doc/02-architecture.md](./02-architecture.md)、[doc/04-features-and-interactions.md](./04-features-and-interactions.md) 与 [TODO.md](../TODO.md)，并重新构建 `dist/` 与 `docs/`。

### 「显示设置」新增实时歌谱预览功能（桌面端全背景预览 / 移动端全屏预览）
- **「显示设置」内嵌预览控制卡片**：在 [TocPage.vue](../src/views/TocPage.vue) 控制台第二层「显示设置」原有配置项不变的基础上，新增「效果预览」卡片（复用 `.ui-field` / `.ui-input`、`.ui-btn-primary` / `.ui-btn-secondary` 等统一全局控件原语），内置**非弹窗式歌号输入框**（留空随机选歌，支持输入编号如 `49`、`附1`、`短5` 或歌名并按 `Enter` 立即预览）、随机换一首按钮、当前预览曲目/页码提示及「预览 / 退出预览」动作按钮。
- **真实引擎实时联动**：预览直接复用 `JianpuRenderer` 与 `BitmapRenderer`，严格按当前所选诗歌本、当前打开模式（`常规 / 大字 / 投影`）及当前主题、字号、和弦、位图优先格式与暗色反色实时渲染，调整任一显示设置即时生效。
- **桌面端与移动端差异化交互**：
  - **桌面端（`> 720px`）**：点击预览后右侧控制台保持原地显示不变，其后方整个视口背景全部切换为实时预览画面，支持实时边调边看与投影点击/滚轮/方向键翻页；点击「退出预览」、返回上一层、收起控制台或按 `Esc` 恢复目录。
  - **移动端（`≤ 720px`）**：点击预览后控制台自动隐藏消失，全屏呈现最终预览效果（支持投影滑动翻页），右上角提供轻透毛玻璃圆钮一键退出并返回「显示设置」。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 新增前端诗歌本浏览器本地离线缓存系统与独立「离线缓存」设置面板
- **基于 IndexedDB 的跨环境离线缓存引擎**：新增 [src/jianpu/offlineCache.js](../src/jianpu/offlineCache.js)，统一兼容 HTTPS、localhost 及局域网 HTTP 环境，分层缓存站点清单/配置（离线自动兜底）、矢量歌谱分包（`book-{id}-{mode}.json`）及位图二进制 `Blob`，支持精确字节占用统计、按 `exportedAt` 版本自动保鲜、并发受控下载与随时取消。
- **精细化矢量 / 位图缓存策略**：
  - **矢量歌本默认策略**：首次访问网站时，后台在空闲阶段自动缓存当前默认歌本的投影版矢量分包；其余歌本或其他播放模式不预先拉取，仅在用户首次访问该歌本对应播放类型的矢量歌谱时自动缓存整本该模式矢量文件至本地（[scoreStore.js](../src/jianpu/scoreStore.js)）。
  - **位图歌本按需策略**：默认绝不主动整本缓存；仅当用户实际打开浏览某个位图页时，才将该页缓存到本地 IndexedDB（[BitmapRenderer.vue](../src/components/BitmapRenderer.vue)）；如需离线整本位图，必须由用户在设置中主动点击下载。
- **独立二级「离线缓存」设置面板**：在 [TocPage.vue](../src/views/TocPage.vue) 右侧控制台新增「离线缓存」钻取入口与独立二级管理页（复用 `.ui-nav-row`、`.ui-segmented`、`.ui-btn` 等统一控件原语），支持查看本地占用总计与每本诗集缓存体积、开关「矢量自动缓存」、逐本按模式一键勾选缓存/删除矢量分包、主动触发/取消整本位图缓存（带实时进度条）、单独清除某本缓存或一键清空全部缓存；同步在 [userPrefs.js](../src/config/userPrefs.js) 持久化 `autoCacheVector` 偏好，并在 [siteConfig.js](../src/config/siteConfig.js) 接入配置离线兜底。
- **文档与构建同步**：同步更新 [doc/02-architecture.md](./02-architecture.md)、[doc/04-features-and-interactions.md](./04-features-and-interactions.md) 与 [doc/05-score-engine-and-data.md](./05-score-engine-and-data.md)，并重新构建 `dist/` 与 `docs/`。

### 修复管理后台点击无响应的模块加载问题
- **根因定位**：此前将五套主题色板重构为单一数据源 `src/config/themes.js` 后，`src/jianpu/svgRenderer.js` 新增了相对导入 `../config/themes.js`；管理后台通过 `/jianpu-engine/` 挂载简谱引擎，浏览器解析该依赖请求 `/config/themes.js` 时因未挂载该路径被回退返回 `index.html`（`text/html`），导致 `admin/web/app.js` 顶层 ESM 加载失败、所有按钮与导航事件未绑定。
- **服务端挂载修复**：在 `admin/server.mjs` 新增只读静态挂载 `/config/` → `src/config/`，恢复 `app.js` 正常加载与实时矢量简谱预览；同步更新 [doc/06-admin-and-deployment.md](./06-admin-and-deployment.md)。

### 投影界面移除左上角返回按钮并改为右键快捷返回弹窗
- **彻底去除投影常驻按钮**：在 [ScoreViewerPage.vue](../src/views/ScoreViewerPage.vue) 中移除投影模式左上角 `.projection-back-btn` 按钮，并清理 [ui-tokens.css](../src/styles/ui-tokens.css) 中不再使用的 `--ui-proj-back-*` 令牌，使投影放映画面实现完全零悬浮元素干扰。
- **新增投影右键快捷返回弹窗**：在投影模式（含末页全黑谢幕屏）拦截浏览器默认右键菜单，在光标附近弹出轻量毛玻璃弹窗（复用 `.ui-modal` 与 `.ui-btn.ui-btn-primary` 全局控件原语，完整适配 5 套主题并自动防视口裁切），提供「返回目录」按钮；点击外部空白或按 `Esc` 仅关闭弹窗，不触发误翻页。
- **文档与构建同步**：同步更新 [doc/01-design-philosophy.md](./01-design-philosophy.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 右侧快捷大纲展开同步让位（彻底消除对百首方块的遮挡）
- **动态按需让位机制**：在 [TocPage.vue](../src/views/TocPage.vue) 中基于 `ResizeObserver` 实时计算视口右缘与 `.main-content` 边界的实际留白，动态注入 `--rail-closed-push` 与 `--rail-open-push`；当右侧短横导航（`.block-toc-rail`）通过悬停、点击或键盘聚焦展开时，主内容区以完全一致的 `0.3s cubic-bezier(0.22, 1, 0.36, 1)` 缓动平滑向左让出独立通道，彻底避免遮挡右侧百首卡片及歌号方块（超宽屏留白已足够时自动保持零位移）。
- **长区间标签防裁切与多断点适配**：展开宽度微调至 `126px`（移动端 `112px`），完整容纳如 `附101 – 附200` / `附201 – 附229` 等较长标签；同步补齐静默态在窄屏下的边缘避让、触屏点击歌号方块防位移误触及中小屏水平间距压缩（仅收紧 `column-gap`，不引发纵向高度跳动）。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

---

## 2026-12-29

### 右侧快捷大纲取消挤压主界面，升级为羽化毛玻璃浮层遮罩
- **主界面零收缩**：移除 [TocPage.vue](../src/views/TocPage.vue) 中右侧快捷大纲（`.block-toc-rail`）展开时挤压/收缩 `.main-content` 的所有动态边距（`railClosedPush` / `railOpenPush` / `.rail-open` 响应式缩排），保持主内容区稳定不跳动。
- **羽化半透明模糊背景**：在 [ui-tokens.css](../src/styles/ui-tokens.css) 新增五主题联动令牌 `--ui-rail-veil-bg`，并在 `.block-toc-rail` 背后新增无交互穿透的羽化毛玻璃柔雾层（`.rail-blur-veil`，采用 `backdrop-filter: blur(7px)` + 左右上下羽化 `mask-image`，并将大纲居中方式由 `transform` 改为无 Backdrop Root 干扰的 `top: 0; bottom: 0; margin: auto 0`），展开时仅使下方被遮挡的局部内容柔和半透明虚化，无生硬方框边界。
- **点击内容直达并自动收起**：柔雾层设置 `pointer-events: none`，点击大纲外部的歌号或空白区域时在正常触发目标点击的同时自动收起大纲，且支持 `Esc` 收起。
- **文档与构建同步**：同步更新 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 歌号悬浮提示重构为「灵动磨砂胶囊」并升级弹性动效
- **全站五主题悬浮提示令牌升级**：在 [src/styles/ui-tokens.css](../src/styles/ui-tokens.css) 完善 `--ui-tooltip-bg`、`--ui-tooltip-border`、`--ui-tooltip-highlight`、`--ui-tooltip-shadow` 与 `--ui-tooltip-dot-glow` 语义派生令牌，全面适配 `白 / 粉 / 纸 / 夜 / 幕` 五套主题。
- **方案 A 灵动磨砂胶囊落地**：重构 [TocPage.vue](../src/views/TocPage.vue) 的歌号悬浮提示为全圆角高透毛玻璃胶囊 + 左侧主题微光圆点 + 动态追踪目标格中心的无重叠小尖角（`--tooltip-arrow-x` + `clip-path`），并将字号收轻为精致克制的 `0.92rem`。
- **保留显示延迟并升级弹性微动效**：继续遵循 `hoverDelayMs` 延时触发（防扫屏闪烁），将入场升级为锚定尖角的微弹性弹出（`cubic-bezier(0.34, 1.56, 0.64, 1)` + 轻度去模糊 + 色点延迟 `60ms` 呼吸点亮），退场轻快回缩并遵循 `prefers-reduced-motion`。
- **文档与构建同步**：同步更新 [doc/03-ui-design-system.md](./03-ui-design-system.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

### 新增「使用指南」页面与控制台跳转入口
- **新增 [GuidePage.vue](../src/views/GuidePage.vue) 与 `/#/guide` 路由**：在 [src/router/index.js](../src/router/index.js) 注册 `guide` 路由，页面完全复用全站 `ui-tokens.css` 与 `ui-primitives.css` 控件规范并联动五套全局主题；采用居中限宽通透卡片排版，简洁呈现四大核心用法（极速找歌、阅谱与调谱、沉浸式投影、全局偏好）、常用快捷键速查与「联系与反馈」（含邮箱展示、`mailto:` 发送邮件及一键复制邮箱反馈），支持 `Esc` 快捷返回目录。
- **控制台新增「使用指南」入口**：在 [TocPage.vue](../src/views/TocPage.vue) 右侧变形胶囊控制台第一层「显示设置」下方新增统一 `.ui-nav-row` 跳转项「使用指南」，点击即可直达指南页。
- **文档与构建同步**：同步更新 [doc/02-architecture.md](./02-architecture.md) 与 [doc/04-features-and-interactions.md](./04-features-and-interactions.md)，并重新构建 `dist/` 与 `docs/`。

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
