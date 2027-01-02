# 步骤 02 — 底部多 tab 面板与 Output

> 状态：已完成（2027-01-02）。依赖：步骤 01 的 layout store、页面元数据和 `WorkbenchPage`/`WorkbenchBottomPanel` 基础组件。
> 目标：把所有页面的底部区域统一成 `WorkbenchBottomPanel`：全局日志改名为 `输出`，Zone 的 Console/Call Stack/Watch/Memory/BreakPoints 与 Monitor 的 Watch 并入同一多 tab 面板；本步不改左右侧栏（页面原有左右栏暂时保留，步骤 03 起迁移）。

## 范围

1. 从 `MainLayout` 移除底部全局日志区（`logOpen/logHeight`、底部 `ResizeHandle`、`GlobalLogArea`）；`[面板]` 按钮和 `Ctrl+J` 改为控制当前页面的底部面板。
2. 所有页面用 `WorkbenchPage` 包裹，先不传 `sidebar`（左侧视图栏留到步骤 03 起）：
   - Flash（ARM）/ Flash（ESP）
   - Commander
   - RTT Viewer
   - Monitor
   - Zone（ARM）/ Zone（ESP）
   - Tools（`/tools/fault|map|number|checksum`，可由 `ToolsLayout` 按路由派生 pageId）
   - Settings
3. `输出` tab：复用 `GlobalLogConsole`，可见标题/标签由“日志”改为“输出”；全局日志 store、来源筛选、调试开关、清空能力保持不变。
4. 迁移 Zone（ARM/ESP）底部 dock 到 `WorkbenchBottomPanel`：
   - tabs（顺序）：`输出`（内置）、`Console`、`Call Stack`、`Watch`、`Memory`、`BreakPoints`；
   - 默认 `{ open: true, height: 220, activeTab: 'console' }`；
   - 左栏 Console 与右栏 tab 的左右分栏布局删除，统一单 tab 内容区；
   - `ConsoleDock`、`CallStackPanel`、`WatchPanel`、`MemoryPanel`、`BreakPointsPanel` 全部保持挂载、仅切换显示；
   - `WatchPanel` 的 `onShowMemory` 回调改为切换到底部 `memory` tab；
   - 删除本地的 `dockHeight`、`bottomLeftRatio`、`bottomTab`、底部 `ResizeHandle`、`BottomTab` 组件（若 `BottomTab` 仅用于底部 tab 栏）。
5. 迁移 Monitor 底部 Watch 面板：
   - tabs：`输出`、`Watch`；
   - 默认 `{ open: true, height: 180, activeTab: 'watch' }`；
   - 用 `WorkbenchBottomPanel` 替换现有 `watchHeight` + 底部 Watch 容器 + “▲ 显示 Watch 面板”按钮；
   - `WatchPanel` 的 `onCollapse` 改为折叠底部面板（`bottomPanelOpen=false`），而不是仅把本地高度设为 0；
   - `Watch` tab 内容保持原 `WatchPanel` props 与行为。
6. 其他页面底部面板只包含 `输出`，默认 `{ open: false, height: 200, activeTab: 'output' }`。
7. `TitleBar` 的 `[面板]` 按钮状态与动态图标必须反映**当前页面**的 `bottomPanelOpen`；`MainLayout` 通过页面元数据解析当前 pageId 读取 store，或让 `WorkbenchPage` 上报状态，实现方式在实现前保持单一数据源，不能两处各存一份。

## 不做

- 不迁移任何页面的右侧配置栏或左侧 dock（Flash/Commander/RTT/Monitor/Zone 左右栏仍在页面内，步骤 03–06 处理）。
- 不改页面左侧视图栏、全局导航栏、`[主侧栏]` 按钮语义（步骤 03）。
- 不改 RTT 顶部会话 tabs、不改 Commander 终端主区。
- 不改各面板内部业务逻辑、硬件调用或数据源。

## 当前取证与锚点

- `src/layouts/MainLayout.tsx`
  - 全局侧栏/日志状态：第 98–105 行；
  - 快捷键 `Ctrl+J`：第 128–132 行；
  - 全局日志区：第 171–177、345–358 行；
  - 页面路由 keep-alive：第 143–169、320–343 行。
- `src/pages/zone/index.tsx`：底部 dock 状态与 UI 在第 134–142、333–388 行；ESP 对应 `src/pages/zone/esp/index.tsx` 第 126–134、334–389 行。
- `src/pages/monitor/index.tsx`：底部 Watch 面板在第 552–572 行；状态 `watchHeight` 在第 63–64、384–386 行。
- `src/components/GlobalLogConsole.tsx`：全局日志区容器（第 78–101 行）；`LogConsole` 标题当前为“日志”（第 84 行）。
- `src/components/LogConsole.tsx`：`ResizeHandle`（第 185–268 行）。

## 目标行为

### 底部 tab 规则

- tab 顺序：内置 `输出` 永远最前；页面额外 tabs 按上面定义追加。
- 每个页面独立保存 `{ open, height, activeTab }`（步骤 01 契约）；进入页面恢复该页面上次状态，默认值按步骤 01 表。
- 所有 tab 内容保持挂载；切换 tab 仅 CSS 隐藏，不销毁 xterm/调试订阅/滚动位置。
- `输出` 的内容由当前活跃页面的 `WorkbenchBottomPanel` 渲染；隐藏的常驻页面（Commander/Zone）不重复渲染 `OutputPanel`（日志数据在全局 store，不会因切换页面丢失）。
- 面板关闭时不显示底部拖拽条；打开后恢复上次高度和 tab。

### 页面主内容与底部面板的层叠

- `WorkbenchPage` 的页面主内容列：`flex flex-col min-h-0`；上方页面内容 `min-h-0 flex-1`，下方 `WorkbenchBottomPanel`。
- 对 Zone/ESP Zone：外层 `WorkbenchPage` 的 children 仍是现有页面根（先保留左右 dock），但底部 dock 从页面内移除，避免出现两个底部面板；后续步骤只迁移其左右 dock。
- 对 Monitor：`WorkbenchPage` 的 children 保留现有 `waveform + ChannelPanel` 区域，移除内部 Watch 底部区域；主区 waveform 高度相应变化符合预期。
- 对 Tools/Settings：若页面根节点没有 `h-full`，接入 `WorkbenchPage` 时需要让页面内容在剩余高度内正常布局（只改外层容器，不改业务内容）。

## 实施顺序

1. 移除 `MainLayout` 的全局日志区与相关状态/快捷键绑定，保持 `Ctrl+J` 通过 layout store 切换当前页面底部面板。
2. 在 `src/pages/zone/{index,esp/index}.tsx` 接入 `WorkbenchPage` 并迁移底部 tabs；验证每个 tab 状态保持。
3. 在 Monitor 接入 `WorkbenchPage` 并迁移 Watch tab。
4. 给其余页面接入 `WorkbenchPage`（仅 `输出` tab），包括 Tools/Settings。
5. 同步 `TitleBar` 的 `[面板]` 状态与图标（仅有状态/图标随页面切换更新的改动，不做步骤 03 的导航栏按钮改动）。
6. 回归并更新本步骤记录。

## 验证

- `npm run typecheck`、`npm test -- --run`、`npm run build` 通过。
- Electron 隔离启动（`--user-data-dir` 临时目录）：
  - 所有页面默认底部状态符合表：Flash/Commander/RTT/Tools/Settings 折叠；Monitor 打开且选中 Watch；Zone/ESP Zone 打开且选中 Console。
  - 任意页面 `[面板]` / `Ctrl+J` 能打开/收起底部面板；`输出` tab 可见、可筛选/清空/显示调试日志；可见标题为“输出”。
  - Zone：切换 Console/Call Stack/Watch/Memory/BreakPoints，面板状态保持；Watch 中触发“查看内存”能切到 Memory tab。
  - Monitor：Watch tab 保持波形/游标测量/变量状态；折叠再打开恢复高度。
  - 切换页面再回来：各页面底部状态独立、keep-alive 的 Commander/Zone 内容不丢；Zone 不再出现旧底部 dock。
  - 页面中没有重复底部面板/重复拖拽条；1200×800 与 900×600 无水平溢出。
- 已知中间态：页面左右配置栏仍保留在页面内，步骤 03 起迁移。

## 回滚

恢复 `MainLayout` 全局日志区与旧 `logOpen/logHeight`；恢复 Zone/Monitor 原底部 dock 代码；移除各页 `WorkbenchPage` 包装；layout store 回退到步骤 01 前的旧字段或保留新字段但不使用（按提交边界选择）。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-02 / lead |
| typecheck/test/build | 通过（当时 27 个测试文件 / 132 项测试） |
| Electron 页面检查 | 隔离 `--user-data-dir` 实测：Flash/Commander/RTT 底部默认折叠且只有 `输出`；Monitor 默认打开 `Watch`（180px，输出+Watch 两 tab）；Zone 默认打开 `Console`（220px，输出/Console/Call Stack/Watch/Memory/BreakPoints 六 tab）；底部状态按页面独立；日志标题已改为 `输出` |
| 遗留/中间态 | 页面原有右侧配置栏/左右 dock 此时仍保留，步骤 03–06 逐页迁移；`输出` 成为所有页面的内置 tab |
