# 步骤 06 — Zone / ESP Zone 左栏迁移

> 状态：已完成（2027-01-02）。依赖：步骤 02 的底部多 tab 面板（已迁移 Zone 底部 tabs）、步骤 03–05 的页面视图栏与各页迁移经验。
> 目标：把 Zone（ARM）与 Zone（ESP）原有的左侧手风琴（Source Files/Functions/Memory Usage）和右侧 `InspectorDock`（Disassembly/Registers/Core Peripherals/Peripherals）合并进页面左侧视图栏；主区只保留 SourceView（及顶部工具栏）；底部面板已在步骤 02 统一。右侧不再有页面 dock。

## 范围

1. **页面框架**
   - `src/pages/zone/index.tsx`（ARM）使用 `WorkbenchPage pageId="zone-arm"`；
   - `src/pages/zone/esp/index.tsx`（ESP）使用 `WorkbenchPage pageId="zone-esp"`；
   - 左侧视图栏分组固定顺序（用户确认）：
     1. `Source Files`
     2. `Functions`
     3. `Memory Usage`
     4. `Disassembly`
     5. `Registers`
     6. `Core Peripherals`
     7. `Peripherals`
   - 默认展开：`Source Files` 与 `Disassembly`；其余默认折叠；均为原位折叠、多组可同时展开；
   - 默认宽度 440px；ARM/ESP 使用各自 pageId 独立保存宽度与展开分组；
   - 所有 7 个分组的内容组件始终挂载，折叠时仅隐藏，避免重新拉取数据/丢失展开状态或滚动状态。
2. **合并原左右 dock**
   - 删除右侧 InspectorDock 容器、宽度状态（`dockWidth`）、拖拽处理（`handleDockResize/handleToggleDock`）与右侧 `ResizeHandle`；
   - 删除左侧 dock 容器、`sourceWidth`、`handleSourceResize/handleToggleSource` 与左侧 `ResizeHandle`；
   - `InspectorDock` 当前内部自带四个展开 section（Disassembly/Registers/Core Peripherals/Peripherals）；重构为可由 `WorkbenchSection` 承载的独立分组内容（或拆出对应内容组件），保持寄存器/外设/内存等内部状态与订阅；
   - 原左侧手风琴的 Source Files/Functions/Memory Usage 三个内容组件直接迁入对应 `WorkbenchSection`；
   - 保持 `InspectorDock`/`MemoryPanel` 现有数据源、`uid`/`connected`（ESP `panelsConnected`）语义不变。
3. **主区**
   - 主区只保留原 `SourceView`；原顶部 `Toolbar`（ARM `Toolbar`、ESP `EspDebugToolbar`）移到主内容列顶部（位于 `SourceView` 上方），不放在左侧视图栏内；
   - 主区不再有右侧 dock/左侧 dock；宽度由 `WorkbenchPage` 的 `pageSidebarOpen/pageSidebarWidths` 控制。
4. **底部面板**
   - 步骤 02 已把底部 tabs 接入 `WorkbenchBottomPanel`：
     `输出`、`Console`、`Call Stack`、`Watch`、`Memory`、`BreakPoints`；
     默认 `{ open: true, height: 220, activeTab: 'console' }`；
   - 本步只做以下收尾/确认：
     - 删除 Zone 页面中残留的 `dockHeight`、`bottomLeftRatio`、`bottomTab`、`bottomLeftRatio` 拖拽与底部 `ResizeHandle`（若步骤 02 尚未完全删除）；
     - `WatchPanel` → `onShowMemory` 仍能切到 `Memory` tab；
     - 所有 tab 内容持续挂载；`ConsoleDock` 的终端/输入状态保留；
     - 原有底部 `Console` 固定在左、右侧 tab 的左右分栏形式不再保留（统一为单 tab 内容区）。
5. **页面 keep-alive 和路由态**
   - Zone/ESP Zone 仍由 `MainLayout` 懒加载并 keep-alive；只有当前激活页面/设备分支的 `WorkbenchPage` 参与可见内容，隐藏页面不把过期视图覆盖到当前页面；
   - Page id 随设备分支为 `zone-arm` / `zone-esp`，宽度、展开分组、底部状态互相独立；切换设备类型不串状态；
   - 原 `SourceViewLazy`、ESP 的懒加载路径不变。
6. **可访问性与工具栏**
   - Zone 顶部工具栏按钮的禁用态/连接逻辑不变；移动位置后确认 `Toolbar` 不遮挡 SourceView、无溢出。
   - 自定义分组标题/图标/折叠箭头采用 `WorkbenchSection` 统一样式。

## 不做

- 不改 Zone/ESP Zone 的调试命令、寄存器/外设/内存/断点/监视/调用栈/反汇编的数据获取与业务逻辑。
- 不迁移 Zone 之外的页面（步骤 03–05 已完成）。
- 不改底部面板的通用实现（若发现需要通用调整，回到步骤 02 的共享组件修复，而不是在 Zone 内复制一套）。
- 不改 AI 侧栏、全局导航侧栏、后端或硬件。

## 当前取证与锚点

- ARM Zone：`src/pages/zone/index.tsx`
  - `SOURCE_PANEL_DEFAULT=300`、`DOCK_DEFAULT_WIDTH=440`（第 24–28 行）；
  - `sourceWidth`/`dockWidth`/`dockHeight`（第 131–135 行）、`expandedLeft`/`bottomTab`（第 140–142 行）；
  - 左侧手风琴第 278–306 行；右侧 InspectorDock 第 315–329 行；底部 dock 第 332–388 行；
  - `Toolbar` 在第 276 行；`SourceView` 在第 309–313 行。
- ESP Zone：`src/pages/zone/esp/index.tsx`
  - `SOURCE_PANEL_DEFAULT=300`、`DOCK_DEFAULT_WIDTH=440`（第 23–26 行）；
  - 对应状态在第 123–134 行；左侧第 279–307 行；右侧第 316–330 行；底部第 333–389 行。
- 内容组件：
  - 左栏：`SourceFilesPanel`、`FunctionsPanel`、`MemoryUsagePanel`（ARM/ESP 各一份）；
  - 右栏：`InspectorDock`（内部 sections：disasm/registers/coreperipheral/peripherals）、`MemoryPanel` 等；
  - 底部：`ConsoleDock`、`CallStackPanel`、`WatchPanel`、`MemoryPanel`、`BreakPointsPanel`。
- `src/pages/zone/styles` 若存在旧 dock 样式，清理时只删除不再使用的部分（以实际文件为准）。

## 目标行为

- Zone 页面默认（`pageSidebarOpen=true`）：
  - 全局窄导航栏 56px + 左侧视图栏 440px + 主区 SourceView + 底部 Console 220px + 右侧 AI 隐藏；
  - 左侧 7 组按固定顺序排列，Source Files 与 Disassembly 展开，其余折叠；
  - 所有分组内容保持挂载，切换折叠/展开不重新请求数据、不丢内部状态。
- 点击任意分组标题原位展开/折叠，多组可同时展开；折叠的分组保持在原位，不沉底。
- 拖动左侧视图栏右边缘可调整宽度（当前统一默认 288px）；双击折叠/展开已按后续用户要求移除；右上 `[主侧栏]` 与图标状态同步。
- 底部 tabs：`输出`、`Console`、`Call Stack`、`Watch`、`Memory`、`BreakPoints`；默认 `Console`；各面板状态保持；`Watch` 的“查看内存”跳转 Memory tab。
- 切换 Zone ARM ↔ ESP（设备类型切换）后，两套页面状态独立，不把 ARM 面板状态带入 ESP 或反之。
- 切换页面（例如 Zone → Flash → Zone）后，Zone 的源码视图、分组展开、面板内部状态、底部 tabs 与终端状态保持。

## 实施顺序

1. 先核对步骤 02 已接入的底部 tabs 在 Zone 两页是否完整、无残留旧底部 dock；若步骤 02 未清干净，先完成底部清理。
2. 抽取/改造 `InspectorDock` 各 section 内容为独立的可嵌入分组内容；保留 ARM/ESP 版本差异。
3. 改 ARM Zone：`WorkbenchPage pageId="zone-arm"`，接入 7 组左栏，删左右 dock；移动 Toolbar 到主区顶部；测试。
4. 改 ESP Zone：同样处理；确认 `panelsConnected` 等 props 传递正确。
5. 更新 `workbench-pages` 元数据（`zone-arm/zone-esp` 默认宽度、默认展开分组、底部默认）；确认 `[主侧栏]` 可用。
6. 运行 typecheck/test/build；Electron 隔离逐项回归；记录无硬件/硬件验收状态。

## 验证

- 自动检查：`npm run typecheck`、`npm test -- --run`、`npm run build` 通过；测试基线不下降。
- Electron 隔离启动（`--user-data-dir` 临时目录，1200×800 与 900×600，浅/暗色）：
  - ARM Zone 与 ESP Zone 各进入一次：左侧 7 组顺序正确；默认仅 Source Files + Disassembly 展开；原位折叠/多展开；内容挂载无重复请求迹象（查看面板内部状态保持）。
  - 分别展开/折叠所有 7 组；展开寄存器/外设/反汇编/内存/源码文件/函数/内存占用并滚动；切换折叠后状态保留。
  - 底部：默认打开 Console 220px；切换 Output/Call Stack/Watch/Memory/BreakPoints；Watch→Memory 跳转正常；所有面板保持挂载；无旧左右分栏。
  - 主区 SourceView 与工具栏（ARM/ESP）可用；无右侧 InspectorDock、无左侧旧 dock、无重复拖拽条。
  - 切换页面再回来：Zone（ARM/ESP）keep-alive 状态保留；切设备类型不串状态。
  - `[主侧栏]`/宽度/折叠状态独立于全局导航与 AI 侧栏；`Ctrl+B` 仍只切全局导航。
  - 无新增 console error/warning；无横向溢出；AI 侧栏仍默认隐藏且可开关。
- 真实硬件调试功能（连接会话、运行/暂停、反汇编、寄存器、外设、断点、调用栈）按设备可用性验收；无硬件时验证默认/禁用/空状态。

## 回滚

恢复两页原有左右 dock 状态/组件/`ResizeHandle`/容器与底部结构（按步骤 02/06 各自提交边界回滚）；移除 `WorkbenchPage` 左栏配置与 `zone-*` 元数据 `hasPageSidebar`；恢复原 Toolbar 位置；步骤 03–05 其他页面不受影响。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-02 / lead |
| typecheck/test/build | 通过（当时 27 个测试文件 / 132 项测试） |
| ARM Zone 检查 | 左栏 440px，7 组顺序 Source Files/Functions/Memory Usage/Disassembly/Registers/Core Peripherals/Peripherals；默认仅 Source Files 与 Disassembly 展开；全展开时 7 组共享剩余高度，折叠项仅 `hidden`（DOM/内容保留）；主区仅有 Toolbar + SourceView；原左右 dock 与状态已删除；底部 Console 220px、6 tabs 挂载；切页后展开状态保持；900×600 下左栏钳制到 405px、无横向溢出 |
| ESP Zone 检查 | 以临时把默认 `activeKind` 设为 `esp` 的隔离构建验证后恢复源码：`zone-esp` 左栏 440px、7 组顺序/默认展开/原位折叠与 ARM 一致；底部 Console 220px、6 tabs；切页保持；900×600 下左栏 405px、无横向溢出；切换临时构建期间还确认 `flash-esp` 左栏 288px |
| 遗留/待设备验证 | 无 ESP 调试器/ARM 探针，真实调试会话、源码/反汇编、寄存器、外设、内存、断点、调用栈、Watch→Memory 跳转的业务数据待设备验收；仅验证默认/空/禁用状态与结构 |
| 后续默认宽度 | 2027-01-02 用户要求各页默认宽度一致：Zone ARM/ESP 默认由 440px 改为 288px（`DEFAULT_PAGE_SIDEBAR_WIDTH`）；上述 440px 仅为当时步骤实现记录，手动拖拽后的宽度仍按 `zone-arm`/`zone-esp` 独立保存 |
