# 步骤 03 — 导航栏与标题栏切换 + Flash 页面左栏

> 状态：已完成（2027-01-02）。依赖：步骤 01 的布局 store/共享组件、步骤 02 的 `WorkbenchPage` 接入。
> 目标：全局导航侧栏默认折叠为现有 `Sidebar` 的窄图标栏，恢复 `[应用]` 左侧导航栏开关按钮；右上 `[主侧栏]` 改为控制页面左侧视图栏；先把 Flash（ARM/ESP）的右侧 InfoPanel 迁到页面左栏，作为左栏迁移第一个样板。

## 范围

### 全局导航侧栏

1. 保留现有 `Sidebar`/`SidebarProvider` 组件与展开布局（Logo、DeviceSwitcher、页面导航、工具子菜单、设置），展开 `w-56`、折叠 `w-14`。
2. 默认 **折叠**：layout store `navSidebarOpen` 默认 `false`；首次打开应用显示窄图标栏。
3. **删除设备连接状态触发的自动折叠/展开**（`MainLayout` 第 90–110 行的 `isConnected` 相关 `useEffect`）：导航侧栏状态只由用户显式切换并持久化，不再随探针/ESP 连接变化。
4. DeviceSwitcher 保留在现有 `SidebarHeader` 位置，使用它的 `collapsed={!effectiveSidebarOpen}` 既有折叠图标态；不搬去新栏。
5. 恢复 **`[应用]` 左侧的导航栏开关按钮**（PR #43 的步骤 01 移除的那颗）：
   - 位于 TitleBar 最左侧、`[应用]` 菜单按钮之前；
   - 点击切换 `navSidebarOpen`（窄图标栏 ↔ 完整导航侧栏）；
   - 使用 `PanelStateIcon` 同款左侧窄条填充/空心图标，展开时填充、折叠时空心；带 `aria-label`/`title`/`aria-pressed` 动态状态；
   - `Ctrl+B` 保持切换全局导航侧栏（沿用旧行为），不影响页面左侧视图栏。
6. 更新 TitleBar i18n：左侧导航按钮沿用 `titlebar.collapseSidebar/expandSidebar`（可加“导航栏”措辞调整）；`[主侧栏]` 使用新的页面视图栏文案（如 `titlebar.collapsePageSidebar/expandPageSidebar`），避免两个按钮共用同一个 key。

### 右上 `[主侧栏]` 与页面左侧视图栏

7. TitleBar 右侧第一按钮 `[主侧栏]` 不再控制全局导航侧栏，改为控制页面左侧视图栏 `pageSidebarOpen`：
   - 默认 `pageSidebarOpen=true`（页面视图栏默认展开）；
   - 图标按页面视图栏开关显示填充/空心；
   - 当前页面无页面视图栏（Tools/Settings，以及尚未迁移的页面）时按钮 `disabled`、图标与文案仍保持可读，`title` 提示当前页面无左侧视图；`Ctrl+B` 不作用于页面视图栏（本计划不新增其快捷键）。
8. `WorkbenchPage` 开始渲染 `WorkbenchSidebar`：
   - 页面传入 `sidebar` 配置与分组内容；默认展开、按页面宽度持久化、右侧 `ResizeHandle` 拖拽；
   - 分组原位折叠、多分组可同时展开，内容挂载隐藏；折叠状态保存到 `pageSidebarSections[pageId]`；
   - 页面无 `sidebar` 配置时不渲染，不出现拖拽条。
9. 在 `src/lib/workbench-pages.ts` 的页面元数据中为已迁移页面标记 `hasPageSidebar=true`，供 `MainLayout`/TitleBar 判断 `[主侧栏]` 是否可用及底部状态；未迁移页面暂时为 `false`（已知中间态）。

### Flash（ARM / ESP）迁移

10. `src/pages/flash/index.tsx`：
    - 使用 `WorkbenchPage pageId="flash-arm"` 包裹页面主区（工具栏/文件区保留在主区），传入左侧 `sidebar` 配置；
    - 分组：`设备信息`、`Flash 信息`，默认全部展开；宽度默认 288px；
    - 将 `InfoPanel` 的 `PanelSection` 内容接入 `WorkbenchSection`（可把 `InfoPanel` 拆/改造成分组内容组件，保留现有数据读取、扇区选择与事件）；
    - 删除本地 `sidebarWidth`、`handleSidebarResize`、`handleSidebarToggle`、右侧 `ResizeHandle` 与右侧 dock 容器；页面右侧不再有 InfoPanel。
11. `src/pages/flash/esp/EspFlashView.tsx`：
    - 使用 `WorkbenchPage pageId="flash-esp"`；
    - 分组：`设备信息`、`Flash 信息`、`分区信息`，默认全部展开；宽度默认 288px；
    - 同样迁移 `EspFlashInfoPanel`；删除本地右侧栏状态/拖拽条/容器。
12. Flash 页的页面主区保持现有工具栏与文件/设备主面板布局；`WorkbenchPage` 左栏默认展开后主区宽度相应变窄，需确认 1200/900 窗口不溢出、文件列表与按钮可见可操作。
13. 页面根结构改造后确认 Flash 页在 keep-alive 之外的正常路由切换行为不变（非 keep-alive 页面允许卸载/重挂载，业务 store 不丢已有状态）。

## 不做

- 不迁移 Commander、RTT、Monitor、Zone 的左右侧栏（步骤 04–06；这些页面本步仍保留旧右侧栏，且 `[主侧栏]` 暂时禁用）。
- 不改任何面板内部业务逻辑、Flash 烧录 API、设备选择流程。
- 不改 AI 侧栏、底部面板规则（步骤 02 已完成）。
- 不改全局导航 `Sidebar` 的视觉/折叠动画，只改默认值、自动行为与开关入口。

## 当前取证与锚点

- `src/components/layout/TitleBar.tsx`
  - `PanelStateIcon`：第 18–54 行左右（步骤 02 后按实际行号）；左侧 `[应用]` 菜单按钮；右侧三个按钮在 `ml-auto` 区域；
  - 旧 `sidebarOpen/onToggleSidebar` 当前对应全局导航侧栏，需要拆分出 `navSidebarOpen` 与 `pageSidebarOpen` 两套 props/回调。
- `src/layouts/MainLayout.tsx`
  - 自动折叠 effect：第 90–110 行（删除）；
  - `SidebarProvider`/`Sidebar` 结构：第 192–298 行（保留，默认关闭）；
  - `Ctrl+B` 效果：第 119–141 行（继续切 `navSidebarOpen`）；
  - `AiSidebar` 保持第 360 行独立列。
- Flash：
  - `src/pages/flash/index.tsx`：`SIDEBAR_DEFAULT_WIDTH=288` 第 43 行、`sidebarWidth` 第 89 行、右侧区第 219–231 行；
  - `src/pages/flash/esp/EspFlashView.tsx`：`SIDEBAR_DEFAULT_WIDTH=288` 第 49 行、`sidebarWidth` 第 88 行、右侧区第 446–458 行；
  - 内容组件：`src/pages/flash/components/InfoPanel.tsx`（`PanelSection`：设备信息/Flash 信息）、`src/pages/flash/esp/EspFlashInfoPanel.tsx`（设备信息/Flash 信息/分区信息）。
- `src/components/ui/sidebar.tsx`：`w-56 / w-14` 与折叠图标态。

## 实施顺序

1. layout store 已含 `navSidebarOpen/pageSidebarOpen`（步骤 01）；MainLayout 去掉自动折叠 effect，默认折叠导航；确定 `Ctrl+B` 只切导航。
2. TitleBar：恢复 `[应用]` 左侧导航按钮（`PanelStateIcon side="left"`），拆出页面视图栏按钮；调整 i18n；新增 `sidebarAvailable`（或等价）prop 控制禁用态。
3. `WorkbenchPage`/`WorkbenchSidebar` 接入页面 sidebar 配置；`[主侧栏]` 状态接入 layout store；实现分组展开状态持久化。
4. 迁移 Flash ARM（InfoPanel → 左栏分组、删本地右侧栏），再迁移 Flash ESP；保持主区业务组件不变。
5. 页面元数据标记 Flash 两页 `hasPageSidebar=true`；更新计划记录。

## 验证

- `npm run typecheck`、`npm test -- --run`、`npm run build` 通过；新增/更新的 layout store 测试覆盖导航默认折叠、不随连接状态变化、页面视图栏默认展开、页面独立宽度/分组状态。
- Electron 隔离启动：
  - 首次启动：全局导航是 56px 窄图标栏；`[应用]` 左侧有导航栏开关按钮，点击展开为完整侧栏、再点折叠；展开时图标填充/折叠时空心；`Ctrl+B` 同步状态；连接/断开设备不再自动改变导航栏。
- 默认 `[主侧栏]` 为开启态（填充），页面视图栏在 Flash 页展开；点击 `[主侧栏]` 折叠/恢复，宽度可拖拽；双击把手折叠/恢复已按后续用户要求移除；刷新后状态保持。
  - Flash ARM：左侧 `设备信息`/`Flash 信息` 两组默认展开、可原位独立折叠、可多组同时展开；无右侧 InfoPanel；主区文件/设备/烧录操作可用。
  - Flash ESP：三组顺序与默认展开正确；分区信息显示正常；无右侧栏。
  - Tools/Settings 的 `[主侧栏]` 置灰禁用；Commander/RTT/Monitor/Zone 本步仍保留原右侧栏且 `[主侧栏]` 禁用（记录已知中间态）。
  - 页面切换/主题/1200×800 与 900×600 无横向溢出；控制台无新增 error。
- 无硬件时仅验证布局与状态；Flash 硬件烧录回归按设备可用性另记。

## 回滚

恢复 `MainLayout` 自动折叠 effect 与旧 `sidebarOpen` 默认值；移除 TitleBar 左侧恢复的导航按钮与页面视图栏按钮拆分；移除 `WorkbenchPage` 的 `sidebar` 渲染；恢复 Flash/ESP Flash 本地右侧栏状态、`ResizeHandle` 与 `InfoPanel` 接入；保持步骤 02 的底部面板不受影响。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-02 / lead |
| typecheck/test/build | 通过（当时 27 个测试文件 / 132 项测试） |
| Electron 导航/标题栏检查 | 默认导航 56px；`[应用]` 左侧开关可展开到 224px；`Ctrl+B` 只切全局导航；右上 `[主侧栏]` 控制页面视图栏且与图标/`aria-pressed` 同步；Tools/Settings 最终确认 `[主侧栏]` 置灰禁用（title 为“当前页面没有左侧视图”）；页面视图栏按钮/开关不改变底部面板与 AI 侧栏 |
| Flash ARM/ESP 检查 | Flash ARM 左栏默认 288px、设备信息与 Flash 信息均展开、右侧栏已删除；步骤 06 的临时 ESP 默认构建回归确认 `flash-esp` 左栏 288px 且页面视图栏可用 |
| 已知中间态/遗留 | Commander/RTT/Monitor/Zone 在本步仍保留原右侧栏且页面视图栏禁用，已分别由步骤 04/05/06 清除；无硬件时 Flash 烧录/读写功能待设备验收 |
