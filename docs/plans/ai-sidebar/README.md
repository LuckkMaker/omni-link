# OMNI Link 全局 AI 侧栏与 MCP Agent 计划

> 状态：**步骤 01/03/04 已实现，步骤 05 自动检查与 Electron（CDP）回归通过（2027-01-01）；步骤 02 已取消。真实 provider API key 与真实设备操作待用户提供后验收（不冒充通过）。**
> 基线：`main` / `bc805e20`，计划开始时工作树干净；`npm run typecheck` 通过；`npm test` **19 个文件 / 88 个测试通过**。
> 实施后（2027-01-01）：`npm run typecheck`、`npm test` **26 个文件 / 126 测试**、`npm run build` 通过。
> **计划同步（2027-01-02）**：[vscode-workbench-layout 计划](../vscode-workbench-layout/README.md) 步骤 01–07 完成（PR #46）后，页面原有右侧栏已迁入左侧视图栏，页面右侧只保留 AI 侧栏；标题栏改为“左侧导航开关 + 右上角页面视图栏/面板/AI 侧栏”。AI 侧栏的结构、默认隐藏、快捷键与状态契约未变。本文件与步骤 03/04/05 已按现状同步，**布局相关内容以工作台计划为准**；密钥与仓库安全见 [§9](#9-密钥与仓库安全不上传仓库)。
> 当前验证基线（2027-01-02，`main` / `a7e8167`）：`npm run typecheck` 通过、`npm test` **28 个文件 / 135 测试**、`npm run build` 通过。
> **历史范围决定（2027-01-01 用户确认，布局部分已被 2027-01-02 工作台改版覆盖）**：所有页面既有布局与右侧栏保持现状（包括 Zone/ESP Zone 的右侧 InspectorDock），只新增**全局、独立的右侧 AI 侧栏**，**默认隐藏**；AI 展开时与页面原有右侧栏并排，不迁移、不改写任何页面内部布局。
> 本计划只在 omni-link 中实施；不修改 `omni-backend`、`omni-cli` 或 `vendor` 子模块；不继续 omni-wk 的平台化路线。

## 1. 目标

在 OMNI Link 内做一个**全局、常驻的 AI 侧栏**，形态接近 VS Code Copilot/Cline：

- 用户自己填写 provider 的 API key，选择模型；
- 流式对话，支持停止、重试、多轮上下文；
- 模型通过标准 **MCP** 调用宿主工具，不直接获得文件、终端或后端端口；
- 只读工具可自动调用；破坏性工具必须经过宿主确认、可审计；
- AI 侧栏是**独立的全局右栏、默认隐藏**，不接管页面视图栏（2027-01-01 时页面配置栏/检查器原样保留；2027-01-02 工作台改版后它们已迁入左侧视图栏，AI 侧栏仍独立于它们，见 [§3.3](#33-页面侧栏历史决定--2027-01-02-现状)）。

标题栏布局控制：步骤 01 曾收口为右侧三个按钮 `[主侧栏]`、`[面板]`、`[AI 侧栏]`；2027-01-02 工作台改版后为左侧导航开关 + 右侧 `[主侧栏]`（页面视图栏）、`[面板]`、`[AI 侧栏]`（见 [§3.1](#31-顶部菜单栏2027-01-02-同步以工作台改版后为准)）。

**关键判断**：这个需求不需要 DSH，也不需要把 omni-wk 的平台外壳搬过来。它需要的是一个主进程 Agent 运行时、一个 provider 适配层、一个本机 MCP 工具桥和一个独立的全局 AI 侧栏。omni-wk 中真正可借鉴的是 P0 的安全工具/MCP 结论和 P1 的布局/约束经验，见 [omni-wk 实验与经验](omni-wk-lessons.md)。

## 2. 非目标

- 不嵌入 DSH Web，不共享 DSH 的 Cordis/插件体系，不把 DSH 作为首版依赖；
- 不继续搭建 omni-wk 式插件市场、manifest 加载器或通用多应用平台；
- 不在本计划内迁移页面右侧栏、不做页面配置 tab 或统一的右侧辅助栏（该迁移已由 2027-01-02 [vscode-workbench-layout 计划](../vscode-workbench-layout/README.md) 完成，不再是本计划范围）；页面视图栏与 AI 侧栏各自独立；
- 不在第一版做语音、图片生成、RAG、向量库、自动联网搜索或子代理编排；
- 不改后端接口、不绕过 `PythonBridge`/`ServiceBridge` 直接碰硬件；不改变现有页面功能语义；
- 不在本计划内做安装包/更新/跨平台化（`npm run build` 与现有打包流程保持可用即可）。

## 3. 已确认的 UI 与布局

### 3.1 顶部菜单栏（2027-01-02 同步，以工作台改版后为准）

```
┌ [导航] OMNI Link ▾ ──────────────────────── [主侧栏][面板][AI 侧栏] │ [—][□][×] ┐
└──────────────────────────────────────────────────────────────────────────────┘
```

- **现状（PR #46 之后）**：`[应用]` 左侧是全局导航侧栏开关（`Ctrl+B`，默认折叠为 56px 窄图标栏）；右上角依次是 `[主侧栏]`（**页面左侧视图栏**，默认展开；Tools/Settings 无页面视图时置灰）、`[面板]`（当前页面底部多 tab 面板，`Ctrl+J`）、`[AI 侧栏]`（全局 AI 侧栏，默认隐藏，`Ctrl+Alt+B`）。
- **历史（2027-01-01 步骤 01 实现）**：右侧为 `[主侧栏][面板][AI 侧栏]` 三个按钮、左侧没有单独的侧栏按钮，开启态用 `bg-accent text-foreground`。2027-01-02 工作台改版恢复了导航栏开关并把右上 `[主侧栏]` 重定义为页面视图栏开关；三按钮时代的截图/行号锚点不再适用。
- 四个开关统一使用 `PanelStateIcon`（激活为填充、未激活为空心）、`title`/`aria-label`/`aria-pressed`，全部标记 `app-no-drag`，不破坏标题栏拖拽；`[AI 侧栏]` 的语义与快捷键未变：只控制 AI 侧栏显隐，默认关闭（`aria-pressed=false`），不影响页面视图栏或底部面板。
- 完整按钮职责与快捷键见 [vscode-workbench-layout 计划 §2](../vscode-workbench-layout/README.md)。
### 3.2 一个独立 AI 侧栏（页面主内容列右侧的整高右列，默认隐藏）

```
TitleBar
┌──────────┬──────────────────────────┬─────────────────────────────┬──────────┐
│ 全局导航  │ 页面左侧视图栏             │ <main>                      │ AI 侧栏   │
│ 设备/导航  │ 配置栏/检查器（各页面自有）  │  页面主内容                  │（默认隐藏）│
│ 窄图标栏  │ 默认展开                  │                             │ 对话/输入  │
│          │                          ├─────────────────────────────┤          │
│          │                          │ 底部多 tab 面板              │          │
│          │                          │ 输出 + 页面 tab              │          │
└──────────┴──────────────────────────┴─────────────────────────────┴──────────┘
StatusBar
```

- **AI 侧栏**挂在 `MainLayout`，是页面主内容列右侧的独立整高右列，从 TitleBar 下方延伸到 StatusBar 上方；不属于任何路由页面，切换页面不卸载、不丢会话，收起侧栏也不取消正在进行的回复或 Agent 运行。
- **默认隐藏**：`aiSidebarOpen` 初始为 `false`。关闭时容器仍挂载、仅隐藏/宽度收起，保留输入与滚动状态；再次打开恢复上次宽度。
- **独立宽度**：AI 侧栏有自己的宽度状态（默认 360px，约 280px–窗口宽度 45%）；`ResizeHandle` 只用于拖拽调宽，**双击不折叠**（2027-01-02 工作台改版移除双击折叠，标题栏按钮/`Ctrl+Alt+B` 是唯一开关）。
- **与页面视图栏解耦**：页面配置栏/检查器已由 [vscode-workbench-layout 计划](../vscode-workbench-layout/README.md) 迁入左侧视图栏；AI 侧栏不接管、不改写这些分组，两个开关互不影响。
- **底部面板边界**：底部面板（2027-01-02 起为多 tab：内置 `输出` + 页面 tab）只在 `<main>` 主内容列下方；AI 侧栏是整高右列，不压在底部面板上。
### 3.3 页面侧栏（历史决定 → 2027-01-02 现状）

2027-01-01 的确认是“所有页面右侧栏保持现状、不迁移”。2027-01-02 用户确认并完成 [vscode-workbench-layout](../vscode-workbench-layout/README.md) 步骤 01–07 后，这些配置栏/检查器已全部迁入页面**左侧视图栏**（`WorkbenchSidebar`，默认展开，宽度按页面保存），页面右侧不再有任何配置栏或 InspectorDock；右侧只保留独立 AI 侧栏。**本计划不再要求保留页面右侧栏位置；AI 侧栏的独立性不因此改变。**

| 页面 | 原右侧栏（2027-01-01） | 2027-01-02 现状 |
|---|---|---|
| Flash（ARM） | `InfoPanel`（288） | 左侧视图栏分组：设备信息、Flash 信息 |
| Flash（ESP） | `EspFlashInfoPanel`（288） | 左侧视图栏分组：设备信息、Flash 信息、分区信息 |
| Commander | `CommandSidebar`（288） | 左侧视图栏分组：终端控制、路径转换、快捷命令、命令参考（默认折叠） |
| RTT Viewer | 右侧配置栏（288） | 左侧视图栏分组：会话控制、目标设备控制、接收配置、发送配置 |
| Monitor | 右侧配置栏（360） | 左侧视图栏分组：采样控制、目标设备控制、采样配置、变量列表 |
| Zone（ARM） | `InspectorDock` 检查器（440） | 左侧视图栏 7 个分组（Source Files、Functions、Memory Usage、Disassembly、Registers、Core Peripherals、Peripherals） |
| Zone（ESP） | `InspectorDock` 检查器（440） | 同 Zone（ARM），状态独立 |

- 现状锚点：`src/components/workbench/WorkbenchSidebar.tsx`、`src/lib/workbench-pages.ts`、[vscode-workbench-layout 计划 §5](../vscode-workbench-layout/README.md)。
- 页面内部业务逻辑、面板 props/数据源未因迁移改变；AI 侧栏仍不参与页面内部组件。
### 3.4 默认值与状态（2027-01-02 同步）

| 项 | 当前行为 |
|---|---|
| 全局导航侧栏 | 默认折叠为 56px 窄图标栏；用户显式切换并持久化；不再随设备连接自动折叠/展开（#46 移除） |
| 页面左侧视图栏 | 默认展开；每页默认宽度 288px，拖拽后的宽度按 `pageId` 持久化；Tools/Settings 无视图栏，`[主侧栏]` 置灰 |
| 底部面板 | 多 tab 面板（内置 `输出` + 页面 tab），按页面保存打开状态/高度/选中 tab；Zone 默认打开 `Console`，Monitor 默认打开 `Watch`，其余页面默认折叠 |
| AI 侧栏 | **默认隐藏**；打开时恢复上次宽度；关闭时保持挂载、只隐藏；再次打开恢复状态 |
| AI 侧栏宽度 | 默认 360px，范围约 280px–窗口宽度 45%（900px 最小窗口下校准） |
| 持久化（`omni-link.layout`） | 只持久化布局开关、宽度/高度、选中 tab、展开的分组；**不**把 API key、对话内容或页面业务数据写进布局存储；变更见工作台计划 §3 |
### 3.5 同步与交互（2027-01-02 同步）

- 布局状态由 `layout.store` 持有，`MainLayout` 读取并传给 `TitleBar`；`AiSidebar` 与 `[AI 侧栏]` 按钮共享同一份 `aiSidebarOpen`，`Ctrl+Alt+B` 切换。
- 全局导航侧栏的 `Ctrl+B` 只切导航侧栏；页面视图栏用右上 `[主侧栏]`（暂无独立快捷键）；`[AI 侧栏]` 按钮与 `Ctrl+Alt+B` 只控制 AI 侧栏，不影响页面视图栏或底部面板。
- 主侧栏由设备连接自动折叠/展开的旧行为已移除（#46）；连接设备不再改变布局。
- 拖拽条只用于调宽，双击折叠已统一移除（2027-01-02）。
- 新样式沿用 omni-link 的语义 token、`cn()`、`lucide-react` 和现有 Section 规则；**不要**引入 omni-wk 的 Tailwind 4 UI 包或另建一套颜色/圆角体系。
### 3.6 AI 侧栏形态：交互参考 VS Code，视觉遵循本仓

AI 侧栏的**信息架构与交互模式参考 VS Code 的右侧 Copilot Chat / 辅助侧栏**，但**不照搬视觉样式**：

- **参考的交互**：
  - 独立的右侧列，可折叠、可拖拽调宽；入口在标题栏（`PanelRight` 图标按钮）并提供快捷键（`Ctrl+Alt+B`），默认收起。
  - 顶部 header：标题与紧凑图标操作（新建对话、设置等），不使用大标题或多余说明文字。
  - 中部为可滚动的消息流；未配置 provider 时给出居中空状态与配置引导；流式生成时显示进行中状态与停止入口。
  - 底部 composer：多行输入、发送/停止按钮、模型选择与设置入口；Enter 发送、Shift+Enter 换行（输入法组合态需正确处理）。
  - 收起/切换页面后会话与草稿保留；生成中收起不中止；停止会真正 abort 请求并标记为已停止。
- **不照搬的部分**：
  - 不使用 VS Code 的色板、字体、圆角/控件样式或 webview；不引入 VS Code API、扩展宿主或命令面板；
  - 不改本仓既有视觉语言：语义 token（`bg-card`、`bg-background`、`border-border`、`text-muted-foreground`、`bg-primary` 等）、现有 shadcn/ui 组件（Button、Input、Dialog、ScrollArea、Select 等）、`lucide-react`、`cn()`、`text-sm`/`text-xs` 字号与既有圆角规则；
  - 右侧栏内分区沿用 [UI 规则](../../rule/ui-rules.md#L228-L266) 的 Section 标题与分隔线规范（必要时在步骤 01/03 扩展该规范说明 AI 侧栏的 header/composer 结构）；
  - 通知统一走 `useNotificationStore`，禁止 `sonner` 等第三方通知库。

## 4. 技术架构

```text
renderer
  AI 侧栏 UI（全局独立右栏 AiSidebar，位于 MainLayout，默认隐藏）
    ├── 会话视图 / 模型选择 / 设置（key 只显示配置状态，不读回明文）
    └── 交互参考 VS Code，视觉复用本仓组件与语义 token
        │ typed IPC（消息、stream 事件、取消、工具确认）
        ▼
Electron main
  AI Runtime
    ├── Provider Adapter（首版 OpenAI-compatible streaming + tool calling）
    ├── Credential Vault（safeStorage；密钥仅 main 持有）
    ├── Session Store（本地持久化；不含明文密钥）
    └── Agent Loop（步数/超时/取消/错误处理）
          │ MCP Client ──► 本机 MCP Server（127.0.0.1 + 随机令牌）
          ▼                         │
     Host Tool Registry ◄──────────┘
       ├── 只读工具 → PythonBridge / ServiceBridge / 现有 HTTP 服务
       └── 需确认工具 → 宿主确认对话框 → 审计 → 执行
```

- **API key 不进 renderer**：设置弹窗将 key 发给 main 保存；renderer 只能读取 `configured/masked` 状态。优先 `safeStorage.encryptString`，密钥存储与普通配置分离；如果系统不可用，拒绝落盘明文，只在内存中保留当前会话或明确阻断该 provider。
- **Provider 首版**：OpenAI-compatible（如 DeepSeek、OpenAI、兼容网关）：可配置 `baseUrl`、`apiKey`、`model`；模型列表优先请求 `/models`，失败时允许手动填写模型 ID。Anthropic 等原生协议后续再加。只把具备工具调用能力的模型用于 Agent。
- **MCP**：使用标准 MCP 协议；本机 MCP Server 只绑 `127.0.0.1`、每次启动随机 token、校验 Host/Origin/path、退出时关闭；内部 Agent 也通过 MCP Client 走同一工具面，避免“内部快路径”绕过权限。以后 Cline/Claude Desktop 或其他外部客户端可以作为标准客户端连接同一服务器（首版不开放远程访问）。
- **工具与权限**：工具定义在宿主侧；模型只看到宿主暴露的工具列表。只读与破坏性风险由宿主定义，不信任模型/工具自述。破坏性调用必须绑定工具 + 规范化参数 + 目标，一次性、有过期，执行前重新校验；确认由应用级 modal 完成；无确认 UI 时拒绝。
- **会话与运行**：Agent loop 在 main（模型/工具/密钥都不在 renderer 热路径）；renderer 只显示状态和流式文本。折叠侧栏、切页、renderer 重载（后续范围）不得静默绕过取消/确认规则。MVP 会话保存在 main 管理的本地 JSON，避免为了 AI 引入原生 SQLite 依赖；具体文件布局和清理规则在步骤 03 定。
- **依赖**：首版 OpenAI-compatible 可直接用 Node/Electron 自带的 `fetch`；MCP 服务端/客户端使用官方 SDK，参考 omni-wk P0 已用版本并重新核对与 Electron 45/Node 版本的兼容性（不要直接复制 omni-wk 依赖清单）。不引入 DSH。
- **不改变硬件边界**：工具通过现有主进程桥接服务访问 link/esp HTTP API；不改后端业务；不把后端端口暴露给 renderer 或模型。
- **页面边界**：页面配置栏/检查器已由 2027-01-02 工作台改版迁入左侧视图栏（`WorkbenchSidebar`），不在 AI 架构内、保持各自业务状态与服务订阅；AI 侧栏只是 `MainLayout` 的独立整高右列，不接管这些分组。

## 5. 实施步骤

| 步骤 | 内容 | 状态 | 主验证 |
|---|---|---|---|
| [01 布局与独立 AI 侧栏骨架](01-step01-layout-shell.md) | 布局状态、TitleBar 按钮、底部面板按钮、独立 AI 侧栏骨架（默认隐藏）；**不迁移任何页面** | 已实现并通过 Electron 验证（2027-01-01）；标题栏/页面侧栏部分已被 #46 工作台改版取代（见 §3.1/§3.3） | `typecheck` + `test` + `build` + 真实 Electron（CDP）通过 |
| [02（已取消）Zone 检查器并入辅助栏](02-step02-zone-dock-consolidation.md) | 用户确认不动 Zone 及所有页面布局，本步骤取消 | 已取消 | — |
| [03 AI 对话 MVP](03-step03-ai-chat-provider.md) | AI 侧栏真正内容、provider 设置/API key/模型选择、主进程流式 provider、会话与取消 | 已实现；真实 key 待验收 | typecheck/test/build + mock provider 测试及真实 Electron mock 验证 |
| [04 Agent 运行时、MCP 与工具确认](04-step04-agent-mcp-tools.md) | 主进程 Agent loop、MCP server/client、首批只读/破坏性工具、确认 modal、审计 | 已实现；真实设备待验收 | 单元/集成测试 + 真实 Electron mock/只读 MCP/确认拒绝路径 |
| [05 集成验收与文档](05-step05-validation-closeout.md) | 全页面/主题/布局回归、真实 provider 与硬件验收、更新文档与状态 | 已完成自动与 mock/只读验收；真实 key/设备待验收；2027-01-02 已同步计划文档 | `npm run typecheck`、`npm test`、`npm run build`、Electron 回归记录 |

> 逐步执行，不把上一步未关闭的阻断带入下一步；本计划目录中的步骤文档是实施前计划，诊断/验证后才写对应评审与记录。
> **2027-01-02 同步**：步骤 03/04/05 头部状态已改为已实现/已完成；步骤 01 的标题栏与页面侧栏约定已被 #46 工作台改版取代，详见 §3 与 [同步记录](#10-同步记录2027-01-02)。

## 6. 总体验收标准

> 以下为 2027-01-01 的验收口径。涉及“页面原有右侧栏保持不变 / 三按钮 / 与页面右栏并排 / 双击折叠”的布局条项已被 2027-01-02 工作台改版覆盖，现状以 §3 与 [vscode-workbench-layout 计划](../vscode-workbench-layout/README.md) 为准；AI 功能、安全与自动检查条项仍然适用。

- 顶部右侧三个按钮可见、可操作、状态一致；左侧不再有重复的侧栏开关；窗口控制仍可用；标题栏拖拽不退化。
- 所有页面（Flash/ESP Flash/Commander/RTT/Monitor 的右侧配置栏，Zone/ESP Zone 的 InspectorDock，以及各自左侧/底部 dock）的布局、宽度、折叠与默认行为保持不变；本计划不修改页面内部组件。
- AI 侧栏全局存在且默认隐藏；打开后作为最外层右列显示，可与页面原有右侧栏并排；关闭后恢复原宽度且保留状态；浅色/暗色都正常。
- AI 侧栏可跨页面保留对话和输入；折叠/切页不取消运行；用户可设置 provider/API key、选模型、流式对话、停止生成。
- API key 不出现在 renderer 状态、localStorage、日志或会话文件；缺失/非法 key、provider 错误、取消、超时都有明确失败状态。
- Agent 只能看到宿主声明的 MCP 工具；只读工具可用；破坏性工具未确认时被拒且**无副作用**；确认绑定参数/目标、一次性、过期；确认 UI 不可见/不可用时默认拒绝；有审计记录。
- `npm run typecheck`、`npm test`、`npm run build` 通过；不降低 omni-link 现有测试基线（计划开始时 19 文件 / 88 测试；实施后 26 文件 / 126 测试；2027-01-02 当前 main 复测 28 文件 / 135 测试）。
- 不改 `vendor` 子模块、`omni-backend`、`omni-cli` 的业务。

## 7. 已确认与待取证

- **已确认（2027-01-01，布局部分已被 2027-01-02 工作台改版覆盖）**：
  - 所有页面既有布局与右侧栏保持现状（含 Zone/ESP Zone 的 InspectorDock），不迁移、不做页面配置 tab；**→ 2027-01-02 已由 vscode-workbench-layout 迁入左侧视图栏，见 §3.3**；
  - AI 侧栏独立于页面，默认隐藏，展开时与页面原有右侧栏并排；**→ 页面右侧栏已迁走，现在页面右侧只保留 AI 侧栏，AI 侧栏仍独立于页面视图栏**；
  - AI 侧栏的交互/信息架构参考 VS Code 右侧聊天，视觉沿用 omni-link 语义 token 与既有组件（仍有效）；
  - “底部面板 = 全局日志区”的定位保持不变（**→ 2027-01-02 起底部面板为多 tab，`输出` 作为内置 tab**）。
- **现状（2027-01-02 同步，#46/#47 之后）**：
  - 标题栏：左侧导航开关 + 右上 `[主侧栏]`（页面左侧视图栏）/`[面板]`（底部多 tab）/`[AI 侧栏]`；
  - 页面右侧不再有配置栏/InspectorDock，配置与检查器在左侧视图栏；
  - AI 侧栏默认隐藏、宽 360px、`Ctrl+Alt+B`、拖拽条只调宽；布局状态仍在 `omni-link.layout`，不存 API key/对话内容。
- **已关闭（2027-01-01 实施取证）**：
  - **真实工具/API**：首批工具为 `get_backend_status`、`list_link_probes`、`list_esp_channels`（只读）与 `reset_target`（破坏性；link `POST /api/probes/{uid}/reset`、esp `POST /api/esp/{uid}/reset`），实现见 `electron/ai/tools/`。
  - **MCP 依赖版本**：`@modelcontextprotocol/server` 2.6.0、`@modelcontextprotocol/client` 2.6.0、`@modelcontextprotocol/node` 2.1.3（Node >=20，与 Electron 45 兼容）、`zod` 4.6.7，已锁入 `package-lock.json`。
  - **AI 侧栏宽度**：默认 360px、范围 280px–窗口 45%，1200×800 与 900×600 检查无水平溢出/渲染错误；900px 下打开 AI 会明显压缩页面内容，属于布局取舍。
- **仍待用户验收（未完成）**：
  - **真实 API key**：目前只用本地 mock OpenAI-compatible 服务验证机制；真实模型调用待用户提供可用 key 后验证。
  - **真实设备**：`reset_target` 的真实硬件复位待用户提供探针/设备后验证；当前已验确认→执行链路与无后端时的受控失败。
## 8. 参考

- [vscode-workbench-layout 计划](../vscode-workbench-layout/README.md) — 2027-01-02 工作台改版：页面侧栏迁入左侧视图栏、统一底部多 tab 面板与标题栏按钮现状。
- [omni-wk 实验与经验](omni-wk-lessons.md) — P0/P1 做了什么、哪些结论可复用、哪些不要照搬。
- [OMNI Link UI 规则](../../rule/ui-rules.md) — 语义 token、右侧边栏 Section、通知与图标规范。
- [OMNI Link 架构](../../tech/architecture.md)
- [omni-wk 的全局布局/顶栏/右侧栏实现经验：P1 评审](../../../../omni-wk/docs/plans/p1-platform-shell/08-review-S1.md)

## 9. 密钥与仓库安全（不上传仓库）

- **运行时数据都在仓库外**：AI 的本地数据由主进程写到 Electron `app.getPath('userData')/ai/`（Windows 为 `%APPDATA%/omni-link/ai/`，开发/隔离启动同样在仓库外）：`credentials.json`、`settings.json`、`sessions.json`、`audit.jsonl`。见 `electron/ai/ipc.ts`。
- **API key 只由主进程持有**：`CredentialVault` 用 Electron `safeStorage` 异步 API 加密后以 base64 密文写入 `credentials.json`；系统加密不可用或写盘失败时只在内存保留，**绝不写明文**。renderer 只拿 `configured/masked/storage` 状态，设置弹窗无明文回显。
- **不进入仓库/日志/会话**：API key 不进 renderer store、localStorage、`settings.json`、`sessions.json`、`audit.jsonl`、日志或计划文档；MCP 随机 token 同样不传 renderer、不入库。相关断言见 `electron/ai/stores.test.ts`（settings 不含 apiKey）、`electron/ai/runtime.test.ts`（sessions 不含 key）、`electron/ai/agent-runtime.test.ts`。
- **仓库兜底**：`.gitignore` 已忽略 `.env`/`.env.*`（保留 `.env.example`）、代码签名证书与私钥（`*.pfx`/`*.p12`/`*.pvk`/`*.snk`/`*.pem`/`*.key`、`certs/`）与 AI 本地数据模式（`**/userData/ai/`、`**/.ai-data/`、`**/ai/credentials.json`、`**/ai/settings.json`、`**/ai/sessions.json`、`**/ai/audit.jsonl`），即使误把本地数据拷进工作区也不会被提交。
- **文档与提交纪律**：计划/记录/截图不得写入真实 key、token 或凭据；示例只用占位符（如 `<your-api-key>`）。提交前用 `git status --short` 与 `git diff --cached` 复核，发现密钥立即移除并轮换，不要只依赖忽略规则。
- **本次同步检查（2027-01-02）**：跟踪文件、计划目录与改动 diff 中未发现真实 API key/token/证书；`credentials.json` 等本地数据均不在仓库内。

## 10. 同步记录（2027-01-02）

| 项 | 结果 |
|---|---|
| 触发 | PR #46（VS Code 式工作台布局）、PR #47（输出控件移入底部 tab 栏）合入后，本计划 §3/§5/§6/§7 与步骤状态过时 |
| 文档更新 | 本 README 头部状态、§1/§2/§3.1–3.5/§4/§5/§6/§7/§8，新增 §9 密钥与仓库安全、§10 本记录；步骤 03/04/05 头部状态改为已实现/已完成（保留待验收项） |
| 代码/行为改动 | 无功能代码改动；仅 `.gitignore` 增补 AI 本地数据与常见私钥文件兜底忽略 |
| 验证（`main` / `a7e8167` + 本次文档改动） | `npm run typecheck` 通过；`npm test` **28 个文件 / 135 测试通过**；`npm run build` 通过；Electron 真实 key/设备验收未在本次重跑 |
| 仍待用户验收 | 真实 provider API key 调用、真实设备 `reset_target` 复位（保持“待验收”，不以 mock 冒充） |