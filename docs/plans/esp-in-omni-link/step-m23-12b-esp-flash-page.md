# step-m23-12b：现有 Flash 页面接入 ESP（CDC/esptool、无独立页面）

> 状态（2026-12-29）：**已实施并通过功能/UI/实机验收，含用户反馈修订，待用户检查（CDC-only Flash 首版）**。用户确认“未连接时显示空就行，其他按你建议进行”；前置 `step-m23-12a` 已提交（`omni-link` `3422137`、记录 `042a723f`）。首次实现/验证见 §7（含并发租约解除后的全部操作实机通过）；用户 15:40 反馈后的修订（ESP 连接后自动进入导航第一项 Flash；补齐 Device Memory 标签/+ 菜单/空状态；Read Back 写入 Device Memory）见 **§8（最终状态）**。
> 依据：`step-m23-12` Phase 3B/3C、D14/D39/D42；用户 2026-12-29 要求“ESP 不支持的操作隐藏就好，不用在界面特别说明”，UART-only ESP 因硬件不足已延后（backlog §7）。本卡首版只覆盖 ESP32-S3 内置 USB Serial/JTAG 控制器的 **CDC(COM)+esptool** 烧录路径；USB-JTAG/OpenOCD 留给后续 Debug 页面。

## 1. 范围与交付

- 交付：在**现有 OMNI Link Flash 页面**中增加 ESP 分支/控制器，复用同一页面路由、工具栏、文件 Tab/Hex 查看器、结果/日志与信息栏布局；ARM 设备选中时原 Flash 页面和 `flash.store` 行为不变。**不新增路由/页面/独立壳**。
- 路由/导航：`/flash` 从 ARM-only 门控改为 **ARM + ESP 均可用**（ESP 选中且已通过连接配置识别后，侧栏出现 Flash；Zone/Commander/RTT/Monitor 对 ESP 仍隐藏）。
- 设备来源：只使用当前活动设备的连接状态与数据，不把 ESP 数据写入 ARM `probe.store`；ESP 通道来自既有 `/api/esp/channels` + 当前 `/info`（chip/MAC/flash 信息）。
- **ESP 首版 Flash 路径（用户 2026-12-29 讨论方向）**：统一走内置 USB Serial/JTAG 控制器的 **CDC(COM) 功能 + esptool**；Flash 页面**不增加 USB-JTAG transport 选择器**。USB-JTAG/OpenOCD 主要用于后续 Debug 页面的在线调试（halt/run/step/断点/寄存器/内存）。它是另一条硬件功能通道，`program_esp` 也能烧录，但官方 ESP OpenOCD 脚本没有独立 verify/erase/read 命令；本卡不在 Flasher 暴露部分 JTAG 能力。
- 本步不做：UART 桥通道（无测试硬件，延后）；ESP Serial/Commander/Debug/RTT/Monitor 页面；`omni-link-esp` 退役；ARM 原 Flash 行为改动；新后端协议（后端已有 `/api/esp/{uid}/flash/*` 与 `/reset`，若发现缺字段另行记录并先改计划）。

### 1.1 操作能力矩阵（首版，CDC/esptool）

| Flash 页面操作 | ESP + USB Serial/JTAG 的 CDC(COM) / esptool | 处理 |
|---|---|---|
| Program（`verify=false`） | ✅ `/flash/program` | 保留 |
| Program & Verify | ✅ `/flash/program` `verify=true` | 保留 |
| Verify（单独） | ✅ `/flash/verify` | 保留 |
| Erase Chip | ✅ `/flash/erase type=chip` | 保留 Erase Chip |
| Erase Sectors / 按扇区 | 后端无扇区表，不支持 | **隐藏**（首版不显示 Sectors 菜单） |
| Read Back Entire Chip | ✅ `/flash/read`（需要芯片 Flash 容量） | **首版做** |
| Read Back Range | ✅ `/flash/read`（address + size） | **首版做** |
| Read Back Sectors | 无扇区表 | **隐藏** |
| Start App | ✅ `/reset {run:true}` | ESP 分支按钮改名为 **Reset Run**（复位并运行） |
| Reset | ✅ `/reset {run:false}` | 保留；实现时需实机/后端确认 CDC 下 `run=false` 语义符合“Reset”，否则调整或隐藏 |
| Check Blank | 后端无 ESP blank-check API | **隐藏** |
| Compare / 比较视图、RAM/RTT 类功能 | 当前不在首版范围 | **隐藏/不在首版** |

- **隐藏规则**：不支持的 ESP 操作直接不渲染对应按钮/菜单项，不做灰色禁用，也不加“暂不支持”说明文字（遵循用户要求）。ARM 下原按钮集合不变。
- **数据/地址（用户已确认）**：ESP 首版 **`.bin` only**，配偏移地址（默认 `0x000000`，非 ARM 的 `0x08000000`）；`.hex`/`.elf` 自动转换后置，首版不暴露这些文件类型。地址输入/文件 Tab 的数据模型复用现有 File/Hex 组件的方式见 §3。
- **进度**：ESP REST 当前返回最终结果和 `duration_ms`，没有 websocket 进度事件。ESP 分支只显示忙碌状态和最终结果/耗时，不伪造百分比；是否能做阶段进度留待后续后端支持。
- **信息栏（回答“第 5 点显示在哪里”）**：位置是 **Flash 页面右侧信息栏**（ARM 现在显示“设备信息/Flash 信息/扇区网格”的右侧 `InfoPanel`，可调宽/折叠）。ESP 选中且已连接（`/info` 已返回）时该栏只显示 ESP 字段：`芯片`（如 `ESP32-S3`）、`端口`（COM15）、`MAC`（完整）、`USB 模式`、`厂商`、`Flash 容量/制造商/型号`。**未连接时整栏为空**（不显示芯片/端口/MAC 或占位文字；用户 2026-12-29 确认）；不显示 ARM 的 Core/Device ID/RAM/扇区网格。ARM 选中时原 `InfoPanel` 不变。

## 2. 归属/方案对照

| 维度 | 现状（ARM Flash） | ESP 现状 | 处理 |
|---|---|---|---|
| 页面与路由 | `/flash` 仅 ARM（`src/pages/flash/index.tsx` 约 280 行）；按钮读 `probe.store.selectedUid`/`isConnected`；`MainLayout` 把 `/flash` 列为 ARM-only | ESP 已有 flash REST API + `src/services/esp.ts`（仅 channels/info）；无 Flash UI | 同一 `/flash` 路由按 `activeKind` 分支；ARM 代码路径不变；ESP 新增独立控制器/store + 视图，更新路由门控允许 ESP |
| 状态/Store | `stores/flash.store.ts` 约 887 行，深度耦合 ARM `flashService`、`probe.store`、扇区/WebSocket 进度 | 无 ESP flash store | 新 `espFlash.store.ts`（独立状态：busy/result/log/tab 选项/只读信息；不含 transport 选择）；**不给 ARM flash.store 增加 ESP 分支**，避免回归；共享展示组件尽量 props 化，不复制整个页面壳 |
| API | `services/flash.service.ts` → link `/api/probes/{uid}/flash/*` + WS | 后端 esp `/api/esp/{uid}/flash/{program,verify,erase,read}`、`/reset`；`transport` 默认 `"cdc"`（esptool） | `src/services/esp.ts` 增加 program/verify/erase/read/reset 客户端，调用 esp 端口，固定/默认 `transport=cdc`（或不传）；不修改 ARM flash service |
| 文件/地址 | `flash.store.openFileTab` 支持 bin/hex/elf 解析、Bin 地址弹窗、sector 选择 | esptool `write-flash` 接收文件路径 + 地址；当前示例固件 `omni.bin` | 复用文件对话框/Hex 展示纯展示层；ESP 首版仅 `.bin`，默认地址 0x000000；`.hex/.elf` 过滤/不提供 |
| 能力门控 | 按钮只看 `isConnected/busy` | esptool/CDC 支持 program/verify/erase/read/reset；无扇区表/blank-check | ESP 控制器只渲染上表支持项；扇区/Check Blank/Compare 等不渲染；ARM 无影响 |
| 后端/协议 | 不修改 | program/verify/erase/read/reset endpoints 已存在；JTAG 仅 program+reset，独立 verify/erase/read 返回 501 | 本步只做前端适配；不新增 HTTP 字段，不改后端；JTAG Flasher 后置 |

## 3. 实施顺序（确认后）

1. 把 `device-routes`/`MainLayout` 的 `/flash` 允许到 ESP；补路由单测（ESP 下 Flash 可见，Zone/Commander/RTT/Monitor 仍隐藏；ARM 六项不变）。
2. 扩展 `src/services/esp.ts`：program/verify/erase/read/reset（固定 CDC/esptool 参数，不提供 JTAG transport 选择）；新增 `src/stores/espFlash.store.ts`（独立状态，调用 `useEspStore`/`useDeviceSelection`；busy/result/log/tab 状态；错误原文本地展示）。
3. 页面视图：在同一 `pages/flash/index.tsx` 顶层按 `activeKind` 分支；ARM 分支保持现有 `FlashPage` 逻辑（可抽成不改行为的子组件），ESP 分支复用同款工具栏按钮/下拉、文件列表/Hex 查看器和信息栏样式，只渲染首版支持操作。
4. 能力/数据接入：`/info` 提供 chip/MAC/flash 大小；Program/Verify/Erase Chip/Read Back(Entire Chip+Range)/Reset Run/Reset 映射到 ESP service；无进度事件时显示忙碌态与最终结果；`Start App` 在 ESP 分支改名 `Reset Run`；隐藏扇区网格/Erase Sectors/Read Sectors/Check Blank/Compare。
5. 单测 + typecheck/build → COM15 实机（先用只读/备份策略确认，再烧写已有 console 固件）：Program & Verify、单独 Verify、Erase Chip、Read Back Entire Chip + Range、Reset Run、Reset；确认不支持的按钮不渲染；ARM 原页面/回归测试不变。用户检查后回填 records 并提交。

## 4. 验收

- 命令：`npm run typecheck`；`npm test`；`npm run build`；真机运行安装包或隔离源码实例（不干扰用户 dev 实例）。
- 预期：ESP 活动并已连接后 `/flash` 可见可进入；ESP 分支只渲染已支持操作（Program/Program&Verify/Verify/Erase Chip/Read Back Entire Chip+Range/Reset Run/Reset 等按本卡矩阵）；Program & Verify 成功（返回 bytes/duration/verified 与 `/info` 一致）、Verify、Erase Chip、Read Back、Reset 正常；扇区网格/Erase Sectors/Read Sectors/Check Blank/Compare 不渲染；ARM 活动时原工具栏、信息栏、扇区选择、Program/Verify 等服务调用保持原样；控制台无错误。
- 行为证据：实机操作结果（`/api/esp/*` 返回 bytes/duration/verified）、UI 截图/DOM 断言、`espFlash` store 单元测试、原有 42 项测试结果；写入 `records.md`。
- 未验证/阻塞：UART-only ESP 延后；ESP USB-JTAG Flasher 与 Debug 页面另立 step；ARM 实板烧录不改（如需回归按原 HIL 流程另行安排）。

## 5. 风险与回滚

| 风险 | 处理 |
|---|---|
| 修改共享 FlashPage 回归 ARM | ARM 分支不改语义/store；新增独立 `espFlash.store`；保留现有 `flash.store` 测试 + 补充 ESP 分支单测；实机 ARM 只读回归或至少 UI/DOM 回归 |
| 把 ESP 做成“假进度”/假能力 | 无进度事件用忙碌态+最终结果；按矩阵只渲染支持操作；不显示灰色不支持按钮 |
| 固件/地址误用 ARM 默认 | ESP 分支 `.bin` only、默认 offset 0x000000；Bin 地址弹窗独立默认值；实机用 `examples/basic/console` 的 `omni.bin` 验证 |
| `Reset`（run=false）在 CDC 下语义不清 | 实现前核对后端 `reset` 实际行为并在实机验证；不满足“复位停止”则先只保留 `Reset Run` |
| 目标租约冲突 | 调用 ESP API 的 409/错误原文显示在页面/通知；不自动重试、不杀其他 owner |
| USB-JTAG 范围 | 首版不接入 Flash 页 transport；保留后端已有 debug/jtag 能力给 Debug 页面，不在此卡改后端 |

- 回滚：删除新 ESP flash 服务/store/视图并恢复 `MainLayout`/`device-routes` 的 `/flash` 门控即可回到当前状态；不改后端/CLI/数据库，不影响 ARM 原文件。

## 6. 已确认决策（2026-12-29）

- **Flash 首版 transport**：用户确认按建议统一走 USB Serial/JTAG 控制器 CDC(COM)/esptool，Flash 页不设 USB-JTAG 选项；USB-JTAG/OpenOCD 留给后续 Debug 页面（Debug 必须用 JTAG）。
- **Read Back**：首版做 `Entire Chip` + `Range`；`Sectors` 隐藏。
- **文件类型**：首版 `.bin` only。
- **按钮**：ESP 分支 `Start App` 改为 `Reset Run`（`/reset {run:true}`）；现有 `Reset` 保留（`run:false`）。
- **右侧信息栏**：**未连接时整栏为空**（用户最终确认）；连接后显示芯片/端口/完整 MAC/USB 模式/厂商，以及 Flash 容量/制造商/型号（详见 §1）。
- **不支持项**：直接隐藏，不加说明/禁用态。

## 7. 实施与验证结果（2026-12-29）

> 本节记录首次实现及反馈前证据；用户反馈后的最终行为、测试数与安装包以 §8 为准（例如 Read Back 不再新建 readback tab，而是写入 Device Memory；tests 增至 48；最新安装包 hash 见 §8）。

- **代码（omni-link，未提交）**：
  - `src/stores/espFlash.store.ts`（新增）：独立 ESP Flash tab/操作 store；`programEsp/verifyEsp/eraseEspChip/readEspFlash/resetEsp` 调用；`.bin` 打开/地址弹窗；Read Back 整片/范围生成 readback tab；`Reset Run`→`/reset run=true`、`Reset`→`run=false`；busy/通知/结果；未连接整栏为空由 `EspFlashInfoPanel` 处理。
  - `src/services/esp.ts` + `src/shared/esp.ts`：新增 ESP program/verify/erase/read/reset 客户端与 `EspFlashResult`，固定 CDC/esptool（不提供 JTAG Flash transport 选择）。
  - `src/pages/flash/index.tsx`：按 `activeKind` 分流 `<ArmFlashPage/>` 原逻辑与 `<EspFlashView/>`；ARM 原 `FlashPage` 迁入 `ArmFlashPage` 不改行为。
  - `src/pages/flash/esp/EspFlashView.tsx`、`EspFlashInfoPanel.tsx`、`EspBinAddressDialog.tsx`、`EspReadBackRangeDialog.tsx`（新增）：复用 HexToolbar/HexViewer/工具条样式；仅渲染 Program/Program & Verify/Erase/Verify/Read Back(Entire Chip+Range)/Reset Run/Reset；隐藏 Erase Sectors/Read Sectors/Check Blank/Compare/Fill/Start App（无禁用说明）；无 transport 选择器。
  - `src/lib/device-routes.ts`、`src/layouts/MainLayout.tsx` 及测试：`isArmOnlyDeviceRoute` → `isEspHiddenRoute`，`/flash` 对 ESP 开放；`/zone,/commander,/rtt,/monitor` 仍对 ESP 隐藏。
  - `src/stores/espFlash.store.test.ts`（新增 5 项）。
- **命令验证**：`npm run typecheck` 通过；`npm test` **10 files / 47 tests passed**；`npm run build`、`pwsh ./build.ps1` 通过。最终安装包 `OMNI Link-0.5.19-x64-setup.exe`：**501,778,309 B / 478.53 MiB**，SHA-256 **`B266DBC63FE0F459659E6D87D5010C299F57CACE0818136E725B779B87B751E9`**（2026-12-29 15:18:52，未提交）。
- **UI/实机（独立 `--user-data-dir`，不干扰用户/其他会话）**：
  - 未连接 ESP 选中：导航出现 `#/flash` + `#/settings`；进入 Flash 后工具栏为 Program/Erase/Verify/Read Back/Reset Run/Reset；右侧信息栏为空（无设备信息/Flash 信息）；`esp-flash-disconnected.png`。
  - 连接 ESP（`/info`）后：右侧显示 `ESP32-S3 / COM15 / D8:3B:DA:A0:5B:68 / USB-Serial/JTAG / Espressif / 16MB / ef / 4018`；无 ARM 字段；页面无 `Erase Sectors`、`Check Blank`、`Start App`、`USB-JTAG` 文案；Read Back 菜单仅 `Entire Chip`、`Range...`，Range 对话框范围 `0x00000000 - 0x00FFFFFF`、16MB（`esp-flash-connected.png`、`esp-flash-file.png`）。
  - 通过原生文件对话框选择 `omni.bin`（`.bin` filter），偏移弹窗默认 `0x000000`，加载 54.7 KB；工具栏按钮正常；Save As/hex 显示正常（`esp-flash-file.png`）。
  - **Program & Verify（CDC/esptool）实机成功**：提示“编程并校验完成 / 写入 54.7 KB · 耗时 2.42s · 已校验”（`esp-flash-programmed.png`）；**Verify 单独操作实机成功**（观测到“校验完成”通知）。
  - **并发调试租约冲突（已解除）**：首次点击 Reset Run 时曾被后端 409 拒绝并原样弹出“无法停止占用目标的调试会话: 目标 esp-usb-jtag:com15 正被 esp (pid 15112, jtag-debug) 占用”（另一会话 `step-m23-16` 的调试测试持有 COM15 target lease，PID 随后变化）。按规则未抢锁、未杀其他会话，只记录阻塞并先做 ARM 回归/构建。待租约释放后，用**最终构建**在独立实例从空状态重新走完整流程，**全部成功**：`Reset Run`、`Reset`、`Read Back Range 0x0..0xFF`（读回 256 B，1.75 s，生成 readback tab，见 `final-esp-flash-readback-range.png`）、`Read Back Entire Chip`（16MB 整片读回成功，生成 16.00 MB readback tab）、`Erase Chip`、Erase 后 `Program & Verify` 恢复固件（写入 54.7 KB，2.03 s，已校验）、再次 `Reset Run`；最终 `tmp/m2312a-e2e/esp-flash-hardware2-results.json` `passed=true`、`consoleErrors=[]`。之前的 409 证明租约冲突错误原文可正确显示，不会误报成功。
  - **ARM 回归**：通过连接配置切回 CMSIS-DAP 后，`#/flash` 显示原 ARM 页面（`Start App`、`Check Blank`、Device Memory、设备信息等；`Reset Run` 消失），导航恢复 6 项；console errors 0；`arm-flash-restored.png`、`flash-arm-regression.json`。
- **最终状态**：计划内 ESP CDC/esptool 操作（Program、Program & Verify、Verify、Erase Chip、Read Back Entire Chip + Range、Reset Run、Reset）、UI 能力隐藏、信息栏空/连接后显示、ARM 回归均通过；待用户检查 UI/交互；**未提交**。UART-only 延后；Debug/Serial/Commander 不在本卡。

## 8. 用户反馈修订（2026-12-29 15:40）与最终状态

- **用户反馈**：
  1. 现在有 Flash 页了，连接 ESP32 设备后应导航到排在第一的页面。
  2. ESP32 的 Flash 页少了 ARM 页的这些内容（截图）：`+` 菜单 `Open File...` / `New Device Memory`、默认 `Device Memory` 标签、空状态 `Device Memory / 点击 Read Back 读取设备 Flash 内容`。
  3. 质问“Flash 页面的有些组件不是复用的吗？”——首次实现只复用了 `HexToolbar/HexViewer` 与样式，`FilePanel/TabBar` 等深度耦合 ARM `flash.store`/`probe.store`，因此 ESP 分支自建了简化壳，漏掉上述 Device Memory 交互；本次补齐。
- **修订实现（omni-link 未提交）**：
  - `src/components/ConnectionConfigDialog.tsx`：`handleEspConnect` 成功后 `navigate('/flash', { replace: true })`；从任意页连接 ESP 后直接进入 Flash（`/settings → /flash` 已验证）。
  - `src/stores/espFlash.store.ts`：`kind` 从 `file|readback` 改为 `file|device`；初始默认一个不可关闭的 `Device Memory`（地址 0x000000、无数据）；新增 `addDeviceTab()`（`Device Memory 2`…，均不可关闭第一个）；`closeTab` 保护首 Device Memory 标签；Read Back 写入当前活动 Device Memory（若当前是文件则选第一个 Device Memory，没有则新建），不再新增一次性 readback 标签；操作前 loading、成功后填 data/baseAddress/size 并重置 viewer 状态，失败清 loading；Program/Verify 只在文件 tab 可用。
  - `src/pages/flash/esp/EspFlashView.tsx`：`+` 改为下拉菜单（`Open File...` → `.bin` 文件选择/偏移；`New Device Memory` → 新标签）；标签使用 `Cpu`（device）/`FileText`（file）；第一个 Device Memory 不显示关闭 X；无数据 Device Memory 显示 Cpu 图标、标签名、`点击 Read Back 读取设备 Flash 内容`；带数据后显示同一套 HexToolbar/HexViewer/Save As。
  - `src/stores/espFlash.store.test.ts`：新增/调整 Device Memory 初始、保护、不可关闭、Read Back 写入活动 Device Memory、Range 更新等断言；测试数 **48**。
- **验证（最终构建/当前工作树）**：
  - `npm run typecheck` 通过；`npm test` **10 files / 48 tests passed**；`npm run build` 通过；`pwsh ./build.ps1 -ArtifactsDir <tmp 0.70.0> ` 通过（因并发 `step-m23-16` 正在把 `omni-cli/dist/release` 制品升到 0.71.0，而 omni-link lock 仍为 0.70.0；用原始 `OMNI-CLI-0.70.0-x64-setup.exe` + 同版 bundles 临时清单构建，未改 lock/CLI）。
  - 最终安装包 `OMNI Link-0.5.19-x64-setup.exe`：**503,835,039 B / 480.49 MiB**，SHA-256 **`B5A8C89C520153E3DF4EA514617573A11A31A3C1D66B4188D58344E89468897A`**（2026-12-29 15:52:14，CLI 0.70.0 + link 1.0.1/protocol 2 + esp 0.3.0/protocol 1；未提交）。
  - UI 隔离实例 `flash-feedback-e2e.mjs` → `esp-flash-feedback-results.json`：`passed=true`、`consoleErrors=[]`。初始 ARM `#/zone` 六项导航；打开连接配置选 ESP 后 `#/settings`，点“确认并连接”成功后 **自动 `#/flash`**，导航 `[#/flash,#/settings]`；默认 `Device Memory` 标签 + 空状态提示显示；`+` 菜单为 `["Open File...", "New Device Memory"]`；`New Device Memory` 生成 `["Device Memory","Device Memory 2"]`；选择第一标签并 Read Back Range `0x0..0xFF` 成功后仍只有两个标签、数据填入当前 Device Memory（256 B），空状态消失，通知“按范围读回完成”；截图 `feedback-esp-flash-device-memory.png`、`feedback-esp-flash-readback-in-device-memory.png`。
  - 首次实现时的全部硬件操作（Program&Verify、Verify、Erase Chip、Read Back Entire Chip+Range、Reset Run、Reset）已通过并见 §7；修订只改标签/读数目标与连接后跳转，`npm test` 重新通过。当前最终目标已恢复 console 固件并运行。
- **最终遗留**：用户检查新 UI/交互；未提交；UART-only ESP 延后；Debug/Serial/Commander 不在本卡；并发会话的 `step-m23-16` 文件/CLI/changes 未触碰。
