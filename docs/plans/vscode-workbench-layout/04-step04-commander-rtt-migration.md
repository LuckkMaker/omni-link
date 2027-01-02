# 步骤 04 — Commander、RTT 左栏迁移

> 状态：已完成（2027-01-02）。依赖：步骤 03 的 `WorkbenchPage`/`WorkbenchSidebar`/`[主侧栏]` 接入机制与 Flash 样板。
> 目标：把 Commander 的 `CommandSidebar` 与 RTT 的 `ConfigPanel` 从页面右侧迁入页面左侧视图栏，删除两页的本地右侧栏状态与拖拽条；主区终端/输入栏保持不变。

## 范围

1. **Commander**
   - 使用 `WorkbenchPage pageId="commander"` 包裹主区终端；
   - 左侧分组从上到下：
     1. `终端控制`（Clear / Reset）
     2. `路径转换`
     3. `快捷命令`
     4. `命令参考`
   - 默认展开：前三个展开，`命令参考` **默认折叠**（用户确认）；
   - 默认宽度 288px；分组原位折叠、多组可同时展开；
   - `CommandSidebar` 重构为可嵌入 `WorkbenchSection` 的各分组内容（保留 `onRunCommand`、命令列表、连接状态、示例、路径转换逻辑）；
   - `命令参考` 原先内部可拖拽高度（`refHeight`/拖拽分隔条）不再需要独立拖拽；分组内容区改为滚动，避免与 `WorkbenchSidebar` 自身滚动/拖拽冲突（或保留内部高度但需明确不重复滚动；实现时优先统一为分组内容滚动）；
   - 删除 `src/pages/commander/index.tsx` 的 `sidebarWidth`、`handleSidebarResize`、`handleSidebarToggle`、右侧 `ResizeHandle`、右侧 dock 容器；
   - 主区终端（xterm）保持不变，继续由 `MainLayout` keep-alive 常驻。
2. **RTT Viewer**
   - 使用 `WorkbenchPage pageId="rtt"` 包裹主区终端 + 输入栏；
   - 左侧分组从上到下：`会话控制`、`目标设备控制`、`接收配置`、`发送配置`；
   - 默认全部展开；默认宽度 288px；
   - `ConfigPanel` 改为可由 `WorkbenchSection` 承载的分组内容（保留全部 props/回调：`terminalRef`、`onOpenMultiString`、`onToggleDevice`、`onReset`、`coreState` 等）；
   - 删除 `src/pages/rtt/index.tsx` 的 `sidebarWidth`、拖拽处理、右侧 `ResizeHandle`、右侧 dock 容器；
   - `RttTabBar` 仍在主区顶部，不并入底部；`InputBar` 仍在终端下方；`MultiStringDialog` 等弹窗保持。
3. 两页在 `src/lib/workbench-pages.ts` 的元数据中标记 `hasPageSidebar=true`、默认分组/宽度；`[主侧栏]` 在这两页可用。
4. 清理这两页右侧栏迁移后的未使用 import/常量（`SIDEBAR_DEFAULT_WIDTH`、`getSidebarMaxWidth`、`ResizeHandle` 等），不清理其他页面仍在使用的同类代码。

## 不做

- 不迁移 Monitor、Zone（步骤 05/06）。
- 不改终端交互、命令执行、RTT 收发/录制/控制逻辑、命令数据库。
- 不改底部 `输出` 面板（步骤 02 已统一）；不把 Commander 终端或 RTT 终端放入底部 tab。
- 不改 RTT 顶部会话 tab 和输入模式逻辑。

## 当前取证与锚点

- Commander：
  - `src/pages/commander/index.tsx`：`SIDEBAR_DEFAULT_WIDTH=288` 第 14 行、`sidebarWidth` 第 24 行、右侧栏第 224–237 行；
  - `src/pages/commander/components/CommandSidebar.tsx`：顶层结构在 return 第 384 行起——终端控制（约 386–416）、路径转换（约 418–468）、快捷命令（约 470 起）、命令参考（约 661 起）；内部命令参考拖拽高度状态在约 243–320 行。
- RTT：
  - `src/pages/rtt/index.tsx`：`SIDEBAR_DEFAULT_WIDTH=288` 第 16 行、`sidebarWidth` 第 24 行、右侧配置面板第 199–215 行；
  - `src/pages/rtt/components/ConfigPanel.tsx`：会话控制、目标设备控制、接收配置、发送配置（约 490、538、573、657 行）。
- `WorkbenchPage`/`WorkbenchSidebar`（步骤 01/03）：按 `pageId` 读取宽度/展开分组与开关状态。

## 目标行为

- 打开页面时页面视图栏默认展开（`pageSidebarOpen` 全局为 true）；Commander 左栏 288px，RTT 左栏 288px，独立保存宽度与展开的分组 id。
- Commander：
  - 终端控制/路径转换/快捷命令默认显示；命令参考默认折叠；点击分组标题可展开/折叠，且不影响其他分组；
  - 命令参考展开后命令分类列表可滚动；点击命令/示例插入/执行行为不变；
  - 终端区域仍占主区剩余高度；终端与左栏可同时可见（宽屏）；900px 下主区不溢出，终端最小可用宽度通过实际检查确认。
- RTT：
  - 四组全部默认展开，长内容在左栏内滚动；修改配置（模式、通道、HEX、时间戳、定时发送等）即时生效；
  - 终端区域 tab 栏/终端/输入栏布局不变。
- 两页的底部面板仅 `输出`，默认折叠（步骤 02 已设定），不因左栏迁移改变。

## 实施顺序

1. 更新 `workbench-pages` 元数据（Commander/RTT 默认宽度、默认展开分组、`hasPageSidebar=true`）。
2. Commander：把 `CommandSidebar` 拆成可嵌入的分组内容；接入 `WorkbenchPage` 左栏；删除右侧栏本地代码；处理命令参考内部拖拽/滚动。
3. RTT：把 `ConfigPanel` 拆成四个分组内容；接入 `WorkbenchPage` 左栏；删除右侧栏本地代码。
4. `npm run typecheck`、`npm test -- --run`、`npm run build`；Electron 隔离验证两页及与 Flash 的交叉对比。

## 验证

- 自动检查：`npm run typecheck`、`npm test -- --run`、`npm run build` 通过；测试基线不下降。
- Electron（隔离 `--user-data-dir`，1200×800 与 900×600）：
  - Commander：左栏四个分组顺序/默认展开（命令参考折叠）正确；展开命令参考后可滚动、可点击命令/示例；终端命令输入/执行/清屏/重置上下文不退化；右侧不再有 CommandSidebar；页面 keep-alive 切换后终端历史与左栏状态保留。
  - RTT：四个配置分组默认展开、原位可折叠/多展开；会话启动/停止、通道/接收/发送配置、录制/保存/清空、多字符串对话框入口等操作不退化；右侧不再有 ConfigPanel；RTT 顶部会话 tab 与终端不变；左栏宽度与分组状态刷新后保留。
  - `[主侧栏]` 在 Commander/RTT 可用且反映页面视图栏状态；`Ctrl+B` 仍只切换全局导航侧栏，不误切页面视图栏。
  - 浅/暗色；console 无新增 error/warning；页面无横向溢出。
- 无硬件时可验证布局与本地状态；命令执行/RTT 真实收发按设备可用性记录。

## 回滚

恢复两页原有 `sidebarWidth`/右侧 `ResizeHandle`/右侧 dock 代码与 `CommandSidebar`/`ConfigPanel` 单面板形态；移除 `WorkbenchPage` 左栏传入与元数据 `hasPageSidebar` 标记；步骤 02 底部 Output 与步骤 03 Flash/导航改动不受影响。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-02 / lead |
| typecheck/test/build | 通过（当时 27 个测试文件 / 132 项测试） |
| Commander 检查 | 左栏 288px，四组顺序为终端控制/路径转换/快捷命令/命令参考，命令参考默认折叠，其余默认展开；右侧原 dock 与本地拖拽状态已删除；页面视图栏按钮可用；终端 xterm 在切换页面后保持同一实例 |
| RTT 检查 | 左栏 288px，会话控制/目标设备控制/接收配置/发送配置四组均展开；右侧原 dock 与本地宽度状态已删除；页面视图栏按钮可用；顶部会话 tab/主终端保持主区 |
| 遗留/待设备验证 | 无硬件，真实命令执行、RTT 启停/收发/保存、串口配置等业务功能待设备验收；无新增 console error（环境仅有后端未启动导致的既有错误） |
