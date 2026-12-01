# 奇物收藏室 · app

本地单人使用的二次元角色拆解工作台（Electron + React + TypeScript + Vite + electron-builder）。
本目录是 v2.1.0 的完整交付物：壳、主进程 / 预加载、数据模型与规则、路由、store、UI 基元、画布、划分与清单（含两级容器）、词条库与图片图库、首页与检索、收藏品/品类、设置页、AI 识图、报告与导出，以及 Windows 安装包。

- 默认离线；AI 识图默认关闭。在顶栏「设置」中启用并配置服务后，画布选中一张图片并主动点「识别标签」时，应用才会向配置的服务发送该图片。
- 数据是纯文件目录，拷走整个根目录即完整备份；API key 明文保存在数据目录的 `设置.json`，分享/备份时注意保护。
- 视觉按 D3 后置：只有中性浅色一套 token，不实现 03 的双主题 / 深色画布 / 切角皮肤 / 装饰动效。
- 验收记录见 `ACCEPTANCE.md`；本文件只写使用、构建与已知限制。

---

## 1. 快速开始

要求：**Node 24+、npm 11+、Windows x64**（macOS / Linux 理论可跑，本机只验了 Windows）。

```bash
cd app
npm install
npm run dev        # 编译主进程 → 起 Vite → 打开 Electron 窗口
```

| 命令 | 作用 |
|---|---|
| `npm run dev` | 开发模式：先编译 `src/main`、`src/preload`，再启动 Vite + Electron；渲染层热更新，主进程改动需重启 |
| `npm run typecheck` | `tsc --noEmit` 检查渲染层 + 主进程两套 tsconfig |
| `npm test` | Vitest 单测（规则、原子写、仓库、唯一性、撤销、种子、协议、preload 通道） |
| `npm run test:ai-ui` | 构建后，用临时角色库与固定响应在隐藏 Electron 窗口验收识图、撤销、重开与报告导出 |
| `npm run build` | `tsc` 编译主进程到 `dist-electron/`，`vite build` 产出 `dist/` |
| `npm start` | 用 Electron 加载已构建的 `dist/` + `dist-electron/`（生产模式） |
| `npm run package` | 构建后产出 Windows x64 NSIS 安装包 + 免安装目录到 `release/` |
| `npm run package:dir` | 只产出免安装目录 `release/win-unpacked/` |
| `npm run seed` | 在数据根写入种子数据（自动先编译主进程） |
| `npm run clean` | 删除 `dist/`、`dist-electron/`、`release/` |

### 安装包

- 安装包：`app/release/奇物收藏室-Setup-2.1.0.exe`（NSIS，非一键安装，可改安装目录）。
- 免安装目录：`app/release/win-unpacked/奇物收藏室.exe`，整个目录拷走即可运行。
- 应用名「奇物收藏室」，版本 `2.1.0`，appId `com.qiwu.collectionroom`，数据 schema `3`（08 只加可选 `addedAt`，不升 schema）。
- 安装包**未做代码签名**，Windows SmartScreen 会提示「未知发布者」，属预期；点「更多信息 → 仍要运行」即可。
- 安装 / 卸载只动程序目录与快捷方式，**不会删除** `文档\奇物收藏室` 或 `QWS_DATA_ROOT` 指向的用户数据。
- 图标为占位几何图（`build/icon.ico`），后续美术替换时保持文件名即可。

打包环境说明：

- 如果 `electron-builder` 需要下载 NSIS / winCodeSign 而 GitHub 超时，可先设置镜像再打包：
  ```powershell
  $env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
  npm run package
  ```
- 本仓库配置了 `electronDist: node_modules/electron/dist`，打包时直接复用 `npm install` 已下载的 Electron，不再重新下载 Electron 运行时。
- `npm run build` 仍可用；安装包不是运行前提。

补充：

- **Electron 二进制下载失败**（npm 安装脚本或被网络拦截）时，可执行：
  `set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 后删掉 `node_modules/electron` 重装，
  或 `node node_modules/electron/install.js`。
- 如果在 Electron 应用内打开的终端里运行（环境带 `ELECTRON_RUN_AS_NODE=1`），`npm run dev` / `npm start` / `npm run seed`
  的启动器会自动剥掉该变量，避免 Electron 退化成纯 Node。
- `npm run seed -- --force` 只重建固定 id 的示例角色与**未被用户角色引用**的种子词条，**不会动用户角色 / 用户词条**；
  仍被用户角色引用的种子词条会保留原文件（避免删掉用户正在用的词条）。

---

## 2. 数据目录

默认：`app.getPath('documents')\奇物收藏室`（Windows 通常是 `%USERPROFILE%\Documents\奇物收藏室`）。
环境变量 `QWS_DATA_ROOT` 优先（测试、迁移、便携使用）。

```
奇物收藏室/
  收藏品/
    示例角色·巫女-202611250002/     ← 清洗后的角色/收藏品名-YYYYMMDDHHmm
      收藏品.json                   ← CharacterMeta（含 kindId）
      画布.json                     ← CanvasDoc（类别、容器、元素）
      图片/                         ← 入库图片（<清洗原名>-<内容哈希前8位>.<ext>）
      识图/                         ← AI 识别缓存（<图片入库名>.json；仅 AI 使用时创建）
  角色-v1备份/                      ← 仅旧 1.0.3 迁移成功后出现；不自动删除
  词条/
    袴-sterm001.json                ← <可读名>-<id8>.json
    图片/                           ← 词条参考图（唯一文件，可被多个词条引用）
      缩略图/                       ← 图库缓存（<原文件名>.jpg；可重建，不进词条数据）
      原始名.json                   ← 图库「入库文件名 → 原始文件名」sidecar（随整库备份）
  品类.json                         ← 五个内置品类 + 自定义品类配置
  模板/                             ← 旧 1.0.3 模板（只读备份；v3 不再作为数据源）
  导出/
  设置.json                         ← { dataVersion, schemaVersion, kindsVersion, migration?, ai }
```

- 首次启动自动创建以上目录、`设置.json`、`品类.json`；已有文件不覆盖。
- **备份**：整库备份请连同 `词条/图片/`（含 `缩略图/` 与 `原始名.json`）一起复制；只备份词条 JSON 会丢原图与原名。
- **旧 1.0.3 数据首次启动 2.0.0**：自动把 `角色/` 复制为 `收藏品/`、`角色.json` → `收藏品.json`、类别补 `kindId`、容器补 `parentId`，成功后把旧目录改名为 `角色-v1备份/`；失败停止写入、旧数据不删，可修复后重跑。旧模板合并进 character 预设，文件保留。
- 回滚：退出应用，把 `角色-v1备份/` 改回 `角色/`、移走 `收藏品/`，用 1.0.3 打开。详见 §14。
- 数据目录不可写时：弹可读错误、`AppInfo.writable=false`、所有写操作返回 `DATA_ROOT_UNAVAILABLE`，不会静默丢数据。
- 目录里所有 JSON 都是 UTF-8、2 空格缩进、带结尾换行；写文件走「临时文件 → fsync → rename」，同一文件串行排队。
- 读损坏 JSON 会返回带**文件路径**的 `PARSE_ERROR`，且绝不覆盖原文件。

---

## 3. 环境变量

| 变量 | 用途 |
|---|---|
| `QWS_DATA_ROOT` | 覆盖数据根目录（优先级最高；种子 / 测试 / 迁移用） |
| `VITE_DEV_SERVER_URL` | 由 `scripts/dev.mjs` 注入；存在时主进程加载 dev server，否则加载 `dist/index.html` |
| `QWS_SMOKE_DIR` | 开发自检：存在时启动后按步骤打开路由、截图、收集渲染层错误并写 `smoke-report.json` |
| `QWS_SMOKE_CREATE_UI=1` | 自检附加：首页页面级「新建」→ 选品类 → 填名字 → 创建，验证建收藏品 → 跳工作台 |
| `QWS_SMOKE_NEW_NAME` | 上面那步使用的角色名（默认「冒烟新建角色」） |
| `QWS_SMOKE_ACTION=flush-close` | 自检附加：改一次元信息后 100ms 内关窗，验证关闭前强制落盘（AC11） |
| `QWS_SMOKE_NOTE` | flush-close 写入的备注标记（默认带时间戳） |
| `QWS_EXPORT_DIR` | 验收 / 自动化测试用：给「导出 Markdown」固定目录，跳过系统目录选择框；正常使用不要设置 |
| `ELECTRON_BUILDER_BINARIES_MIRROR` | 打包期可选的 electron-builder 二进制镜像（见上节） |

例（PowerShell）：

```powershell
$env:QWS_DATA_ROOT='E:\临时\qws-data'
$env:QWS_SMOKE_DIR='E:\临时\qws-smoke'
npm run dev
```

自检输出：`smoke-<步骤>.png`、`smoke-report.json`（每步的 hash、保存状态、渲染错误列表）。

---

## 4. 模块地图

```
app/
  src/
    shared/                     # 主进程与渲染层共用，纯 TS 无副作用
      types.ts                  # 数据模型（唯一契约）
      ipc.ts                    # window.qws 与 IPC 的请求 / 响应类型
      domain.ts                 # R14 十项纯规则 + 排序 / 包围盒 / 摘要
      constants.ts              # 目录名、限制、中文文案、通道名、八色板、默认清单
      templates.ts              # 默认模板与「模板 → 清单」复制
      ids.ts                    # id、文件名字符串清洗、时间戳格式化
      urls.ts                   # qws:// URL 生成与安全解析
      ai.ts                     # AI 设置默认值、请求 / 候选类型
      kinds.ts                  # 品类配置、五类内置、自定义品类、termKind 助手
    main/
      index.ts                  # 入口：单实例、协议、IPC、菜单、窗口、退出落盘
      window.ts                 # BrowserWindow（1280×800 / 最小 1024×680 / 沙箱）
      menu.ts                   # 关于（含数据目录）、打开数据目录、退出
      flush.ts                  # 关闭 / 退出前的落盘握手（最多 2s）
      smoke.ts                  # 开发自检（仅 QWS_SMOKE_DIR 时运行）
      protocol/qwsProtocol.ts   # qws:// 图片协议（限数据根、防穿越、404）
      ipc/registerIpc.ts        # IPC handler，统一 { ok, data } / { ok:false, error }
      ai/                       # AI 识图：请求、图片压缩、缓存、标签解析、取消
      storage/                  # 原子写、校验、角色 / 词条 / 模板 / 设置仓库、迁移、品类、图片、导出
      seed/                     # 种子数据 + 程序生成 PNG + Electron 种子入口
    preload/index.ts            # 沙箱单文件：只暴露 window.qws（通道名内联，测试对账）
    renderer/
      main.tsx / App.tsx        # 入口 / HashRouter 路由
      app/                      # AppLayout、TopBar、AppBootstrap
      stores/                   # 角色文档、词条、视口、选择、模式、UI、图片入库助手
      ui/                       # UI 基元 + UIHost + IME 组合态助手
      styles/                   # tokens.css / base.css / components.css
      features/workspace/       # WorkspacePage、WorkspaceToolbar、CanvasHost、StatusBar
      features/settings/        # 设置页（AI 识图设置）
      features/{canvas,partition,terms,home,search,report}/  # 画布 / 划分与清单 / 词条库 / 首页与检索 / 报告与导出
  scripts/                      # dev / start / seed / clean / test-ai* 测试入口
  tests 与源码同目录（*.test.ts）
```

**共享文件归属**：`src/main`、`src/preload`、`src/shared`、`src/renderer/{app,stores,ui,styles}`、`src/renderer/features/workspace` 只有 P0 能改；
P1–P5 只改各自的 `features/<模块>` 目录。缺字段 / API 先报总控，不要自行扩契约。

---

## 5. 契约

### 5.1 JSON 字段

文件名是中文，字段名是英文（便于工具处理；本文件即字段字典）。

`收藏品.json`（`CharacterMeta`，内部类型名保留）：`id`、`kindId`（`character` / `scene` / `object` / `vehicle` / `architecture` / 自定义）、`name`、`aliases: string[]`、`source`、`tags: string[]`、`summary`、`coverElementId: string | null`、`note`、`createdAt`、`updatedAt`（ISO 时间）。

`画布.json`（`CanvasDoc`）：`characterId`、`categories`、`containers`、`elements`。

| 对象 | 字段 |
|---|---|
| `Category` | `id`、`kindId: string`（v3；旧数据同时保留 `kind: 'outfit' \| 'action'` 兼容）、`name`、`typeLabel: string \| null`、`aliases: string[]`、`sourceNote`、`note`、`order`、`disabled`、`checklist: ChecklistItem[]` |
| `ChecklistItem` | `id`、`name`、`checked`、`note`、`order` |
| `Container` | `id`、`title`、`categoryId: string \| null`、`parentId: string \| null`（v3；最多两层）、`note`、`colorIndex: 0–7`、`order`、`shape`、`elementIds: string[]` |
| `shape` | 矩形 `{ kind:'rect', x, y, width, height }`；多边形 `{ kind:'polygon', points: [{x,y}...] }`（自动闭合） |
| 元素公共 | `id`、`type`、`x`、`y`、`width`、`height`、`z`、`aiOrigin?`（`{ model, at, confidence }`，仅 AI 落地元素） |
| `image` | 公共 + `fileName`、`originalName`、`pixelWidth`、`pixelHeight`、`byteSize` |
| `text` | 公共 + `text`、`size: 'body' \| 'emphasis' \| 'annotation'`、`bold`、`color: 'default' \| 'accent' \| 'muted'` |
| `arrow` | 公共 + `start: {x,y}`、`end: {x,y}`、`label`、`startElementId: string \| null`、`endElementId: string \| null`、`strokeWidth?`（1–6，默认 2.5）、`colorIndex?`（0–7，默认 4） |
| `termCard` | 公共 + `termId` |

`词条/<名>-<id8>.json`（`Term`）：`id`、`name`、`aliases: string[]`、`kind: string`（v3；旧六值保留，新增品类命名空间如 `scene.structure`）、`summary`、`points: string[]`、`images: [{ fileName, originalName, addedAt? }]`、`createdAt`、`updatedAt`。`addedAt` 是 08 新增的可选入库时间；旧数据缺失时图库按文件 mtime 排序，编辑词条不会丢已有值。

`品类.json`（`KindsConfig`）：`version`、`kinds: KindConfig[]`；每个 `KindConfig` 含 `id`、`name`、`structure`（`strict | loose`）、`builtIn`、`categoryPresets`、`termKinds`、`aiPrompt`、`promptVersion`。内置五类：角色 / 场景 / 物品 / 载具 / 建筑；自定义品类的 `kindId` 建后锁死，只可改显示名和配置。

`模板/*.json`：旧 1.0.3 模板文件，v3 仅作迁移来源 / 备份保留，不再作为新类别数据源。

`设置.json`（`AppSettings`）：`dataVersion`（3）、`schemaVersion`（3）、`kindsVersion`、`createdAt`、`migration?`（`{ at, fromSchema, backupDir, copiedCount }`）、`ai`。`ai` 保存 AI 识图开关、服务地址、模型、token 上限、发送扩展参数、报告标记与 **apiKey 明文**；渲染层通过 `window.qws.settings.get()` 只能拿到 `hasKey: boolean`，拿不到 apiKey。缺少 AI 字段的旧 `设置.json` 按 `AI_DEFAULTS` 迁移补齐。

写盘前的校验（主进程）：`id` 唯一、`categoryId` 存在、`container.elementIds` / 箭头两端引用存在、类别与同类别容器不重名、元素与清单字段类型正确、时间可解析。
不合法直接拒绝写入并返回 `VALIDATION_ERROR`（带字段路径），不会写坏原文件。

### 5.2 `window.qws`（preload 暴露，统一 `ApiResult<T>`）

```ts
type ApiResult<T> = { ok: true; data: T }
  | { ok: false; error: { code: ApiErrorCode; message: string; detail?: unknown } };
```

```ts
window.qws.app.getInfo(): Promise<ApiResult<AppInfo>>
window.qws.app.openDataRoot(): Promise<ApiResult<null>>
window.qws.app.onFlushRequest(handler: () => Promise<void> | void): () => void  // 返回取消监听

window.qws.characters.list(): Promise<ApiResult<CharacterSummary[]>>          // 最近编辑倒序；坏目录会跳过
window.qws.characters.listFailures(): Promise<ApiResult<CharacterFolderFailure[]>>  // 读取失败的角色目录（首页失败卡片）
window.qws.characters.revealFolder(folder: string): Promise<ApiResult<null>>  // 只接受目录名；主进程校验后打开
window.qws.characters.create(input: CreateCharacterInput): Promise<ApiResult<{ meta, doc }>>  // input 含 kindId
window.qws.characters.load(characterId): Promise<ApiResult<{ meta, doc }>>
window.qws.characters.save(characterId, { meta, doc }): Promise<ApiResult<{ savedAt }>>
window.qws.characters.remove(characterId): Promise<ApiResult<null>>            // 删整个收藏品目录，词条不删

window.qws.kinds.list(): Promise<ApiResult<KindConfig[]>>
window.qws.kinds.create({ name }): Promise<ApiResult<KindConfig>>
window.qws.kinds.update({ id, name, categoryPresets, termKinds, aiPrompt }): Promise<ApiResult<KindConfig>>
window.qws.kinds.remove(kindId): Promise<ApiResult<null>>                     // 内置 / 有收藏品时拒绝

window.qws.images.pick(target): Promise<ApiResult<{ canceled: boolean; files: PickedImageFile[] }>>
window.qws.images.importImage(target, { originalName, bytes, pixelWidth, pixelHeight }): Promise<ApiResult<ImportedImage>>

window.qws.terms.list(): Promise<ApiResult<TermWithStats[]>>                   // 带 referenceCount
window.qws.terms.save({ id?, name, aliases?, kind?, summary?, points?, images? }): Promise<ApiResult<{ term, created }>>
window.qws.terms.remove(termId): Promise<ApiResult<null>>                      // 有引用返回 IN_USE
window.qws.terms.references(termId): Promise<ApiResult<{ count, references }>>
window.qws.terms.importImage(payload): Promise<ApiResult<ImportedImage>>
window.qws.terms.imageLibrary(): Promise<ApiResult<{ images: ImageLibraryItem[]; orphanCount: number }>>
window.qws.terms.assignImages({ fileNames, termIds, originalNames? }): Promise<ApiResult<AssignImagesResult>>
window.qws.terms.removeImage({ termId, fileName }): Promise<ApiResult<RemoveImageResult>>
window.qws.terms.deleteImages({ fileNames }): Promise<ApiResult<DeleteImagesResult>>

window.qws.templates.getAll(): Promise<ApiResult<ChecklistTemplate[]>>
window.qws.templates.save(template): Promise<ApiResult<ChecklistTemplate>>
window.qws.settings.get(): Promise<ApiResult<AppSettings>>                     // ai 只含 hasKey，不含 apiKey
window.qws.settings.save({ enabled, baseUrl, model, maxTokens, sendProviderExtras,
  markAiInReport, apiKey?, clearKey? }): Promise<ApiResult<AppSettings>>
window.qws.ai.recognize(characterId, elementId, refresh): Promise<ApiResult<Recognition>>  // 主进程代理请求
window.qws.ai.cancel(characterId, elementId): Promise<ApiResult<null>>

window.qws.export.chooseDirectory(): Promise<ApiResult<string | null>>
window.qws.export.writeReport({ characterId, directory, fileName, markdown,
  images: [{ fileName, exportName }] }): Promise<ApiResult<{ path, imageCount, missingImages }>>
```

- `target = { kind: 'character', characterId } | { kind: 'term' }`。
- `PickedImageFile = { originalName, byteSize, bytes: ArrayBuffer }`：主进程负责弹系统选择框并读字节，
  **像素尺寸由渲染层量**（`createImageBitmap`，失败回落到 `<img>`），再调 `importImage` 入库。
- `ImportedImage = { fileName, originalName, pixelWidth, pixelHeight, byteSize, oversize, url }`；
  `oversize` 表示超过 20MB（仍入库）。`url` 已可直接用于 `<img src>`。
- 图片 URL 用共享助手生成，不要手拼：
  `characterImageUrl(characterId, fileName)` → `qws://character/<id>/<文件名>`
  `termImageUrl(fileName)` → `qws://term/<文件名>`
- 错误码：`INVALID_INPUT`、`NOT_FOUND`、`DUPLICATE_NAME`、`IN_USE`、`PARSE_ERROR`、`VALIDATION_ERROR`、
  `IO_ERROR`、`UNSUPPORTED_FORMAT`、`DATA_ROOT_UNAVAILABLE`、`UNKNOWN`。

### 5.3 store（`src/renderer/stores`，也可从 `stores/index.ts` 一次性导入）

```ts
// 角色文档（当前打开的角色）
useCharacterStore(selector)   // state: characterId, meta, doc, status, loadError, loadErrorPath,
                              //        saveState, saveError, past, future, revision, lastSavedAt
characterActions.open(id): Promise<boolean>       // 切换前强制落盘，失败则不切换
characterActions.close(): Promise<void>
characterActions.commit(mutator: (draft: CanvasDoc) => void): void  // 深拷贝上改，压撤销栈，1s 防抖落盘
characterActions.undo() / redo(): void
characterActions.forceSave(): Promise<boolean>    // 立即落盘（关闭 / 切模式 / 切角色 / 离开工作台；先 flush P2 本地文本草稿）
characterActions.retrySave(): Promise<boolean>
characterActions.setMeta(patch): boolean          // 元信息，不进撤销栈
characterActions.rename(name): Promise<boolean>
characterActions.removeCurrent(): Promise<boolean>
characterActions.hasUnsavedChanges(): boolean
// 选择器 hooks：useCharacterDoc / useCharacterMeta / useCharacterStatus / useCharacterLoadError /
//               useSaveStatus / useCanUndo / useCanRedo

// 词条
useTerms(), useTermStore(selector), useTermStatus()
termActions.load() / refresh() / save(input) / create(input) / update(id, input) / remove(id) /
            references(id) / getById(id) / getByNormalizedName(name) / isNameAvailable(name, excludeId?)
// save/remove 返回 ApiResult；成功后自动刷新列表与引用数

// 视口（P1/P2）
useViewport(): {
  scale, x, y, offset: {x,y}, hostRect,
  screenToCanvas(clientPoint), canvasToScreen(canvasPoint),   // client 坐标（MouseEvent.clientX/Y）
  localToCanvas(localPoint), canvasToLocal(canvasPoint),      // 以视口左上角为原点
  zoomAt(clientPoint, factor), panBy(dx, dy), resetZoom(),
  fitTo(bounds, padding?), centerOn(canvasPoint)
}
viewportActions.*  // 非 React 环境或事件处理器里直接调

// 选择
useSelection(): { elementIds, containerIds, setElements, addElements, toggleElement,
                  selectAllElements, clearElements, setContainers, addContainers,
                  toggleContainer, clearContainers, clearAll }

// 模式
useWorkspaceMode(): { mode: 'canvas' | 'partition', isCanvas, isPartition, setMode(mode, { flush? }) }
// setMode 默认强制落盘、清空容器选择、保留元素选择

// UI 浮层
useUIStore(selector)
toast(message, tone?, durationMs?) / confirm({ title, message?, confirmLabel?, cancelLabel?, danger? })
openContextMenu(x, y, items) / closeContextMenu() / openDrawer({ title, content, width }) / closeDrawer()
uiActions.*  // 与上面同名的方法集合

// 图片入库助手（P1 直接用）
importImageFile(target, file) / importImageBlob(target, blob, name)
pickAndImportImages(target)  // 系统选择框 → 逐张入库，返回 { imported, errors }
measureImageSize(bytes, mime)
```

约束：

- 所有数据修改走 `characterActions.commit`，自动进撤销栈并防抖落盘；不要直接改 store 里的 `doc`。
- 撤销栈按角色，容量 **50 步**，打开角色时为空；词条库 / 首页操作不进撤销栈。
- `commit` 里不能改 `characterId`；主进程还会做结构校验。
- 保存失败时状态条显示「保存失败 + 重试」，`saveState` 为 `error`。

### 5.4 路由 / 工作台 / 画布宿主（P1–P5 的插槽）

- HashRouter：`/`、`/terms`、`/character/:characterId/workspace`、`/character/:characterId/report`；未知路径回 `/`。
- 工作台布局：顶部工具行（模式切换 / 撤销重做 / 缩放百分比 / 显示全部 / 报告入口）→ 左侧工具条（56px，
  `CanvasToolbar` 或 `PartitionToolbar`）→ 划分态左树（240px，`CategoryTree`）→ `CanvasHost` → 右检查器（320px，
  `CanvasInspector` 或 `PartitionInspector`）→ 状态条（28px）。
- 路由参数 `?focus`、`?mode=partition`、`?category`、`?container` 原样保留；`?mode=partition` 时进入划分态。
- `CanvasHost` 固定渲染顺序：`ContainerLayer` → `ElementLayer` → `PartitionOverlay`，三层都收 `{ mode }`。
  世界层是**零尺寸绝对定位容器**：元素请用 `position:absolute; left/top = 画布坐标; width/height` 渲染，
  背景网格不会抢 pointer 事件；`ContainerLayer` / `ElementLayer` 有内容后左下角占位提示会自动消失。
- 画布交互：滚轮以指针为中心缩放（10%–400%）、空格 + 拖动或中键拖动平移；普通左键事件不被宿主拦截。
- 图片：`<img src={characterImageUrl(characterId, imageElement.fileName)} />`；加载失败显示占位与原文件名。
- 确认弹窗 / 右键菜单 / Toast / 抽屉：直接用 `ui/` 基元或 `toast/confirm/openContextMenu`。

### 5.5 UI 基元

`Button`、`IconButton`、`Input`、`Textarea`、`Select`、`Checkbox`、`Field`、`Modal`、`ConfirmDialog`、`Toast`、
`ContextMenu`、`Drawer`、`EmptyState`、`Tag`、`Tooltip`（`title` 兜底）、`UIHost`（全局浮层挂载点）。

- 颜色 / 间距 / 字号 / 圆角 / 层级 / 布局尺寸全部在 `styles/tokens.css`；组件不写死颜色。
- 弹层、确认、右键菜单、抽屉都能用 Esc 关闭；中文界面；字体系统中文栈；图标 `lucide-react`。

---

## 6. 功能模块

| 模块 | 目录 | 内容 |
|---|---|---|
| 壳 / 数据层 | `src/main`、`src/preload`、`src/shared` | 数据目录、原子写、仓库、IPC、协议、单实例、关闭落盘 |
| 路由 / store / UI | `src/renderer/{app,stores,ui,styles}`、`features/workspace` | 顶栏、模式、选择、视口、撤销、浮层、状态条、错误边界 |
| 画布 | `features/canvas` | 图片 / 文本 / 箭头 / 词条卡、吸附、缩放平移、复制粘贴、层级、撤销 |
| 划分与清单 | `features/partition` | 类别、容器（矩形 / 多边形）、关联、未归档、顺序、清单、模板 |
| 词条库 | `features/terms` | 列表 / 图片视图、类型 / 空词条筛选、引用统计、参考图、待归类、批量归类、图库大图 / 删除、选择器 / 详情 |
| 首页与检索 | `features/{home,search}` | 角色墙、排序筛选、新建 / 编辑 / 删除、全局搜索、失败目录卡片 |
| 报告与导出 | `features/report` | 现算报告、章 / 节排序、预览、复制与导出 Markdown、缺图占位 |
| 设置页 | `features/settings` | AI 识图表单、key 留空 / 清除、保存 / 回显、非法地址提示 |
| AI 识图 | `main/ai/**`、`shared/ai.ts`、`features/canvas/AiTools.tsx` | 主进程请求 OpenAI 兼容 `/chat/completions`、识别缓存、候选审核、落地词条卡 / 文字 / 箭头 |

服务端能力全部经 `window.qws`（`src/preload/index.ts`）访问；渲染层不碰 fs / ipcRenderer。

---

## 7. 实现要点

- **自动保存**：`commit` / `undo` / `redo` / `setMeta` 后 1 秒防抖；切模式、切角色、离开工作台路由、关闭窗口、退出应用强制落盘。
- **关闭流程**：主进程 `close` / `before-quit` 通过 IPC 请求渲染层 `forceSave`，最多等 2 秒；超时或失败弹窗确认，不静默丢数据。
- **原子写**：同目录 `.tmp` → `fsync` → `rename`；同一文件写操作串行；失败清理临时文件、保留原文件。
- **图片**：渲染层量好像素尺寸后交字节给主进程；主进程按 `<清洗原名>-<sha256 前 8 位>.<ext>` 落盘，同名同内容复用；
  允许 png / jpg / jpeg / webp / gif；>20MB 标 `oversize` 仍入库。
- **词条**：名称 NFKC + 去首尾空格 + 忽略大小写后全局唯一；改名只改名称字段（卡片按 id 跟随）；
  删除前扫描全部角色，有引用拒绝并返回 `{ count, references }`；只删除不再被任何词条引用的参考图。
- **引用计数**：按画布上的词条卡数量计；`references` 按容器位置展开（一张卡在两个容器里给两行）。
- **图库**：`词条/图片/` 是共享池；归属现算「扫全库词条 images」，待归类 = 池中不被任何词条引用的文件；每页 60、只渲染当前页，缩略图 IntersectionObserver 懒加载 + 并发 5；缩略图缓存 `词条/图片/缩略图/` 可重建，不进词条 JSON。删除原图会清引用、原图、缩略图和 sidecar；**删除不可撤销**，确认框写引用数。`原始名.json` 记录「入库名→原名」，随整库备份；旧孤儿无 sidecar 时只能显示入库名。
- **进度**：类别进度 = 已勾 ÷ 总数，向下取整；总进度 = 启用且有清单项的类别百分比算术平均，再向下取整（A1）。
- **报告排序**：`y` 升序，纵向差 ≤ 32 画布单位视为同一行，再按 `x` 升序（A8）。
- **右栏折叠**：`WorkspacePage` 本地状态 + `localStorage['qws.inspector.collapsed']`；折叠为 36px rail，展开 320px；折叠时不挂载检查器，画布 flex 自动变宽，不写角色数据、不进撤销栈。
- **AI 识图**：key 只在主进程磁盘设置中；请求由主进程发 `POST <baseUrl>/chat/completions`（Bearer），图片缩到 `maxImageEdge` 后发送；结果缓存在角色 `识图/`，命中缓存可离线；落地元素写入 `aiOrigin`，报告按 `markAiInReport` 标注「（AI）」。AI 默认关闭，未见 key / 未启用时画布只显示禁用入口 + `/settings` 链接。
- **设置页**：AI key 明文保存在 `设置.json`，渲染层只能拿 `hasKey`；服务地址由主进程校验，非法格式统一提示「请输入有效的服务地址」。
- **种子**：`npm run seed` 在 Electron 内运行以复用 `app.getPath('documents')`（避免 OneDrive 重定向导致写错位置）；
  示例角色 2 套服装 + 1 个动作、3 个容器、10 个元素、6 个词条，覆盖进度 / 未归档 / 一词多条引用 / 空词条。

---

## 8. 测试与自检

`npm test` 覆盖：

- `shared/domain.test.ts`：R14 全部规则（名称归一、进度、未归档、反查、引用扫描、报告排序、点在容器内、包围盒、摘要、空词条）。
- `shared/ids.test.ts`：文件名清洗（非法字符 / 首尾点 / 长度）、id、时间戳、扩展名。
- `main/storage/atomic.test.ts`：原子写、并发串行、写一半失败不产生坏文件、损坏 JSON 带路径报错。
- `main/storage/migration.test.ts`：v1/v2 → v3 复制、补 kindId/parentId、备份、幂等、模板合并、失败不覆盖。
- `main/storage/kindsRepo.test.ts`：五类默认、自定义品类 CRUD、删除保护、kindId 锁死、提示词版本。
- `shared/kinds.test.ts`：预设清单、品类提示词、termKind 回退、自定义品类默认值。
- `main/storage/characterRepo.test.ts`：目录命名 / 重名追加 / 改名不改目录、保存校验、损坏数据、摘要。
- `main/storage/termRepo.test.ts`：袴 / 袴 / 褂 唯一性、改名、引用计数、删除保护、参考图归属。
- `main/storage/imageStore.test.ts`：命名与哈希、复用、格式、20MB、词条例图目录。
- `main/storage/dataRoot.test.ts`：目录结构、设置与模板、损坏设置、不可写。
- `main/storage/settingsRepo.test.ts`：AI 服务地址合法 / 非法（含中文错误文案）与 URL 归一化。
- `main/ai/recognition.test.ts`：AI 设置校验、请求体、标签解析、缓存、刷新 / 取消、key 脱敏。
- `main/protocol/qwsProtocol.test.ts`：两种 URL、路径穿越、404、真实文件解析。
- `main/seed/seed.test.ts`：种子摘要、覆盖项、PNG、默认跳过、`--force` 保留用户数据。
- `renderer/stores/characterStore.test.ts`：打开 / 失败落盘 / 30 步撤销重做 / 删容器与删元素的撤销 / 跨状态 / 50 步上限 / 1 秒防抖自动保存 / 保存失败重试 / 切角色先落盘 / forceSave 前 flush 本地草稿。
- `renderer/ui/ime.test.ts`：IME 组合态（`nativeEvent.isComposing` / `keyCode 229` / composition 起止）与 Enter 判定。
- `renderer/stores/pendingDrafts.test.ts`：局部草稿注册、flush、取消登记、单个失败不阻断。
- `renderer/stores/workspaceModeStore.test.ts`：切模式先落盘、清容器选择、失败不切换。
- `renderer/stores/viewportStore.test.ts`：坐标互转、指针为中心缩放、10%–400% 限制、平移、fitTo、centerOn、resetZoom。
- `renderer/features/canvas/geometry.test.ts`：命中、吸附、移动 / 缩放 / 删除 / 复制、层级、画布坐标、箭头整体移动 / 内部绑定 / 颜色粗细。
- `renderer/features/canvas/arrowCompat.test.ts`：旧箭头缺 `strokeWidth` / `colorIndex` 时补 2.5 / 4，非法值 clamp / 回退，绑定校验不放宽。
- `renderer/features/canvas/aiBatch.test.ts`、`termCardZ.test.ts`：AI 落地元素字段 / 报告标记、词条卡底层 z 与拖卡带文字。
- `renderer/features/partition/partitionLogic.test.ts`：名称唯一、容器形状、关联 / 补挂、组内顺序、删类别二选一、清单、模板、两级容器 / 三层拒绝 / 自动关联跳过子范围 / 删父级联。
- `renderer/features/home/homeModel.test.ts`：排序筛选、封面回退、表单转换、删除影响、时间文案。
- `renderer/features/search/searchModel.test.ts`、`searchCache.test.ts`：分组命中、路径、路由、缓存、失败降级。
- `renderer/features/terms/termLogic.test.ts`：名称归一、空词条、排序、草稿转换。
- `main/storage/termGallery.test.ts`：addedAt 回退/保留、图库磁盘∪引用、孤儿/missing、webp/gif 缩略图回退、归类/移除/删除、2000 文件扫描。
- `main/storage/termImageNames.test.ts`：`原始名.json` sidecar 读写、批量缺省补、损坏回退、删除清理。
- `main/storage/thumbnails.test.ts`：缩略图生成/命中/失败回退、并发限制、删除。
- `renderer/features/terms/galleryModel.test.ts`、`thumbnailScheduler.test.ts`：筛选/排序/分页/选择/删除文案/导入分流/去重、缩略图并发 5。
- `renderer/features/settings/settingsModel.test.ts`：AI 表单默认值、key 留空 / 清除、maxTokens 回退、保存入参不含 hasKey。
- `renderer/features/report/reportModel.test.ts`、`reportMarkdown.test.ts`、`reportOrder.test.ts`：章 / 节结构、元素排序、四态箭头、词条、未归档、Markdown、缺图、拖拽写回、AI 来源标记、品类抬头、两级小节编号 `1.1.1`。
- `preload/channels.test.ts`：preload 内联通道名与 `shared/constants.ts` 对账。

离线 AI UI 自检（mock fetch，不使用真实 key/网络）：

```powershell
npm run build
npm run test:ai-ui
```

该脚本在隐藏 Electron 窗口内用临时角色库与固定响应验证识图、候选勾选、落地、撤销/重做、缓存、报告预览与 Markdown；真实服务接口未测（需要用户自己的 key/网络），见 `ACCEPTANCE.md`。

开发自检（需要图形界面）：

```powershell
$env:QWS_DATA_ROOT='临时数据目录'      # 可省略，用真实数据目录
$env:QWS_SMOKE_DIR='临时输出目录'
npm run dev
```

会依次打开四条路由 + 未知路由，截图、记录渲染层错误（`window.__qwsDevErrors`）与保存状态，输出 `smoke-report.json`。
`QWS_SMOKE_CREATE_UI=1` 额外验证「首页新建角色 → 工作台」；`QWS_SMOKE_ACTION=flush-close` 验证「改完立即关窗不丢」。

验收实测结果见 `ACCEPTANCE.md`（25 条 + 01 §13 异常表 + 性能 + 安装 / 卸载 + 强退 / 只读 / 迁移）。
---

## 9. 已知限制

1. **视觉后置**：仅中性浅色一套 token，未实现 03 的双主题、深色画布、切角皮肤、发光与装饰动效；等美术文档补齐后单开「视觉收口」。
2. **安装包未签名**：`奇物收藏室-Setup-2.1.0.exe` 没有代码签名，SmartScreen 会提示「未知发布者」；不做自动更新、不联网。
3. **开发模式有 Electron 安全警告**：dev 不注入 CSP（否则 Vite HMR / React Refresh 的内联脚本会被拦），
   控制台会出现一条 `Electron Security Warning (Insecure Content-Security-Policy)`；生产构建由 `vite.config.mts` 注入 CSP，无此警告。
4. **坏角色目录只读展示**：某个角色 JSON 损坏时 `characters.list` 仍跳过该目录以保证首页可用，首页用「读取失败」卡片显示目录名 / 路径 / 错误，可 `打开所在目录`；应用不会自动修复、不会覆盖原文件。修好文件后点「重试」。
5. **词条引用统计需扫描全部角色**：角色很多时 `terms.list` / `references` 会变慢；v1 数据量下可接受，未做缓存。
6. **撤销是整份快照**：50 步上限（R7）；大画布多步操作内存占用会上升。
7. **单实例**：第二实例会聚焦已有窗口（已实测第二实例退出、首实例存活）；未做同一角色双开检测（D7）。
8. **关闭请走主进程路径**：用户点窗口 X、菜单「退出」、系统关机都会走 flush 握手；
   渲染层 `window.close()` 由 Electron 直接关闭、不经过本项目的落盘握手，后续如需应用内关闭按钮请先报总控加 IPC。
9. **`npm run seed` 依赖 Electron 启动**：种子入口在 Electron 主进程里跑以保证数据根与正式启动一致；无图形界面的机器需先配置 `QWS_DATA_ROOT` 并保证 Electron 可启动（本机 Windows 已验）。
10. **没有数据库 / 索引**：性能上限取决于文件数与画布元素数；超过 500 个元素时画布会提示，缩放 / 拖动可能变慢。
11. **结构树 12px 整树竖条（低优先级）**：P2 结构树滚动条在窄宽度下略占位，不影响操作；W4 未改 P0 布局。
12. **旧模板文件只作备份**：2.0.0 起品类预设存在 `品类.json`，`模板/服装.json` / `动作.json` 只用于迁移合并与备份，不再由 UI 编辑。
13. **文本草稿 flush 覆盖范围**：P2 的类别 / 容器 / 清单输入（800ms 防抖）会在关窗、切模式、切角色、离开工作台、搜索跳转前 flush；词条编辑器有自己的 400ms 保存队列与切词条 flush，新建草稿不会因关窗自动创建。右栏折叠会先 unmount 检查器，P2 草稿由组件 unmount flush 写入 store，不会丢最后一段文字。
14. **AI 真实接口未测**：仓库内只用 mock fetch / 临时角色库跑 `npm run test:ai-ui`；没有用户 key 与网络，真实服务成功 / 失败、限流、超时未实测（ACCEPTANCE 明确标注）。
15. **AI key 明文**：按设计保存在数据目录的 `设置.json`；只对渲染层隐藏，不加密。分享或备份数据目录前请保护该文件。
16. **右栏折叠状态是 UI 记忆**：存在本机 `localStorage`（`qws.inspector.collapsed`），不写入角色数据；换机器 / 清缓存后恢复展开。
17. **旧 1.0.3 不识别 v3**：无法由新代码强制让旧版拒绝；实测旧版打开 v3 显示 0 个收藏品且不损坏数据，但不能编辑/回滚，必须按 §14 手动切回备份。
18. **07 美术文档未同步**：`03-美术与UI设计.md` §7.7 仍写“不允许嵌套”；代码已实现两级容器，视觉按最小区分（同色 + 编号/缩进）处理，等美术文档更新。
19. **图库删除不可撤销**：删图会从所有引用词条移除并永久删除原图/缩略图/sidecar，只靠整库备份兜底；确认框已写引用数与不可恢复。
20. **旧孤儿原名不可恢复**：P0e 之前导入、没有 `原始名.json` 条目的孤儿图只能显示入库文件名；新导入与已有引用仍用 sidecar / 词条 originalName。
21. **缩略图格式回退**：缩略图用 Electron `nativeImage`，仅 PNG/JPG/JPEG 生成缓存；WebP/GIF 直接回退原图，原图也解码失败则显示破图占位；不新增 sharp。
22. **图库不做实时推送**：在别处删词条/改归属，图库切回或刷新后更新；2000 张结果依赖本机硬件，见 `ACCEPTANCE.md` 实测耗时。

---

## 10. 版本与提交

- 当前版本：`2.1.0`（`package.json` / 安装包 / `AppInfo.appVersion` 一致；数据 schemaVersion = 3）。
- git 仓库在项目根；P0–P6 提交依次为 `P0:` … `P6:`；最终提交含本文件与 `ACCEPTANCE.md`。
- 安装包与免安装目录在 `app/release/`，不入库；`node_modules/`、`dist/`、`dist-electron/`、`.qws-data/`、日志也不入库。
- 安装包路径：`app/release/奇物收藏室-Setup-2.1.0.exe`；免安装：`app/release/win-unpacked/`。

## 11. 1.0.1 修复（IME / 弹层焦点）

- **中文输入法组合期 Enter**：新增 `renderer/ui/ime.ts`，所有文本输入的 Enter 提交 / 新建 / 跳转 / 关闭先判断 `isComposing` / `keyCode 229` / composition 起止标记；画布文本编辑组合期不换行、不提交。
- **弹层焦点稳定**：`Modal` / `Drawer` 的焦点初始化只在 `open` false→true 时执行一次，Esc 回调走 ref；打开期间输入框不会因父组件重渲染被抢焦点，关闭后焦点回触发元素。修复了中文输入法敲一个字符就失焦、候选窗跳走的问题。

## 12. 1.0.2 修复（箭头增强 / 弹窗指针守卫）

- **箭头增强（P1b）**：箭头可整体拖动；端点可落在图片 / 文本 / 词条卡内部并按相对位置跟随；新增可选 `strokeWidth`（默认 2.5，1–6）与 `colorIndex`（默认 4，0–7），检查器三档粗细 + 8 色可选并持久化。
- **旧数据兼容**：旧 `画布.json` 中箭头缺少新字段时，主进程解析补默认 2.5 / 4；非法值 clamp 或回退，不拒绝整份画布；加载后保存会补齐字段。报告与导出不读取颜色 / 粗细。
- **弹层指针守卫（P1b R8）**：`TermPickerDialog` / `ImageLightbox` / 内联编辑 / confirm·drawer·contextMenu 打开时，`ElementLayer` 的 pointerdown / move / up 直接放行，不 `preventDefault`、不 `setPointerCapture`、不起 marquee；修复 1.0.1 中插入词条弹窗 X / 遮罩 / 新建 / 选已有点击无响应。`features/terms` 未改，根因在 canvas 合成事件冒泡。

## 13. 1.0.3 收口（AI / 设置页 / 画布修复 / 右栏折叠）

- **AI 识图模块**：主进程 `main/ai` 负责 OpenAI 兼容请求、图片压缩、识别缓存（角色 `识图/`）与 key 脱敏；渲染层 `AiTools` 只保留「识别标签」+ 候选审核，不再有画布内 AI 设置；AI 默认关闭，未启用时禁用入口并链接 `/settings`。
- **设置页（P4b）**：顶栏齿轮 → `/settings`；AI 开关、服务地址、模型、maxTokens、发送扩展参数、报告标记 AI 来源、API key（留空保留 / 清除 key）；渲染层 `settings.get()` 只返回 `hasKey`。非法服务地址统一提示「请输入有效的服务地址」。
- **P1c 画布修复**：图片不再依赖 `onLoad` 门控（缓存 / 切角色不白屏）；新建词条卡默认低于所有现有元素；拖动词条卡时中心落在卡内的文字一起移动，一次撤销回位；卡外图片 / 箭头不跟随。
- **右栏折叠（P6b）**：画布 / 划分两态的右检查器可折叠为 36px 竖条（展开 320px），`localStorage['qws.inspector.collapsed']` 记忆；折叠时不挂载检查器，画布自动变宽、无横滚，不写角色数据、不进撤销栈；折叠前 P2 文本草稿由组件 unmount flush。
- **AI 未测项**：真实服务接口需要用户 key 与网络，本轮只用 mock / 单测验收；见 `ACCEPTANCE.md` 的 1.0.3 章节。

## 14. 2.0.0 大版本（收藏品/品类 + 两级容器）

- **数据 schema v3**：`角色/` → `收藏品/`、`角色.json` → `收藏品.json`；新增 `品类.json`，每个收藏品带 `kindId`，类别带 `kindId`，容器带 `parentId`（最多两层），词条类型放宽为字符串并按品类分组。
- **旧 1.0.3 迁移**：首次启动自动复制并补字段；校验通过后把旧目录改名 `角色-v1备份/`，不删除；迁移幂等，失败不写 v3 设置、可修复重跑；备份名冲突生成 `角色-v1备份-2`。旧 `模板/` 合并进 character 品类预设后仅作备份。
- **回滚步骤**：退出 2.0.0 → 把 `角色-v1备份/` 改回 `角色/` → 把 `收藏品/` 移走（改名备份）→ 恢复旧 `设置.json`（schema 2）→ 用 1.0.3 打开。备份目录与旧设置不要删，直到确认不需要回滚。
- **收藏品/品类**：首页「角色 / 奇物」双页签；页面级唯一「新建」；建立弹窗品类页签 + 自定义品类；品类预设类别/清单；词条类型分组；搜索当前页签 / 全部搜 + 品类标签；报告抬头带品类。
- **两级容器**：父容器可展开、子容器编号 `1.1.1`；同类别所有父/子标题唯一；自动关联跳过子范围；报告父节先备注、再直属元素、再子节；删父级联子、元素回原有未归档；无子容器报告保持旧格式。
- **P1 集成**：画布词条卡类型标签改用品类 catalog（场景/物品类型不再空白）；词条选择器传入当前收藏品 `kindId`，新建词条默认落到对应品类组；设置页改名/删除 termKind 后画布不崩。
- **旧版限制**：1.0.3 无法被本代码强制拒绝 v3 数据；实测旧版打开 v3 只看到 0 个收藏品，不会损坏 `收藏品/`，但不能编辑/回滚，必须按上述步骤切回备份。07 美术文档 §7.7 仍写“不允许嵌套”，本轮不改美术文档，视觉按最小区分实现。
- **AI 未测项**：真实服务接口仍需要用户 key/网络，未测；AI 离线 mock 覆盖角色与场景候选类型。

## 15. 2.1.0 词条图库（08）

- **视图**：词条库顶部「列表 / 图片」切换，默认列表；图片视图支持全部 / 待归类 / 按词条筛选、原文件名搜索、最近添加 / 文件名排序；筛选变化回第 1 页。
- **卡片**：缩略图（点开大图）、原文件名、归属词条（最多 3 个 +N）；待归类卡标记「待归类」；多选框常显；缺图显示占位。
- **导入**：单张拖入 / 添加图片 → 立即弹「归到词条」（可搜、多选、就地新建）；取消 → 留待归类；多张 → 全部待归类，不弹窗，toast 写 N 张。PNG/JPG/JPEG/WebP/GIF 支持，>20MB 提示仍入库，同内容去重。
- **归类/移除/删除**：待归类多选批量归同一词条；大图/卡片可查看归属；从词条移除只断关联不删文件；删除会清所有引用 + 原图 + 缩略图 + sidecar，**不可撤销**，确认写引用数。
- **缩略图**：`词条/图片/缩略图/<原文件名>.jpg`，长边 320 / JPEG 80；首次需要时懒生成，缓存可重建；失败回退原图，原图也失败显示破图占位。缩略图不写词条数据。
- **原名持久化**：`词条/图片/原始名.json` 记录入库文件名→原始文件名；重启、批量归类、同图多词条仍显示原名；整库备份时请一并复制 `词条/图片/`。P0e 前的旧孤儿无 sidecar，原名不可恢复。
- **性能实测**（本机 Windows 11 / i5-13500H / 15.7GB）：2000 张 34 页、首页 DOM 60 张、末页 20 张；首屏 2.17s、翻页 0.53s；首页缩略图缓存 6 张、翻 34 页后 204 张（不一次生成 2000）；500 张筛选 9 页、排序回第 1 页、滚动可用。导入 2000 张 18.5s（测试夹具，含 sidecar 写入）。
- **未测项**：真实 WebP/GIF 缩略图解码回退只按单元测试和实现确认，未做真实大图格式样本；2000 张为主观“可用”以实测计数/耗时为准，不承诺所有硬件流畅。

