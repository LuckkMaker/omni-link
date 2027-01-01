# 步骤 01 — 标题栏按钮与独立 AI 侧栏骨架

> 状态：已实现并通过真实 Electron（CDP）验收（2027-01-01）；`typecheck`/`test`/`build` 通过。依赖：计划确认（[总计划](README.md)）。
> 目标：建立全局布局状态、顶部右侧三个按钮、一个**独立的右侧 AI 侧栏骨架（默认隐藏）**；不迁移、不改写任何页面布局或页面原有右侧栏。真实 AI 在步骤 03/04 接入。

## 范围

1. 新增布局状态（建议 `src/stores/layout.store.ts`）管理主侧栏、底部面板、AI 侧栏的开关与 AI 侧栏宽度，并在 `MainLayout` 接入；保留 `Ctrl+B`，新增 `Ctrl+J`（底部面板）与 `Ctrl+Alt+B`（AI 侧栏）。
2. 修改 `TitleBar`：删除最左侧侧栏按钮；在右侧窗口控制之前加入 `[主侧栏]`、`[面板]`、`[AI 侧栏]` 三个图标按钮。
3. 新增 `AiSidebar`（独立右侧最外层列）与共享拖拽条：AI 内容先显示占位；容器始终挂载、默认隐藏（`aiSidebarOpen=false`）。
4. 在 `MainLayout` 的最外层 flex 容器中，把 `AiSidebar` 作为 `<main>` 之后的兄弟列接入；`<main>` 保持原有内容与底部全局日志区。
5. **不改动任何页面文件**：Flash/ESP Flash/Commander/RTT/Monitor 的右侧配置栏、Zone/ESP Zone 的 InspectorDock、各页面左侧/底部 dock 全部保持现状。

## 不做

- 不实现真实 AI、provider、API key、MCP 或 Agent runtime（步骤 03/04）。
- 不迁移 Zone/ESP Zone 的右侧 InspectorDock；也不迁移其余五个页面的右侧配置栏；不做 `PageConfigSidebar`、页面配置 portal、页面配置 tab 或统一右侧辅助栏。
- 不修改任何 `src/pages/**` 文件；不改页面内部宽度状态、`ResizeHandle`、默认展开行为或业务逻辑。
- 不修改 `vendor/` 或后端接口。
- 不引入新的布局引擎；沿用现有 flex + `ResizeHandle` 模式，不把 `react-resizable-panels` 强塞进顶层三列。

## 当前取证与锚点

- [TitleBar.tsx](../../../src/components/layout/TitleBar.tsx)
  - 组件 props：第 26–32 行；
  - 当前最左侧侧栏按钮：第 134–140 行；
  - 右侧窗口控制组：第 179–201 行。
- [MainLayout.tsx](../../../src/layouts/MainLayout.tsx)
  - 主侧栏状态与设备连接自动折叠：第 96–101 行；
  - `Ctrl+B`：第 110–120 行；
  - 底部全局日志高度/展开：第 151–162 行；
  - `TitleBar` 调用：第 187–190 行；
  - 外层 `<div className="flex flex-1 min-h-0">`：第 191 行；`<main>`：第 299–340 行；`<StatusBar />`：第 343 行。
  - `SidebarProvider` 只是 context provider（[sidebar.tsx](../../../src/components/ui/sidebar.tsx#L31-L61)），`<AiSidebar>` 可直接作为 `<main>` 的兄弟列放在外层 flex 容器内。
- 现有右侧栏已核查但**本步不触碰**：Flash/ESP Flash/Commander/RTT/Monitor 的右侧配置栏；Zone/ESP Zone 的 `InspectorDock`（[zone/index.tsx](../../../src/pages/zone/index.tsx#L315-L329)、[zone/esp/index.tsx](../../../src/pages/zone/esp/index.tsx#L316-L330)）。
- 现有右侧边栏视觉规则：[ui-rules.md §6.4](../../rule/ui-rules.md#L228-L266)。

## 目标行为

### 顶部按钮

```
... 应用菜单 ▾            [主侧栏] [面板] [AI 侧栏] │ [—] [□] [×]
```

- 三个按钮均为 `type="button"`、`app-no-drag`、`size-4` 图标（`PanelLeft` / `PanelBottom` / `PanelRight`）；使用 `title` + `aria-label` + `aria-pressed`，不用文字标签挤占标题栏。
- 开启态视觉：`bg-accent text-foreground`；关闭态：`text-muted-foreground hover:bg-accent hover:text-foreground`，`transition-colors`。窗口最小化/最大化/关闭按钮保持现有外观与行为。
- `[主侧栏]` 替换现有标题栏最左侧按钮；`Ctrl+B` 仍可用。保留设备连接时自动折叠主侧栏的现有行为（第 89–101 行）；按钮显示实际状态。
- `[面板]` 控制全局底部日志区：默认关闭（高度 0），打开时恢复上一次展开高度（默认 200px）；原有分隔条双击切换仍然有效，并与按钮同步。
- `[AI 侧栏]` 只控制独立 AI 侧栏的显示/折叠，默认关闭；不控制任何页面内右侧栏，也不因当前路由不同而变化。
- `Ctrl+J` 切换底部面板；`Ctrl+Alt+B` 切换 AI 侧栏；快捷键在 `window` 上监听并在卸载时清理，避免与页面内编辑器快捷键冲突（实际按键映射如需调整在实现时记录）。

### 独立 AI 侧栏

```
<Sidebar> │ <main>（页面内容 + 底部全局日志） │ <AiSidebar>（默认隐藏，宽 0）
                                              └─ 打开时：宽 360px，最外层右列
```

- 位于 `MainLayout` 外层 flex 容器中 `<main>` 之后；从 TitleBar 下方延伸到 StatusBar 上方，不压在底部面板上。
- 默认 `aiSidebarOpen=false`（关闭/隐藏，不占宽度）；容器始终挂载（保持占位内容/后续输入与滚动状态），关闭时仅隐藏。
- 打开时显示 AI 侧栏头部（标题 + 占位操作位）与占位内容；宽度来自布局 store（默认约 360px），带共享 `ResizeHandle`，双向边界（最小约 280px、最大约窗口宽 45%）；双击拖拽条折叠 AI 侧栏。关闭时不渲染把手，重新打开用标题栏按钮或快捷键，确保默认视图不新增可见窄条、不改变页面布局。
- 在已有右侧栏的页面上打开 AI 侧栏时，页面原有右侧栏原样显示，二者并排、`<main>` 相应变窄；不自动折叠、不替换、不 portal 到页面内任何右侧栏。
- AI 占位内容在步骤 01 只显示不可用的占位（例如“AI 助手将在步骤 03 接入”），不要伪造可用的聊天/设置。
- 布局持久化只包含开关与 AI 宽度：主侧栏/底部面板/AI 侧栏开关、AI 侧栏宽度；不包含 API key、对话内容或页面配置宽度。

### 页面边界

- 页面原有右侧栏（Flash `InfoPanel`、ESP Flash `EspFlashInfoPanel`、Commander `CommandSidebar`、RTT/Monitor 配置栏、Zone/ESP Zone `InspectorDock`）不修改：其宽度状态、`ResizeHandle`、`<aside>`/dock 容器、默认展开与页面内入口全部保持现状。
- 不新增页面配置 context/provider/portal；页面无需知道 AI 侧栏存在。
- `<main>` 需要保持可收缩（必要时补 `min-w-0`），确保 AI 侧栏打开时页面内容正常压缩而不溢出。

## 实施顺序

1. 新建布局 store 及测试：主侧栏/底部面板/AI 侧栏开关、AI 侧栏宽度及边界、持久化字段；默认值 `aiSidebarOpen=false`，宽度默认约 360；所有 actions 幂等/有明确边界。
2. 改造 `TitleBar` props/JSX 与 `MainLayout` 状态接线；让主侧栏、底部日志通过 store/回调同步；快捷键接入。
3. 增加 `AiSidebar` 骨架、右侧共享 `ResizeHandle` 与外层 flex 兄弟列；先放 AI 占位；确认默认隐藏。
4. 在 Electron 中检查 1200×800 与最小 900×600：默认页面与现状一致、AI 开关正常、与页面已有右栏并排不破坏页面、console 无新增错误。
5. 更新本计划记录；本步骤不改页面文件与 UI 规则文档（AI 侧栏样式规范在步骤 03 接入真实内容时细化）。

## 验证

- 静态/单测：`npm run typecheck`；`npm test`；新增布局 store 测试（开关互不干扰、AI 默认关闭、宽度边界、持久化不涉及密钥/对话）；`npm run build`。
- Electron 实机（隔离 `--user-data-dir`，避免污染用户数据）：
  - 启动默认状态：AI 侧栏隐藏；所有页面外观与现状一致（含 Zone 右侧 InspectorDock、Flash/Commander/RTT/Monitor 右侧栏）；
  - 三个按钮逐一打开/关闭；主侧栏最左按钮已消失；`Ctrl+B`/`Ctrl+J`/`Ctrl+Alt+B` 状态与按钮一致；
  - 打开 AI 侧栏后在最右侧出现独立列；在 Zone、Flash、Commander、RTT、Monitor 上页面原有右侧栏仍在且行为不变；AI 侧栏关闭后恢复原宽度状态；
  - 折叠底部面板后重新打开，高度恢复；折叠 AI 侧栏后重新打开，宽度恢复；
  - 页面 keep-alive（Commander/Zone）切换后状态不因 AI 侧栏开合丢失；
  - 控制台无新增 error/warning（已知旧 warning 记录在评审中）。

## 回滚

回滚本步涉及的新文件与修改：删除布局 store/AI 侧栏骨架与共享拖拽条，恢复 `TitleBar` 左侧按钮与 `MainLayout` 原 JSX；本步不改任何页面文件，回滚不涉及页面。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-01 / lead |
| 布局 store 测试 | 新增 `src/stores/layout.store.test.ts`（6 测试）；`npm test` 20 文件 / 94 测试通过 |
| typecheck/test/build | `npm run typecheck`、`npm test`、`npm run build` 均通过 |
| Electron 逐页检查 | 通过（隔离 `--user-data-dir` + CDP）：三按钮标题/`aria-pressed`、AI 默认隐藏、打开宽 360px、1200/900 宽度与 Zone InspectorDock / Flash InfoPanel 并排、快捷键 `Ctrl+B`/`Ctrl+J`/`Ctrl+Alt+B`、布局持久化与 reload 恢复均通过 |
| 已知中间态/遗留 | 步骤 01 的 AI 占位已由步骤 03 真实对话替换；标题栏三按钮为 `[主侧栏][面板（日志区）][AI 侧栏]`；900px 下打开 AI 会压缩既有固定宽度页面 dock（用户已确认不改页面布局） |
