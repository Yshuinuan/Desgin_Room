# 奇物收藏室 · 验收记录

> 版本：1.0.3 ｜ 验收日期：2026-11-26 ｜ 执行：P6b
> 被测程序：`release/win-unpacked/奇物收藏室.exe`（electron-builder 打包产物）；安装包另测。
> 原始证据目录：`app/acceptance/`（从项目 `.p6` 验收输出复制；结构化 JSON + 截图 + 导出样例）。
> 结论：**01 §15 的 25 条全部通过；01 §13 异常表覆盖项全部通过；1.0.3 的右栏折叠 / P1c 画布修复 / P4b 设置页 / AI 离线模块回归通过；1.0.1 IME/焦点、1.0.2 箭头/弹窗回归保持通过。真实 AI 接口未测（无 key/网络），已在 §0.3 标注。**

## 0. 环境与命令

| 项 | 值 |
|---|---|
| 机器 | Redmi Book 16 2024（Gen13 CPU） |
| OS | Windows 11 Home China 10.0.26200 |
| CPU / 内存 | Intel Core i5-13500H（12 核 / 16 线程）/ 15.7 GB |
| Node / npm | Node 24.21.0 / npm 11.19.0 |
| Electron / electron-builder | Electron 45.4.1 / electron-builder 26.18.0（NSIS 3.0.4.1） |
| 测试数据根 | `项目\.p6\data-accept` 等隔离目录，不触碰真实 `文档\奇物收藏室` |
| 验收驱动 | CDP 驱动真实渲染层（点击 / 拖拽 / 键盘 / 真实 IPC），主进程仓库写入夹具并读回 JSON |

实测命令与结果：

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | 通过（渲染层 + 主进程两套 tsconfig） |
| `npm test` | 通过：30 个测试文件 / **357** 个用例 |
| `npm run test:ai-ui` | 通过（隐藏 Electron + 临时角色库 + 固定 mock fetch，不接真实服务） |
| `npm run build` | 通过：`dist/` + `dist-electron/` |
| `npm run package` | 通过：NSIS + `win-unpacked/`，输出 `release/` |
| 生产包冒烟 | 4 条路由 + 未知路由兜底 + partition 查询参数；console error 0 |
| `__qwsDev` 泄漏检查 | 生产 JS 中不存在 `__qwsDev` / `__qwsDevErrors` |

## 0.1 1.0.1 返修回归（IME / 弹层焦点）

### 复现（修复前）

| 缺陷 | 复现 | 修复前证据 |
|---|---|---|
| 中文输入法组合期 Enter 误提交 | 首页快速新建聚焦输入框，CDP `Input.imeSetComposition('shi')` + Enter → 跳到工作台并创建角色 `shi` | `acceptance/ime-before-fix.png` |
| 弹层输入每敲一个字符就失焦 | 打开「新建角色」，聚焦名字输入，`Input.insertText('s')` → `document.activeElement` 从 input 变为 `.qws-modal__panel`，输入法候选窗被打断 | `acceptance/focus-before-fix.png` |

### IME 组合期 Enter（13 个入口，真实 CDP 组合输入）

方法：CDP `Input.imeSetComposition` 在聚焦输入框内建立组合，随后 `Input.dispatchKeyEvent` 发送 Enter；断言无创建 / 无提交 / 无跳转 / 无关闭；再用空组合结束 IME，发送正常 Enter 验证原功能仍可用（画布文本编辑用 Esc 提交）。

| # | 入口 | 组合期 Enter | 正常 Enter |
|---|---|---|---|
| 1 | 首页快速新建 | 不创建、不跳转 | 创建 `Miko` 成功 |
| 2 | 角色表单（新建） | 不关闭弹层、不提交 | 提交并进入工作台 |
| 3 | 顶栏角色切换器过滤框 | 不关闭、不跳转 | 切到目标角色 |
| 4 | 全局搜索 | 不关闭、不跳转 | 跳到角色 |
| 5 | 词条选择器搜索 / 新建词条 | 不插入卡、不建词条 | 插入卡 / 创建词条成功 |
| 6 | 清单新增项 | 不添加 | 添加成功 |
| 7 | 类别改名 | 不提交 | 改名成功 |
| 8 | 容器标题（CommitInput） | 不提交 | 改名成功 |
| 9 | 模板项新增 | 不添加 | 添加成功 |
| 10 | 画布检查器箭头标签 | 不提交 | 提交成功 |
| 11 | 画布内联箭头标签 | 不关闭、不提交 | 提交成功 |
| 12 | 画布文本编辑 | 不换行、不提交、不关闭 | Esc 提交成功 |
| 13 | 新建类别表单 | 不关闭、不创建 | 创建成功 |

结果：**13 / 13 通过**。证据：[acceptance/ime-report.json](acceptance/ime-report.json)。

### 弹层焦点稳定（Modal / Drawer）

方法：打开弹层后用 `Input.insertText` / `Input.imeSetComposition` 连续输入，断言 `document.activeElement` 始终是输入框；Esc 关闭后断言焦点回到触发按钮。

| # | 弹层 | 输入中 activeElement | Esc / 关闭 |
|---|---|---|---|
| 1 | 新建角色 | 始终 `input[placeholder="例如：巫女"]` | 关闭，焦点回「新建角色」按钮 |
| 2 | 新建类别 | 始终 `input[placeholder="例如：巫女服"]` | 关闭 |
| 3 | 编辑全局模板 | 始终 `input[aria-label="新增模板清单项"]` | 关闭 |
| 4 | 插入词条选择器 | 始终 `input[aria-label="搜索词条"]` | 关闭 |

结果：**4 / 4 通过**。证据：[acceptance/focus-report.json](acceptance/focus-report.json)。`Drawer` 与 `Modal` 使用同一焦点初始化方式一并修复；当前版本没有实际使用 Drawer 的入口，未做 UI 实测。

### 1.0.1 全量回归

- 01 §15 的 27 个验收检查块（含 25 条）在 1.0.1 打包产物上重跑：**27 / 27 通过**。
- 生产冒烟（安装后）：6 步路由 / 查询参数 / 未知路由兜底，console error 0。
- `typecheck` / `test`（24 文件 / 294 用例）/ `build` / `package` 全部通过。

## 0.2 1.0.2 回归（P1b 箭头增强 / R8 弹窗指针守卫）

### 箭头增强与旧数据兼容（3 / 3 通过）

| # | 操作 | 结果 |
|---|---|---|
| 1 | 把夹具 `画布.json` 的箭头删掉 `strokeWidth` / `colorIndex` 后加载 | 检查器显示「中」/ 4 号色，SVG 实际 `stroke-width=2.5`；不报错 |
| 2 | 拖动箭头本体 20px | `start` / `end` 同步移动（dx 20 / 20）；保存后 JSON 自动补齐 `strokeWidth=2.5`、`colorIndex=4` |
| 3 | 检查器选「粗」+ 1 号色 | JSON 写入 `strokeWidth=4`、`colorIndex=0`；报告正文不含这两个字段 |

证据：[acceptance/arrow-report.json](acceptance/arrow-report.json)、`acceptance/arrow-report.png`。

### 插入词条弹窗（P3b / R8，5 / 5 通过）

| # | 操作 | 结果 |
|---|---|---|
| 1 | 点 X | 弹窗关闭；无画布 `setPointerCapture`、无 `preventDefault`；焦点回「词条」工具按钮 |
| 2 | Esc | 弹窗关闭；无指针捕获 |
| 3 | 点遮罩 | 弹窗关闭；无指针捕获 |
| 4 | 空名称 | 「新建并插入」disabled 且有提示；输入名称后新建并插入，词条入库 + 落卡 + 弹窗关闭 |
| 5 | 点已有词条 | 落卡 + 弹窗关闭 |

证据：[acceptance/picker-report.json](acceptance/picker-report.json)。真实鼠标点击 + `window` pointerdown 监听 + `Element.prototype.setPointerCapture` 探针；未捕获到画布层捕获或 `defaultPrevented`。

### 1.0.2 全量回归

- 25 条验收在 1.0.2 打包产物上重跑：**27 / 27 检查块通过**（含 AC1、AC6、AC7、AC14–AC20）。
- IME 13 / 13、弹层焦点 4 / 4 保持通过。
- 生产冒烟（安装后）：6 步路由 / 查询参数 / 未知路由兜底，console error 0。
- `typecheck` / `test`（25 文件 / 313 用例）/ `build` / `package` 全部通过。

## 0.3 1.0.3 回归（右栏折叠 / P1c / P4b / AI 离线）

### AC1–AC8（P6b）

| # | 验收 | 结果 | 证据 |
|---|---|---|---|
| AC1 | 右栏可折叠为 36px 竖条、可展开；画布/划分两态、刷新保持 | **通过**：展开 320 / 折叠 36；两态均保持；reload 后仍折叠 | [p6b-report.json](acceptance/p6b-report.json)、[fold-collapsed.png](acceptance/fold-collapsed.png) |
| AC2 | 折叠后画布变宽、无横滚；顶部/左树/状态条正常 | **通过**：画布 +284px；`scrollWidth <= clientWidth`；顶部/状态条高度不变；划分树 240 | 同上 |
| AC3 | 图片白屏修复；词条卡底层与拖卡带字符合 P1c | **通过**：冷启动图片 `naturalWidth=320`、opacity 1；新建词条卡 z 低于所有现有元素；卡内文字随卡移动、卡外图片不动、撤销一次回位 | [p6b-report.json](acceptance/p6b-report.json)、[image-visible.png](acceptance/image-visible.png) |
| AC4 | AI 设置只在 `/settings`；画布仅「识别标签」；未启用有引导 | **通过**：画布无「AI 设置」，未启用禁用 + 去 `/settings` 链接 | 同上 |
| AC5 | 设置保存/回显/key 语义；渲染层拿不到 key | **通过**：非法 URL 中文提示；保存回显；key 留空保留、填写更新、清除生效；`settings.get()` 无 apiKey | 同上、[settings-page.png](acceptance/settings-page.png) |
| AC6 | AI 模块单测/报告标记/缓存逻辑通过；真实接口未测则标注 | **通过（离线）**：30 文件 / 357 用例；`test:ai-ui` 识图、候选、落地、缓存、报告 Markdown 全过；**真实服务未测** | [ai-ui.txt](acceptance/ai-ui.txt) |
| AC7 | 25 条验收 + IME/焦点回归；1.0.3 可装可卸 | **通过**：25 条 27/27；IME 13/13；焦点 4/4；安装/卸载实测 | [acceptance-report.json](acceptance/acceptance-report.json)、[install-report.json](acceptance/install-report.json) |
| AC8 | README/ACCEPTANCE 与实测一致；工作区干净、统一 commit | **通过**：见文末 git 状态；单一 P6b commit | git log |

### 右栏折叠 / P1c / P4b 细节

- **折叠**：`qws.inspector.collapsed=1` 时仅挂载 36px rail（图标 + 竖排「检查器」），检查器内容不挂载；展开按钮与收起按钮都有 `aria-label` / `aria-expanded` / `aria-controls`；折叠/展开不产生撤销记录。
- **折叠前草稿**：在容器备注输入后 100ms 内折叠，组件 unmount flush 生效，重读 `画布.json` 备注仍是最后输入（`P6b折叠草稿-...`）。
- **图片**：`ElementViews` 不再用 `onLoad`/`loaded` 门控；图片可见、缺失占位仍正常。
- **词条卡**：新建 card z 低于现有元素；拖动卡时卡内文字一起动；卡外图片不动；Ctrl+Z 一次回位。- **设置页**：顶栏齿轮 → `/settings`；非法地址显示「请输入有效的服务地址」；渲染层拿不到 apiKey，磁盘 `设置.json` 中 key 语义正确。
- **AI 未启用**：画布仅禁用「识别标签」+ `/settings` 链接，无画布内设置入口。

### 1.0.3 全量回归

- 25 条验收在 1.0.3 打包产物上重跑：27 / 27 检查块通过（含 AC1/6/7/14–20/24–25）。
- IME 13 / 13、弹层焦点 4 / 4、箭头 3 / 3、词条弹窗 5 / 5 保持通过。
- 生产冒烟（安装后）：6 步路由 / 查询参数 / 未知路由，console error 0。
- `typecheck` / `test`（30 文件 / 357 用例）/ `build` / `package` 全部通过。

### 未测项（诚实标注）

- **真实 AI 服务接口未测**：没有用户 key，且不接外网；请求成功 / 401 / 限流 / 超时 / 服务端错误只由 `main/ai/recognition.test.ts` 的 mock 覆盖。真实识别质量、真实模型返回、真实网络代理行为均未验证。
- **AI 图片隐私**：启用后用户主动识别会把图片发到所配置服务；本轮未做网络抓包/隐私审计。
- **真实 IME 候选窗**：IME 回归用 CDP `Input.imeSetComposition` + 键盘事件，不是人工在真实输入法中选词；建议用户用自己输入法走一遍。

## 1. 01 §15 的 25 条验收

| # | 验收原文 | 实际操作（最短路径） | 实测结果 | 证据 | 处理 |
|---|---|---|---|---|---|
| 1 | 新建角色，加 2 套服装 + 1 个动作；首页卡显示 `服装 2 套 · 动作 1 个`。 | 首页快速新建 → 划分态用「新建类别」建「巫女服 / 战斗服 / 拔刀」→ 回首页读卡片 | **通过**；卡片显示 `服装 2 套 · 动作 1 个`，JSON 类别数 3 | `acceptance/ac1-home.png`、`acceptance/acceptance-report.json` AC1 | 已修首页返回时先 flush 再刷新，避免刚建完类别看到旧计数 |
| 2 | 同角色下建两个同名类别 → 被阻止；同一类别下建两个同名容器 → 被阻止。 | 新建类别输入「巫女服」提交；建两个矩形容器后把第二个改名为「上衣层」 | **通过**；类别提示「同一角色下已有同名类别」；容器提示「同名容器」，数据未写入 | `acceptance/acceptance-report.json` AC2 | 无 |
| 3 | 分别用 `袴`、`袴 `、`褂` 建词条 → 前两个被判定为同一个，第三个正常建。 | 词条库新建：`袴` → `袴 ` 判重；改 `褂` 创建 | **通过**；前两个提示已有词条「袴」，`褂` 创建成功，词条数 +1 | `acceptance/acceptance-report.json` AC3 | 无 |
| 4 | 拖入图片、粘贴截图，关掉程序再开，图还在、位置不变。 | 持久化角色粘贴 PNG；拖入原图 PNG；关窗后重开读画布与 DOM | **通过**；粘贴图与拖入图都在，重开后图片 id / x / y 不变 | `acceptance/acceptance-report.json` AC4a / AC4b | 无 |
| 5 | 把原图从硬盘删掉，画布上的图仍在。 | 用硬盘上的 PNG 拖入 → 删源文件 → 刷新画布读图 | **通过**；元素仍在，`<img>` naturalWidth > 0 | `acceptance/acceptance-report.json` AC5 | 无 |
| 6 | 箭头端点吸附图片后，移动图片，箭头端点跟着走。 | 拖动夹具里绑定到图片的箭头起点图片 120px | **通过**；图片 dx = 120，箭头起点 dx = 120（±2） | `acceptance/acceptance-report.json` AC6 | 无 |
| 7 | 撤销能退回 30 步内的操作，包括「删掉一个容器」和「删掉一张图」。 | 复制文本粘贴 35 次 → Ctrl+Z 30 次；全选删除后撤销；删容器后撤销 | **通过**；DOM 数量 36→6，删除全部后撤销元素回来，容器恢复 | `acceptance/acceptance-report.json` AC7 / AC7b | 无 |
| 8 | 新建容器后，中心点落在里面的元素自动被关联；改容器形状，关联不变。 | 划分态拖矩形包住图片；再拖动容器 80px | **通过**；新容器 `elementIds` 含图片；移动后关联数组不变 | `acceptance/acceptance-report.json` AC8 | 无 |
| 9 | 一张图关联两个容器，两个容器都能看到它，引用数各算一次。 | 报告夹具：同一图同时挂「上衣层」「腰部」；读两节 | **通过**；两节各出现 1 个该图 figure | `acceptance/acceptance-report.json` AC15/16/9 | 无 |
| 10 | 删容器 → 元素还在画布上、未归档数增加、报告里那一节消失。 | 报告夹具删「上衣层」（2 条关联，1 个元素仍在腰部）；读状态条与报告 | **通过**；元素数 4 不变，未归档 1→2，报告「上衣层」节消失 | `acceptance/acceptance-report.json` AC10 | 无 |
| 11 | 划分状态下无法新增、删除、移动元素。 | 划分态拖图片、按 Delete、检查工具条 | **通过**；元素数 / 坐标不变，工具条无「选图 / 加文本」 | `acceptance/acceptance-report.json` AC11 | 无 |
| 12 | 勾 7 项，显示 `7/10`；再加一项没勾，变 `7/11`。 | 巫女服清单勾第 7 项 → 读取计数；新增一项未勾 | **通过**；`6/10 → 7/10 → 7/11`，JSON 清单 11 项 / 7 勾 | `acceptance/acceptance-report.json` AC12 | 无 |
| 13 | 改全局模板后，已建类别的清单不变。 | 编辑全局模板加「模板新增项」并保存；新建「模板新类别」 | **通过**；已建类别仍 11 项且无新模板项；新类别含「模板新增项」 | `acceptance/acceptance-report.json` AC13 | 无 |
| 14 | 拖类别顺序，报告章序跟着变；拖容器顺序，节序跟着变。 | 报告页把「动作」章拖到「外衣」前；把「腰部」节拖到「上衣层」前 | **通过**；报告章序变 `动作 → 外衣 → 备用`；节序变 `腰部 → 上衣层`；`category.order` / `container.order` 已写回 | `acceptance/acceptance-report.json` AC14；`acceptance/export/报告-验收·报告-20261126.md`（首章为动作） | 无；按确认的全局章序 / 组内节序口径 |
| 15 | 同一张图被两章用到，两章都完整贴出。 | 报告夹具同一图在「外衣」两节；读报告 figure | **通过**；两节各完整贴出，共 2 个 figure，不是引用缩写 | `acceptance/acceptance-report.json` AC15/16/9 | 无 |
| 16 | 未归档元素出现在报告末尾的「未归档」章，且数量与画布上的提示一致。 | 报告夹具 1 个未归档文字；读报告与状态条 | **通过**；报告「共 1 个」，画布状态条「未归档 1」 | `acceptance/acceptance-report.json` AC15/16/9 | 无 |
| 17 | 导出的 Markdown 用别的编辑器打开，图片能显示、文字不乱码。 | 报告页「导出 Markdown」→ 读 .md 与 assets | **通过**；UTF-8 中文正常，`assets/` 相对路径，图片文件均存在且非空；样例见证据 | `acceptance/export/`、`acceptance/ac17-export.png` | 验收用 `QWS_EXPORT_DIR` 固定目录，跳过系统目录框 |
| 18 | 词条改名后，画布上所有卡片显示新名字。 | 词条库把「袴」改为「袴改」→ 回画布读卡片 | **通过**；画布卡片显示「袴改」 | `acceptance/acceptance-report.json` AC18 | 无 |
| 19 | 有引用的词条删不掉，提示引用数；删光卡片后可以删。 | 有 1 个词条卡时打开词条详情 → 删除按钮禁用；删卡后再删词条 | **通过**；提示「还有 1 处引用」且按钮禁用；删卡后删除成功 | `acceptance/acceptance-report.json` AC19 | 无 |
| 20 | 空词条能被筛出来。 | 词条库勾「只看空词条」 | **通过**；只剩空词条「褂」「空词条」，非空词条被排除 | `acceptance/acceptance-report.json` AC20 | 无 |
| 21 | 整个文件夹拷到另一台机器，打开就有全部内容和图片。 | 关闭应用 → 整目录复制 → `QWS_DATA_ROOT` 指向副本启动 | **通过**；角色、画布、词条、模板、图片均完整 | `acceptance/ac21-migrate.png`、`acceptance/acceptance-report.json` AC21/22 | 无 |
| 22 | 打开备份文件夹，不用本工具也能看懂里头是什么（JSON 可读、图片能双击打开）。 | 直接读副本里的 `角色.json` / `画布.json` / PNG | **通过**；JSON 可解析、2 空格缩进；PNG 签名有效、可解码 | `acceptance/acceptance-report.json` AC21/22 | 无 |
| 23 | 强退程序再开，数据不丢、不坏。 | 5 次强退：改容器备注后分别在 0 / 150 / 900 / 1200 / 2000ms 用 TerminateProcess 杀进程；每次重开读 JSON | **通过**；5 次 JSON 全部可解析；前 4 次最后一次修改丢失（允许丢 1 秒内未落盘修改），第 5 次已落盘；文件未损坏 | `acceptance/hardkill-report.json`、`acceptance/hardkill-restart.png` | 无 |
| 24 | 搜角色别名、容器备注里的词、词条要点里的词，都能搜到。 | 全局搜索分别输入「巫女别名」「从正面上半身截取」「褶子」 | **通过**；分别命中角色 / 容器 / 词条组，路径正确 | `acceptance/ac24-25-search.png`、`acceptance/acceptance-report.json` AC24/25 | 无 |
| 25 | 点搜索结果能到那个角色，并选中对应内容。 | 搜索「腰带比设定图」→ 点画布文字结果 | **通过**；跳工作台并选中 `el-text-1`（选中态可见） | `acceptance/ac24-25-search.png`、`acceptance/acceptance-report.json` AC24/25 | 无 |

## 2. 01 §13 异常表

| 情况 | 实测 | 结果 | 证据 |
|---|---|---|---|
| 图片文件被外部删掉 | 画布显示占位 + 原文件名；报告显示「图片缺失」；导出正文留占位且不中断 | 通过 | `acceptance/acceptance-report.json` EX2；`acceptance/export/报告-验收·缺图-20261126.md` |
| 词条还有引用时要删 | 拒绝并显示「还有 1 处引用」；删卡后可删 | 通过 | AC19 |
| 删类别 | 弹层二选一，默认「容器保留但不绑类别」；容器保留为未分类，元素不删；可撤销 | 通过 | `acceptance/acceptance-report.json` EX3 |
| 角色重名 | 允许，创建表单提示「已有同名角色，仍可创建」 | 通过（单测 + 首页表单实现） | `src/renderer/features/home/homeModel.test.ts` |
| 类别 / 容器重名 | 阻止并要求改名 | 通过 | AC2 |
| 词条重名 | 阻止，提示已有词条 | 通过 | AC3 |
| 名字为空 / 只有空格 | 类别名阻止并提示「名称不能为空」；容器 / 词条同类校验 | 通过 | EX3；`partitionLogic.test.ts`、`termLogic.test.ts` |
| 同一张图拖入两次 | 允许，不做去重、不提示 | 通过（图片仓库按内容哈希复用文件，画布上仍是两个元素） | `imageStore.test.ts` |
| 关页面 / 刷新 | 自动保存 + 关窗 flush；强退测试通过 | 通过 | AC4b / AC-DRAFT / AC23 |
| 单张图超过 20MB | 提示「超过 20MB，会让备份变大」，仍入库 | 通过 | `acceptance/acceptance-report.json` EX4 |
| 元素超过 500 个 | 501 元素画布提示「当前画布已有 501 个元素…」，不阻止 | 通过 | `acceptance/perf-report.json` |
| 两个窗口开同一个角色 | 单实例：第二实例退出并聚焦首实例（未做同角色双开检测，D7） | 通过 | `acceptance/single-instance-report.json` |
| 导出时图片缺失 | 报告与导出正文留占位，不中断 | 通过 | EX2 |
| 撤销栈里有删除操作 | 删容器、删元素均可撤销 | 通过 | AC7 / AC7b |
| 数据目录只读 | 启动提示「数据目录不可写」，`AppInfo.writable=false`；建角色失败有提示；已有数据不变、不崩 | 通过 | `acceptance/readonly-report.json`、`acceptance/readonly.png` |
| 损坏角色 JSON | 首页出现「读取失败」卡片（目录名 / 路径 / 错误 + 打开所在目录）；原文件未被覆盖 | 通过 | `acceptance/ex1-broken-json.png`、`acceptance/acceptance-report.json` EX1 |

## 3. 数据安全实测

| 场景 | 操作 | 结果 | 证据 |
|---|---|---|---|
| 全新启动 | 清空 `QWS_DATA_ROOT` 启动 | 自动建 `角色/ 词条/图片/ 模板/ 导出/ 设置.json`，可建角色 | `acceptance/smoke-report.json`（全新目录） |
| 迁移 | 整目录复制到 `data-migrate` 后启动 | 角色 / 图片 / 词条 / 模板 / 报告数据完整 | `acceptance/ac21-migrate.png` |
| 强退 | 5 次 TerminateProcess | JSON 均可解析；允许丢掉最后未落盘修改，无坏文件 | `acceptance/hardkill-report.json` |
| P2 文本草稿 | 容器备注输入后 100ms 内 Alt+F4 关窗 | 重开后备注仍在（`forceSave` 先 flush 草稿） | `acceptance/acceptance-report.json` AC-DRAFT |
| 只读目录 | ACL 拒绝写入后启动、尝试建角色 | 提示明确、不崩、不创建目录、已有数据不变 | `acceptance/readonly-report.json` |
| 缺图 | 删除 / 伪造图片文件名 | 画布 / 报告 / 导出均有占位，不中断 | EX2 |
| 损坏 JSON | 手工改坏 `角色.json` | 首页失败卡片 + `listFailures` IPC；原文件字节不变 | EX1 |

## 4. 性能冒烟

数据：100 角色，其中 1 个角色 501 元素 / 100 容器 / 10 类别；50 词条。机器见 §0。

| 操作 | 实测 | 判定 |
|---|---|---|
| 首页加载 100 角色 | 420 ms（含首页挂载、摘要计算、封面） | 可用 |
| 打开 501 元素画布 | 315 ms | 可用 |
| 画布拖动 | 741 ms（含 8 步输入模拟与 300ms 稳定等待） | 可用 |
| 划分树 10 类别 / 100 容器 | 314 ms | 可用 |
| 报告 10 章 / 100 节 | 316 ms | **< 1s**；P5 纯计算单测 2.5ms |
| 搜索 50 词条（含打开索引） | 783 ms | 可用 |
| 501 元素提示 | 出现「当前画布已有 501 个元素…」 | 通过 |

证据：`acceptance/perf-report.json`、`acceptance/perf-report.png`。

## 5. 安装 / 卸载

| 项 | 结果 | 证据 |
|---|---|---|
| 安装包 | `app/release/奇物收藏室-Setup-1.0.3.exe`，124,445,400 字节，SHA256 `D5C86D7671AFC330B65B3F1E2E34BBF045474F0EB16FA1D84E8429E71363F935` | `acceptance/install-report.json` |
| 安装 | `/S /D=E:\qws-install-test-103` 退出码 0；安装目录含 `奇物收藏室.exe` 与卸载器 | 同上 |
| 安装后启动 | 4 条路由 + 未知路由冒烟全通，console error 0 | `acceptance/smoke-report.json`、`acceptance/smoke-home.png` || 卸载 | `/S` 退出码 0；安装目录删除；开始菜单 / 桌面快捷方式与卸载注册项已移除 | 同上 |
| 用户数据 | 卸载后 `QWS_DATA_ROOT` 仍在，标记文件 `keep-me` 未被删除；安装器未配置删除 `文档\奇物收藏室` | `acceptance/install-report.json` |
| 免安装目录 | `release/win-unpacked/` 直接启动通过同一冒烟 | `acceptance/smoke-report.json` |
| SmartScreen | 未签名；预期提示「未知发布者」，README 已写明；不做代码签名 | README §1 |

## 6. 未修问题 / 已知限制

以下均不影响 25 条验收，按任务书保留并记录：

1. **视觉后置**：仅中性浅色一套 token；03 的双主题、深色画布、切角皮肤、装饰动效未做（D3）。
2. **安装包未签名**：SmartScreen 会提示；不做签名 / 自动更新 / 云同步 / 多语言。
3. **结构树 12px 整树竖条**：P2 结构树滚动条在窄宽度下略占位；W4 不为它扩 P0 布局。
4. **模板双文件非原子保存**：`模板/服装.json` 与 `模板/动作.json` 分两次原子写，极端中断可能只更新一套；不影响已建类别清单。单文件仍是原子写。
5. **词条引用统计全量扫描**：角色很多时 `terms.list` / `references` 变慢，未做缓存；100 角色冒烟下仍可用。
6. **词条编辑草稿的关窗边界**：词条编辑器有 400ms 保存队列与切词条 flush；新建词条草稿不会因关窗自动创建（避免半截名字产生垃圾词条）。P2 类别 / 容器 / 清单草稿已覆盖关窗 flush。
7. **没有数据库 / 索引**：性能上限取决于文件数与元素数；超过 500 元素会提示，未做虚拟化。
8. **单实例**：第二实例退出的验证已通过；未做同一角色双开检测（D7）。

## 7. 结论

- 01 §15：25 / 25 通过，0 未通过；每条有操作、实际结果、证据与处理。
- 01 §13：覆盖项全部通过；只读、损坏 JSON、缺图、强退、迁移、草稿 flush 均有独立证据。
- 跨 P 集成（R3）：插入词条 / 双击详情 / 搜索跳转 / `?mode=partition` / `?focus` / 报告导出 / 改名联动 / 删除规则 / 撤销跨状态 / order 语义逐项通过。
- 交付：安装包 + 免安装目录在 `app/release/`；用户数据在默认 `文档\奇物收藏室`（可用 `QWS_DATA_ROOT` 覆盖）；安装 / 卸载不碰用户数据。
- 1.0.1 返修：中文输入法组合期 Enter 误提交、弹层输入失焦两条回归均通过；修复未引入新的 25 条验收回归。
- 1.0.2 返修：P1b 箭头整体移动 / 内部绑定 / 颜色粗细、旧画布字段默认值、插入词条弹窗指针守卫均通过；25 条验收重跑无回归。
- 1.0.3 收口：右栏折叠（含 P2 草稿 flush）、P1c 图片白屏 / 词条卡 / 拖卡带字、P4b 设置页 / key 语义、AI 离线 mock 均通过；真实 AI 接口未测已标注。
