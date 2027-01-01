# omni-wk 实验与经验（供 OMNI Link AI 侧栏参考）

> 记录日期：2027-01-01。来源是 omni-wk 的 P0（F0–S4）与 P1（平台骨架/外壳）实验与评审记录；P0 基线提交 `bc2bc6e`，P1 改动当时留在工作区。
> 本文件是**跨项目经验摘要**，不是要把 omni-wk 的计划、依赖或结构搬进 omni-link。omni-link 的具体计划见 [README](README.md)。

## 1. omni-wk 实际做了什么

- **P0 F0–S4**：
  - F0：Electron 45 + Electron-vite/Vite + React 19 + Tailwind 4 的最小壳，SDK/Cordis 宿主 facade、typed IPC、Job 与宿主回环 MCP Server；
  - S1：局部错误边界、Radix Dialog、开发/生产 CSP、清除 `ELECTRON_RUN_AS_NODE` 的 Electron 启动包装器；
  - S2：host + UI 双入口夹具插件的逐插件 activate/deactivate/unload、异步 cleanup、故障隔离、UI 状态驱动；
  - S3：固定 `omni-backend` 版本的 link/bus/esp/motor 自检、`ServiceBridge` 类的进程监管、端口/健康/服务身份/protocol/pid 校验、进程树回收；
  - S4：隔离 `DSH_HOME` 中创建受限 ACP profile，禁用 26 个原生工具/能力提供者（保留核心 ACP + `permission-presets` 所需的基础 shell 服务），真实 DSH 子进程完成 `initialize → session/new → session/close`，宿主 MCP 收到已鉴权请求。
- **P1**：正式结构 `apps/workbench`（应用包 `@omni-wk/app`）+ `packages/{sdk,host,workbench,ui,protocol,testkit}`、SDK manifest 校验、View/Command/Notification/Theme 内核、设计系统与可伸缩分栏、UI-only 测试插件、Electron 三入口安全收口、新 Electron E2E。
- **P1 最终验证（omni-wk，带真实后端与 DSH 集成环境）**：`npm ci` 安装 178 packages；`npm run verify`：25 个固定版本一致、5 个插件/8 个运行时文件的边界门禁通过、Vitest **16 文件 / 54 测试**、Electron E2E **4 个**；开发态 5173 shell 测试通过。

证据（omni-wk 仓库内）：

- [P0 退出检查](../../../../omni-wk/docs/plans/p0-exit-status.md)
- [S4 受限 DSH/ACP/MCP 评审](../../../../omni-wk/docs/plans/p0-s4-ai-boundary/S4-review.md)
- [P1 平台骨架评审](../../../../omni-wk/docs/plans/p1-platform-shell/08-review-S1.md)
- [SDK v0 契约](../../../../omni-wk/docs/sdk-v0-contract.md)

## 2. 直接结论（对 OMNI Link 的取舍）

1. **先做可见的 AI 纵切，不要再先建平台。** omni-wk P1 交付了外壳但没有真实 AI；AI 被排在 P4，前面还有 P2 插件平台、P3 串口参考纵切。若用户价值是 AI 助手，这个施工顺序会延迟验证。OMNI Link 应该先做侧栏 + 模型对话 + 一个 MCP 工具的最小闭环。
2. **DSH 不是本需求的必需依赖。** 用户要自己填 API key、选模型、自己掌控工具与界面，直接 provider API + 自研 Agent loop 更直接。P0 S4 只证明了受限 ACP/MCP 生命周期机制；当时没有模型凭据，真实 `session/prompt`、ACP `session/request_permission` 和真实模型工具调用并未验收，不能把 DSH 当作已完成的 AI 能力。
3. **MCP 工具桥的思路可复用。** P0 的宿主 MCP Server 采用回环 HTTP、Bearer token、Host/Origin/path 校验；工具风险由宿主定义，未确认的破坏性调用不得产生副作用；确认绑定工具 + 规范化参数 + 目标，一次性、有过期、执行前复核。这是本计划工具层的直接参考。
4. **不要把 DSH Web 嵌进产品。** omni-wk 架构明确不嵌入 DSH Web、不复用其 Cordis/插件体系，DSH 只作为可选外部进程。用户若要“像 VS Code 的 AI 侧栏”，应自研 UI + 自己的 Agent/MCP 边界；VS Code 仅作交互/信息架构参照，视觉遵循本仓语义 token 与组件，不照抄其色板或 webview。DSH 最多作为外部 MCP 客户端或未来的可选 Agent 引擎。
5. **UI 不能直接移植。** omni-wk P1 是 React 19 + Tailwind 4 + React Router 7；omni-link 是 React 18 + Tailwind 3 + React Router 6。可以借鉴布局和状态机，但组件/样式应在本仓既有 `shadcn/ui`、语义 token、`lucide-react`、通知系统中重新实现。

## 3. 可复用的工程经验

### 3.1 宿主确认与 MCP

- MCP Server 只绑定 `127.0.0.1`；token 每次启动随机，不写日志、不传给 renderer；校验 Origin/Host 和路径；退出时关闭。
- 内部 Agent 也走 MCP Client，避免内部快捷路径绕过工具 schema 与权限检查。
- 只读/破坏性风险由宿主定义；插件/模型自报的风险只是提示。
- 拒绝或未确认必须**无副作用**；确认有一次性、过期和参数摘要；确认 UI 不可见时不能默认同意。
- 这些是 P0 的机制证据；在 omni-link 中要用本仓的服务与测试重做验证，不把 omni-wk 的测试当作本仓通过。

### 3.2 Electron 安全与窗口

- 主进程负责网络请求、凭据和工具；renderer 只拿类型化事件和掩码信息；生产 CSP 不需要为 provider 开放外网连接。
- 使用 `safeStorage` 存储 API key；omni-wk 只规划了凭据边界，没有实际实现“用户 API key”存储——这是 omni-link 新验证点，必须专门测试。
- 测试/开发态曾受 `ELECTRON_RUN_AS_NODE` 干扰，omni-wk 用启动包装器清除它；omni-link 若新增 dev 脚本或子进程启动，需检查当前环境变量处理。
- omni-wk P1 错误页/启动占位/权限与 IPC 边界给出了模式：渲染失败要有明确 fallback；只暴露必要的 IPC。omni-link 已有自己的窗口/后端启动方式，不照搬 omni-wk 的主进程启动结构。

### 3.3 测试与进程清理

- omni-wk 的真实 Electron 测试最终达到 4 个 E2E、Vitest 16 文件/54 测试；但 omni-link 当前是 Vitest 19 文件/88 测试、没有 Playwright 依赖。不要在 omni-link 为 AI 首版盲目引入整套 E2E 基础设施；先用纯逻辑测试 + 真实 Electron 手工验证，并保留后续加自动化测试的接口。
- 长期运行的 dev/test 进程必须按进程树清理（npm → wrapper → vite → electron 子进程），确认 5173 等端口释放、无残留 Electron。omni-wk 曾出现 `job_kill` 只结束外层而留下子进程的情况。
- 测试 Hook 不适合带进正式接口：omni-wk P0 曾有 `OMNI_WK_F0_TEST`、`f0Test`、`__OMNI_F0__` 和测试 crash 按钮；P1 已清理。OMNI Link 的 AI 测试不要在生产代码留“跳过确认/绕过鉴权”的开关。
- omni-wk 的 `jsdom@31` 与 Node 22.20 不兼容，因此没有引入 RTL/jsdom；如果 omni-link 要加组件测试，先核对 Node 版本与测试环境。omni-link 目前也没有 React Testing Library（需先确认，不要假设）。

### 3.4 依赖版本与包边界

- omni-wk 使用 React Router 8.x 时遇到 Node 引擎要求 `>=22.22`，最终选择 `7.18.8`（Node `>=20`）。OMNI Link 使用 React Router 6；不要为了 AI 侧栏升级路由器或引入不兼容的包。
- omni-wk 的应用包因与内核包同名冲突而改名为 `@omni-wk/app`；这是跨包命名教训，omni-link 当前不采用相同包结构。
- omni-wk 用 zod 做 manifest 校验，但 UI 校验数据不需要引入 DSH/SDK；OMNI Link 的 AI 设置与流事件可以用本仓既有类型/轻量校验实现，新增依赖应逐个核对兼容性并锁版本。

## 4. 不要照搬的部分

- 不引入 omni-wk 的 `packages/ui`、React 19 组件或 Tailwind 4 token 文件；在 omni-link 使用既有 shadcn/ui、Tailwind 3 语义 token 和 `cn()`。
- 不引入 omni-wk 的 ViewRegistry/CommandRegistry/manifest 平台。OMNI Link 的 AI 侧栏是单产品功能，不需要通用插件装载系统才能开始。
- 不引入 DSH、ACP 子进程、受限 profile 管理作为首版依赖；未来如需，可作为外部 Agent 通过标准 MCP 接入。
- 不复制 omni-wk 的 P0/P1 测试夹具、Plywright 配置或任务脚本；本仓按自己的类型检查与 Vitest 基线验证。

## 5. omni-link 侧的前置基线（2027-01-01）

- `git status`：计划开始时工作树干净；不在本次计划修改中夹带用户未提交改动。
- `npm run typecheck`：通过（`electron-vite` node/web 两个 tsconfig）。
- `npm test`：**19 文件 / 88 测试通过**（Vitest 2.1.9）。
- 本计划文档写在 `docs/plans/ai-sidebar/`，未修改 `src/`、`electron/`、`vendor/`。

## 6. 仍需在本仓验证的未知项

- 真实 provider API 的兼容性、tool calling 格式与流式错误处理（omni-wk 未验证用户 API key 直连）。
- 哪个实际破坏性工具适合作为首个带确认的 MCP 工具，以及现有主进程服务对它的封装点（`TODO(证据)`）。
- `safeStorage` 在本项目 Windows 打包/开发环境中的可用性与密钥恢复边界。
- 独立 AI 侧栏作为最外层右列、默认隐藏时，在 1200×800 与最小 900×600 窗口下与各页面原有右侧栏（含 Zone InspectorDock）并排的可用宽度、滚动与状态保持是否正常；页面原有右侧栏必须保持不变。

这些未知项在各步骤文档中分别验证；未验证前不宣称通过。
