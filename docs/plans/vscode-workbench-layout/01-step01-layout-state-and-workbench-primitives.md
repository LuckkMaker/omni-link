# 步骤 01 — 布局状态与 Workbench 基础组件

> 状态：已完成（2027-01-02）。依赖：总计划已确认（[README](README.md)）。
> 目标：先把新的工作台布局状态、页面元数据和共享组件建立起来并写测试；**本步不改变任何页面的现有布局与外观**，供步骤 02 起逐页接入。

## 范围

1. 扩展 `src/stores/layout.store.ts`（或拆出同职责的 `workbench.store.ts`，但要保持导入路径清晰）为步骤 02–06 所需的契约：
   - `navSidebarOpen`（全局导航侧栏开关，默认 `false`）
   - `pageSidebarOpen`（页面左侧视图栏全局开关，默认 `true`）
   - `pageSidebarWidths: Record<PageId, number>`
   - `pageSidebarSections: Record<PageId, string[]>`
   - `bottomPanels: Record<PageId, { open: boolean; height: number; activeTab: string }>`
   - 保留 `aiSidebarOpen` / `aiSidebarWidth` 现有语义
2. 新增 `src/lib/workbench-pages.ts`：页面 id、默认宽度、默认展开分组、默认底部面板状态、默认 tab、`hasPageSidebar` 等元数据（见总计划 §5）。
3. 新增共享组件（`src/components/workbench/`）：
   - `WorkbenchPage`
   - `WorkbenchSidebar`
   - `WorkbenchSection`
   - `WorkbenchBottomPanel`
   - `OutputPanel`（或对 `GlobalLogConsole` 的轻量包装）
4. 补充 store/元数据/宽度高度 clamp 的 Vitest 测试；本步结束时 `typecheck`、`test`、`build` 通过。

## 不做

- 不修改 `MainLayout`、`TitleBar`、任何 `src/pages/**` 文件；页面仍按当前布局运行（右侧配置栏、Zone 左右 dock、MainLayout 全局日志区全部保留）。
- 不实现标题栏导航栏按钮恢复（步骤 03）。
- 不迁移任何页面面板（步骤 03–06）。
- 不改动 AI 侧栏、硬件/后端接口、vendor 子模块。

## 当前取证与锚点

- `src/stores/layout.store.ts`
  - `LayoutSnapshot` 与默认值：第 14–55 行（当前只有 `sidebarOpen/logOpen/logHeight/aiSidebarOpen/aiSidebarWidth`）；
  - 持久化读写与 clamp：第 34–112 行；
  - actions：第 124–168 行。
- `src/layouts/MainLayout.tsx`
  - 当前侧栏自动折叠：第 90–110 行；
  - 快捷键：第 119–141 行；
  - 全局日志底部区：第 171–177、345–358 行。
- `src/pages/**` 现有左右/底部面板宽度与默认值（后面步骤会迁移，本步只把默认值写进页面元数据）：
  - Flash/ESP Flash/Commander/RTT：288px；
  - Monitor：360px，底部 Watch 180px；
  - Zone/ESP Zone：左 300px、右 440px、底部 220px。
- `src/components/ui/sidebar.tsx`：现有全局侧栏 `w-56 / w-14` 与折叠态图标样式。

## 目标契约

### 页面元数据

```ts
export type WorkbenchPageId =
  | 'flash-arm'
  | 'flash-esp'
  | 'commander'
  | 'rtt'
  | 'monitor'
  | 'zone-arm'
  | 'zone-esp'
  | `tools:${string}`
  | 'settings'
```

| pageId | 左栏默认宽度 | 默认展开分组 | 底部面板默认 `{ open, height, activeTab }` | 有页面视图栏 |
|---|---:|---|---|---|
| `flash-arm` | 288 | 全部（设备信息、Flash 信息） | `{ open: false, height: 200, activeTab: 'output' }` | 是 |
| `flash-esp` | 288 | 全部（设备信息、Flash 信息、分区信息） | `{ open: false, height: 200, activeTab: 'output' }` | 是 |
| `commander` | 288 | 终端控制、路径转换、快捷命令 | `{ open: false, height: 200, activeTab: 'output' }` | 是 |
| `rtt` | 288 | 全部（会话控制、目标设备控制、接收配置、发送配置） | `{ open: false, height: 200, activeTab: 'output' }` | 是 |
| `monitor` | 288 | 全部（采样控制、目标设备控制、采样配置、变量列表） | `{ open: true, height: 180, activeTab: 'watch' }` | 是 |
| `zone-arm` | 288 | `['source']`（Source Files） + `['disasm']`（Disassembly） | `{ open: true, height: 220, activeTab: 'console' }` | 是 |
| `zone-esp` | 288 | 同 `zone-arm` | `{ open: true, height: 220, activeTab: 'console' }` | 是 |
| `tools:*` | — | — | `{ open: false, height: 200, activeTab: 'output' }` | 否 |
| `settings` | — | — | `{ open: false, height: 200, activeTab: 'output' }` | 否 |

- `navSidebarOpen` 默认 `false`；`pageSidebarOpen` 默认 `true`；`aiSidebarOpen` 沿用 `false`、`aiSidebarWidth` 沿用 `360`。
- 页面 id 的解析工具（`resolvePageId(pathname, deviceKind)`）放在 `src/lib/workbench-pages.ts`，步骤 02 起由 `MainLayout` 与页面共用。Zone/Flash 的 ARM/ESP id 由当前设备分支决定。
- 2027-01-02 后续调整（用户要求）：所有带页面视图栏的页面默认宽度统一为 288px（共享常量 `DEFAULT_PAGE_SIDEBAR_WIDTH`）；上表已按最终默认值记录，拖拽后的宽度仍按 `pageId` 保存。
- 分组 id 由各页面在后续步骤定义并在传给 `WorkbenchPage` 的配置中声明；`pageSidebarSections` 只保存已展开的 id 数组，缺省时回退到该页面的默认展开分组。

### 持久化与迁移

- 新 key 建议 `omni-link.workbench-layout.v1`（或保留 `omni-link.layout` 并写入 `version: 2`，实现时二选一并写迁移测试）。
- 旧 key 读取时：
  - 保留 `aiSidebarOpen`、`aiSidebarWidth`；
  - **不**沿用旧 `sidebarOpen` 作为新导航栏的初始值（新导航栏默认折叠）；
  - 不沿用旧 `logOpen/logHeight` 作为所有页面的底部状态；按上表的新默认值初始化。
- clamp helpers：
  - 页面视图栏宽度：`max(220, min(round(width), floor(viewportWidth * 0.45)))`；
  - 底部面板高度：`max(0, min(floor(viewportHeight / 2), round(height)))`；`height=0` 视为折叠并保留上次高度；
  - AI 侧栏沿用现有 `clampAiSidebarWidth`。
- 所有 actions 幂等、不修改非目标页面状态；持久化数据不包含任何密钥/对话/页面业务数据。

### 共享组件契约（本步只建组件和类型，不接入页面）

- **`WorkbenchPage`**
  - props：`pageId: WorkbenchPageId`、`sidebar?: { sections: WorkbenchSidebarSection[]; defaultWidth?: number }`、`bottomTabs?: WorkbenchBottomTab[]`、`active?: boolean`（默认 true）、`children`（页面主内容）。
  - 渲染：`[WorkbenchSidebar?][主内容列（children + WorkbenchBottomPanel）]`；容器 `flex h-full min-h-0 min-w-0`。
  - 不持有页面业务状态；只读 layout store 的开关/宽度/底部状态。
- **`WorkbenchSidebar`**
  - 读 `pageSidebarOpen` 与该页面宽度/展开分组；页面无 sidebar 配置或 `pageSidebarOpen=false` 时不渲染（宽度 0，不显示把手），避免默认状态多出一条拖拽条。
- tip: 使用现有 `ResizeHandle`，`direction="horizontal"`，把手在侧栏右侧，拖动方向与左栏宽度匹配（向右拖变宽）；双击切换 `pageSidebarOpen`（后续已按用户要求移除双击，仅保留拖拽调宽）。
  - 内容竖向滚动；分组依次原位渲染。
- **`WorkbenchSection`**
  - props：`id`、`title`、`icon?`、`expanded`、`onToggle`、`children`。
  - 头部样式沿用本仓 Section 标题规范（`text-xs font-medium text-muted-foreground` + 图标 + chevron），hover `transition-colors`。
  - 内容始终挂载；折叠时通过 `hidden` 隐藏，不卸载。
  - 分组位置固定，不因折叠沉底；多个分组可同时展开（由页面父组件/`pageSidebarSections` 控制）。
- **`WorkbenchBottomPanel`**
  - 内置 `Output` tab（id `output`，label `输出`，图标可用 `Terminal`/`FileText` 等 lucide 图标），页面额外 tabs 附加在后。
  - Tab 栏：标签 `text-xs`，激活态使用 `border-b-2 border-primary` / `bg-accent` 等本仓现有 tab 风格（实现时以现有 zone tab / Commander tab 为参照统一）。
  - 内容：全部 tab 内容挂载，仅激活项显示；`Output` 仅在当前页面活跃时挂载（避免常驻隐藏页面重复渲染日志）。
- 顶部 `ResizeHandle`（`direction="vertical"`，位于 tab 栏/内容上方或页面底部；具体与现有底部日志分隔条一致），拖动调整高度；双击折叠/恢复已在后续按用户要求移除。
- 读写 `bottomPanels[pageId]`；当 `open=false` 时整体隐藏（不显示把手），由标题栏按钮/快捷键打开。
- **`OutputPanel`**
  - 复用 `GlobalLogConsole` 的日志筛选/调试开关/清空能力；可见标题由“日志”改为“输出”。
  - 数据来自全局 `log.store`，不复制日志；不改变其他日志消费者。

## 实施顺序

1. 定义页面 id/元数据与默认值；实现/迁移 layout store（含 clamp、持久化、迁移旧 key）。
2. 写 layout store 与 `workbench-pages` 的 Vitest：默认值、每页独立状态、页面切换不串状态、宽度/高度边界、旧存储迁移、仅持久化布局字段。
3. 新增共享组件与输出面板包装；不接入页面。
4. 运行 `npm run typecheck`、`npm test -- --run`、`npm run build`，确认无页面体积/行为变化。

## 验证

- `npm run typecheck` 通过。
- `npm test -- --run` 通过；新增测试覆盖上述默认值/迁移/clamp/独立页面状态；测试基线不低于 26 文件 / 126 测试。
- `npm run build` 通过。
- 确认本步 diff 中没有 `src/pages/**`、`MainLayout`、`TitleBar` 的行为改动。

## 回滚

删除新增的 workbench 组件与元数据模块，恢复 `layout.store.ts` 原有结构；因为没有页面接入，回滚不影响现有 UI。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-02 / lead |
| 新增/修改文件 | `src/stores/layout.store.ts`（新布局字段与 helpers；旧字段在步骤 07 清理）、`src/lib/workbench-pages.ts`、`src/components/workbench/{WorkbenchPage,WorkbenchSidebar,WorkbenchSection,WorkbenchBottomPanel,OutputPanel}.tsx`、`src/stores/layout.store.test.ts`、`src/lib/workbench-pages.test.ts`；步骤 04 补充 `useWorkbenchSectionState.ts` |
| typecheck/test/build | 通过（当时 27 个测试文件 / 132 项测试；步骤 07 清理后 27 / 131） |
| 遗留 | 旧 `sidebarOpen/logOpen/logHeight` 兼容字段与 action 留待步骤 07 清理；页面迁移见步骤 02–06 |
