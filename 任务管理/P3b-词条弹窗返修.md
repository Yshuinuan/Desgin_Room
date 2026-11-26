# P3b · 词条弹窗返修（续做 P3）

> 状态：待验收（1.0.2 回归通过） ｜ 版本：v1.2（2026-11-25）
> 模块：词条库 / 画布插入词条弹窗
> 依赖：P3（已完成）、P1（挂载方）｜ 并行：P1b 箭头增强
> 验收方式：生产构建/1.0.1 安装包真机复现 + 修复后同路径回归
> 本文件由总控维护，P 只读。**续做：P3b，接着 p3 会话，不要当成新 P。**

---

## 开工语

你是 P3b，续做 P3 的「词条库」模块，负责「画布插入词条弹窗」返修。先读本任务书和 `任务管理/P3-词条库.md`，再读 P1 的挂载代码与 Modal；读完先向总控复述：复现步骤、你准备查的层级/事件/状态、修复边界，确认后再动手。

只做「要做」；「不做」的不要碰；范围外发现的问题记下来报告，不要顺手改。
只改 `app/src/renderer/features/terms/` 下的文件；`canvas`、`shared`、`stores`、`ui`、`app`、`main`、`preload` 不改。如果根因在 P1/P0，带证据报总控，不要自行改。
不要启动其他子会话；完成后按「汇报格式」给证据与提交哈希。

---

## 1. 一句话目标

让画布工具栏「词条」打开的「插入词条」弹窗真正可用：右上角 X / Esc / 点遮罩能关；输入名称点「新建并插入」能创建并落卡；点已有词条能选中并落卡。

## 2. 用户报告（原话）

> 新建词条按钮点了没反应，关闭这个弹窗点了也没反应。

已确认位置：画布左侧工具栏「词条」→「插入词条」弹窗（标题「插入词条」，右上角 X，底部「新建并插入」）。用户当前使用 1.0.1。

## 3. 模块归属

- 负责人：p3（本会话续做，任务书 P3b）。
- 目录：`app/src/renderer/features/terms/`。
- 挂载方：P1 `features/canvas/ElementLayer.tsx` 渲染 `TermPickerDialog`；`Modal` 是 P0 的 `ui/Modal.tsx`。
- 如果根因在 P1 的 z-index/pointer 拦截或 P0 Modal，只出证据与建议，不改对方文件。

## 4. 开工前必读

| 材料 | 读哪几节 | 用途 |
|---|---|---|
| `任务管理/P3-词条库.md` | R10/R11、验收 AC8/AC9 | 词条详情/选择器原始要求 |
| `app/README.md` | §5.3/§5.4 | store、画布宿主、Modal |
| `app/src/renderer/features/terms/TermPickerDialog.tsx` | 全部 | 当前实现 |
| `app/src/renderer/features/canvas/ElementLayer.tsx` | `TermPickerDialog` 挂载段 | 打开/关闭/落卡回调 |
| `app/src/renderer/ui/Modal.tsx` | 全部 | 焦点/关闭/Esc |
| `app/src/renderer/features/canvas/canvas.css`、`styles/components.css` | z-index/pointer-events | 层级排查 |

不用读：P2/P4/P5/P6 任务书、`02`、`04`。

## 5. 需求

### R1 先复现，不猜

- 在 1.0.1 安装包或生产构建（`npm start`）中复现：画布工具栏「词条」→ 弹窗打开 → 点右上角 X、点「新建并插入」（先输入名称）、点已有词条、按 Esc、点遮罩。
- 记录每一步：`document.activeElement`、按钮中心的 `document.elementFromPoint` 命中了谁、弹窗/按钮的 computed `pointer-events` 与 `z-index`、React 是否报错、`termPickerOpen` 是否变化。
- 留截图/录屏或 JSON 证据；不要只靠读代码下结论。

### R2 判断根因归属

逐项排查并写清：

1. 弹窗是否真的打开（`termPickerOpen=true`、DOM 有 `.qws-modal`）？如果没打开，查 `CanvasToolbar` 的 `openTermPicker`。
2. X 的 click 是否到达（`elementFromPoint` 是否是按钮/其子元素）？如果被别的东西盖住，查 z-index/全屏覆盖层（P1 `canvas-surface`、P2 overlay、workspace、toast、context menu）。
3. 如果 click 到达但 `onOpenChange(false)` 没生效，查 ElementLayer 的回调、store、Modal 的 ref/回调。
4. 「新建并插入」是否只是 disabled（未输入名称）？如果是，检查 disabled 状态与提示是否明显；用户应有反馈。
5. 点已有词条是否落卡？`onPick` 是否调用 `addTermCard` 后关闭？
6. 是否有运行时异常被 ErrorBoundary 吞掉或 console 报错。

### R3 修复（限 P3 范围）

- 如果根因在 `TermPickerDialog`：修按钮 `type`、事件、disabled、`onOpenChange`、`onPick`、焦点、层级相关样式；保持签名不变。
- 如果是 **P1/P0** 的层级/事件拦截：只写证据、最小修复建议与复现路径，报总控；不要改 `canvas`/`ui` 文件。
- 无论哪种，都要保证：
  - X / Esc / 点遮罩能关闭；
  - 输入名称后「新建并插入」能创建并落卡；
  - 点已有词条能落卡并关闭；
  - 空名称时按钮 disabled 且有明确提示；
  - 中文输入法不因弹窗焦点/回车回归（1.0.1 已修，需复验）。
- 不改变弹窗签名和 P1 的调用方式。

### R4 回归

- 真机：画布「词条」→ 关闭三种方式；新建词条落卡；选已有词条落卡；空名称 disabled；中文输入 + 选词回车不误触。
- 无 console error；弹窗关闭后焦点回到工具栏按钮。
- 跑 `typecheck`、`test`、`build`；不要求重新打包（P1b 完成后由 P6 统一打 1.0.2）。

## 5.1 定位结论（2026-11-25）

**根因在 P1，不在 P3/P0。** 1.0.1 生产构建复现证据：

- `.qws-modal` 存在、activeElement=搜索框、computed z-index=300、pointer-events=auto；X 按钮中心 `elementFromPoint` 命中按钮本身，没有被遮挡。
- 真实 mouse 点击 X：pointerdown `defaultPrevented=true`；`setPointerCapture` 被调用在 `DIV.qws-canvas-layer` 上；pointerup/click target 变成 `.qws-canvas-layer`；弹窗不关。
- 「新建并插入」、已有词条行、遮罩点击同样被重定向；Esc 正常。
- 原因：`TermPickerDialog` 是 `ElementLayer` 的 React 子节点；`Modal` portal 到 body，但 React 合成事件仍沿 React 树冒泡到 `ElementLayer` 根；`handlePointerDown` 没有 overlay 守卫，走 marquee + `setPointerCapture`，抢走了 click。

**处理**：P1b 任务书 v1.2 增加 R8 overlay 指针守卫；P3b 不改 terms 代码，保留证据，等 P1b 修复后用 1.0.2 回归 AC1–AC7。

## 5.2 1.0.2 回归结果（2026-11-25）

- 对象：`release/win-unpacked/奇物收藏室.exe`（1.0.2 同批构建，`appVersion=1.0.2`），隔离 `--user-data-dir` + 临时数据根。
- AC1–AC7 全过：X / Esc / 遮罩关闭；空名 disabled + 提示；新建词条落卡（3→4）；选已有词条落卡（4→5）；IME 组合期 Enter 不误触（5→6）；点击弹窗无 `setPointerCapture`、无 marquee；焦点回工具栏。
- `features/terms` 无改动、无提交；`typecheck` / `test`（25 文件 / 313 用例）/ `build` 通过；HEAD `ce25b6d`。
- 证据：`app/.qws-data/p3b-evidence/p3b-102-regression.json`、`p3b-102-open.png`、`p3b-102-final.png`。
- 复核安装包 SHA256：`F87530722D428AB8BEB05F6573921B5C0DE6A3696AF95DFB02790170F3810255`（64 位）。

## 6. 验收标准
| # | 验收 | 判定 |
|---|---|---|
| AC1 | 画布「词条」打开弹窗；X 可关闭 | 真机 |
| AC2 | Esc、点遮罩可关闭 | 真机 |
| AC3 | 输入名称 →「新建并插入」创建词条并落卡、弹窗关闭 | 真机 |
| AC4 | 点已有词条 → 落卡、弹窗关闭 | 真机 |
| AC5 | 空名称时按钮 disabled 且有提示，不是无反馈 | 真机 |
| AC6 | 中文输入法选词回车不误触；弹窗焦点稳定 | 真机 |
| AC7 | `typecheck`、`test`、`build` 通过；未改范围外文件 | 命令 + git diff |

## 7. 与其他 P 的接口

| 对象 | 约定 |
|---|---|
| P1 | `TermPickerDialog` 签名不变：`{ open, onOpenChange, onPick }`；你只改 terms 内部 |
| P0 | Modal 签名不变；如 Modal 有缺陷，报总控 |
| P6 | P1b/P3b 完成后统一复跑全量并打 1.0.2 |
| P5 | 不改报告/词条数据模型 |

## 8. 工作方式

1. 先复现并留证，再改代码；不要先猜。
2. 最小改动，只修导致「点不动」的那一处；不顺手重构。
3. 如果根因不在 P3，停手报总控，附 `elementFromPoint`/computed style/截图。
4. 完成后 `git diff --stat` 自查，只含 terms 文件。
5. 提交信息 `P3b: 修复插入词条弹窗点击无响应`。

## 9. 汇报格式

1. 复现结果与证据（每一步的 activeElement / elementFromPoint / z-index）。
2. 根因归属（P3 / P1 / P0 / 其他）。
3. 改了哪些文件、为什么。
4. AC1–AC7 操作步骤与结果；typecheck/test/build 输出。
5. 如果根因不在 P3：证据、建议修法、建议 owner。
6. git 提交哈希。

## 10. 启动信息

| 项 | 值 |
|---|---|
| 子会话名 | `p3`（续做 P3b，不新开） |
| 工作目录 | `E:\创作项目\奇物收藏室计划` |
| 子会话预设 | standard |
| 启动波次 | W4 修复轮（与 P1b 并行） |
| 任务书 | `任务管理/P3b-词条弹窗返修.md` |

## 11. 变更记录

| 日期 | 版本 | 触发 | 改了什么 | 影响 |
|---|---|---|---|---|
| 2026-11-25 | v1.0 | 用户反馈画布插入词条弹窗按钮/关闭无响应 | 建立 P3b：先复现定位，再限 P3 修复 | P3、P1、P6 |
| 2026-11-25 | v1.1 | 复现定位完成 | 根因 P1 ElementLayer 指针捕获；不改 terms；待 1.0.2 回归 | P1b、P3b、P6 |
| 2026-11-25 | v1.2 | 1.0.2 回归完成 | AC1–AC7 通过；无 terms 改动；复核 SHA256 | P3b、P6 |
