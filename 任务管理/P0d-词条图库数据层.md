# P0d · 词条图库数据层（续做 P0）

> 状态：待验收 ｜ 版本：v1.1（2026-12-01）
> 模块：词条图片池 / 图库数据 / 缩略图 / IPC
> 依赖：P0c、2.0.0 已完成 ｜ 并行：无（W1 数据层）
> 验收方式：单测（归类/移除/删除/孤儿/缩略图缓存/添加时间）+ 真机图库数据联调
> 本文件由总控维护，P 只读。**续做：P0d，接着 p0 会话，不要当成新 P。**

---

## 开工语

你是 P0d，续做 P0 的「底座与数据层」模块，负责 08 词条图库的数据与缩略图。先读本任务书、`docs/08-词条图库.md`、当前 `TermReferenceImage`/`termRepo`/`imageStore`/`qwsProtocol`/IPC/preload；读完先向总控复述：新增字段、图库扫描口径、批量归类/删除、缩略图方案、给 P3d 的接口，确认后再动手。

只做「要做」；「不做」的不要碰；范围外发现的问题记下来报告。
本任务只改 `shared`/`main`/`preload`/`ipc`/tests；不写图库 UI（P3d）。
不要启动其他子会话；完成后按「汇报格式」给证据与提交哈希。

---

## 1. 一句话目标

给词条参考图池补上图库需要的数据能力：现算每张图属于哪些词条、找出待归类孤儿、批量归类/移除/删图、可选 `addedAt`、按需生成缩略图并经 `qws://` 提供。

## 2. 模块归属

- 负责人：p0（本会话续做，任务书 P0d）。
- 可改：`shared/types.ts`、`shared/ipc.ts`、`shared/urls.ts`/`constants.ts`、`main/storage/termRepo.ts`、`imageStore.ts`、`main/protocol/qwsProtocol.ts`、`main/ipc/registerIpc.ts`、`preload/index.ts`、对应测试；`shared/validate`（TermReferenceImage）。
- 不改渲染层 `features/**`、`stores/**`、`ui/**`、`app/**`；不改 `docs/`、`任务管理/`。
- 下游：P3d（图库 UI）、P6d（2.1.0 打包）。

## 3. 开工前必读

| 材料 | 读哪几节 | 用途 |
|---|---|---|
| `docs/08-词条图库.md` | §3–§9、§11 | 字段/归属/待归类/缩略图/删除/验收 |
| `app/src/shared/types.ts` | `TermReferenceImage`/`Term`/`ImportedImage` | 现有模型 |
| `app/src/main/storage/termRepo.ts` | 图片删除/词条保存/引用扫描 | 现有行为 |
| `app/src/main/storage/imageStore.ts` | `importBytes`/去重/term 目标 | 入库 |
| `app/src/main/protocol/qwsProtocol.ts` | `qws://term/` | 缩略图 URL 扩展 |
| `app/src/main/ipc/registerIpc.ts`、`preload/index.ts` | terms 通道 | 新 IPC |

不用读：P1/P2/P4/P5 任务书。

## 4. 范围

### 4.1 要做

1. `TermReferenceImage.addedAt?: IsoDateTime`（可选，缺失合法，不强制回填）。
2. `terms.imageLibrary()`：扫 `词条/图片/` + 全库词条，返回每张图的引用/孤儿/缺失、原始名、mtime、大小、`addedAt`、缩略图 URL。
3. `terms.assignImages({fileNames, termIds})`：把同一批图加到多个词条；已存在跳过；新加写 `addedAt`。
4. `terms.removeImage(termId, fileName)`：只断开关联，不删文件；无引用后变孤儿。
5. `terms.deleteImages(fileNames)`：从所有词条移除 + 删原图 + 删缩略图；返回成功/缺失/失败明细。
6. 缩略图：`词条/图片/缩略图/<fileName>.jpg`，长边 320、JPEG 80；按需生成、缓存、可重建；失败回退原图（P3d 处理显示）；`qws://term-thumb/<fileName>` 提供。
7. 词条删除/种子清理时，连带删不再被引用的缩略图。
8. 单测 + 真机数据联调；不写 UI。

### 4.2 不做

- 不做图库 UI/视图/拖拽/大图/虚拟滚动（P3d）。
- 不做图片编辑/裁剪/回收站/删除撤销。
- 不做按词条分文件夹；不改 `词条/图片/` 扁平池。
- 不新增依赖（缩略图优先 Electron `nativeImage`，不加 `sharp`）。
- 不改 `docs/`、`任务管理/`。

### 4.3 文件边界

```
app/src/shared/**                可改（仅图库相关类型/URL/IPC）
app/src/main/storage/**          可改（termRepo/imageStore/validate）
app/src/main/protocol/**         可改（term-thumb）
app/src/main/ipc/**              可改
app/src/preload/**               可改
对应 *.test.ts                   可改
```

不改渲染层、不改 AI/报告/品类逻辑。

## 5. 数据与口径

### R1 `addedAt`

- `TermReferenceImage` 加可选 `addedAt?: IsoDateTime`；旧数据缺失合法，不迁移、不回填。
- 校验：有值时必须是合法 ISO 字符串；缺失不报错。
- `termRepo.save`/`TermInput` 必须保留该字段；编辑词条不能把已有 `addedAt` 丢掉。
- 新图归类时写 `addedAt = 当前时间`；已有值的图不覆盖；同一文件被多个词条引用时各词条记录可不同。

### R2 图库扫描 `imageLibrary`

返回至少：

```
{
  images: [{
    fileName, originalName, missing: boolean,
    sizeBytes?, mtime?, addedAt?,
    references: [{termId, termName}],
    thumbnailUrl: string | null
  }],
  orphanCount: number
}
```

- 扫描 `词条/图片/` 根目录下的图片文件（png/jpg/jpeg/webp/gif），**排除 `缩略图/` 子目录**；其它杂文件忽略。
- 归属：遍历全部词条 `images`，按 `fileName` 反查；一张图可被多个词条引用。
- 待归类：目录里存在、但没有任何词条引用的文件；`references=[]`。
- 词条引用了不存在的文件：`missing:true`，`references` 仍列出；**不算待归类**；缩略图 URL 为 null。
- `addedAt`：取引用该图的词条里最大的 `addedAt`；都没有则用文件 mtime；排序让 P3d 做。
- `originalName`：优先引用词条里的 originalName；孤儿图用 fileName。
- `thumbnailUrl`：存在/可生成时返回 `qws://term-thumb/<fileName>`；缺失文件返回 null。
- 2000 个文件扫描要可用（一次性读目录+词条 JSON；不逐文件读原图）。

### R3 批量归类

- `assignImages({fileNames, termIds})`：
  - 文件必须存在于 `词条/图片/` 根目录（缺失返回 NOT_FOUND，不写半截）；
  - 词条必须存在；
  - 对每个 term：`images` 里没有该 fileName 才 append；`originalName` 取原文件名，`addedAt` 缺失时写当前时间；
  - 已存在则跳过，不覆盖 addedAt/originalName；
  - 保存走原子写；返回每个 term 的更新结果或汇总。
- 一次给多张图 + 多个词条 = 笛卡尔加入（P3d 批量“归到同一个词条”只是传一个 termId）。

### R4 移除与删除

- `removeImage(termId,fileName)`：只从该词条 images 删除；文件保留；其他词条引用不动；无引用后自然变孤儿。
- `deleteImages(fileNames)`：
  - 对每个文件：从所有词条 images 删掉该 fileName；删除原文件；删除缩略图；
  - 二次确认由 P3d 做；
  - 返回 `{deleted, missing, failures[]}`，逐文件尽量处理，不整批回滚；
  - 删除不可撤销，不做回收站。
- 词条删除/种子清理：现有“图片不再被其他词条引用则删文件”逻辑，补删对应缩略图。
- 缩略图目录不参与待归类。

### R5 缩略图

- 缓存路径：`词条/图片/缩略图/<fileName>.jpg`（文件名含扩展名，统一 `.jpg`）。
- 规格：长边 ≤320，JPEG 质量 80；按需生成（首次请求）。
- 实现优先 Electron `nativeImage`（主进程）；解码/缩放失败 → 返回 null，P3d 回退原图；不新增 `sharp`。
- 原图删除时删缩略图；缩略图丢失可重建；不写入词条 JSON。
- 协议：`qws://term-thumb/<fileName>` 经 `qwsProtocol` 安全解析，只允许 `词条/图片/` 根目录文件；不存在原图/生成失败返回 404/错误，不崩溃。
- 缩略图生成可以串行/并发限制；2000 张懒加载时不能一次全部生成。

### R6 IPC/类型

新增/修改（名字可微调，在汇报里列最终签名）：

| API | 说明 |
|---|---|
| `terms.imageLibrary()` | R2 |
| `terms.assignImages(input)` | R3 |
| `terms.removeImage({termId,fileName})` | R4 |
| `terms.deleteImages({fileNames})` | R4 |
| `terms.thumbnailUrl(fileName)` 或在 library 返回 | R5 |
| `termThumbnailUrl(fileName)` | shared/urls 助手 |
| `qws://term-thumb/...` | protocol |

通道名三处同步：`constants`、`preload` 内联、`channels.test`。统一 `ApiResult`。

## 5.1 开工口径确认（2026-12-01）

- `assignImages` 接受可选 `originalNames?: Record<fileName, originalName>`；缺省按已有引用 originalName → fileName。
- `deleteImages` 对文件不存在但仍有 stale 引用的，仍清引用并计入 missing。
- `removeImage` 本来没关联 → no-op `{removed:false}`。
- `thumbnailUrl` 只对确定支持 `nativeImage` 的格式返回（至少 png/jpg/jpeg）；webp/gif 未验证就返回 null，P3d 用原图，不返回注定 404 的 URL。
- 缩略图命名 `<fileName>.jpg`。
- 不新增 totalCount/missingCount；P3d 从 images 算。
- 4 个图库方法在 `QwsApi.terms` 标可选；preload 实际提供；P3d 用 `requireTermGalleryApi`。
- 2000 文件测试只在临时根，记录扫描耗时。

## 6. 交付物

| 交付物 | 位置 |
|---|---|
| `addedAt` 类型/校验 | shared/types、main/storage/validate |
| 图库扫描/归类/删除 | main/storage/termRepo（或新 termGallery 模块） |
| 缩略图/协议 | main/storage/imageStore、main/protocol、shared/urls |
| IPC/preload | main/ipc、preload |
| 单测 | termRepo/imageStore/qwsProtocol/channels |

## 7. 验收标准

| # | 验收 | 判定 |
|---|---|---|
| AC1 | 旧词条（无 addedAt）正常加载；新增图归类写 addedAt；编辑词条不丢 | 单测 |
| AC2 | 一张图被 2 个词条引用 → library 返回 2 个 references；孤儿 references=[] | 单测 |
| AC3 | 缺失文件 → missing=true、不算孤儿；孤儿目录排除缩略图 | 单测 |
| AC4 | assignImages 多图多词条：已存在跳过、新加写 addedAt、缺失文件整批拒绝 | 单测 |
| AC5 | removeImage 只断关联、文件还在、无引用变孤儿 | 单测 |
| AC6 | deleteImages 从所有词条移除 + 删原图 + 删缩略图；缺失文件有明细 | 单测 + 临时根 |
| AC7 | 缩略图首次生成、二次命中缓存；失败回退 null；原图删除后缩略图删除 | 单测/真机 |
| AC8 | `qws://term-thumb` 只允许图片池根目录，防穿越 | 单测 |
| AC9 | 2000 个文件 library 扫描可用；不逐张读原图 | 单测/性能 |
| AC10 | `typecheck`/`test`/`build` 通过；未改渲染层/docs | 命令 + diff |

## 8. 给 P3d 的接口

- 图库数据、批量归类/移除/删除、缩略图 URL/协议；
- `addedAt` 可选；P3d 编辑词条时必须保留；
- 删除不可撤销，确认文案由 P3d 写；
- 具体 IPC 签名以最终代码为准，P3d 开工前先读 README/代码。

## 9. 工作方式

1. 先读代码/材料，复述字段与扫描口径；不猜。
2. 先做类型/校验/扫描/归类，再做删除/缩略图/协议；每步 typecheck/test。
3. 缩略图测试用临时根/真实图片 fixture；不碰用户数据。
4. 删除测试只动临时根；绝不删真实 `词条/图片/`。
5. 提交 `P0d: 词条图库数据层`；不提交 docs/任务管理。
6. 发现 08 冲突/缺接口先报总控。

## 10. 汇报格式

1. 完成情况与未完成项。
2. 改动文件清单；IPC/类型最终签名。
3. 扫描/归类/删除/缩略图实现说明。
4. AC1–AC10 证据；2000 文件结果。
5. 缩略图不支持格式的回退、已知限制。
6. 给 P3d 的接口清单。
7. 提交哈希。

## 11. 启动信息

| 项 | 值 |
|---|---|
| 子会话名 | `p0`（续做 P0d） |
| 工作目录 | `E:\创作项目\奇物收藏室计划` |
| 子会话预设 | standard |
| 启动波次 | W1（图库数据层） |
| 任务书 | `任务管理/P0d-词条图库数据层.md` |

## 12. 变更记录

| 日期 | 版本 | 触发 | 改了什么 | 影响 |
|---|---|---|---|---|
| 2026-12-01 | v1.0 | 用户要求实现 08 | 建立 P0d | P0d、P3d、P6d |
| 2026-12-01 | v1.1 | P0d 开工确认 | originalNames/stale 引用/no-op/缩略图格式/可选 API/2000 测试口径 | P0d、P3d |
