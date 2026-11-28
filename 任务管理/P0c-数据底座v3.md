# P0c · 数据底座 v3（续做 P0）

> 状态：待验收 ｜ 版本：v1.1（2026-11-29）
> 模块：数据模型 / 品类配置 / 目录迁移 / 存储 IPC / AI 提示词与缓存
> 依赖：P0、P6b（1.0.3 已完成）｜ 并行：无（W1 地基，先单跑）
> 验收方式：迁移单测 + 旧数据回归 + 品类配置单测 + AI 缓存单测 + typecheck/test/build
> 本文件由总控维护，P 只读。**续做：P0c，接着 p0 会话，不要当成新 P。**

---

## 开工语

你是 P0c，续做 P0 的「底座与数据层」模块，负责 06 的数据底座与 07 的容器字段地基。先读本任务书、`docs/06-收藏品与奇物.md`、`docs/07-容器嵌套.md`、`docs/09-现状核对.md` 与当前 `shared/types.ts`、`main/storage/**`、`main/ai/**`、`preload`、`ipc`；读完先向总控复述：数据模型、迁移步骤、品类配置、AI 缓存键、给下游 P 的接口，确认后再动手。

只做「要做」；「不做」的不要碰；范围外发现的问题记下来报告。
本任务是 W1 地基，只改 `shared`/`main`/`preload`/`ipc`/seed/tests；不写渲染层 UI。缺接口先报总控。
不要启动其他子会话；完成后按「汇报格式」给证据与提交哈希。

---

## 1. 一句话目标

把数据从「角色 / 模板 / 平容器」升级到 schema v3：收藏品带 `kindId`、品类配置落 `品类.json`、旧数据幂等迁移到 `收藏品/` 并保留 `角色-v1备份/`；同时给 07 预留 `Container.parentId`，给 AI 加按品类的提示词与缓存键。

## 2. 模块归属

- 负责人：p0（本会话续做，任务书 P0c）。
- 可改：
  - `app/src/shared/**`（类型、常量、domain、ipc 类型）
  - `app/src/main/storage/**`、`app/src/main/ai/**`、`app/src/main/ipc/**`、`app/src/preload/**`
  - `app/src/main/seed/**`、`app/scripts/seed.cjs`（数据目录/种子）
  - 对应 `*.test.ts`
- 不改渲染层 `features/**`、`stores/**`、`ui/**`、`app/**`；不改 `docs/`、`任务管理/`。
- 下游：P2c（类别/清单）、P4c（首页/新建/搜索/设置）、P3c（词条类型）、P2d（容器嵌套）、P5c（报告）、P6c（集成/2.0.0）。

## 3. 开工前必读

| 材料 | 读哪几节 | 用途 |
|---|---|---|
| `docs/06-收藏品与奇物.md` | §3、§4、§5、§7、§8、§9、§12 | 数据模型、品类配置、迁移、AI、验收 |
| `docs/07-容器嵌套.md` | §3、§4、§6、§8、§10 | `parentId` 字段/校验基础 |
| `docs/05-AI识图标注.md` | §5.2、§9、§10 | 提示词/缓存键/promptVersion |
| `docs/09-现状核对.md` | 全部 | 当前代码与未实现项 |
| `app/README.md` | §5.1/§5.2/§5.3 | 现有数据契约 |
| 当前代码 | `shared/types.ts`、`constants.ts`、`domain.ts`、`main/storage/**`、`main/ai/**`、`main/ipc/registerIpc.ts`、`preload/index.ts` | 实际接口 |

不用读：P1/P3/P4/P5 任务书（接口以本文 + 代码为准）。

## 4. 范围

### 4.1 要做

1. schema v3 数据模型：收藏品 `kindId`、类别 `kindId`（兼容旧 `kind`）、容器 `parentId`、词条 `kind` 字符串、品类配置类型。
2. `品类.json`：内置五类 + 预设类别 + 清单 + 词条类型 + AI 提示词/`promptVersion`；自定义品类 CRUD 校验。
3. 数据目录迁移：`角色/` → `收藏品/`、`角色.json` → `收藏品.json`、备份 `角色-v1备份/`；`模板/` 合并进品类配置；幂等、可回滚。
4. 存储/IPC：按品类列举/新建/摘要；品类配置读写；词条类型配置；schemaVersion 3；旧数据迁移。
5. AI：按品类提示词、缓存键加 `kindId`、`promptVersion` 按品类；旧缓存失效；通用兜底提示词。
6. seed/测试：旧数据 fixture、迁移、品类、AI 缓存、旧报告输出不变。

### 4.2 不做

- 不写首页/创建弹窗/搜索/设置/划分/报告/词条库 UI（P2c/P4c/P3c/P5c）。
- 不改 AI 识别请求/解析/候选面板/落地规则（只改提示词来源与缓存键）。
- 不做 07 的树/画布交互（P2d）；只加 `parentId` 类型/校验基础。
- 不做视觉/美术；不新增依赖；不改 `docs/`。
- 不删除旧数据；只复制+备份。

### 4.3 文件边界

```
app/src/shared/**               可改
app/src/main/storage/**         可改
app/src/main/ai/**              可改
app/src/main/ipc/**             可改
app/src/preload/**               可改
app/src/main/seed/**, scripts/seed.cjs  可改
对应 *.test.ts                  可改
```

不改渲染层；不改 `docs/`、`任务管理/`；不改 `app/src/main/protocol/**`（除非目录常量需要，先报总控）。

## 5. 数据模型（必须）

### 5.1 收藏品元信息

保留 `CharacterMeta` 类型名（文档允许内部叫法），加：

- `kindId: string`（`character` / `scene` / `object` / `vehicle` / `architecture` / 自定义）
- 其余字段不变：id、名字、别名、出处、标签、一句话、封面、备注、创建/更新时间。

`CharacterSummary` 增加 `kindId`、`kindName`、`categoryCount`（可按现有统计）；首页/搜索 P4c 使用。

### 5.2 类别

- 加 `kindId: string`，指向品类配置里的 `categoryPresets[].id`。
- 旧 `kind: 'outfit' | 'action'` **保留读取兼容**；迁移时补 `kindId = kind`，不要丢字段直到下游切换。
- `Category` 其他字段（名称、类型标签、别名、出处、备注、顺序、停用、清单）不变。

### 5.3 容器

- 加 `parentId?: string | null`；缺省视为 `null`。
- `parentId` 指向的容器必须是同类别、顶层容器（`parentId === null`）；不允许第三层/自指/循环。
- 子容器 `categoryId` 必须等于父容器；`order` 语义变为同一父级内。
- 07 的 UI/关联/删除由 P2d 做；P0c 只保证类型/校验/保存/加载能接受并拒绝非法结构。

### 5.4 词条

- `Term.kind` 从六枚举放宽为 `string`（旧六值保留）。
- 品类配置里的 `termKinds: {id,label}[]` 是唯一显示来源；ID 必须全局唯一（建议按品类命名空间，例如 `scene.lighting`；旧 `garmentPart` 等原样保留）。
- 旧词条 `kind` 若属于旧六值，映射到 `character` 品类组；未知值归 `other`/`character.other`，不丢词条。
- `TermWithStats` 等派生类型不变。

### 5.5 品类配置

`品类.json`（数据根下）：

```
{ version: 1, kinds: KindConfig[] }
KindConfig = {
  id, name, structure: 'strict'|'loose', builtIn: boolean,
  categoryPresets: [{ id, name, checklist: string[] }],
  termKinds: [{ id, label }],
  aiPrompt: string, promptVersion: number
}
```

内置五类（角色/场景/物品/载具/建筑）按 06 §4/§5 写入：

- 角色：`outfit`（服装 10 项）、`action`（动作 8 项）；词条类型沿用旧六 ID（garmentPart/outfitSet/action/material/pattern/other）。
- 场景：`sceneMain` 场景拆解 8 项；`scene.structure`、`scene.terrain`、`scene.vegetation`、`scene.lighting`、`scene.material`、`scene.pattern`、`scene.other`。
- 物品：`objectMain` 7 项；`object.part`、`object.craft`、`object.motif`、`object.wear`、`object.other`。
- 载具：`vehicleMain` 8 项；`vehicle.structure`、`vehicle.power`、`vehicle.wheels`、`vehicle.paint`、`vehicle.interior`、`vehicle.other`。
- 建筑：`architectureMain` 8 项；`architecture.mass`、`architecture.facade`、`architecture.roof`、`architecture.openings`、`architecture.structure`、`architecture.material`、`architecture.decoration`、`architecture.other`。
- 自定义品类：一个类别（`main`，名称「<品类名>拆解」），清单为空；词条类型默认 5 个通用项（部件/结构/材质与工艺/纹饰/其他，ID 按品类命名空间）；`aiPrompt` 空 → 通用兜底提示词。
- 内置 AI 提示词按 06 §7 的识别目标写；具体文案可调试，骨架必须包含 05 §5.2 的 8 条约束。

### 5.6 设置

- `schemaVersion` / `dataVersion` 升 3；设置迁移时补品类配置路径/版本。
- `AppSettings.ai` 保留 `promptVersion` 兼容旧数据，但运行时以品类配置的 `promptVersion` 为准；不改 AI key 语义。
- 设置页的品类编辑 UI 由 P4c 做，P0c 只提供读写 IPC。

## 6. 目录与迁移

### R1 目录

- 新数据根结构：`收藏品/`、`词条/`、`品类.json`、`设置.json`、`导出/`；不再使用 `模板/服装.json`/`动作.json` 作为源（旧模板合并后保留文件作备份，不删）。
- 每个收藏品目录：`收藏品.json`、`画布.json`、`图片/`；旧 `角色.json` 迁移为 `收藏品.json`。
- 旧 `角色/` 成功迁移后改名 `角色-v1备份/`，**不自动删除**。
- `qws://` 图片路径/协议只依赖数据根和角色目录；目录名变更后必须仍能显示已有图片（P0c 更新常量/路径）。

### R2 迁移步骤（幂等）

1. 读旧 `设置.json` 的 schemaVersion；若已是 3 且 `收藏品/` 完好，跳过迁移。
2. 若存在旧 `角色/` 且不存在 `收藏品/`：
   - 复制每个角色目录到 `收藏品/`（保留 `画布.json`/图片），`角色.json` → `收藏品.json`，补 `kindId:'character'`。
   - 类别：`kind` → `kindId`（outfit/action 保留），其余不变。
   - 容器补 `parentId:null`（可省略，读取默认）；词条 `kind` 旧值保留。
   - 复制完成后校验目标文件存在、JSON 可解析、图片数量/文件大小一致。
3. 把旧 `角色/` 改名为 `角色-v1备份/`；同名的已存在备份则加 `-2` 或拒绝迁移并提示，不能覆盖。
4. 生成/合并 `品类.json`：缺则写内置五类；有旧 `模板/服装.json`/`动作.json` 则把用户改过的清单合并进 character 的 `outfit`/`action` 预设（只影响以后新建类别），旧模板文件保留。
5. `设置.json` 写 schemaVersion/dataVersion 3；写完再更新迁移标记。
6. 任一步失败：不删旧目录、不覆盖新目录；返回可读错误；重跑可继续（已复制项跳过）。

### R3 回滚

- 迁移后保留 `角色-v1备份/`；用户手动把备份改回 `角色/`、删 `收藏品/` 即可回滚。README/ACCEPTANCE 写清命令/路径。
- 新版本打开 schema <3 的旧数据：自动迁移；新版本打开 schema >3：拒绝并提示。
- **旧 1.0.3 打开 v3 数据无法被新代码强制拒绝**（旧代码不认识新标记/目录）；验收记录如实写明，只能靠备份回滚。

## 7. 存储/IPC

至少提供：

| 能力 | 说明 |
|---|---|
| 收藏品列表 | 按 `kindId` 过滤/全部；摘要带 kindId/kindName/categoryCount |
| 新建收藏品 | 输入 name、kindId、别名/出处/标签/一句话；按品类预置创建类别与清单；返回 meta+doc |
| 加载/保存/删除 | 兼容旧字段；删除整个 `收藏品/<dir>`，词条不删 |
| 品类列表/读写 | 读 `品类.json`；创建/更新自定义品类；删除前检查是否有收藏品；内置不可删 |
| 词条类型 | 按品类返回 termKinds；旧六值映射 |
| 设置 | schemaVersion 3；AI 配置兼容 |
| 迁移 | 启动时自动；可返回迁移结果/警告；不阻塞旧数据 |

- 保存校验：`kindId` 存在；`Category.kindId` 属于该品类；`parentId` 合法（同类别/顶层/最多两层）；词条 `kind` 在对应品类组或旧六值内；其余旧校验不放宽。
- IPC 通道/preload 内联通道名/`channels.test` 三处同步。
- `templates` 旧 IPC 可保留读兼容；新代码不再写 `模板/`。

## 8. AI 按品类

- 识别时读取收藏品的 `kindId` → `品类.json` 对应 `aiPrompt`/`promptVersion`；空提示词用通用兜底。
- 缓存键加入 `kindId`（与 model/promptVersion/图片 hash/baseUrl 一起）；路径仍 `收藏品/<dir>/识图/`。
- 改某品类提示词/version 只失效该品类；角色旧行为不变。
- 旧缓存（无 kindId）不命中，重新识别；不删除旧缓存文件。
- key 仍只在主进程；渲染层配置不含 apiKey。

## 9. 交付物

| 交付物 | 位置 |
|---|---|
| schema v3 类型/常量/domain | `shared/**` |
| 品类仓库/迁移/存储 | `main/storage/**` |
| AI 提示词/缓存 | `main/ai/**` |
| IPC/preload | `main/ipc/**`、`preload/**` |
| seed | `main/seed/**`、`scripts/seed.cjs` |
| 测试 | 迁移/品类/容器校验/AI/旧数据 fixture |

## 9.1 开工口径确认（2026-11-29）

- `TermKind = string`，旧六值/标签保留；未知 label 回退「其他」。
- 非角色 `Category.kind` 用 `'outfit'` 占位，标记 deprecated；P2c 必须切到 `kindId`，P6c 验收确认无业务逻辑再读 `kind`。
- AI 解析 allow-list = 当前品类 termKinds id + 旧六值；其余归 other；结构/校验/落地不变。
- 旧 templates IPC 保留：读/写 character 预设，不再写 `模板/`；P2c 后续改入口。
- `角色/` 与 `收藏品/` 并存时逐目录补缺：有效跳过、无效中止、绝不覆盖；全部校验后才改名备份。
- README/ACCEPTANCE 由 P6c 改，P0c 只给文案。
- seed 只保留 1 个角色示例，加 kindId/类别 kindId；不加场景示例。
- schemaVersion/dataVersion 升 3；报告结构/内容不变，页脚版本号从 1 变 3，P5c/P6c 对比旧报告时归一化版本号。
- 品类名 NFKC+trim+小写唯一；termKinds/categoryPresets 各至少 1 个（checklist 可为空）；自定义品类默认 `main` 类别 + 5 个通用词条类型；内置不可删、有收藏品的品类禁删；kindId 锁死。

## 10. 验收标准

| # | 验收 | 判定 |
|---|---|---|
| AC1 | 旧 1.0.3 数据启动 → `收藏品/` 齐全、`角色-v1备份/` 存在；类别/清单/进度/报告数据不变 | 单测 + 真机 |
| AC2 | 迁移幂等：中断/重跑不重复、不覆盖；失败不删旧数据 | 单测 |
| AC3 | 新收藏品带 kindId；`收藏品/` + `收藏品.json`；旧 `角色/` 不被覆盖 | 单测 |
| AC4 | 品类配置五类默认正确；自定义品类 CRUD/删除保护；`kindId` 锁死、名称可改 | 单测 |
| AC5 | 类别 `kindId` 从预设来；旧 outfit/action 保留；模板合并进 character 预设 | 单测 |
| AC6 | 容器 `parentId` 校验：同类别/顶层/最多两层/无环；旧数据默认 null | 单测 |
| AC7 | AI 缓存按 kindId/promptVersion 区分；改提示词只失效该品类；key 不外泄 | 单测 |
| AC8 | `typecheck` / `test` / `build` 通过；未改渲染层与 docs | 命令 + diff |

## 11. 给下游 P 的接口

| P | 需要 |
|---|---|
| P2c | 品类配置读取、类别 `kindId`/清单来源、容器 `parentId` 校验 |
| P4c | 按品类列表/新建、品类 CRUD、摘要 kindName、搜索 kind 字段、设置读写 |
| P3c | 按品类的 termKinds、旧六值映射 |
| P2d | 容器 `parentId` 字段/校验/保存；报告树形数据 |
| P5c | 收藏品 kind 字段、类别/容器 `parentId`、报告排序基础 |
| P6c | 迁移结果/备份路径、schemaVersion 3、安装包 |

以最终代码为准；接口变更先报总控。

## 12. 工作方式

1. 先读材料/代码，复述模型与迁移；不要先写 UI。
2. 先做类型/配置/迁移/单测，再动 AI；每步 typecheck/test。
3. 迁移测试用临时数据根，不碰真实数据；旧数据 fixture 要覆盖角色/模板/图片/词条/设置。
4. 不删除 `角色/`、`模板/`；只复制/改名备份。
5. 不提交 docs；代码提交 `P0c: schema v3 与收藏品品类底座`。
6. 发现 06/07 文档冲突，先报总控，不擅自改需求。

## 13. 汇报格式

1. 完成情况与未完成项。
2. 数据模型/品类配置/迁移实现说明。
3. 改动文件清单；IPC/类型签名。
4. AC1–AC8 证据；迁移前后 fixture 对照。
5. 旧版本限制（无法强制拒绝）与回滚步骤。
6. 给 P2c/P4c/P3c/P2d/P5c/P6c 的接口清单。
7. 风险与 git 提交哈希。

## 14. 启动信息

| 项 | 值 |
|---|---|
| 子会话名 | `p0`（续做 P0c） |
| 工作目录 | `E:\创作项目\奇物收藏室计划` |
| 子会话预设 | standard |
| 启动波次 | W1（地基单跑） |
| 任务书 | `任务管理/P0c-数据底座v3.md` |

## 15. 变更记录

| 日期 | 版本 | 触发 | 改了什么 | 影响 |
|---|---|---|---|---|
| 2026-11-29 | v1.0 | 用户要求实现 06/07 | 建立 P0c：schema v3、品类、迁移、AI 配置 | P0c、P2c/P4c/P3c/P2d/P5c/P6c |
| 2026-11-29 | v1.1 | P0c 开工确认 | 记录 TermKind、Category.kind 占位、AI allow-list、模板兼容、迁移并存、seed、版本号口径 | P0c |
