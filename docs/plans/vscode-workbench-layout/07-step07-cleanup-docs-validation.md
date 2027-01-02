# 步骤 07 — 清理、文档与全量回归

> 状态：已完成（2027-01-02）。依赖：步骤 01–06 完成。
> 目标：清理迁移后的废弃代码与状态，更新 UI/架构文档，完成全页面、主题、尺寸与 keep-alive 回归；为硬件相关验收如实标注状态。

## 范围

1. **废弃代码清理**
   - 全仓搜索并清理已不再使用的页面级右侧栏/旧左侧 dock/旧底部 dock 代码路径（`sidebarWidth`、`dockWidth`、`sourceWidth`、`dockHeight`、`bottomLeftRatio`、旧 `bottomTab`、旧 `ResizeHandle` 包装等，按实际搜索结果处理，不误删仍被页面内部使用的 ResizeHandle）。
   - 清理/调整未使用的 import、常量（`SIDEBAR_DEFAULT_WIDTH` 等）、旧 `InspectorDock` 外层容器，以及只在旧布局使用的样式（如有）。
   - 保留 `src/components/ui/sidebar.tsx`（仍是全局导航侧栏），不要误删。
   - 整理 TitleBar i18n 键：左侧导航开关与右侧页面视图栏的文案分开；确认 `Ctrl+B` 仍对应导航栏开关，`Ctrl+J` 对应面板，`Ctrl+Alt+B` 对应 AI 侧栏。
2. **文档更新**
   - 更新 [docs/rule/ui-rules.md](../../rule/ui-rules.md)：补充/替换右侧边栏章节规则为“左侧页面视图栏 + 底部 multi-tab 面板 + Output + 全局导航折叠/页面视图展开”的工作台规范；保留 AI 侧栏规范（现有 §6.5）并按新布局调整引用。
   - 更新 [docs/tech/architecture.md](../../tech/architecture.md)（如其中描述了 `MainLayout` 布局/侧栏/底部日志结构）与 [AGENTS.md](../../../AGENTS.md) 中与布局相关的描述（仅必要处，保持简短）。
   - 更新本计划 README 的步骤状态与各步骤记录；写清哪些验证在无硬件环境完成、哪些待设备。
3. **全量回归**
   - 运行 `npm run typecheck`、`npm test -- --run`、`npm run build`；记录测试文件/数量并与基线（26 文件 / 126 测试）对比。
   - Electron 隔离 `--user-data-dir` 回归：所有页面、浅/暗主题、1200×800 与最小 900×600、默认状态、折叠/拖拽、快捷键、keep-alive、AI 侧栏。
   - 检查用户可见文案中不再有失效的“右侧边栏/右侧配置栏/日志”表述。
4. **计划收尾**
   - 更新本计划目录各步骤记录；不自动 commit/push（按用户要求本计划章节不提交 PR；后续实施时按当时用户指令与 git-workflow 处理）。

## 不做

- 不借清理之机重构业务逻辑、改后端 API/硬件调用、升级框架或依赖。
- 不改 AI 侧栏功能语义、不改 RTT/Commander/Zone 面板内部功能。
- 不处理发布/打包/签名/跨平台（除非单独计划）。

## 当前取证与锚点

- UI 规则：`docs/rule/ui-rules.md` §6.4（右侧边栏 Section 规范）、§6.5（AI 侧栏）及标题栏/布局相关章节。
- 架构文档：`docs/tech/architecture.md`、`docs/tech/modules.md` 中 Layout/页面结构描述。
- 计划本目录：各步骤 `记录` 表与 `README.md` 状态。
- 测试基线：26 文件 / 126 测试（`main` 当前状态，实施后以实际为准）。

## 验收清单

### 自动检查

- [x] `npm run typecheck` 通过
- [x] `npm test -- --run` 通过，测试文件/数量不下降（27 文件 / 131 项，基线 26 / 126）
- [x] `npm run build` 通过

### Electron 全页回归

- [x] 全局导航：默认窄图标栏（折叠）；`[应用]` 左侧开关按钮可展开/折叠；展开/折叠图标状态正确；`Ctrl+B` 同步；设备连接/断开不再自动切换。
- [x] 页面视图栏：默认展开；`[主侧栏]` 状态/图标同步；按页面独立宽度/展开分组；分组原位折叠、多展开；Tools/Settings 上 `[主侧栏]` 置灰禁用。
- [x] 底部面板：`输出`（原日志）可见可用；页面 tabs 与默认状态符合确认表；`[面板]`/`Ctrl+J`/拖拽正常（双击折叠已按后续用户要求移除）；tab 切换保持状态；无重复底部面板。
- [x] 逐页：Flash ARM/ESP、Commander、RTT、Monitor、Zone ARM/ESP、Tools（Fault/Map/Number/Checksum）、Settings，默认布局与新结构一致；无旧右侧配置栏/InspectorDock。
- [x] keep-alive：Zone/ESP Zone/Commander 切换页面再回来，终端/源码/调试/配置/底部 tab 状态保持。
- [x] 窗口/主题：1200×800 与 900×600 无溢出/关键操作不遮挡；浅色/暗色对比正常。
- [x] AI 侧栏：默认隐藏；打开/关闭独立于页面视图栏与底部面板；`Ctrl+Alt+B` 正常。
- [x] 控制台无新增 error/warning（环境既有 warning 如后端未运行另记）。

### 待用户/硬件验收

- [ ] 真实探针/设备下的 Flash、Commander、RTT、Monitor、Zone/ESP Zone 业务功能回归（如无设备，明确标注“待验收”，不以无硬件结果冒充通过）。

## 回滚

本步只清理和改文档；如清理误删代码按步骤 01–06 的提交边界回滚相关文件。文档更新可单独 revert。业务回滚按各步骤的回滚说明执行。

## 记录

| 项 | 结果 |
|---|---|
| 日期/执行者 | 2027-01-02 / lead |
| typecheck/test/build | `npm run typecheck` 通过；`npm test -- --run` 27 文件 / 131 项全部通过（基线 26 / 126）；`npm run build` 通过 |
| Electron 全页/主题/尺寸回归 | 2027-01-02 隔离 `--user-data-dir`：浅色 1200×800 全部路由（Zone/Flash/Commander/RTT/Monitor/Tools×4/Settings）默认布局、分组、底部 tabs 与无横向溢出通过；暗色 1200×800 Zone/Flash/Monitor 与暗色 900×600 全路由通过（`body` rgb(10,10,10)/rgb(245,245,245)，侧栏 rgb(20,20,20)）；浅色 900×600 Zone/Flash/Settings 通过。实测 AI 默认宽 0、`Ctrl+Alt+B` 开 360/关 0 且不改变页面视图栏(440)与底部面板(220)；`Ctrl+B` 只切导航 56↔224；`Ctrl+J` 在 Flash 打开 200/关闭 0 且 Zone 保持 220；Tools×4/Settings 的页面视图栏按钮 disabled（title“当前页面没有左侧视图”）且无 aside；Zone 分组展开切页保持；Commander xterm 切页后为同一实例；页面视图栏拖拽 288→338 并持久化、双击折叠/按钮恢复；底部面板拖拽 200→240 并持久化；所有 tab 切换内容保持挂载。控制台仅有环境既有错误（后端未启动导致 `fetchCommands` 失败）与 Electron 既有 CSP warning，无新增渲染/运行时异常 |
| 真实设备验收（待验收/通过） | **待验收**：本次隔离环境没有随包后端、探针或 ESP 设备；Flash 烧录/擦除、Commander 命令执行、RTT 启停收发、Monitor 采样/变量/波形、Zone/ESP Zone 调试会话、寄存器/外设/反汇编/内存/断点/调用栈等业务结果未实测，不冒充通过 |
| 文档更新 | 更新 `docs/rule/ui-rules.md`（§6.1 顶层布局、§6.4 左栏/底部面板规范、§6.5 AI 侧栏、§7.4 WorkbenchSection、检查清单）；`docs/tech/architecture.md` 增加工作台布局与结构；`AGENTS.md` 更新 UI 规则；`README.md`、`docs/tech/modules.md`、`docs/guide/{monitor,rtt-viewer,flash}.md` 更新布局描述；本计划 README 与各步骤记录/状态已更新 |
| 清理/Git 状态 | 删除 layout store 旧 `sidebarOpen/logOpen/logHeight` 字段、action 与读取/持久化逻辑，重命名 `BOTTOM_PANEL_DEFAULT_HEIGHT`/`clampBottomPanelHeight` 并更新测试；清理 `CommandSidebar` 未使用 imports、`REF_*` 常量与旧拖拽；清理页面残留旧 dock 代码/状态、全局日志区过时注释与 ResizeHandle 文案；历史计划目录保持原文；工作分支 `feat/vscode-workbench-layout` 分步提交，计划文档随实现分支携带（未单独 PR），feature 分支 PR/合并按 git-workflow 后续处理、不自动合并 |
| 后续统一默认宽度（2027-01-02） | 用户要求各页左侧视图默认宽度一致：新增 `DEFAULT_PAGE_SIDEBAR_WIDTH = 288`，用于 Flash ARM/ESP、Commander、RTT、Monitor、Zone ARM/ESP；`npm run typecheck`、27 文件 / 132 测试、`npm run build` 通过；Electron 实测各页默认均 288px，Zone 拖拽后的自定义宽度独立保存且不影响 Monitor 默认 288px，900×600 无横向溢出 |
| 后续交互与默认配色（2027-01-02） | 用户要求移除主侧栏、底部面板、AI 侧栏拖拽条的双击隐藏功能，并让终端配色默认 One：移除 `ResizeHandle` 的 `onToggle/expanded` 与双击处理（三类拖拽条只调尺寸）；忽略旧版 `slate-light` 默认值的迁移覆盖，保留其他旧版显式主题选择；补充 `terminal-themes.test.ts`；`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 验证双击三类拖拽条不改变显隐、标题栏与快捷键仍正常、终端默认/旧默认值迁移均显示 One |
| 后续粗分隔条（2027-01-02） | 上一轮纯白背景/1px 边框改动先由提交 `824810e` 还原；随后按用户确认的截图式分隔实现：标题栏/状态栏保持；工作区画布改中性浅灰 `--workbench-gutter: #ededed`，全局导航/页面视图栏/主内容/底部面板/AI 侧栏使用 `rounded-md` 白色面板，面板之间为 4px 实心浅灰间隙；工作区内 `--background` 跟随 `--card`，Monitor 波形区域改 `bg-card`，`ResizeHandle` 改为 4px 透明拖拽条（hover 提示）；更新 UI 规则和本计划记录；`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测 1200×800 与 900×600 各面板白色圆角 6px、间隔 4px、间隙色 `rgb(237,237,237)`，标题栏/状态栏不变，拖拽调宽正常 |
| 后续底色与留白（2027-01-02） | 用户确认：标题栏、状态栏、工作区画布统一为中性浅灰 `--workbench-gutter: #ededed`，顶栏/底栏去掉 1px 分隔线；工作区加 `p-1`（4px）四周留白，白色圆角面板四边（含窗口左右、顶栏/底栏之间）及彼此之间均为 4px 浅灰间隙；AI 侧栏头部去掉 `border-b`、底部输入区去掉 `border-t`；标题栏四个面板开关仅激活项有浅色圆角底（浅色 `bg-background` #fafafa，暗色 `bg-accent`）；清理 `--statusbar-border`；更新 UI 规则与计划记录；`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测 1200×800 与 900×600 外间隙与内间隙均 4px、顶/底栏/画布同色无边框、面板白色圆角 6px、AI 侧栏三段无边框、激活开关浅底/未激活透明 |
| 后续栏位配色与按钮底色（2027-01-02） | 用户要求顶部/底部栏与背景形成轻微差异、激活开关不用白色底，并移除导航头部区域的分隔线：新增 `--workbench-chrome`（浅色 #f5f5f5、暗色 #0f0f0f）供标题栏/状态栏使用，画布保持 `--workbench-gutter`（#ededed/#0a0a0a）；激活开关改用 `bg-gutter` 浅灰底（不是白色），未激活透明、hover `bg-gutter/70`；移除 `SidebarHeader` 的 `border-b`；移除未使用的 `--statusbar` 背景变量；`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测顶/底栏 `rgb(245,245,245)`、画布 `rgb(237,237,237)`、激活按钮 `rgb(237,237,237)`、未激活透明，导航头部无分隔线，AI 侧栏三段无边框 |
| 后续圆角顶底栏与透明按钮（2027-01-02） | 用户要求顶部/底部栏也用圆角，且开关按钮不要有独立底色、与顶部栏一致：根容器改 `bg-gutter p-1`，工作区行与状态栏 `mt-1`；标题栏、状态栏改 `rounded-md` 并保持 4px 外间隙；四个面板开关改 `bg-transparent`（与顶部栏 `bg-chrome` 一致），仅以图标填充/深浅表示激活，hover 才有 `bg-gutter/50`；更新 UI 规则与计划记录；`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测顶栏/状态栏圆角 6px、与窗口及面板间隙 4px，顶/底栏 `rgb(245,245,245)`、画布 `rgb(237,237,237)`、所有开关默认背景透明 |
| 后续开关图标颜色（2027-01-02） | 用户要求图标和填充颜色与顶部菜单栏一致：四个面板开关去掉 hover 底色（始终 `bg-transparent`），图标描边与激活填充统一为 `text-muted-foreground`（与顶部栏“应用”菜单/窗口图标同色），hover 才转 `text-foreground`；激活状态仅由填充/空心表达；更新 UI 规则与计划记录；`typecheck`、28 文件 / 135 测试、`build` 通过；Electron 实测四个开关默认背景透明、菜单/图标/填充均 `rgb(107,107,107)`，hover 背景透明、图标 `rgb(10,10,10)` |
