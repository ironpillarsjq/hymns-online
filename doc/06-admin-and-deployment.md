# 06 · 本地管理后台与静态部署运维

## 1. 本地管理后台（`admin/`）

### 1.1 隔离与运行机制
- **物理与版本隔离**：`admin/` 与 `scripts/` 已写入 `.gitignore`，**绝不参与前端构建与 GitHub 发布**。
- **零外部依赖**：基于 Node.js 原生 `http` 与内置 `node:sqlite`（`DatabaseSync`），前端界面使用纯 HTML/CSS/JS，免编译即开即用。
- **启动方式**：
  ```bash
  npm run admin
  # 管理界面：http://127.0.0.1:5179/
  # 客户端构建预览：http://127.0.0.1:5179/client-preview/
  ```
- **核心模块**：
  - `admin/server.mjs`：HTTP 服务、静态预览挂载（`/scores-static/`、`/jianpu-engine/`、`/config/`、`/client-preview/`）与全部 REST API。
  - `admin/lib/configSchema.mjs`：管理本地设置（`admin/admin-settings.json`）与客户端默认配置（`public/config.json`）。
  - `admin/lib/dbImporter.mjs`：只读扫描 `pu.db` + `books.db` + 本地扫描位图目录，计算**每本诗集、每种模式（常规/大字/投影）及位图的精确字节体积**，并执行单本或全量导出。
  - `admin/lib/resourceStore.mjs`：管理已导出的 `public/scores/` 资产，支持歌曲 CRUD、位图页增删、孤儿文件检测清理与概览统计。

### 1.2 核心管理能力
1. **数据源配置与扫描**：默认预填本地数据库与位图路径（支持自定义覆盖并本地持久化）；扫描时实时解密估算每本诗集 `regular / big / projection` 各模式矢量 JSON 体积、本地位图张数与体积、源总体积以及已导出磁盘实占体积（精确度 > 99.7%）。
2. **按本导入与策略控制**：支持按书单独设置导入策略（`自动优先矢量` / `仅矢量` / `仅位图` / `矢量+位图`）、自定义书名/简称/排序权重，支持单本增量更新或一键刷新静态资源。
3. **歌谱管理与实时预览**：直接挂载 `src/jianpu/` ESM 引擎实现所见即所得的矢量简谱预览，支持编辑 DSL、元数据与上传/删除位图页。
4. **前端默认配置管理**：可视化调整 `public/config.json`，支持勾选递增 `configVersion` 让客户端生效新默认值。
5. **一键静态构建**：在后台直接触发 `vite build`（`dist/`）与 `vite build --outDir docs --emptyOutDir`（`docs/`）。

### 1.3 管理后台 API 速查

| 方法与路径 | 用途 |
| :--- | :--- |
| `GET /api/overview` | 已导出诗集概览（含各模式矢量体积、位图体积与总占用） |
| `GET / PUT /api/source/settings` | 读取 / 保存本地数据源路径、密钥与导入偏好 |
| `POST /api/source/scan` | 只读扫描 `pu.db` / `books.db` / 位图目录并计算分类型体积 |
| `POST /api/source/import` | 批量按配置导出选定诗集至 `public/scores/` |
| `POST /api/source/books/:id/import` | 单本增量导入或更新，不影响其他已导出诗集 |
| `POST /api/resources/refresh` | 统一刷新静态资源，可选同步构建 `dist/` 与 `docs/` |
| `GET / PUT /api/config`、`POST /api/config/reset` | 读写 / 重置客户端默认配置 `public/config.json` |
| `GET /api/resources/files`、`DELETE /api/resources/files/:name` | 静态文件盘点与孤儿文件清理 |
| `DELETE /api/resources/books/:id` | 删除已导出的单本诗集及关联文件 |
| `GET / POST /api/resources/songs`、`GET / PUT / DELETE /api/resources/songs/:id` | 单曲检索、新增、编辑与删除 |
| `POST /api/resources/songs/:id/bitmaps`、`DELETE .../bitmaps/:name` | 单曲位图页追加与删除 |
| `POST /api/build` | 触发 Vite 生产构建（`target: "dist" \| "docs"`） |

---

## 2. 静态构建与 GitHub Pages 部署运维

### 2.1 常用开发与发布命令

```bash
# 安装依赖
npm install

# 前端本地热更新开发（默认 http://localhost:5173）
npm run dev

# 启动本地管理后台（默认 http://127.0.0.1:5179）
npm run admin

# 构建本地预览产物至 dist/
npm run build

# 构建并覆盖 GitHub Pages 发布目录 docs/
npm run build:docs

# 本地预览 dist/ 构建结果
npm run preview
```

> [!CAUTION]
> Windows PowerShell 5.1 环境下如遇到 `node`/`npm` 未加入全局 PATH，需先挂载 NVM 路径；严禁使用 `&&`/`||`，应使用 `;` 配合 `$LASTEXITCODE` 检查。

### 2.2 GitHub Pages 与自定义域名（`hymnflow.org`）

- **代码仓库**：`git@github.com:ironpillarsjq/hymns-online.git`
- **托管分支与目录**：`master` 分支 `/docs` 目录
- **必备静态文件**（存放在 `public/`，构建时自动同步进 `docs/`）：
  - `public/CNAME`：内容为 `hymnflow.org`，防止每次 `--emptyOutDir` 构建冲掉自定义域名绑定
  - `public/.nojekyll`：告知 GitHub Pages 跳过 Jekyll 处理，直接托管全部静态资源
  - `public/favicon.svg`：全站共享轻量矢量站标
- **Spaceship DNS 解析配置**（`hymnflow.org`）：
  - `@` `A` 记录：`185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`
  - `@` `AAAA` 记录：`2606:50c0:8000::153`、`2606:50c0:8001::153`、`2606:50c0:8002::153`、`2606:50c0:8003::153`
  - `www` `CNAME` 记录：`ironpillarsjq.github.io`
  - 在 GitHub 仓库 **Settings → Pages** 开启 **Enforce HTTPS**。

### 2.3 发布前检查清单
1. 确认 `git status` 未包含任何 `admin/`、`scripts/` 或本地敏感密钥。
2. 确认已执行 `npm run build:docs` 且 `docs/CNAME`、`docs/.nojekyll`、`docs/favicon.svg` 均存在。
3. 确认本次变更已同步更新至 `doc/` 对应文档与 [CHANGELOG.md](./CHANGELOG.md)。
