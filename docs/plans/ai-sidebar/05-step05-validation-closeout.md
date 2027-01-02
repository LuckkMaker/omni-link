# 步骤 05 — 集成验收与文档收口

> 状态：自动检查与 mock/只读 Electron 回归已完成（2027-01-01）；真实 provider API key 与真实设备操作待用户验收。2027-01-02 已同步计划文档：布局验收口径改为工作台改版后的现状（见 [README](README.md) §3、§6），当前 main 复测 `typecheck` / `npm test` 28 文件 / 135 测试 / `npm run build` 通过。依赖：步骤 01–04 完成并通过各自验证。

## 范围

1. 全页面/全状态回归：主侧栏、底部面板、页面原有右侧栏/检查器、独立 AI 侧栏（默认隐藏）、主题、窗口缩放与最小宽度。
2. 真实 provider/真实设备验收（在用户提供 API key 与硬件可用时）；无条件的项目如实记录“待验收”。
3. 安全与隐私检查：API key、MCP token、后端端口、工具输入/结果在 renderer/日志/会话/审计中的边界。
4. 更新本计划目录的状态/记录与 [UI 规则](../../rule/ui-rules.md)（页面原有右侧栏规则不变；仅在必要时补充 AI 侧栏的 header/composer 规范与最终截图）；评估是否需要更新 AGENTS/README 的功能入口。
5. 清理构建产物与测试报告；**只有用户明确要求时**才 commit/push；不自动合并。

## 不做

- 不做安装包/更新/签名、跨平台、第三方插件或云同步。
- 不在本计划收口时继续扩展功能（如多模型原生协议、语音、向量检索）；发现的新需求转入 backlog。
- 不把未完成项写成通过；不因验收而修改后端业务或 vendor 子模块。

## 验证清单

### 自动检查

- `npm run typecheck`（node + web）
- `npm test`（记录文件/测试数；不得低于计划开始时的 **19 文件 / 88 测试**）
- `npm run build`
- 若新增 UI/E2E 设施，运行对应命令；否则以真实 Electron 手工检查为主并记录环境。

### Electron / UI

> 以下为 2027-01-01 的布局验收记录，页面右侧栏/三按钮/双击折叠条项已被 2027-01-02 工作台改版覆盖，现状见 [README](README.md) §3；保留作历史记录。

- 顶部：主侧栏/面板/AI 三个按钮开启/关闭，与快捷键、分隔条双击状态一致；窗口控制正常；标题栏拖拽正常；AI 侧栏默认隐藏。
- 逐页：Zone（ARM/ESP）、Flash（ARM/ESP）、Commander、RTT、Monitor、Tools、Settings：
  - 页面原有右侧栏/检查器（Flash/ESP Flash InfoPanel、Commander CommandSidebar、RTT/Monitor 配置栏、Zone/ESP Zone InspectorDock）布局、宽度、折叠与默认行为保持不变，AI 侧栏开合不影响它们；
  - AI 侧栏默认隐藏；打开后作为最外层右列，与页面原有右栏并排可视、可拖拽/双击折叠；
  - AI 对话可跨页面保留；收起 AI 侧栏/切页后 stream/用户输入不异常；
  - 浅色/暗色都检查；1200×800 默认窗口与最小 900×600 分别检查 AI 侧栏隐藏/打开两种状态，布局不崩。
- 页面 keep-alive：Commander/Zone 切走再回来，终端/源码/检查器状态未因 AI 侧栏开合丢失。
- 新 console error / pageerror 为 0（已有旧警告单独记录）。

### AI 与安全

- 没有 API key 时：配置引导明确、发送被禁用或给出明确错误；不会向 provider 发请求。
- 保存 key 后：renderer 看不到明文；localStorage/会话 JSON/日志/审计中无 key；provider 错误可读。
- 流式/取消/超时/provider 不可用：状态清晰、无重复写入、无悬挂请求。
- MCP Server 只绑 loopback、需要 token；日志/会话无 token；未知工具/非法参数拒绝。
- 破坏性工具：未确认/拒绝/过期/关闭 UI 时无副作用；确认后仅一次；工具调用可见且有审计。
- 真实模型与真实设备：只有实际完成才标通过，否则明确“待验收（缺 API key/缺设备）”。

### 收口

- 更新 [README](README.md) 的步骤状态与验证摘要、各步骤记录；必要时新增评审文件。
- 确认 `vendor/` 无改动、`src/`/`electron/` 只包含本计划相关改动；删除 `out/`、截图临时目录、测试报告、调试日志等无关生成物（遵守本仓 .gitignore 与用户已有改动）。
- 不自动 commit/push；向用户报告改动、验证、遗留。

## 回滚 / 收口边界

每步保留独立回滚能力；本步不改业务逻辑，只做验证与文档。若最终验收发现阻断，按对应步骤回滚或修复，不把本步的文档更新当作功能完成。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-01 / lead |
| typecheck / test / build | 通过；`npm test` 26 文件 / 126 测试（基线 19 / 88）；`npm run build` 通过。2027-01-02 当前 main 复测：`typecheck` 通过、28 文件 / 135 测试、`build` 通过 |
| Electron 逐页回归 | 隔离 `--user-data-dir` + 远程调试（CDP）检查：标题栏三按钮/快捷键、AI 侧栏默认隐藏、打开宽 360px、与 Zone InspectorDock 及 Flash InfoPanel 并排、Zone/Flash/Commander/RTT/Monitor/Tools/Settings 路由无渲染错误；1200×800 与模拟 900×600 无水平溢出；暗色主题检查正常。隔离测试未启动后端，Commander 的 `fetchCommands` 后端未启动 console.error 为环境预期 |
| 真实 provider（待验收/通过） | 待验收（mock provider 已验机制） |
| 真实设备（待验收/通过） | 待验收（`reset_target` 真实复位需探针/设备；确认拒绝/确认执行/无后端失败已验证） |
| 安全/秘密检查 | 凭据密文保存；sessions/settings/audit/localStorage 无明文 key；未确认/拒绝/过期/无 UI 无副作用有单元与 Electron 测试 |
| 清理/文档/Git 状态 | 临时 Electron/mock/截图/隔离用户数据已清理；文档与 UI 规则已更新；未自动 commit；`vendor/` 未改；`package.json`/`package-lock.json` 新增 MCP SDK 与 zod 依赖 |
