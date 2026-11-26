# P1b · 画布箭头增强（续做 P1）

> 状态：待验收 ｜ 版本：v1.2（2026-11-25）
> 模块：画布 / 箭头
> 依赖：P1（已完成）｜ 并行：无（P6 收口期）
> 验收方式：单测 + 真机 Electron 操作（拖动/绑定/颜色/粗细/撤销/持久化）
> 本文件由总控维护，P 只读。**续做：P1b，接着 p1 会话，不要当成新 P。**

---

## 开工语

你是 P1b，续做 P1 的「画布」模块，负责「箭头增强」。先读本任务书和 `任务管理/P1-画布.md`，再按「开工前必读」读代码；读完先向总控复述：做什么、不做什么、改哪些文件、验收怎么测，确认后再动手。

只做「要做」；「不做」的不要碰；范围外发现的问题记下来报告，不要顺手改。
你可以改 `app/src/renderer/features/canvas/`、`app/src/shared/types.ts` 和 `app/src/main/storage/validate.ts` 中**仅限箭头新增字段**的部分；其他 shared/main/ui/report/terms/partition/home 文件不改。缺接口先报总控。
不要启动其他子会话；完成后按「汇报格式」给证据与提交哈希。

---

## 1. 一句话目标

让箭头像正常标注工具一样：画完能直接拖动整体；端点可以落在图片/文本/词条卡内部并跟着走；颜色和粗细能在检查器里调，刷新/重启后还在。

## 2. 模块归属

- 负责人：p1（本会话续做，任务书 P1b）。
- 目录：`app/src/renderer/features/canvas/`。
- 例外授权：只允许在 `app/src/shared/types.ts` 的 `ArrowElement` 上增加两个字段，在 `app/src/main/storage/validate.ts` 的 `parseArrowElement` 中解析/校验这两个字段；不改其他 shared/main 逻辑。
- 后续默认由 p1 接画布改动；P6 收口期会复跑全量测试与打包。

## 3. 开工前必读

| 材料 | 读哪几节 | 用途 |
|---|---|---|
| `任务管理/P1-画布.md` | R3 箭头、R6 变换、R9 工具栏、R10 检查器 | 原有行为边界 |
| `docs/01-产品需求.md` | §5.2 箭头、§5.3 操作、§10.5 报告箭头 | 箭头语义与报告不变的部分 |
| `docs/03-美术与UI设计.md` | §7.7 箭头 | 只取视觉语义，不实施美术规格 |
| `app/README.md` | §5.1 JSON、§5.2 IPC、§5.3 store、§5.4 画布宿主 | 数据模型与画布坐标 |
| P1 代码 | `ElementLayer.tsx`、`ElementViews.tsx`、`geometry.ts`、`CanvasInspector.tsx`、`commands.ts`、`canvas.css` | 现有实现 |

不用读：P2–P6 任务书、`02-拆解维度说明.md`、`04-素材清单.md`。

## 4. 范围

### 4.1 要做

1. 箭头创建后自动切回选择工具，拖动箭头本体可整体移动。
2. 端点绑定允许落在图片/文本/词条卡内部；绑定后按相对位置跟随移动/缩放；边缘吸附保留。
3. 箭头新增颜色与粗细字段，检查器可调，持久化，旧数据兼容。
4. 补纯逻辑单测与真机操作证据。

### 4.2 不做

- 不改报告排版/箭头文本格式（P5 不变；报告仍按图号/原文件名）。
- 不做曲线/折线/双向箭头、箭头分组、箭头吸附到箭头。
- 不做美术规格（双主题、发光、动效）。
- 不改 P2/P3/P4/P5 文件、不改 `docs/`、`任务管理/`。
- 不新增依赖、不引 UI 框架。

### 4.3 文件边界

可改：

```
app/src/renderer/features/canvas/**（含 canvas.css、geometry.ts、测试）
app/src/shared/types.ts（仅 ArrowElement 两个新增字段）
app/src/main/storage/validate.ts（仅 parseArrowElement 的默认值/范围校验）
```

不得改：`shared` 其他文件、`main` 其他文件、`stores`、`ui`、`features/{workspace,partition,terms,home,search,report}`。

## 5. 需求

### R1 箭头整体移动（缺陷修复）

- 现状：`addArrow` 创建后没有切回选择工具，工具仍是「箭头」，点箭头会开始画新箭头。
- 创建成功后自动切到选择工具，并保持新箭头选中。
- 选择工具下，按住箭头线/箭头头部/标签拖动，整体移动起点与终点；拖动过程只预览，松手一次 commit。
- 端点把手仍可单独拖动；拖动端点优先于整体移动。
- 箭头命中区不小于 12 屏幕像素（缩放后换算），细小箭头也容易点中。
- 整体移动可撤销；移动后端点仍在绑定元素包围盒内（含边界）则保留绑定，离开则解除该端绑定，不产生「回弹」。

### R2 端点可落在元素内部（行为调整）

- 现状：`findSnapTarget` 只接受距边缘 ≤ 12 屏幕像素的点；点在图片内部时距离按“到最近边”算，大图内部不会吸附。
- 新行为：端点在图片/文本/词条卡**包围盒内部**时直接绑定，端点取指针位置（不是最近边缘）；在外部 12 屏幕像素内仍吸附到边缘。
- 绑定后移动/缩放被绑元素，端点按归一化相对位置跟随（复用 `endpointFactors`/`applyFactors`）。
- 只绑定图片/文本/词条卡；箭头不吸附箭头。
- 删除被绑元素仍解除绑定、箭头保留（A9）。
- 画布上的箭头视觉层级要保证端点落在图片内部时可见：箭头元素默认在当前 z 顶层；若用户把箭头置底，允许被图片遮住（不做自动置顶）。
- 报告不改：仍按端点绑定的图片编号/原文件名输出，与端点是否在内部无关。

### R3 箭头粗细

- `ArrowElement` 新增 `strokeWidth: number`，默认 **2.5**，范围 **1–6** 画布单位。
- 检查器提供三档：细 1.5 / 中 2.5 / 粗 4；也允许后续扩展为滑杆，但本次三档即可。
- 新建箭头用中（2.5）；已有箭头没有字段时按默认 2.5 显示/保存。
- 线宽变化即时预览、松手/选择后 commit；可撤销。
- 箭头头部大小随线宽适度放大（不要粗线配小头），但不要夸张。

### R4 箭头颜色

- `ArrowElement` 新增 `colorIndex: number`，取值 **0–7**，默认 **4**（蓝），复用 `CONTAINER_COLORS` 八色板。
- 检查器提供 8 个色块；选中箭头改色即时生效、可撤销、持久化。
- 线、箭头头部、端点小菱形都用该颜色；选中态仍要有明显的选中描边，不靠颜色区分选中。
- 新建箭头默认 4 号色；已有箭头缺字段按 4 号色。
- 报告不显示颜色/粗细；不要为报告加字段。

### R5 数据兼容与校验

- `ArrowElement` 新字段**可选**（`strokeWidth?: number; colorIndex?: number;`），旧 JSON 加载不报错；运行时统一 normalize，保存后补齐字段。seed 与 P5 fixtures 不改。
- `parseArrowElement`：缺省 `strokeWidth=2.5`、`colorIndex=4`；数值非法时按范围 clamp 或回退默认，不整份拒绝。
- 现有校验仍检查绑定元素存在、自绑定禁止等；不要放宽。
- `commands.addArrow` 创建时写入默认值；复制/粘贴、撤销/重做、导入旧数据都要兼容。

### R6 检查器与工具栏

- `CanvasInspector` 的箭头分支增加「粗细」三档与「颜色」8 色块；与现有标签、绑定信息并列，不挤掉标签输入。
- 工具栏不新增按钮；创建箭头仍用原「箭头」按钮。
- 快捷键/右键菜单不变。

### R7 测试与证据
- 单测：
  - 点在元素内部时 `findSnapTarget` 返回该点且元素 id 正确；外部 12px 内仍吸附边缘；箭头不吸附箭头。
  - 绑定后移动/缩放元素，端点按相对位置跟随（含内部点）。
  - 箭头整体移动 patch 同时改 start/end，x/y/width/height 派生正确；撤销恢复。
  - 旧箭头缺 `strokeWidth/colorIndex` 解析默认值；非法值 clamp/回退。
- 真机 Electron：
  - 画一条箭头 → 自动回选择工具 → 拖动箭头线整体移动 20px → 端点都动、可撤销。
  - 端点拖到图片中心 → 绑定 → 移动图片 → 端点跟随；拖出解除。
  - 改粗细/颜色 → 刷新/重启后保持。
- 必须跑 `typecheck`、`test`、`build`；不要求重新打包（P6 收口统一打包）。

### R8 弹层指针守卫（2026-11-25 追加，P3b 定位的根因）

- 现象：画布「插入词条」弹窗打开后，X / 新建并插入 / 已有词条行 / 遮罩点击都无反应；Esc 正常。
- 根因：`TermPickerDialog` 是 `ElementLayer` 的 React 子节点；`Modal` 用 portal 渲染到 body，但 React 合成事件仍沿 React 树冒泡到 `ElementLayer` 根。`handlePointerDown` 没有 overlay 守卫，走 marquee 兜底，`preventDefault` + `updateInteraction(marquee)` + `setPointerCapture`，后续 pointerup/click 被重定向到 `.qws-canvas-layer`，弹窗按钮 onClick 全部失效。
- 修复：`handlePointerDown` 最前面加守卫——`termPickerOpen`、`lightboxImageId`、`editingTextId`、`editingArrowId`、`draftText`、UI confirm / drawer / contextMenu 任一打开时直接 return，不 preventDefault、不 setPointerCapture、不 updateInteraction。
- 顺带检查 pointermove / pointerup / wheel / keydown / paste 的同类冒泡；pointer 系列保持一致。
- 回归：弹窗 X / Esc / 遮罩关闭；新建词条落卡；选已有落卡；空名称 disabled；点击弹窗不触发 marquee/捕获。
- 不修改 `features/terms`；根因在 canvas。

## 6. 验收标准

| # | 验收 | 判定 |
|---|---|---|
| AC1 | 画完箭头自动回选择工具；拖动箭头线整体移动，两端一起动 | 真机 + 单测 |
| AC2 | 端点落在图片内部即绑定，移动图片端点跟随；拖出解除 | 真机 + 单测 |
| AC3 | 端点仍可在图片边缘 12px 内吸附；箭头不吸附箭头 | 单测 |
| AC4 | 粗细三档生效、持久化；旧数据默认 2.5 | 真机 + 单测 |
| AC5 | 颜色 8 色生效、持久化；旧数据默认 4 | 真机 + 单测 |
| AC6 | 整体移动/改粗细/改颜色均可撤销，刷新后保持 | 真机 |
| AC7 | `typecheck`、`test`、`build` 通过；未改范围外文件 | 命令 + git diff |
| AC8 | 插入词条弹窗的 X / 新建 / 选已有 / 遮罩点击都能生效，且不触发 marquee/pointer capture | 真机 |

## 7. 与其他 P 的接口

| 对象 | 约定 |
|---|---|
| P1（本会话） | 复用现有 `findSnapTarget`、`endpointFactors`、`applyPatch`、`CanvasInspector` |
| P5 | 报告不读新字段；箭头文本格式不变，不要改 P5 |
| P6 | 收口期复跑全量测试与打包；新字段已在 validate 中兼容旧数据 |
| P0 | 不改 store/IPC；只改 ArrowElement 类型与 parseArrowElement |

## 8. 工作方式

1. 先复现「画完箭头点不动」和「点在图片内部不吸附」，留证据。
2. 先改 geometry + 测试，再改视图/检查器/数据字段；每步 typecheck。
3. 不要顺手改报告或美术；发现问题记下来报告。
4. 只改第 4.3 节列出的文件；`git diff --stat` 自查。
5. 提交信息 `P1b: 箭头移动/内部绑定/颜色粗细`。

## 9. 汇报格式

1. 完成情况与未完成项。
2. 改动文件清单（标出 types/validate 的两处新增字段）。
3. 关键实现：自动切工具、内部绑定、相对位置跟随、颜色/粗细存储。
4. 验证：AC1–AC7 的操作步骤与结果；单测输出。
5. 兼容性：旧箭头数据、复制粘贴、撤销。
6. 风险与需要 P6 复跑的点。
7. git 提交哈希。

## 10. 启动信息

| 项 | 值 |
|---|---|
| 子会话名 | `p1`（续做 P1b，不新开） |
| 工作目录 | `E:\创作项目\奇物收藏室计划` |
| 子会话预设 | standard |
| 启动波次 | W4 修复轮（P6 收口前） |
| 任务书 | `任务管理/P1b-画布箭头增强.md` |

## 11. 变更记录

| 日期 | 版本 | 触发 | 改了什么 | 影响 |
|---|---|---|---|---|
| 2026-11-25 | v1.0 | 用户反馈箭头不可移动/不能调粗细颜色/绑定点在边缘 | 建立 P1b：整体移动、内部绑定、颜色、粗细 | P1、P6 |
| 2026-11-25 | v1.1 | P1b 开工确认 | 字段改可选；整体移动离开绑定元素则解绑，避免回弹 | P1b |
| 2026-11-25 | v1.2 | P3b 定位插入词条弹窗点击失效 | R8 增加 overlay 指针守卫；AC8 | P1b、P3b、P6 |
