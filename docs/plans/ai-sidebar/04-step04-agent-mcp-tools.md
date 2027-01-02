# 步骤 04 — Agent 运行时、MCP 工具与宿主确认

> 状态：**已实现（2027-01-01，PR #43）**；真实 provider API key 与真实设备操作待用户验收。2027-01-02 同步：外层布局已由工作台改版调整（见 [README](README.md) §3），MCP/工具/确认/审计实现未变。依赖：步骤 03 的 provider/密钥/会话/流式通道已通过验证。

## 范围

1. 在主进程实现受限的 Agent loop：模型输出 → 解析工具调用 → 调用宿主 MCP 工具 → 将结果回传给模型 → 直到最终回答/达到步数上限/取消/失败。
2. 在本机启动标准 MCP Server（优先沿用 omni-wk P0 已验证的 loopback HTTP 设计：只绑 `127.0.0.1`、随机 token、校验 Host/Origin/path）；内部 Agent 通过 MCP Client 连接它。
3. 建立宿主工具注册表与首批工具；工具实际调用现有 `PythonBridge`/`ServiceBridge`/link 或 esp 后端 API，**不新增/修改后端业务接口**。
4. 宿主确认：破坏性工具在执行前弹出应用级确认对话框；参数/目标绑定、一次性、有过期、执行前复核；无确认 UI/拒绝/超时就拒绝且无副作用。
5. 审计：记录每次工具调用（工具名、风险、参数摘要、结果/拒绝、时间）到 main 的本地审计文件；AI 侧栏用工具调用卡片展示，通知/错误走本仓 notification。
6. 在 AI 对话中显示工具调用状态（等待/执行/成功/被拒/失败）和继续回答。

## 不做

- 不引入 DSH、DSH Web、ACP 子进程或受限 DSH profile；DSH 最多作为将来可选的外部 MCP 客户端。
- 不给模型 shell、文件系统、任意网络或 Electron 内部 API；模型只能看到宿主明确声明的 MCP 工具。
- 不让模型/工具返回值自报风险或自批准；确认 UI 不接受模型传参来绕过。
- 不修改 `vendor/omni-backend` 或新增后端协议；如果现有 API 不足以支持有意义的首个破坏性工具，先记录 `TODO(证据)` 并选择现有能力中最小的一个。

## 当前接口与先取证

- 主进程已拥有 link/esp 后端桥：
  - [python-bridge.ts](../../../electron/python-bridge.ts)：link 后端进程与端口；
  - [service-bridge.ts](../../../electron/service-bridge.ts)：esp 服务；
  - [main.ts](../../../electron/main.ts#L384-L400)：`python:get-port`/`esp:get-port` 等 IPC 与健康接口。
- 渲染层已有的 device/backend 状态在 `src/stores/`（如 `device.store.ts`、`probe.store.ts`、`esp.store.ts`）；是否把“当前选中设备/页面”作为上下文由宿主序列化、而非让模型直接读 store，在实现时确定。
- **TODO(证据)**：首批工具的实际名称与后端路径。候选首读工具：`get_backend_status`（返回 link/esp 后端是否运行、版本/协议）与 `get_active_device`（经现有主进程/后端可用信息确认设备）；首个破坏性工具从现有最小写操作中选取（例如复位类操作，具体端点实现前核对）。不得凭本计划臆造后端接口。
- MCP SDK 依赖：参考 omni-wk P0 已验证的官方包（server/client/node）及版本，在安装前核对与 omni-link 的 Electron/Node 兼容性并锁定；不直接复制 omni-wk lockfile。

## 设计

### MCP 拓扑

```text
renderer AI 侧栏（独立右栏，默认隐藏）
  └── IPC/event ── main Agent Runtime ── MCP Client ── 127.0.0.1 MCP Server (token)
                                                        └── Host Tool Registry
                                                              ├── read-only tool → bridges/HTTP
                                                              └── destructive tool → confirm dialog → audit → bridge/HTTP
```

- Server 只在 loopback 监听；关闭应用/取消会话/退出时回收，端口随机，token 不写日志、不进 renderer。
- MCP Server 暴露 `tools/list` 与 `tools/call`；工具参数 schema 由宿主定义，调用前做结构化校验；未知工具/非法参数拒绝并记为结构化错误。
- 内部 Agent 必须通过 MCP Client 调用；这样外部 MCP 客户端以后连接同一服务器时，与内置 Agent 走同一语义。

### Agent loop 与状态

- 每个用户消息是一个 request/session 标识；状态至少包含 `idle / streaming / waiting_tool / awaiting_approval / cancelled / failed`，renderer 由事件更新，不在本地重演逻辑。
- loop 上限与超时（步数、单步/总时长，具体数值在实现时确定并测试）避免无限工具循环；取消/错误要终止后续步骤并保留可见原因。
- 上下文由宿主组装：系统提示（只允许宿主工具、安全边界、必要应用上下文）+ 历史消息 + 工具结果；不要把 API key、内部端口/令牌或整份 store 放入提示。
- 模型只输出文本和工具调用请求；所有副作用由 main 的宿主工具执行。

### 确认、审计与失败语义

- 确认对话框放在应用级根（不是 AI 侧栏内部），即使 AI 侧栏折叠、切换页面或渲染层不可用时也必须可见；确认框展示工具名、参数摘要、目标与风险。
- 票据绑定工具 + 规范化参数摘要 + 目标，一次性、有过期；执行前复核参数/权限/取消状态。拒绝、过期、窗口关闭/无 UI、渲染层崩溃时一律不执行。
- 失败/拒绝的 MCP 结果回传模型，允许模型解释或改用只读工具；不能因为模型说“没问题”而跳过确认。
- 审计为 append-only 的本地记录；记录失败/拒绝也写入。UI 展示工具调用卡片与审计查询入口（首版可只在 AI 侧栏/设置中的只读列表，具体 UI 实现前再定）。

## 实施顺序（建议）

1. 先取证实际可用工具/后端 API，确定两个工具的名称与参数 schema（TODO(证据) 在此关闭）。
2. MCP Server + Host Tool Registry（只读工具）→ MCP Client → 用测试/手工触发工具列表与只读调用。
3. 接 Provider 的 tool calling 流解析与 Agent loop（先用 fake provider/MCP 测试）。
4. 加确认票据 + 应用级 modal + 审计；破坏性工具必须先证明“拒绝/无 UI/过期时无副作用”。
5. UI 工具卡片与错误展示；真实模型与真实设备验收。

## 验证

- `npm run typecheck`、`npm test`、`npm run build`。
- Vitest/集成测试（用 fake provider/MCP）：
  - 工具列表只包含宿主注册项；未知工具/非法参数拒绝；
  - 只读工具经 MCP 往返后模型继续回答；取消/超时终止、无残留请求；
  - 未确认、拒绝、过期、关闭/无确认 UI 时破坏性工具不被调用（fake 后端/工具计数器为 0）；
  - 确认后只执行一次，重复票据拒绝；工具失败/取消有结构化结果；
  - 审计包含调用与拒绝记录；token 不出现在日志/测试输出/会话 JSON。
- Electron 隔离启动：用 mock/fake provider 或真实 key 完成一次“提问 → 只读 MCP 工具 → 回答”；再对需确认工具验证拒绝不执行、确认执行、取消/关闭行为。
- 真实 provider + 真实设备：需要用户 API key 和可用硬件。无 key/无设备时分别标 **待验收**，不得用 fake 结果宣称真实集成通过。

## 回滚

移除 `electron/ai` 的 Agent/MCP/工具/确认/审计模块与相关 IPC，恢复步骤 03 的普通对话；保留 provider/key/会话；不触碰后端。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-01 / lead |
| 首批工具/API 取证 | `get_backend_status`（桥状态 + `/api/health`）、`list_link_probes`（`GET /api/probes`）、`list_esp_channels`（`GET /api/esp/channels`）、`reset_target`（破坏性；`POST /api/probes/{uid}/reset` / `POST /api/esp/{uid}/reset`）；工具定义 `electron/ai/tools/host-tools.ts`，注册表 `tool-registry.ts` |
| MCP SDK 版本核对 | `@modelcontextprotocol/server` 2.6.0 / `client` 2.6.0 / `node` 2.1.3（Node >=20）；`zod` 4.6.7；已锁入 `package-lock.json`，main 构建外置依赖 |
| typecheck/test/build | 通过 |
| fake provider/MCP 回路 | 单元：fake provider + MCP Client/Server + 注册表；真实 Electron：本地 mock provider 触发 `get_backend_status` → MCP Server/Client → 工具卡“已完成” → 模型最终回答通过 |
| 无确认无副作用 | 无票据时 MCP Server 返回 `approval_required` 且工具 execute 计数为 0；拒绝/过期/取消/无确认 UI 不执行；确认票据一次性并绑定规范化参数；真实 Electron 中 AI 侧栏隐藏时确认框仍显示 |
| 真实 key / 真实设备（待验收/通过） | 真实 key 待验收；`reset_target` 真实设备复位待验收（无后端时确认后返回受控 `tool_failed`，未执行硬件操作） |
| 审计与秘密检查 | `userData/ai/audit.jsonl` 为 append-only JSONL，记录 executed/denied/expired/unavailable/invalid/error；无 API key 或 MCP token 明文；MCP 只绑 `127.0.0.1`、随机 Bearer token、校验 Host/Origin/path，token 不传 renderer |
