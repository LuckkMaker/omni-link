# 步骤 03 — AI 对话 MVP（API Key、模型选择、流式）

> 状态：**已实现（2027-01-01，PR #43）**；真实 provider API key 调用待用户验收（mock 已验证机制）。2027-01-02 同步：AI 侧栏外层布局已由工作台改版调整（页面右侧栏迁至左侧视图栏，AI 侧栏仍为全局独立右列、默认隐藏），见 [README](README.md) §3。依赖：步骤 01 的独立 AI 侧栏骨架（步骤 02 已取消）；本步只做普通对话，**不做工具调用/Agent loop**。

## 范围

1. 让步骤 01 的 AI 侧栏占位变为可用对话界面：消息列表、输入框、发送、流式显示、停止生成、清空/新建对话、错误状态。
2. 设置弹窗/页面：保存 OpenAI-compatible provider 配置（`baseUrl`、`apiKey`、`model`）；模型列表可从 `/models` 获取，也可手填模型 ID。
3. 在主进程实现 provider 适配与流式请求，API key 只在 main 保存和使用；renderer 只拿到掩码/已配置状态。
4. 用主进程本地 JSON 保存会话历史（不含 API key）；重启后能看回历史（MVP 的会话数量/清理策略在实现时写清）。
5. 增加共享类型与 preload API；后续工具调用沿用同一套 IPC/stream 通道。

## 不做

- 不接 MCP、不暴露任何工具、不实现 Agent loop（步骤 04）。
- 不实现 Anthropic 原生协议、图片/音频输入、联网搜索、RAG、子代理、语音；首版只做文本流式对话。
- 不在 renderer 直接 `fetch` provider；API key 不进入 localStorage、React DevTools 状态、日志或会话 JSON。
- 不新增第三方 toast；通知走本仓 `useNotificationStore`；样式走本仓 `Button/Input/Dialog` 等既有组件。

## 当前接口锚点

- 主进程 IPC 注册模式：[electron/main.ts](../../../electron/main.ts)（如第 384–430 行现有 `ipcMain.handle`）。
- 当前 preload 通过 `contextBridge.exposeInMainWorld('electron', api)` 暴露；新增 AI API 需要同步类型声明和 `src/env.d.ts`（或现有全局类型位置；实现前查当前声明）。
- 后端桥接：[electron/python-bridge.ts](../../../electron/python-bridge.ts)、[electron/service-bridge.ts](../../../electron/service-bridge.ts)，本步不调用它们。
- 现有 UI 基础组件：[src/components/ui/](../../../src/components/ui/)；通知：[notification.store.ts](../../../src/stores/notification.store.ts)；全局日志：[GlobalLogConsole.tsx](../../../src/components/GlobalLogConsole.tsx)。
- 主题/样式规则：[docs/rule/ui-rules.md](../../rule/ui-rules.md)。

## 设计

### 主进程

- 新文件建议放在 `electron/ai/`：`settings-store.ts`（非密配置）、`credential-vault.ts`（`safeStorage`）、`provider-openai-compatible.ts`（流式/错误映射）、`chat-session.ts`（会话 JSON）、`ipc.ts`（注册 IPC）。
- Provider 配置结构（草案）：

```ts
interface AiProviderProfile {
  id: string
  label: string
  baseUrl: string
  model: string
  // apiKey 不在 renderer 类型、不在会话/普通设置 JSON 中
}
```

- `safeStorage.encryptString` 保存 key（可存为 base64 到 main 的私有文件）；若当前平台不可用，**不写明文**，只在内存中保留或提示当前环境无法安全保存。
- renderer 的 IPC 至少包含：获取非密设置/配置状态、保存/清除 key、列出模型、发送消息、取消当前生成、loading 历史会话。事件/返回需带 `requestId`，避免多个会话/重试串台。
- Provider 适配器用可替换的 `fetch` 注入，便于 Vitest 测流式 chunk 边界、错误、取消；请求由 main 发出，不占 renderer CSP 的外网权限。

### Renderer

- 新增 `src/components/ai/AiSidebar.tsx`（挂在 `MainLayout` 独立右栏的全局 AI 侧栏内容，默认隐藏）；内部拆出 `AiSettingsDialog`、消息列表/输入框等小组件；AI 状态放 `src/stores/ai.store.ts` 或等价 store。
- 形态按总计划 §3.6：交互/信息架构参考 VS Code 右侧聊天（header 操作、消息流、底部输入与停止、模型选择），视觉沿用本仓语义 token、shadcn/ui、`lucide-react` 与既有字号/圆角规则；不使用 VS Code 色板或 webview。
- 顶部/侧栏头部：新建对话、模型选择（来自已配置 provider 或手动）、设置入口；设置只展示 key 是否已配置/掩码，**不提供明文回显**。
- 空状态给出配置引导（未配置 provider 时显示“配置 API key/模型”按钮）；设置错误与 provider 错误用本仓 notification 与内联错误同时表达。
- 基础 Markdown 先支持段落/行内代码/围栏代码块的文本化安全展示；不要 `dangerouslySetInnerHTML` 任意模型输出。若为代码高亮/复制引入新依赖，先确认与 React 18/Electron 45 兼容并记录；不做可执行 HTML。
- 全局性：AI 组件挂载在 `MainLayout` 的独立右侧 `AiSidebar`（默认隐藏的全局右栏，步骤 02 已取消、不存在页面配置 tab），不依赖当前路由；切换页面/收起 AI 侧栏不丢对话，也不取消正在生成的消息。会话 JSON/stream 状态由 main/runtime/store 保证，不依赖 DOM 是否可见。

### 错误与取消

- 必须有明确状态：未配置、401/403（key 无效）、429（限流/额度）、网络/DNS、超时、取消、流中途失败。
- 停止生成要从 UI 到 main 真正 abort 请求；取消后消息标记为“已停止”，不能继续写入旧 requestId 的 chunk。
- 只发送最后需要的上下文；MVP 可先按消息数与字符预算截断（例如保留最近 N 轮，具体数值实现并经测试后记录），避免无界增长；不在本步发明完整 RAG/压缩系统。

## 验证

- `npm run typecheck`、`npm test`、`npm run build`。
- 新增 Vitest：fake fetch 的 SSE 分片/跨 chunk 解析、错误与取消、requestId 隔离；credential vault 的加密/解密/缺 key 分支（对 `safeStorage` 用测试替身，不依赖真实系统密钥库）；设置不落明文 key 的断言。
- Electron 隔离 `--user-data-dir` 手动检查：未配置引导 → 设置 key/模型 → 发送 → 流式 → 停止 → 切换页面/收起 AI 侧栏再打开 → 历史仍在；浅/暗色；console error 0；检查会话文件与 localStorage 不含 API key。
- 真实 provider 调用需要用户自己的可用 API key；没有 key 时标 **待验收**，用 mock 只证明机制，不写成真实模型已通过。

## 回滚

删除 `electron/ai/*` 新模块、preload AI API 与 renderer AI 组件/store，恢复 AI 侧栏占位；不改动步骤 01 的布局（包括默认隐藏的 AI 侧栏骨架）。用户已有的无关改动不得清理。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-01 / lead |
| 实现位置 | `electron/ai/{settings-store,credential-vault,provider,runtime,ipc}.ts`、`src/shared/ai.ts`、`src/stores/ai.store.ts`、`src/components/ai/{AiSidebar,AiSettingsDialog,AiMarkdown}.tsx` |
| 新增依赖/版本核对 | 无新增运行时依赖（provider 使用 Node/Electron 内置 `fetch`）；实测 Electron 45 同步 `safeStorage` 解密会阻塞主进程，改用 `isAsyncEncryptionAvailable / encryptStringAsync / decryptStringAsync` |
| typecheck/test/build | 通过（2027-01-01 当时最终 `npm test` 26 文件 / 126 测试；2027-01-02 当前 main 复测 28 文件 / 135 测试） |
| mock provider 验证 | 真实 Electron + 本地 mock OpenAI-compatible：设置弹窗保存 Base URL/model/key、模型列表获取与切换、流式对话、停止（保留已生成片段并标记 cancelled）、会话跨 reload 持久化通过；重试由单元测试覆盖 |
| 真实 key 验证（待验收/通过） | 待验收（缺真实 API key，不冒充通过） |
| key 泄漏检查 | `credentials.json` 为 `safeStorage` 密文（无明文）；`settings.json` / `sessions.json` / `audit.jsonl` / renderer localStorage 均无明文 key；renderer 只能拿到 configured/masked |
