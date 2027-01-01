# OMNI Link 全局 AI 侧栏与 MCP Agent 计划

> 状态：**步骤 01/03/04 已实现，步骤 05 自动检查与 Electron（CDP）回归通过（2027-01-01）；步骤 02 已取消。真实 provider API key 与真实设备操作待用户提供后验收（不冒充通过）。**
> 基线：`main` / `bc805e20`，计划开始时工作树干净；`npm run typecheck` 通过；`npm test` **19 个文件 / 88 个测试通过**。
> 实施后：`npm run typecheck`、`npm test` **26 个文件 / 126 测试**、`npm run build` 通过。
> **范围决定（2027-01-01 用户确认）**：所有页面既有布局与右侧栏保持现状（包括 Zone/ESP Zone 的右侧 InspectorDock），只新增**全局、独立的右侧 AI 侧栏**，**默认隐藏**；AI 展开时与页面原有右侧栏并排，不迁移、不改写任何页面内部布局。
> 本计划只在 omni-link 中实施；不修改 `omni-backend`、`omni-cli` 或 `vendor` 子模块；不继续 omni-wk 的平台化路线。

## 1. 目标

在 OMNI Link 内做一个**全局、常驻的 AI 侧栏**，形态接近 VS Code Copilot/Cline：

- 用户自己填写 provider 的 API key，选择模型；
- 流式对话，支持停止、重试、多轮上下文；
- 模型通过标准 **MCP** 调用宿主工具，不直接获得文件、终端或后端端口；
- 只读工具可自动调用；破坏性工具必须经过宿主确认、可审计；
- AI 侧栏是**独立的全局右栏、默认隐藏**，不接管也不迁移任何页面已有的右侧栏（Flash/Commander/RTT/Monitor 的配置栏与 Zone/ESP Zone 的 InspectorDock 都原样保留）。

同时把标题栏布局控制收口为三个按钮：`[主侧栏]`、`[面板]`、`[AI 侧栏]`。

**关键判断**：这个需求不需要 DSH，也不需要把 omni-wk 的平台外壳搬过来。它需要的是一个主进程 Agent 运行时、一个 provider 适配层、一个本机 MCP 工具桥和一个独立的全局 AI 侧栏。omni-wk 中真正可借鉴的是 P0 的安全工具/MCP 结论和 P1 的布局/约束经验，见 [omni-wk 实验与经验](omni-wk-lessons.md)。

## 2. 非目标

- 不嵌入 DSH Web，不共享 DSH 的 Cordis/插件体系，不把 DSH 作为首版依赖；
- 不继续搭建 omni-wk 式插件市场、manifest 加载器或通用多应用平台；
- 不迁移页面右侧栏、不做页面配置 tab 或统一的右侧辅助栏；页面原有右侧栏与 AI 侧栏各自独立；
- 不在第一版做语音、图片生成、RAG、向量库、自动联网搜索或子代理编排；
- 不改后端接口、不绕过 `PythonBridge`/`ServiceBridge` 直接碰硬件；不改变现有页面功能语义；
- 不在本计划内做安装包/更新/跨平台化（`npm run build` 与现有打包流程保持可用即可）。

## 3. 已确认的 UI 与布局

### 3.1 顶部菜单栏右侧三个按钮

```
┌ OMNI Link ▾ ───────────────────────────────────────────────────────────────┐
│                                              [主侧栏][面板][AI 侧栏] │ [—][□][×] │
└────────────────────────────────────────────────────────────────────────────┘
```

- 使用 `lucide-react` 的 `PanelLeft` / `PanelBottom` / `PanelRight`，对应主侧栏、底部面板、右侧独立 AI 侧栏；按钮为图标按钮并带 `title`/`aria-label`、`aria-pressed`，开启态使用 `bg-accent text-foreground`，关闭态用 `text-muted-foreground`。
- 三个按钮放在自绘标题栏内、窗口最小化/最大化/关闭按钮**左侧**；按钮和窗口控制之间留少量间距或细分隔，全部标记 `app-no-drag`，不破坏标题栏拖拽。
- 移除当前 `TitleBar` 最左侧的单独侧栏按钮，避免同一个状态有两个入口；应用菜单仍留在左侧。
- 保留 `Ctrl+B` 切换主侧栏；建议新增 `Ctrl+J` 切换底部面板、`Ctrl+Alt+B` 切换 AI 侧栏（若与用户现有快捷键冲突再调整）。
- `[AI 侧栏]` 只控制 AI 侧栏的显示/折叠；AI 侧栏默认关闭（图标 `aria-pressed=false`），不控制任何页面内的右侧栏。

依据：[TitleBar.tsx](../../../src/components/layout/TitleBar.tsx) 当前签名在第 26–32 行、最左侧侧栏按钮在第 134–140 行、右侧窗口控制在第 179–201 行；[MainLayout.tsx](../../../src/layouts/MainLayout.tsx) 当前主侧栏状态在第 96–101 行、`Ctrl+B` 在第 110–120 行、底部日志高度在第 151–162 行、TitleBar 调用在第 187–190 行。

### 3.2 一个独立 AI 侧栏（全局最外层右列，默认隐藏）

```
TitleBar
┌────────────┬──────────────────────────────────────────────────┬──────────────────────┐
│ 主侧栏      │ <main>                                           │ AI 侧栏（默认隐藏）  │
│ 设备/导航   │  页面内容（Zone / Flash / Commander / RTT /      │  [AI 助手] [设置]    │
│            │  Monitor / Tools / Settings，含各自原有右侧栏）  │  对话/流式内容       │
│            │                                                  │  输入框/发送/停止    │
│            │  底部面板：全局日志（按需展开，仅占 <main>）     │                      │
└────────────┴──────────────────────────────────────────────────┴──────────────────────┘
StatusBar
```

- **AI 侧栏**挂在 `MainLayout`，是外层 `flex flex-1 min-h-0` 容器中 `<main>` 之后的兄弟列（`<Sidebar>` / `<main>` / `<AiSidebar>`），从 TitleBar 下方延伸到 StatusBar 上方。它不属于任何路由页面，切换页面不卸载、不丢会话，收起侧栏也不取消正在进行的回复或 Agent 运行。
- **默认隐藏**：`aiSidebarOpen` 初始为 `false`。关闭时容器仍挂载、仅隐藏/宽度收起，保留输入与滚动状态；再次打开恢复上次宽度。
- **独立宽度**：AI 侧栏有自己的宽度状态；打开时显示共享拖拽条（沿用 `ResizeHandle`，双击折叠；关闭时不渲染把手，由标题栏按钮/快捷键重新打开），不从任何页面继承宽度。默认约 360px、最小约 280px、最大不超过窗口宽度约 45%，在 1200px 与最小 900px 窗口下实测校准。
- **不迁移、不改写页面**：页面原有的左侧 dock、右侧配置栏 / InspectorDock、底部 dock 及其宽度/折叠/拖拽逻辑全部保持原样；不做 `PageConfigSidebar`、portal、页面配置 tab，也不把页面宽度收进布局 store。
- **并排行为**：在已有右侧栏的页面上打开 AI 侧栏时，页面的原有右侧栏与 AI 侧栏并排显示（页面内容区相应变窄），这是用户接受的形态；AI 开关不会自动折叠或改写页面原有右侧栏。
- **底部面板边界**：全局日志区仍只在 `<main>` 内；AI 侧栏是 `<main>` 外的整高右列，不压在底部面板上。

### 3.3 页面右侧栏保持现状（不迁移）

当前各页面右侧状态由页面自己持有，本计划**全部保持原样**：

| 页面 | 现有右侧栏 | 现状锚点（2027-01-01） | 默认宽度 | 计划处理 |
|---|---|---|---|---|
| Flash（ARM） | `InfoPanel` | [src/pages/flash/index.tsx](../../../src/pages/flash/index.tsx#L89-L94)、第 219–230 行 | 288 | 不动 |
| Flash（ESP） | `EspFlashInfoPanel` | [src/pages/flash/esp/EspFlashView.tsx](../../../src/pages/flash/esp/EspFlashView.tsx#L88-L99)、第 447–457 行 | 288 | 不动 |
| Commander | `CommandSidebar` | [src/pages/commander/index.tsx](../../../src/pages/commander/index.tsx#L24) 起、第 224–237 行 | 288 | 不动 |
| RTT Viewer | 右侧配置栏 | [src/pages/rtt/index.tsx](../../../src/pages/rtt/index.tsx#L24) 起、第 192–203 行 | 288 | 不动 |
| Monitor | 右侧配置栏 | [src/pages/monitor/index.tsx](../../../src/pages/monitor/index.tsx#L63) 起、第 576–586 行 | 360 | 不动 |
| Zone（ARM） | `InspectorDock` 检查器（反汇编/寄存器/外设等） | [src/pages/zone/index.tsx](../../../src/pages/zone/index.tsx#L27) 起；右侧 dock 与把手在第 315–329 行 | 440 | 不动（保留页内） |
| Zone（ESP） | `InspectorDock` 检查器 | [src/pages/zone/esp/index.tsx](../../../src/pages/zone/esp/index.tsx#L26) 起；右侧 dock 与把手在第 316–330 行 | 440 | 不动（保留页内） |

- **事实澄清**：Zone/ESP Zone 右侧并非没有内容，而是页面自带的 `InspectorDock`（检查器，默认宽 440，可拖拽/双击收起）；它不是“配置表单”，但同样是页面的右侧栏。按用户确认，检查器留在 Zone 内部，不并入 AI 侧栏。
- 不改这些页面的右侧栏容器、宽度状态、`ResizeHandle` 或默认展开行为；页面配置入口仍由各页面自行管理。

### 3.4 默认值与状态

| 项 | 计划行为 |
|---|---|
| 主侧栏 | 延续现状：设备连接时自动折叠、断开后自动展开；用户仍可手动切换；按钮反映实际开启状态 |
| 底部面板 | 默认折叠；打开时恢复上次展开高度（沿用现有 `lastLogExpandedHeight`，默认 200）；共享拖拽条双击仍可折叠/展开 |
| AI 侧栏 | **默认隐藏**；打开时恢复上次宽度；关闭时保持挂载、只隐藏；再次打开恢复状态 |
| 页面右侧栏 | 沿用各页面现有本地状态与默认值（288/360/440）；不进入布局 store，不随 AI 侧栏开关或页面切换自动展开/收起 |
| AI 侧栏宽度 | 默认 360px（1200px 窗口下实测后微调）；范围约 280px–窗口宽度 45%，以主区仍可用、900px 最小窗口不崩为准 |
| 持久化 | 只持久化布局开关（主侧栏 / 底部面板 / AI 侧栏）与 AI 侧栏宽度（localStorage/布局 store）；**不**把 API key、对话内容或页面配置宽度写进布局存储 |

**全局 AI 的强制规则**：如果破坏性工具正在等待确认，即使 AI 侧栏被折叠、当前在其他页面或窗口处于某个状态，也必须显示宿主确认对话框；不能因为侧栏不可见就默认同意。该确认机制在步骤 04 实现。

### 3.5 同步与交互

- `TitleBar` 不再拥有布局状态，只接收来自 `MainLayout`（或布局 store）的状态与回调；`AiSidebar` 与 `[AI 侧栏]` 按钮共享同一份 `aiSidebarOpen` 状态。
- 主侧栏自动折叠（设备连接）保留，且按钮在 `aria-pressed`/填充色上反映实际状态。
- 不接管页面内部任何配置入口；页面原有右侧栏（含 Zone InspectorDock）的开关、拖拽、默认值由页面自己负责。
- `[AI 侧栏]` 按钮与 `Ctrl+Alt+B` 只控制 AI 侧栏，不影响页面原有右侧栏。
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
- **页面边界**：页面原有右侧栏（含 Zone InspectorDock）不在 AI 架构内，保持各自本地状态与服务订阅；AI 侧栏只是 `MainLayout` 的独立兄弟列。

## 5. 实施步骤

| 步骤 | 内容 | 状态 | 主验证 |
|---|---|---|---|
| [01 布局与独立 AI 侧栏骨架](01-step01-layout-shell.md) | 布局状态、TitleBar 三按钮、底部面板按钮、独立 AI 侧栏骨架（默认隐藏）；**不迁移任何页面** | 已实现并通过 Electron 验证 | `typecheck` + `test` + `build` + 真实 Electron（CDP）通过 |
| [02（已取消）Zone 检查器并入辅助栏](02-step02-zone-dock-consolidation.md) | 用户确认不动 Zone 及所有页面布局，本步骤取消 | 已取消 | — |
| [03 AI 对话 MVP](03-step03-ai-chat-provider.md) | AI 侧栏真正内容、provider 设置/API key/模型选择、主进程流式 provider、会话与取消 | 已实现；真实 key 待验收 | typecheck/test/build + mock provider 测试及真实 Electron mock 验证 |
| [04 Agent 运行时、MCP 与工具确认](04-step04-agent-mcp-tools.md) | 主进程 Agent loop、MCP server/client、首批只读/破坏性工具、确认 modal、审计 | 已实现；真实设备待验收 | 单元/集成测试 + 真实 Electron mock/只读 MCP/确认拒绝路径 |
| [05 集成验收与文档](05-step05-validation-closeout.md) | 全页面/主题/布局回归、真实 provider 与硬件验收、更新文档与状态 | 已完成自动与 mock/只读验收；真实 key/设备待验收 | `npm run typecheck`、`npm test`、`npm run build`、Electron 回归记录 |

> 逐步执行，不把上一步未关闭的阻断带入下一步；本计划目录中的步骤文档是实施前计划，诊断/验证后才写对应评审与记录。

## 6. 总体验收标准

- 顶部右侧三个按钮可见、可操作、状态一致；左侧不再有重复的侧栏开关；窗口控制仍可用；标题栏拖拽不退化。
- 所有页面（Flash/ESP Flash/Commander/RTT/Monitor 的右侧配置栏，Zone/ESP Zone 的 InspectorDock，以及各自左侧/底部 dock）的布局、宽度、折叠与默认行为保持不变；本计划不修改页面内部组件。
- AI 侧栏全局存在且默认隐藏；打开后作为最外层右列显示，可与页面原有右侧栏并排；关闭后恢复原宽度且保留状态；浅色/暗色都正常。
- AI 侧栏可跨页面保留对话和输入；折叠/切页不取消运行；用户可设置 provider/API key、选模型、流式对话、停止生成。
- API key 不出现在 renderer 状态、localStorage、日志或会话文件；缺失/非法 key、provider 错误、取消、超时都有明确失败状态。
- Agent 只能看到宿主声明的 MCP 工具；只读工具可用；破坏性工具未确认时被拒且**无副作用**；确认绑定参数/目标、一次性、过期；确认 UI 不可见/不可用时默认拒绝；有审计记录。
- `npm run typecheck`、`npm test`、`npm run build` 通过；不降低 omni-link 现有测试基线（计划开始时 19 文件 / 88 测试；实施后 26 文件 / 126 测试）。
- 不改 `vendor` 子模块、`omni-backend`、`omni-cli` 的业务。

## 7. 已确认与待取证

- **已确认（2027-01-01）**：
  - 所有页面既有布局与右侧栏保持现状（含 Zone/ESP Zone 的 InspectorDock），不迁移、不做页面配置 tab；
  - AI 侧栏独立于页面，默认隐藏，展开时与页面原有右侧栏并排；
  - AI 侧栏的交互/信息架构参考 VS Code 右侧聊天，视觉沿用 omni-link 语义 token 与既有组件；
  - “底部面板 = 全局日志区”的定位保持不变。
- **已关闭（2027-01-01 实施取证）**：
  - **真实工具/API**：首批工具为 `get_backend_status`、`list_link_probes`、`list_esp_channels`（只读）与 `reset_target`（破坏性；link `POST /api/probes/{uid}/reset`、esp `POST /api/esp/{uid}/reset`），实现见 `electron/ai/tools/`。
  - **MCP 依赖版本**：`@modelcontextprotocol/server` 2.6.0、`@modelcontextprotocol/client` 2.6.0、`@modelcontextprotocol/node` 2.1.3（Node >=20，与 Electron 45 兼容）、`zod` 4.6.7，已锁入 `package-lock.json`。
  - **AI 侧栏宽度**：默认 360px、范围 280px–窗口 45%，1200×800 与 900×600 检查无水平溢出/渲染错误；900px 下打开 AI 会明显压缩页面内容（既有固定宽度 dock 被压缩/裁剪），属于“不改页面布局”的已知取舍。
- **仍待用户验收（未完成）**：
  - **真实 API key**：目前只用本地 mock OpenAI-compatible 服务验证机制；真实模型调用待用户提供可用 key 后验证。
  - **真实设备**：`reset_target` 的真实硬件复位待用户提供探针/设备后验证；当前已验确认→执行链路与无后端时的受控失败。

## 8. 参考

- [omni-wk 实验与经验](omni-wk-lessons.md) — P0/P1 做了什么、哪些结论可复用、哪些不要照搬。
- [OMNI Link UI 规则](../../rule/ui-rules.md) — 语义 token、右侧边栏 Section、通知与图标规范。
- [OMNI Link 架构](../../tech/architecture.md)
- [omni-wk 的全局布局/顶栏/右侧栏实现经验：P1 评审](../../../../omni-wk/docs/plans/p1-platform-shell/08-review-S1.md)
