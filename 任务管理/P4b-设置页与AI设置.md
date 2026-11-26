# P4b · 设置页与 AI 设置（续做 P4）

> 状态：待验收 ｜ 版本：v1.2（2026-11-26）
> 模块：全局设置页 / 顶栏入口 / AI 配置
> 依赖：P4（已完成）｜ 并行：P1c 画布修复
> 验收方式：真机导航/保存/回显 + 单测（纯表单逻辑）+ typecheck/test/build
> 本文件由总控维护，P 只读。**续做：P4b，接着 p4 会话，不要当成新 P。**

---

## 开工语

你是 P4b，续做 P4 的「设置页」模块。先读本任务书、`P4-首页与检索.md`、`AiTools.tsx` 的现有 AI 设置表单、`App.tsx`/`TopBar.tsx`；读完先向总控复述：做什么、不做什么、改哪些文件、怎么验证，确认后再动手。

只做「要做」；「不做」的不要碰；范围外发现的问题记下来报告，不要顺手改。
本轮**不要单独 git commit**：GPT 的 AI 模块尚未入库，所有改动留给 P6b 统一入库；只做代码、测试、证据。
不要启动其他子会话；完成后按「汇报格式」给证据与 diff 摘要。

---

## 1. 一句话目标

给应用加一个真正的「设置」页：顶栏齿轮进入，AI 识图配置从画布右栏搬到设置里；画布右栏只保留「识别标签」动作。

## 2. 模块归属

- 负责人：p4（本会话续做，任务书 P4b）。
- 新目录：`app/src/renderer/features/settings/`。
- 明确允许改的 shell 文件：`app/src/renderer/App.tsx`（只加 `/settings` 路由）、`app/src/renderer/app/TopBar.tsx`（只加设置入口）。其他 `renderer/app` 文件不改。
- 不碰 `AiTools.tsx`（P1c 负责移除旧按钮）、不改 AI 识别逻辑、不改 `shared`/`main`/`preload`（settings IPC 已存在）。
- 不提交；P6b 统一入库。

## 3. 开工前必读

| 材料 | 读哪几节 | 用途 |
|---|---|---|
| `任务管理/P4-首页与检索.md` | R1–R3、R8 | 角色墙/顶栏职责 |
| `app/src/renderer/features/canvas/AiTools.tsx` | `Settings` 组件（约 57–138 行） | 现有 AI 表单字段与保存方式 |
| `app/src/shared/ai.ts` | `AI_DEFAULTS`、`SettingsUpdate` | 字段类型 |
| `app/src/shared/types.ts` | `AppSettings` | `ai.hasKey` |
| `app/src/renderer/App.tsx` / `app/TopBar.tsx` | 全部 | 路由/顶栏结构 |
| `app/src/renderer/ui/*` | Button/Input/Field 等 | 复用基元 |

不用读：P1b/P2/P5/P6 任务书、`docs/04`。

## 4. 范围

### 4.1 要做

1. 新增 `/settings` 路由与 `SettingsPage`。
2. 顶栏加「设置」入口（齿轮图标），任何页面可进。
3. AI 设置表单搬到设置页：启用识图、服务地址、模型、max tokens、发送扩展参数、报告标记 AI 来源、API key（留空保留 / 清除 key）、隐私提示。
4. 设置页的加载/保存/错误/成功反馈；保存后重新进入仍生效。
5. 纯表单逻辑单测；typecheck/test/build。

### 4.2 不做

- 不做画布内的 AI 设置按钮（P1c 移除）。
- 不改 AI 识别/缓存/匹配/落地、报告格式。
- 不做其他设置项（数据目录、主题、快捷键等）；只放 AI 识图一组。
- 不做美术规格；不引 UI 框架/新依赖。
- 不改 `docs/`、`任务管理/`；不提交。

### 4.3 文件边界

```
app/src/renderer/features/settings/**       新增
app/src/renderer/App.tsx                    只加 /settings 路由
app/src/renderer/app/TopBar.tsx             只加设置入口
```

可新增 `settings.css`；不改 `styles/components.css`（齿轮按钮复用现有顶栏按钮样式）。
不改 `AiTools.tsx`、`shared`、`main`、`preload`、其他 features。

## 5. 需求

### R1 设置页与路由

- `/settings` 进入 `SettingsPage`；未知路径仍回 `/`。
- 页面标题「设置」，分区「AI 识图」；留白/排版用现有 token，不引美术素材。
- 从任何页面（首页/工作台/词条库/报告）都能通过顶栏齿轮进入；返回用顶栏导航。
- 进入设置页时工作台会卸载并强制落盘（现有行为），不额外处理。
- 页面可直接刷新（HashRouter）；刷新后仍显示设置。

### R2 顶栏入口

- `TopBar` 右侧、搜索按钮旁加一个齿轮按钮，`aria-label="设置"`，点击 `navigate('/settings')`。
- 复用 `.qws-topbar__search` 一类现有按钮样式，不新增全局 CSS。
- 当前在 `/settings` 时给出可辨识状态（如 `aria-current="page"` / 高亮），不强制。
- 不破坏首页/词条库导航、角色切换、搜索。

### R3 AI 设置表单

字段与现有 `AiTools.Settings` 一致：

- `enabled` 启用识图
- `baseUrl` 服务地址
- `model` 模型
- `maxTokens` 输出 token 上限
- `sendProviderExtras` 发送服务扩展参数
- `markAiInReport` 报告标记 AI 来源
- API key：密码框，留空 = 保留旧 key；单独「清除已保存的 key」复选框
- 隐私提示：key 明文保存在数据目录的 `设置.json`，分享/备份时保护
- 只显示「已设置 / 未设置」，不回显 key

保存调用 `window.qws.settings.save({ ...ai, apiKey, clearKey })`；成功后清空 key 输入、更新 `hasKey`、toast「设置已保存」。失败保留输入并显示错误，不静默丢。

### R4 加载与异常

- 进入页面 `settings.get()`；加载态「正在读取设置…」。
- 读取失败显示可读错误 + 重试。
- 保存失败显示错误 + 保留表单；保存中禁用按钮。
- 不因 key 为空/设置文件缺字段而崩；缺字段按 `AI_DEFAULTS` 显示。
- 输入框支持中文输入法；不要出现组合期回车误提交（保存用按钮，不绑定 Enter 提交；如加 Enter，必须用 `isImeEnter`）。

### R5 表单逻辑单测

- 抽纯函数（如 `toSettingsUpdate` / `mergeAiSettings`）：
  - key 留空不覆盖、填了才更新、clearKey 优先；
  - maxTokens 非数字/越界回退；
  - 缺字段按默认值；
  - 不把 `hasKey` 当可写字段传给 IPC。
- 组件渲染测试不做（无 jsdom）；真机验证。

### R6 与画布的衔接

- P1c 会把画布右栏的「AI 设置」按钮移除，保留「识别标签」；未启用时链接到 `/settings`。
- 设置保存后回到工作台，AiTools 重新挂载并读取新设置；你不需要做全局 store。
- 如果 P1c 先完成而 `/settings` 尚未存在，临时链接会 404；P6b 联调时确认已通。

## 5.1 口径确认（2026-11-26）

- `clearKey` 优先于新 key；两者都填也只传 `clearKey`；保存成功后清空 key 与复选框。
- `maxTokens` 空串/非数字/非整数/<1/超安全整数 → 1024；字段 hint 写明；不设自定义上限。
- 本地只校验模型/服务地址非空；URL 格式交主进程；不绑定 Enter 提交，只点「保存设置」。
- 设置页只放 AI 识图一组；齿轮纯图标 + aria-label，active 用 aria-current；不改全局 CSS。
- 临时双入口（AiTools 旧按钮 + 设置页）是预期，P1c 移除旧的；不要改 AiTools。

## 6. 交付物
| 交付物 | 位置 | 说明 |
|---|---|---|
| 设置页 | `features/settings/SettingsPage.tsx` 及内部文件 | AI 设置表单/加载/保存 |
| 路由 | `App.tsx` | `/settings` |
| 顶栏入口 | `app/TopBar.tsx` | 齿轮按钮 |
| 样式 | `features/settings/settings.css` | 只引 tokens |
| 单测 | `features/settings/*.test.ts` | 表单转换/默认值/key 合并 |

## 7. 验收标准

| # | 验收 | 判定 |
|---|---|---|
| AC1 | 顶栏齿轮进入 `/settings`；任意页面可达；刷新不丢 | 真机 |
| AC2 | AI 字段完整加载；key 只显示已设置/未设置 | 真机 |
| AC3 | 改服务地址/模型/开关后保存，重新进入仍生效 | 真机 |
| AC4 | key 留空保留；填写更新；勾选清除后 hasKey=false | 单测 + 真机（mock/临时数据根） |
| AC5 | 保存失败/读取失败有可读提示，表单不丢 | 真机/单测 |
| AC6 | 顶栏首页/词条库/角色切换/搜索不被破坏 | 真机 |
| AC7 | `typecheck` / `test` / `build` 通过；未改范围外文件 | 命令 + diff |

## 8. 与其他 P 的接口

| 对象 | 约定 |
|---|---|
| P1c | 画布 `AiTools` 移除设置按钮，保留识别标签并链到 `/settings`；P4b 不改 AiTools |
| P6b | 统一入库 AI 模块 + 设置页 + 画布修复；打 1.0.3 |
| P0 | 不改 settings IPC；只调用现有 `settings.get/save` |

## 9. 工作方式

1. 先读现有 AI 表单与 settings IPC，确认字段/保存语义。
2. 先做页面 + 路由 + 顶栏，再做保存/错误/单测。
3. 复用现有 UI 基元，不新造按钮/弹层。
4. 不提交；完成后给 `git diff --stat` 与未跟踪文件说明。
5. 不顺手改首页/搜索/AI 识别。

## 10. 汇报格式

1. 完成情况与未完成项。
2. 改动文件清单（新文件/路由/顶栏）。
3. AI 表单字段、key 语义、错误处理说明。
4. AC1–AC7 操作步骤与结果；单测输出。
5. 未跟踪文件与待 P6b 入库项。
6. 风险与需要 P1c/P6b 配合的事。

## 11. 启动信息

| 项 | 值 |
|---|---|
| 子会话名 | `p4`（续做 P4b） |
| 工作目录 | `E:\创作项目\奇物收藏室计划` |
| 子会话预设 | standard |
| 启动波次 | 修复轮（与 P1c 并行） |
| 任务书 | `任务管理/P4b-设置页与AI设置.md` |

## 12. 变更记录

| 日期 | 版本 | 触发 | 改了什么 | 影响 |
|---|---|---|---|---|
| 2026-11-26 | v1.0 | 用户要求 AI 设置移入设置、保留识别标签 | 建立 P4b | P4、P1c、P6b |
| 2026-11-26 | v1.1 | P4b 开工确认 | 记录 clearKey/maxTokens/Enter/齿轮/临时双入口口径 | P4b |
| 2026-11-26 | v1.2 | P4b 完成 | 设置页真机 43/43；未提交，待 P6b 入库；非法 URL 文案交 P6b 收口 | P4b、P6b |
