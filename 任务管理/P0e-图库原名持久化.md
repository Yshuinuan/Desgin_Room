# P0e · 图库原名持久化（续做 P0）

> 状态：待验收 ｜ 版本：v1.1（2026-12-01）
> 模块：词条图片池 / 原始文件名 sidecar / 图库数据修正
> 依赖：P0d（`b89c2fd`）｜ 并行：无（P6d 等待）
> 验收方式：单测（导入/重启/孤儿/批量归类/删除）+ P3d/P6d 联调
> 本文件由总控维护，P 只读。**续做：P0e，接着 p0 会话，不要当成新 P。**

---

## 开工语

你是 P0e，续做 P0 的「底座与数据层」模块，补 P0d 图库的一个数据缺口：图片池只存了入库文件名，没有持久化原始文件名，导致多张导入/重启后的待归类卡显示哈希名。先读本任务书、P0d 交付、`docs/08 §6.2` 与当前 `imageStore`/`termRepo/imageLibrary`/`assignImages`；读完先向总控复述 sidecar 方案与迁移口径，确认后再动手。

只改 `shared`（如需要）/`main/storage`/tests；不写 UI（P3d 已交付，不改 features）。
不提交 docs/任务管理；完成后按「汇报格式」给证据与提交哈希。

---

## 1. 一句话目标

给 `词条/图片/` 池加一个持久化的「入库文件名 → 原始文件名」sidecar，让新导入的图在待归类、批量归类、重启后都显示原始文件名；不改图片内容、不新增图片目录、不影响现有词条。

## 2. 范围

### 4.1 要做

1. sidecar：`词条/图片/原始名.json`（或等价 `.json`，不当作图片；原子写），结构 `{ [fileName]: originalName }`；可选 `version:1` 包装。
2. `imageStore.importBytes({kind:'term'})` 成功后写/补 sidecar：同内容去重时复用 fileName，但 sidecar 缺该 fileName 时补上 originalName；已有不覆盖（或按最新？见口径）。
3. `termRepo.imageLibrary` 的 `originalName` 优先级：词条引用里的非空 originalName → sidecar → fileName；孤儿用 sidecar → fileName；missing 同理。
4. `assignImages` 的 `originalName` 优先级：调用方 `originalNames` → 词条已有引用 → sidecar → fileName；写词条时同步补 sidecar。
5. `deleteImages` / 词条删除 / seed 清理删原图时，删除 sidecar 对应项；missing/stale 也清理。
6. 旧数据：sidecar 不存在/损坏 → 空映射，不阻塞图库；已有引用仍用词条 originalName；旧孤儿无法恢复原名（只能显示 fileName），在汇报里写明。
7. 单测覆盖导入、重启（重新构造 repo）、孤儿、批量归类、删除、损坏 sidecar。

### 4.2 不做

- 不改 `docs/08`、不改 P3d UI、不改 P0d 的 IPC 签名（除非 sidecar 需要内部 helper）。
- 不新增图片目录/不移动文件；不加 `sharp`；不改 `addedAt`/缩略图规则。
- 不做旧孤儿文件名恢复（没有原始信息，无法恢复）。
- 不改 AI/报告/品类/首页/画布。

### 4.3 文件边界

```
app/src/shared/**（如 sidecar 类型/常量）
app/src/main/storage/**（imageStore/termRepo/新 sidecar helper）
对应 *.test.ts
```

不改渲染层、docs、任务管理。

## 3. 需求

### R1 sidecar 读写

- 路径固定 `词条/图片/原始名.json`；不得被 `imageLibrary` 当作图片/孤儿。
- 结构建议：
  ```
  { "version": 1, "names": { "<fileName>": "<originalName>" } }
  ```
- 原子写（临时文件+rename）；读取失败/坏 JSON → 空映射 + 警告，不阻塞图库。
- 只存 `fileName` 和 `originalName`；不存路径/密钥。
- 文件名安全：只接受图片池根目录的合法 fileName，拒绝路径分隔/`..`。

### R2 导入

- `imageStore.importBytes({kind:'term'})` 写文件成功后：
  - 若 sidecar 没有该 fileName，写 `originalName`（清洗后的原文件名）；
  - 同内容去重复用已有 fileName 时，若 sidecar 缺失则补写；已有非空值不覆盖（除非调用方明确要求更新，暂不做）。
- `kind:'character'` 不走此 sidecar（画布图片不需要）。
- 失败不写 sidecar；文件写入成功但 sidecar 写失败 → 返回警告或记录日志，不丢图。

### R3 图库读取

- `imageLibrary` 的 `originalName`：
  - 有引用：取第一个非空 term.images.originalName；否则 sidecar；否则 fileName；
  - 孤儿：sidecar；否则 fileName；
  - missing：同引用规则；无引用用 sidecar；否则 fileName。
- 一张图多个引用且 originalName 不同：按现有“第一个非空”即可，汇报里说明。
- 旧 sidecar 缺失不影响 `orphanCount`/missing/缩略图。

### R4 批量归类

- `assignImages` 写入 term.images 时：
  - originalName 优先级：input.originalNames[fileName] → 该 term 已有该图 originalName → sidecar → fileName；
  - 写词条后同步把最终 originalName 补进 sidecar（缺才补）。
- 批量导入后待归类 → 批量归类 → 重启，卡片/词条都显示原始名。

### R5 删除

- `deleteImages` 删原图时删 sidecar 项；文件本来 missing 也清 sidecar。
- 词条删除/`removeSeedTerm` 删“不再被引用”的原图时，同步删 sidecar。
- sidecar 写失败不阻塞删除，但要返回/记录警告。

### R6 兼容

- P0d 的 IPC 签名不变；P3d 无需改代码（`imageLibrary`/`assignImages` 已返回 originalName）。
- `originalNames` 仍可由 P3d 单张导入传入；P0e 只是补持久化。
- 旧图（P0e 前导入）没有 sidecar：引用图仍显示词条 originalName；孤儿显示 fileName，无法恢复，记录为已知限制。
- 2.0/2.1 数据目录不变；sidecar 随整库备份。

## 4. 验收标准

| # | 验收 | 判定 |
|---|---|---|
| AC1 | 新导入一张 term 图 → sidecar 有 fileName→originalName；图库/orphan 显示原名 | 单测 |
| AC2 | 重启（重新构造 repo）后待归类仍显示原名 | 单测 |
| AC3 | 多张导入 → 批量归同一词条 → 词条 images.originalName 正确；重启库显示原名 | 单测 |
| AC4 | 同内容重复导入 → 一个 fileName；sidecar 不重复/不覆盖已有名 | 单测 |
| AC5 | deleteImages 删图 → sidecar 项删除；missing 也清 | 单测 |
| AC6 | 词条删除/seed 清理删原图 → sidecar 项删除；仍被引用则保留 | 单测 |
| AC7 | sidecar 缺失/坏 JSON → 图库仍可用，回退文件名；不崩 | 单测 |
| AC8 | character 图片不走 sidecar；原图/缩略图/addedAt/归属行为不变 | 单测 |
| AC9 | typecheck/test/build 通过；未改 renderer/docs | 命令 + diff |

## 5. 给 P3d/P6d 的接口

- 不改 P0d 的 gallery IPC；`imageLibrary.originalName`/`assignImages` 语义增强。
- P3d 无需改 UI；P6d 在 08 验收里补“多张导入→重启→批量归类显示原名”。
- P6d 需要把 sidecar 写进 README/备份说明（随整库备份）。

## 5.1 开工口径确认（2026-12-01）

- sidecar 只认 `{version:1, names:{...}}`；扁平 map/坏 JSON 当损坏回退空映射。
- `assignImages` 只补本次新加图的 sidecar，不顺手补旧图。
- `deleteImages` 清理 `deleted` + `missing` 的 sidecar，`failures` 保留。
- sidecar 写失败只 warn，不扩 IPC warnings，不改 P0d 签名。
- 旧孤儿缺 sidecar 仍回退 fileName，无法恢复，报告写明。

## 6. 工作方式

1. 先读 P0d 代码，复述 sidecar 优先级；不猜。
2. 先做 sidecar helper/导入/读取，再做 assign/delete/清理，最后测试。
3. 测试只在临时根；不碰真实 `词条/图片`。
4. 提交 `P0e: 图库原名持久化`；不提交 docs/任务管理。
5. 发现与 08 冲突先报总控。

## 7. 汇报格式

1. 完成情况/未完成。
2. 改动文件；sidecar 结构/路径/原子写。
3. 导入/读取/assign/delete 的优先级与行为。
4. AC1–AC9 证据；旧数据限制。
5. 对 P3d/P6d 的影响。
6. 提交哈希。

## 8. 启动信息

| 项 | 值 |
|---|---|
| 子会话名 | `p0`（续做 P0e） |
| 工作目录 | `E:\创作项目\奇物收藏室计划` |
| 子会话预设 | standard |
| 启动波次 | W1.5（P6d 前） |
| 任务书 | `任务管理/P0e-图库原名持久化.md` |

## 9. 变更记录

| 日期 | 版本 | 触发 | 改了什么 | 影响 |
|---|---|---|---|---|
| 2026-12-01 | v1.0 | P3d 发现孤儿原名丢失 | 建立 P0e sidecar | P0e、P3d、P6d |
| 2026-12-01 | v1.1 | P0e 开工确认 | wrapper 结构/只补新图/失败保留/warn 不扩 IPC | P0e |
