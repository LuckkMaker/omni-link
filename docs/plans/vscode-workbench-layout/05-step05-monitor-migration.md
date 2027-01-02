# 步骤 05 — Monitor 左栏迁移

> 状态：已完成（2027-01-02）。依赖：步骤 03 的页面视图栏机制、步骤 04 的简单页迁移经验。
> 目标：把 Monitor 右侧 `ChannelPanel` 迁到页面左侧视图栏；底部 `Watch` 已在步骤 02 并入统一底部面板；波形主区保持不变。

## 范围

1. `src/pages/monitor/index.tsx` 使用 `WorkbenchPage pageId="monitor"`：
   - 左侧分组（从上到下）：`采样控制`、`目标设备控制`、`采样配置`、`变量列表`；
   - 默认全部展开；左栏默认宽度 360px；原位折叠、多分组可同时展开；
   - `ChannelPanel` 重构为可嵌入 `WorkbenchSection` 的分组内容，保留全部 props 与内部逻辑（ELF 加载、RTT/HSS/RTT+ 模式、采样率、变量增删/读写、导出/清空/全览、设备控制等）；
   - 删除本地 `sidebarWidth`、`handleSidebarResize`、`handleSidebarToggle`、右侧 `ResizeHandle`、右侧 dock 容器；
   - 主区（波形图、cursor measure、空状态提示）保持现有实现，不再被右侧栏挤压；
   - `Watch` 底部 tab 与默认打开状态已在步骤 02 处理，本步只确认/回归，不重复实现。
2. 修正文案：
   - `src/pages/monitor/index.tsx` 中的“在右侧边栏加载 ELF 文件并选择变量”等用户可见提示改为“在左侧视图栏加载 ELF 文件并选择变量”（搜索确认没有遗漏）。
   - 其余页面/组件中指向“右侧边栏”的注释/提示按本步骤范围一并修正（只限 Monitor 范围或通用组件文案；Commander 注释可在清理步骤统一）。
3. `workbench-pages` 元数据标记 `monitor` 的 `hasPageSidebar=true`、默认宽度 360、默认分组、底部默认保持 `{ open:true, height:180, activeTab:'watch' }`。

## 不做

- 不迁移 Zone/ESP Zone（步骤 06）。
- 不改 Monitor 采样协议、RTT/HSS/RTT+ 逻辑、变量读写、后端接口。
- 不改波形图渲染算法、游标测量、历史加载/导出 CSV、WatchPanel 内部逻辑（只改它的外层容器归属和 `onCollapse` 行为已在步骤 02 处理）。
- 不改变 Monitor 底部 `Watch` tab 的默认打开/选中/高度（步骤 02 已定）。

## 当前取证与锚点

- `src/pages/monitor/index.tsx`
  - `SIDEBAR_DEFAULT_WIDTH = 360` 第 15–16 行；
  - `sidebarWidth` 第 63 行；右侧栏第 575–600 行（ChannelPanel）；
  - 底部 Watch 面板第 552–572 行（步骤 02 已迁移）；
  - 文案“在右侧边栏…”第 269、470 行。
- `src/pages/monitor/components/ChannelPanel.tsx`
  - 顶层分组：`采样控制`（约 649）、`目标设备控制`（约 696）、`采样配置`（约 732）、`变量列表`（约 864）；
  - 组件 props 第 66 行起。

## 目标行为

- 打开 Monitor 时页面视图栏默认展开（`pageSidebarOpen=true`），左栏宽 360px（可拖拽、按 `monitor` 独立记忆）；四组默认全部展开，可原位独立折叠，内容保持挂载（变量列表滚动、ELF 状态不丢）。
- 主区波形图占满剩余宽度；波形区空状态提示指向左侧视图栏。
- `Watch` 底部 tab 仍默认打开、选中，高度约 180px；折叠/展开与步骤 02 一致。
- 900px 窗口下：全局窄导航栏 56 + 左栏 360 + 主区剩余空间可用；左栏可拖窄/折叠；无横向滚动条；波形图至少可正常显示。
- 与步骤 04 页面的 `[主侧栏]` 状态一致可用。

## 实施顺序

1. 更新 `workbench-pages` 的 `monitor` 元数据。
2. 拆分 `ChannelPanel` 为四个可嵌入分组内容（保留状态、回调、样式尽量不变）。
3. 在 `monitor/index.tsx` 接入 `WorkbenchPage` 左栏，移除右侧栏状态/拖拽条/容器；检查 `watchHeight` 迁移后的残留状态（步骤 02 已移除，确认无引用）。
4. 修正文案；`npm run typecheck`、`npm test -- --run`、`npm run build`；Electron 回归。

## 验证

- 自动检查：`npm run typecheck`、`npm test -- --run`、`npm run build` 通过；测试基线不下降。
- Electron（隔离 `--user-data-dir`，1200×800 与 900×600）：
  - Monitor 左栏四组顺序/默认全展开/原位折叠/多展开正确；宽度 360 可拖拽并持久化；右侧不再有 ChannelPanel。
  - ELF 加载/变量添加删除/模式切换/采样启停/导出清空等入口在左栏内可见可操作（无硬件时验证布局与无连接态，不伪造波形数据）。
  - 波形主区、空状态文案、游标测量区域正常；底部 `Watch` 默认打开、选中、高度 180，切换/折叠/恢复不丢 Watch 状态。
  - `[主侧栏]` 可用且状态同步；`Ctrl+B` 仍只切全局导航。
  - 无新增 console error/warning；主题/尺寸无溢出。
- 真实采样/波形数据回归按设备可用性记录。

## 回滚

恢复 `monitor/index.tsx` 原 `sidebarWidth`/右侧 ResizeHandle/ChannelPanel 右侧容器；移除 `WorkbenchPage` 左栏配置与 `monitor` 元数据 `hasPageSidebar`；恢复“右侧边栏”文案；步骤 02 的底部 Watch tab 可保留或随步骤 02 一起回滚。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-02 / lead |
| typecheck/test/build | 通过（当时 27 个测试文件 / 132 项测试） |
| Electron Monitor 检查 | 左栏 360px，四组默认全部展开（采样控制/目标设备控制/采样配置/变量列表），折叠后内容仍挂载；变量列表使用 `fill` 占满剩余高度并内部滚动；原右侧 ChannelPanel/拖拽状态已删除；底部 Watch 默认打开 180px、两 tab 保持挂载；1200×800 与 900×600 无横向溢出；`Ctrl+B` 只切全局导航；空状态/报错文案改为“左侧视图栏” |
| 遗留/待设备验证 | 无硬件，真实 ELF 加载、变量添加/删除、采样启停、波形/游标、CSV 导出/清空、Watch→Memory 跳转的业务结果待设备验收；`WatchPanel` 的“在内存中查看”跳转已在代码路径保持 |
| 后续默认宽度 | 2027-01-02 用户要求各页默认宽度一致：Monitor 默认由 360px 改为 288px（`DEFAULT_PAGE_SIDEBAR_WIDTH`）；上述 360px 仅为当时步骤实现记录，手动拖拽后的宽度仍按 `monitor` 独立保存 |
