# OMNI Link VS Code 式工作台布局计划

> 状态：**步骤 01–07 已完成并验证（2027-01-02）**；计划文档随实现 feature 分支携带，**不单独提 PR**；真实硬件业务验收待设备。
> 基线：`main` / `b5cf05b`（PR #43 全局 AI 侧栏、PR #44 git-workflow、PR #45 标题栏图标合并之后）。
> 实施分支：`feat/vscode-workbench-layout`（独立 worktree，按仓库 [git-workflow](../../../.agents/skills/git-workflow/SKILL.md) 分步提交与后续开 PR；不自动合并）。

## 1. 目标

把 OMNI Link 调整成 VS Code 式工作台：

- **全局导航侧栏**保持现有 `Sidebar` 布局（Logo、DeviceSwitcher、页面导航、工具子菜单、设置），但**默认折叠为 56px 窄图标栏**；在标题栏 `[应用]` 左侧恢复导航栏开关按钮，按钮图标随展开/收起切换，点击在“窄图标栏 ↔ 完整导航侧栏”间切换。删除设备连接状态驱动的自动折叠/展开逻辑，完全由用户显式控制并持久化。
- **页面左侧视图栏**承载页面原有右侧配置栏/左侧显示栏，默认展开；按页面显示从上到下的分组，分组采用 VS Code 的**原位折叠**，多个分组可同时展开，内容在折叠时保持挂载。页面不指定视图栏时（Tools、Settings），右上角 `[主侧栏]` 按钮置灰禁用。
- **右侧只保留 AI 侧栏**（默认隐藏，沿用现有实现）。
- **底部统一为多 tab 面板**：全局日志更名为 `输出` 并作为内置 tab；各页面原有底部面板（Zone 的 Console/Call Stack/Watch/Memory/BreakPoints、Monitor 的 Watch）并入同一面板；底部状态按页面保存。

### 已确认的设计决定（2027-01-02）

| 项 | 已确认行为 |
|---|---|
| 页面左侧视图栏默认状态 | **默认展开**（全局导航侧栏默认折叠） |
| 分组折叠方式 | VS Code 原位折叠/展开，多分组可同时展开，折叠项不沉底 |
| Zone 分组顺序 | `Source Files` → `Functions` → `Memory Usage` → `Disassembly` → `Registers` → `Core Peripherals` → `Peripherals` |
| Zone 底部默认 tab | `Console`（底部默认打开，默认高度约 220px） |
| Commander 命令参考 | 默认折叠（终端控制、路径转换、快捷命令默认展开） |
| Monitor 底部默认状态 | 默认打开，默认 tab `Watch`（高度约 180px） |
| 全局导航/DeviceSwitcher | 保留现有 Sidebar 结构与 DeviceSwitcher 位置，默认折叠成窄图标栏；标题栏 `[应用]` 左侧恢复导航栏开关按钮 |
| 标题栏右侧 `[主侧栏]` | 控制页面左侧视图栏；无页面视图的页面（Tools/Settings）置灰禁用 |
| 导航栏开关按钮的删除历史 | 由 PR #43（提交 `cd822a2`，合并 `33078ae`）的步骤 01 移除，本计划恢复 |

## 2. 目标布局

```
TitleBar：[导航栏开关] [应用 ▾] ………………… [主侧栏] [面板] [AI 侧栏] │ [—][□][×]
正文：
┌──────────┬────────────────────────────┬────────────────────────────┬──────────┐
│ 全局导航  │ 页面左侧视图栏              │ 主内容区                    │ AI 侧栏  │
│ 窄图标栏  │ （默认展开，可拖宽）         │                            │（默认隐藏）│
│ 默认折叠  │ 分组从上到下原位折叠         ├────────────────────────────┤          │
│          │                            │ 底部多 tab 面板             │          │
│          │                            │ 输出 / 页面 tab             │          │
└──────────┴────────────────────────────┴────────────────────────────┴──────────┘
StatusBar
```

- 全局导航侧栏沿用现有 `Sidebar`：展开宽度 `w-56`，折叠宽度 `w-14`；折叠态仍是现在的 Logo + DeviceSwitcher 图标 + 图标导航/工具菜单 + 设置图标。
- 页面左侧视图栏位于全局导航栏与主内容之间，宽度按页面持久化、可拖拽调整；默认 `pageSidebarOpen=true`。
- 底部面板位于页面主内容列下方（不覆盖左侧视图栏和 AI 侧栏）。

### 标题栏按钮职责

| 位置 | 按钮 | 控制对象 | 默认状态 | 说明 |
|---|---|---|---|---|
| `[应用]` 左侧 | 导航栏开关 | 全局导航侧栏（现有 `Sidebar`） | 折叠（w-14 窄图标栏） | 展开时用填充窄条图标，折叠时空心描边；沿用 `Ctrl+B` 切换 |
| 右上角第 1 个 | `[主侧栏]` | 页面左侧视图栏 | 展开 | 用填充/空心窄条表示状态；无页面视图的页面置灰禁用 |
| 右上角第 2 个 | `[面板]` | 当前页面底部多 tab 面板 | 按页面默认（见映射） | 沿用 `Ctrl+J` |
| 右上角第 3 个 | `[AI 侧栏]` | AI 侧栏 | 隐藏 | 沿用 `Ctrl+Alt+B`，行为不变 |

- 页面左侧视图栏暂不新增全局快捷键；通过右上角 `[主侧栏]` 按钮切换；拖拽条只用于调宽，双击不执行折叠/恢复（后续按用户要求移除双击功能）。
- 恢复的导航栏开关按钮与右侧三按钮使用一致的展开/收起图标语义与 `aria-pressed`/`aria-label`。

## 3. 状态契约（布局 store）

在 `src/stores/layout.store.ts` 中扩展/迁移（具体字段名在步骤 01 定稿并写测试）：

| 状态 | 默认值 | 说明 |
|---|---|---|
| `navSidebarOpen`（原 `sidebarOpen`） | `false` | 全局导航侧栏；删除连接状态自动切换 |
| `pageSidebarOpen` | `true` | 页面左侧视图栏全局开关 |
| `pageSidebarWidths` | 按页面映射（见 §5） | 每个页面独立保存宽度 |
| `pageSidebarSections` | 按页面默认展开项 | 每个页面独立保存展开的分组 id |
| `bottomPanels`（按页面） | 按页面映射（见 §5） | `{ open, height, activeTab }` 每个页面独立 |
| `aiSidebarOpen` / `aiSidebarWidth` | 沿用现有默认 | 行为不变 |

- 持久化 key 沿用 `omni-link.layout`：保留 AI 侧栏开关/宽度，并保存 `navSidebarOpen/pageSidebarOpen/pageSidebarWidths/pageSidebarSections/bottomPanels`；旧 `sidebarOpen/logOpen/logHeight` 不再读取（步骤 07 已从 store 契约移除），避免旧布局把新导航栏默认展开或把旧日志高度带入底部面板。
- 持久化只包含布局开关、宽度、高度、选中 tab、展开的分组 id；**不包含** API key、对话、页面业务数据。
- 宽度/高度 clamp：导航侧栏沿用现有 w-14/w-56；页面视图栏最小约 220px、最大不超过窗口宽度约 45%（按 900px 最小窗口校准）；底部面板高度沿用现有最大 50% 窗口高。

## 4. 共享组件与页面框架

新增 `src/components/workbench/`：

- `WorkbenchPage`：页面工作区框架；接收 `pageId`、`sidebar`（可选配置/内容）、`bottomTabs`（页面额外 tab）、`active`（keep-alive 页面判断用），渲染 `WorkbenchSidebar + 主内容列 + WorkbenchBottomPanel`。
- `WorkbenchSidebar`：页面左侧视图栏，宽度/折叠状态来自 layout store；右侧 `ResizeHandle` 只用于拖拽调宽（双击不折叠）；支持 `sections` 配置或自定义 `content`（页面内用 `WorkbenchSection` + `useWorkbenchSectionState` 同步状态）。
- `WorkbenchSection`：单个分组（图标/标题/chevron/内容）；默认原位折叠，多分组独立展开，内容折叠时 `hidden` 但保持挂载；支持 `fill` 让最后一个展开分组占满剩余高度；标题样式沿用本仓 Section 规范。
- `WorkbenchBottomPanel`：底部 tab 栏 + 内容区 + 顶部 `ResizeHandle`；内置 `输出` tab，页面传入额外 tab（`id/label/icon/content`）；当前 tab 内容显示，其他 tab `hidden` 但保持挂载；高度/开关/选中 tab 按 `pageId` 从 store 读取；展开/收起由右上角 `[面板]` 或 `Ctrl+J` 控制，拖拽条只调高（双击不折叠）。
- `OutputPanel`（或重构 `GlobalLogConsole`）：展示全局日志；可见文案由“日志”改为“输出”；保留来源筛选、显示调试日志、清空、滚动与现有复制等行为；数据仍来自全局 `log.store`，不按页面复制日志。

页面接入方式（本地页面帧，不使用 portal/全局注册表）：

- 每个页面用 `WorkbenchPage` 包裹自己的主体内容，传入 `pageId`（见 §5）与页面左侧分组内容；`Commander`/`Zone` 通过 `active`（路由/设备分支）保证隐藏的常驻页面不重复渲染当前页面内容。
- 页面仍持有自己的面板组件、props、局部状态与事件；`WorkbenchPage` 只拥有布局壳与 tab 栏，不搬运业务状态。
- `ToolsLayout`/各工具页与 `Settings` 也接入 `WorkbenchPage`（无 `sidebar`），以统一获得底部 `输出` tab；有子路由时按当前路由派生独立 `pageId`。
- 常驻页面（Commander/Zone）切换页面时其页面组件保持挂载，其页面专属 tab 内容继续挂载（外层隐藏），不丢 xterm/调试订阅/滚动等状态；`输出` 按活跃页面渲染，避免隐藏页面重复渲染日志。
- 页面 `pageId` 映射集中在 `src/lib/workbench-pages.ts`（或等价模块），供 `MainLayout` 的标题栏按钮与页面 `WorkbenchPage` 共用，避免两处判断不一致。

## 5. 逐页映射（已确认）

| 页面 / pageId | 左侧视图分组（从上到下） | 默认展开分组 | 左栏默认宽度 | 底部 tabs（`输出` 始终内置） | 底部默认状态 |
|---|---|---|---|---|---|
| Flash（ARM）`flash-arm` | 设备信息、Flash 信息 | 全部展开 | 288px | 输出 | 折叠 |
| Flash（ESP）`flash-esp` | 设备信息、Flash 信息、分区信息 | 全部展开 | 288px | 输出 | 折叠 |
| Commander `commander` | 终端控制、路径转换、快捷命令、命令参考 | 前三个展开，命令参考折叠 | 288px | 输出 | 折叠 |
| RTT Viewer `rtt` | 会话控制、目标设备控制、接收配置、发送配置 | 全部展开 | 288px | 输出 | 折叠 |
| Monitor `monitor` | 采样控制、目标设备控制、采样配置、变量列表 | 全部展开 | 288px | 输出、Watch | **打开，选中 Watch，高约 180px** |
| Zone（ARM）`zone-arm` | Source Files、Functions、Memory Usage、Disassembly、Registers、Core Peripherals、Peripherals | Source Files、Disassembly 展开 | 288px | 输出、Console、Call Stack、Watch、Memory、BreakPoints | **打开，选中 Console，高约 220px** |
| Zone（ESP）`zone-esp` | 同 Zone（ARM） | Source Files、Disassembly 展开 | 288px | 同 Zone（ARM） | 同 Zone（ARM），独立保存状态 |
| Tools `tools:<路由>` | 无页面视图栏 | — | — | 输出 | 折叠 |
| Settings `settings` | 无页面视图栏 | — | — | 输出 | 折叠 |

说明：

- Flash/ESP Flash 的分组内容沿用现有 `InfoPanel` / `EspFlashInfoPanel`，只拆成共享可折叠分组；原有数据读取、扇区选择、Flash 操作入口不变。
- **2027-01-02 后续调整（用户要求）**：所有带左侧视图栏的页面默认宽度统一为 **288px**（`src/lib/workbench-pages.ts` 的 `DEFAULT_PAGE_SIDEBAR_WIDTH`）；用户手动拖拽后的宽度仍按 `pageId` 独立保存，不互相影响。
- Commander 的终端仍为主区内容；`命令参考` 原来内部的拖拽高度不再作为独立分隔条（改为分组内容区滚动）。
- RTT 的顶部 tab（多 RTT 会话）保持在主区，不并入底部面板。
- Monitor 的波形主区不变；`Watch` 是 Monitor 原有的底部 `WatchPanel`，并入统一底部面板；文案“在右侧边栏加载 ELF…”改为“在左侧视图栏加载…”。
- Zone 左侧视图栏合并原来的左侧手风琴与右侧 `InspectorDock`；主区只保留 `SourceView`（工具栏位于主区顶部）；原底部 Console/右侧 tab 全部变成统一底部面板的 tab。七个分组对应原来两组面板，所有面板必须保持挂载并在折叠/隐藏时保留自身状态。
- Tools/Settings 的 `[主侧栏]` 按钮置灰禁用；其余页面均有页面视图栏。

## 6. 实施步骤

| 步骤 | 内容 | 状态 | 主要验证 |
|---|---|---|---|
| [01 布局状态与 Workbench 基础组件](01-step01-layout-state-and-workbench-primitives.md) | layout store 新契约/迁移、页面元数据、`WorkbenchPage`/`WorkbenchSidebar`/`WorkbenchSection`/`WorkbenchBottomPanel`/`OutputPanel` 基础组件与单元测试（不改页面） | 已完成 | `typecheck`/`test`/`build`；store 默认值/迁移/边界测试 |
| [02 底部多 tab 面板与 Output](02-step02-bottom-panel-output.md) | 移除主布局全局日志区；所有页面接入统一底部面板；日志改名 `输出`；Zone 底部 tabs 与 Monitor Watch 并入；按页面保存底部状态 | 已完成 | 所有页面底部开关/默认 tab/保持状态；`typecheck`/`test`/`build` + Electron |
| [03 导航栏与标题栏切换 + Flash 左栏](03-step03-nav-sidebar-titlebar-flash.md) | 全局导航侧栏默认折叠、恢复 `[应用]` 左侧导航栏开关、移除设备连接自动折叠；右上 `[主侧栏]` 控制页面视图栏；Flash ARM/ESP 右侧 InfoPanel 迁到左栏 | 已完成 | 导航默认窄图标栏/两态图标；Flash 分组/默认展开/宽度；其他页已知中间态说明 |
| [04 Commander、RTT 左栏迁移](04-step04-commander-rtt-migration.md) | Commander 四个分组（命令参考默认折叠）与 RTT 四个分组迁到左侧视图栏；删除两页本地右侧栏与宽度状态 | 已完成 | 两页配置/操作可用；左栏宽度/折叠；底部 Output 正常 |
| [05 Monitor 左栏迁移](05-step05-monitor-migration.md) | Monitor `ChannelPanel` 四个分组迁到左侧；删除右侧栏；更新“右侧边栏”文案；确认 Watch 底部 tab | 已完成 | 波形、ELF/变量、采样控制、Watch tab；900/1200 宽度 |
| [06 Zone / ESP Zone 左栏迁移](06-step06-zone-migration.md) | Zone/ESP Zone 7 个分组并入左栏；删除左右本地 dock；主区 SourceView + Toolbar；底部 tabs 已由步骤 02 接入；保持 ARM/ESP 独立状态 | 已完成 | 7 分组顺序/默认展开/原位折叠；所有调试面板状态保持；无硬件与连接态回归 |
| [07 清理、文档与全量回归](07-step07-cleanup-docs-validation.md) | 清理废弃代码/状态/样式；更新 UI 规则与架构文档；全页面/主题/尺寸/性能回归；计划记录 | 已完成 | `typecheck`/`test`/`build`；Electron 全页回归；已知硬件验收项标注 |

> 逐步执行，每步保持可运行、可回滚；步骤 03–06 存在有意的中间态（未迁移页面仍保留原右侧栏，`[主侧栏]` 对它们禁用），必须在该步文档中写明，直到步骤 06 完成才达到最终形态。

## 7. 非目标

- 不改动各面板内部的业务逻辑、数据源、硬件/后端 API、服务调用。
- 不迁移 RTT 顶部会话 tab、Commander 主区终端到别的位置；不改变它们的功能语义。
- 不重构 AI 侧栏实现，不改其默认隐藏/快捷键/宽度行为。
- 不引入新的布局引擎（继续使用现有 flex + `ResizeHandle`）；不引入 VS Code 的 workbench/组件/主题体系。
- 不在本计划内做打包、安装器、后端或 vendor 子模块改动。

## 8. 总体验收标准

- 启动默认：全局导航侧栏折叠为 56px 图标栏；`[应用]` 左侧有可用的导航栏开关按钮（展开/收起图标状态清楚）；`[主侧栏]` 控制页面左侧视图栏，页面视图栏默认展开；`[面板]` 控制底部多 tab 面板；`[AI 侧栏]` 行为不变。
- 页面视图栏分组：按 §5 顺序与默认展开状态；原位折叠、多分组可同时展开；切换分组/折叠不丢面板内部状态；宽度按页面记忆、可拖拽、上下界有效。
- 底部面板：`输出` 在所有页面可用，原“日志”标题不再出现；Zone/Monitor 原有底部 tabs 全部并入；默认 tab/高度/打开状态符合 §5；切换 tab 保持内容挂载；`输出` 可筛选/清空/显示调试日志。
- 页面右侧不再存在任何配置栏/InspectorDock（Zone、Flash、Commander、RTT、Monitor 全部迁完）；Tools/Settings 无页面视图栏且 `[主侧栏]` 置灰禁用。
- Commander 命令参考默认折叠；Monitor Watch 默认打开；Zone Console 默认打开；Flash/RTT 分组因视口高度可滚动。
- keep-alive：Commander/Zone 切换页面再回来，终端/源码/调试面板状态不丢；页面左侧视图栏折叠/展开不影响业务状态。
- `npm run typecheck`、`npm test`、`npm run build` 通过；测试基线不下降（计划开始时 26 文件 / 126 测试；每步新增 store/元数据测试如实记录）。
- Electron 隔离启动检查：1200×800 与最小 900×600；浅色/暗色；所有页面默认状态与切换；控制台无新增 error/warning（已有环境警告单独记录）。
- 真实硬件相关调试操作按设备可用性另记，不以无硬件结果冒充通过。

## 9. 风险与已知取舍

- **Zone 信息密度**：7 个分组都在左侧，虽然合并后主源码区比原来更宽（不再同时占用 300px 左栏 + 440px 右栏），但调试时同时查看多组信息需要展开/折叠与滚动；步骤 06 必须先做可用性检查，再决定是否需要微调默认展开/宽度。
- **keep-alive**：Zone/Commander 是常驻页面，左侧视图栏/底部 tab 的挂载与隐藏必须保留这些页面的组件实例；步骤 02/06 必须验证切换 tab/页面后状态不丢。
- **旧 localStorage 迁移**：`sidebarOpen/logOpen/logHeight` 语义与新工作台不同，不能直接沿用为默认展开/打开；只保留 AI 侧栏偏好。
- **底部状态按页面**：Monitor/Zone 默认打开、其他页默认折叠；切换页面时各自状态独立，标题栏 `[面板]` 与 `Ctrl+J` 必须反映当前页面的实际状态。
- **全局导航侧栏展开后的空间**：用户手动展开回 w-56 后，再加页面视图栏会较快压缩主区；900px 下检查各页面不溢出/不裁切关键操作。

## 10. 执行记录

| 项 | 值 |
|---|---|
| 计划确认 | 2027-01-02 用户逐页确认；本计划不提交 PR |
| 基线提交 | `b5cf05b` |
| 设计讨论 | 全局导航默认折叠、页面视图栏默认展开、VS Code 原位折叠、Zone 7 分组/Console 默认、Commander 命令参考折叠、Monitor Watch 默认打开、Tools/Settings 主侧栏禁用、恢复 [应用] 左侧导航栏开关 |
| 实施分支 | `feat/vscode-workbench-layout`（独立 worktree，基于 `b5cf05b`；步骤 01–07 分步提交；PR 不自动合并） |
| 实施状态 | 步骤 01–07 已完成并验证；真实硬件业务验收待设备；计划文档随实现分支提交 |
| 后续调整（2027-01-02） | 按用户要求，所有带左侧视图栏的页面默认宽度统一为 288px（`DEFAULT_PAGE_SIDEBAR_WIDTH`）；手动拖拽后的宽度仍按 `pageId` 独立保存。验证：`typecheck`、27 文件 / 132 测试、`build` 通过；Electron 实测 Zone/Flash/Commander/RTT/Monitor 默认均 288px，Zone 自定义宽度后切到 Monitor 仍为 288px，900×600 无溢出；ESP 页面默认值由元数据测试覆盖 |
| 后续交互与默认配色（2027-01-02） | 移除页面左侧视图栏、底部面板、AI 侧栏拖拽条的双击隐藏/展开功能，仅保留拖拽调宽；终端默认色系保持 One，旧版仅存的默认值 `slate-light` 不再通过迁移覆盖 One（旧版其他显式主题选择仍保留）。验证：`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 验证三类拖拽条双击后不改变显隐与尺寸，标题栏/快捷键仍可切换，终端默认和旧默认值迁移均显示 One |
| 后续粗分隔条（2027-01-02） | 上一轮 1px 白色方案已由提交 `824810e` 还原。按用户确认的截图样式：顶部标题栏与底部状态栏保持原样；两者之间以中性浅灰 `--workbench-gutter: #ededed` 为画布，全局导航、页面视图栏、主内容、底部面板、AI 侧栏使用 `rounded-md` 白色面板，面板之间为 4px 实心浅灰间隙（`ResizeHandle` 默认透明、hover 提示；全局导航右侧 4px）；工作区内部 `--background` 跟随 `--card` 保持面板白色；面板内部边框不变。验证：`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测 1200×800 与 900×600 各面板白色圆角 6px、间隙 4px、分隔色 `rgb(237,237,237)`，标题栏 `rgb(250,250,250)` 底边 1px、状态栏 `rgb(255,255,255)` 顶边 1px 保持不变；拖拽调宽正常 |
| 后续底色与留白（2027-01-02） | 用户确认：顶部标题栏、底部状态栏与工作区画布统一为中性浅灰 `#ededed`（不再单独白底/边线）；工作区加 4px 内边距，白色圆角面板与顶栏、底栏、窗口左右边缘及彼此之间都留 4px 浅灰间隙；AI 侧栏头部与输入区分别去掉 `border-b`、`border-t`，内部连续；标题栏各面板开关仅激活项使用浅色圆角底（浅色 `#fafafa`，暗色 `bg-accent`），未激活透明；移除不再使用的 `--statusbar-border`。验证：`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测 1200×800 与 900×600：标题栏/状态栏/画布均 `rgb(237,237,237)` 且顶/底栏无边框，外圈与面板间隙均为 4px，白色面板圆角 6px；AI 侧栏头部/消息/输入区间 0 边框；激活按钮背景 `rgb(250,250,250)`、未激活透明 |
| 后续栏位配色与按钮底色（2027-01-02） | 用户要求顶部栏/底部栏相对背景有一点差异，并指出激活按钮不应是白色底：新增 `--workbench-chrome`（浅色 `#f5f5f5`、暗色 `#0f0f0f`）供标题栏/状态栏使用，画布仍为 `--workbench-gutter`（浅色 `#ededed`、暗色 `#0a0a0a`）；激活开关改用 `bg-gutter` 浅灰底（非白色），未激活透明、hover `bg-gutter/70`；移除全局导航头部 `SidebarHeader` 的底部分隔线。验证：`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测顶/底栏 `rgb(245,245,245)`、画布 `rgb(237,237,237)`、激活按钮 `rgb(237,237,237)`（未激活透明），AI 侧栏三段无边框 |
| 后续圆角顶底栏与透明按钮（2027-01-02） | 用户要求顶部/底部栏也用圆角，且开关按钮不要有独立底色、与顶部栏一致：根容器改 `bg-gutter p-1`，工作区行与状态栏 `mt-1`；标题栏、状态栏改 `rounded-md` 并保持 4px 外间隙；导航栏/页面视图栏/底部面板/AI 侧栏四个开关改 `bg-transparent`（展示顶部栏 `bg-chrome`），仅以图标填充/深浅表示激活，hover 才有 `bg-gutter/50`。验证：`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测顶/底栏圆角 6px、与窗口及面板间隙 4px，顶/底栏 `rgb(245,245,245)`、画布 `rgb(237,237,237)`、所有开关默认背景透明 |
| 后续开关图标颜色（2027-01-02） | 用户要求图标与填充颜色同顶部栏一致：四个面板开关移除 hover 底色（始终 `bg-transparent`），图标描边与激活填充统一使用 `text-muted-foreground`（与顶部栏“应用”菜单、窗口图标同色），hover 才转为 `text-foreground`；激活仅用填充/空心表达。验证：`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测四个开关默认背景透明、菜单/图标/填充均 `rgb(107,107,107)`，hover 背景透明、图标 `rgb(10,10,10)` |
