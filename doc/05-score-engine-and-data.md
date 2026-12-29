# 05 · 简谱矢量引擎与静态资源契约

诗幕的核心竞争力之一是**纯前端零依赖的矢量简谱解析与渲染引擎**，配合**低带宽严格按需的位图渲染器**，统一支撑矢量诗集、扫描位图诗集与混合双源诗集。

---

## 1. 源数据解密与离线导入链路

源数据库位于维护者本机（仅由 `admin/` 本地只读扫描，绝不上传至仓库或前端）：

1. **`pu.db`（矢量简谱库）**：标准 SQLite 3，包含 `regular`、`big`、`projection` 三张表（列：`id`, `content`, `timestamp`）。
   - 解密流程：`Base64 Decode → GZIP Decompress → AES-256-ECB Decrypt → PKCS#7 Unpad → UTF-8 明文 DSL`。
2. **`books.db`（目录与元数据）**：提供诗歌本清单、每首诗歌的 `id`、`bookid`、编号 `no`、次级分区标记 `a`（`0` 为正编，`1` 为短歌/附录等独立编号分区，分别自动生成 `短{no}` / `附{no}`）、同号多版本标记 `mt`（如 `''` / `'b'`）、标题、分类、首句及拼音首字母。
3. **本地扫描位图目录**：按诗集与曲号组织的扫描图片，导入时复制至 `public/scores/bitmaps/book-{id}/` 并写入清单。

完整 DSL 词法与对齐规则详见专项规范：[src/jianpu/DSL_SPEC.md](../src/jianpu/DSL_SPEC.md)。

---

## 2. 纯前端矢量简谱引擎（`src/jianpu/`）

| 模块 | 职责说明 |
| :--- | :--- |
| `parsers/regularParser.js` | 常规出版模式 DSL → `ScoreIR` 解析器 |
| `parsers/bigParser.js` | 大字阅读模式独立解析器 |
| `parsers/projectionParser.js` | 投影分页模式独立解析器（按 `***` 分页符拆页） |
| `parsers/index.js` | 按 `mode` 调度对应解析器（`parseScoreByMode`） |
| `projectionLayout.js` | 投影版多行均布与大屏字号排版计算 |
| `transpose.js` | 调号（如 `1=Eb → 1=F`）与全部和弦实时半音移调 |
| `svgRenderer.js` | 将 `ScoreIR` 渲染为高清晰度、多主题适配的 SVG 字符串数组 |
| `scoreStore.js` | 按 `bookId + mode` 懒加载并联合内存与 IndexedDB 缓存数据包，离线自动回退，缺失模式按 `regular → big → projection` 回退 |
| `offlineCache.js` | 基于浏览器 IndexedDB 的本地离线缓存引擎，分策略管理 `manifest`/`config`、矢量分包与位图二进制 `Blob`，支持体积统计、进度下载、取消与按本/按模式精准删除 |

### 关键排版设计约束
- **歌词段号独立对齐**：每段开头的段号（如 `1.`、`2.`）独立绘制在歌词列左侧，**不占用第一行歌词字宽**，确保第 1 行与第 2 行及后续行首字严格垂直对齐。
- **投影大屏字号基准**：通过 `public/config.json` 的 `renderer.presets` 可调，当前默认基准为：
  - `regular`：`pageWidth: 860`, `baseNoteSize: 23`, `baseLyricSize: 19.5`
  - `big`：`pageWidth: 860`, `baseNoteSize: 30`, `baseLyricSize: 27`
  - `projection`：`pageWidth: 1280`, `baseNoteSize: 54`, `baseLyricSize: 50`
- **即时全页缓存渲染**：`JianpuRenderer.vue` 在歌曲或样式变化时一次性渲染该首全部页面 SVG，确保投影翻页与左侧缩略图零卡顿。

---

## 3. 低带宽按需位图渲染器（`BitmapRenderer.vue`）

针对扫描位图歌谱体积较大、GitHub Pages 国内访问延迟较高等场景，位图渲染严格执行 **4 条带宽保障策略**：

1. **当前页独占高优**：仅当前激活页挂载 `<img :src>` 并标记 `fetchpriority="high"`，未揭示页绝不发出网络请求。
2. **绘后单页预取**：必须等待当前页加载完成并解码上屏后，才在后台低优先级预取且**仅预取 `activePage + 1`** 一张图。
3. **切页即时中止**：用户若在后台预取完成前切页，立即取消旧预取请求，将 100% 带宽让渡给新目标页。
4. **暗色智能反色与失败重试**：深色/投影主题下支持 CSS 滤镜智能反色（白底黑字转为暗底亮字，可一键切换原色）；单页加载失败时提供统一的 `.ui-btn.ui-btn-primary.ui-sm` 按钮单独重试该页。
5. **浏览器本地按页离线缓存**：实际浏览到的位图页会自动将二进制 `Blob` 缓存至本地 IndexedDB，再次访问即刻离线呈现；绝不主动将未访问页或整本位图写入离线存储，除非用户在「离线缓存」设置中主动选择缓存整本位图。

---

## 4. 静态资源文件契约（`public/`）

### 4.1 `public/scores/manifest.json`
全站目录与检索索引，首页启动时仅需拉取此单个 JSON：
```json
{
  "generatedAt": "ISO-8601",
  "books": [
    {
      "id": 33,
      "name": "712",
      "shortName": "712",
      "format": "vector | bitmap | hybrid",
      "count": 747,
      "categories": ["..."],
      "files": {
        "regular": "book-33-regular.json",
        "big": "book-33-big.json",
        "projection": "book-33-projection.json"
      }
    }
  ],
  "songs": [
    {
      "id": 1001,
      "bookId": 33,
      "no": 1,
      "displayNo": "1",
      "isShort": false,
      "mt": "b (仅同号次版本时存在)",
      "title": "...",
      "initial": "S",
      "category": "...",
      "firstLine": "...",
      "key": "Eb",
      "time": "4/4",
      "verses": 4,
      "hasChords": true,
      "format": "vector | bitmap | hybrid",
      "bitmaps": ["optional-page-1.jpg"]
    }
  ]
}
```

### 4.2 `public/scores/book-{bookId}-{mode}.json`
按诗集和模式拆分的矢量明文映射表：
```json
{
  "1001": "T: ...\n1=Eb 4/4\nQ: ...\nC1: ..."
}
```

### 4.3 `public/config.json`
站点级出厂默认配置，由本地管理后台生成与维护（前端 `siteConfig.js` 带完整范围校验与回退默认值）：
- `configVersion`：整数版本号；递增后强制覆盖已存老版本用户的浏览器默认值
- `siteTitle`：站点名称（当前为 `诗幕`）
- `toc`：`defaultBookId`、`defaultLayoutMode`、`defaultOpenMode`、`enabledModes`（当前出厂默认 `["regular", "projection"]`，`big` 解析器与渲染预设完整保留以备后续按需开启）、`hoverDelayMs`、`mergeMultiTune`
- `viewer`：`defaultReadingTheme`、`defaultProjectionTheme`、`defaultShowChords`、`projectionShowChords`、`defaultFontScale`、`autoHideControlsMs`
- `renderer.presets`：`regular` / `big` / `projection` 三模式的 `pageWidth`、`baseNoteSize`、`baseLyricSize`
