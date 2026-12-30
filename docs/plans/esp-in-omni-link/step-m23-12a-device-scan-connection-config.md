# step-m23-12a：统一设备扫描与连接配置（ARM 探针 + ESP 通道）

> 状态（2026-12-29）：**已实施（含 2026-12-29 用户复审的布局修订），待用户检查**。首版按 Q1=B、Q2/Q3/Q5 认可、Q4 先连接后页面完成；随后按用户确认（连接配置不设接口/速度，transport 留到 Flasher/Debug 等功能页；目标设备固定显示完整 MAC）修订 ESP 连接配置窗口；类型检查/42 项测试/构建/COM15+ARM 探针桌面回归通过，代码未提交。UART ESP 设备支持待另立 step 讨论。
> 依据：`step-m23-12`（Phase 3B/3C）、D14（能力路由）、D39/D42；用户 2026-12-29 要求删除自行新建的 `/esp` 页面，先单独讨论“设备扫描、连接配置”的适配细节。
> 前置（已在本机工作树，未提交）：D42 的 `link + esp` 双 owner 后端底座（`electron/service-bridge.ts`、`main.ts`/`preload.ts` IPC、`src/services/esp.ts`、lock/installer 纳入 esp bundle）保留；新建的 `/esp` 只读页面、路由/导航、`esp.store`/`useEspBackendStatus` 已删除。尚未产生新的用户可见 ESP 页面。

## 0. 2026-12-29 讨论确认

- **Q1 = B（统一活动设备）**：本步改造既有 `DeviceSwitcher`/`ConnectionConfigDialog` 为统一设备选择（ARM 探针 + ESP 通道）。选中 ESP 后，在尚无 ESP 功能页的当前阶段：**隐藏/禁用 ARM-only 导航项**（Zone、Flash、Commander、RTT Viewer、Monitor），若当前路由属于这些页面则自动转到 Settings；Settings 与离线 Tools 保留。不新建路由/页面/ESP 占位页。选中 ARM 条目后恢复原 ARM 导航与页面。
- **Q2 认可**：ESP “确认并连接”显式调用 `/api/esp/{uid}/info`（esptool 识别）；不保持长占用；失败原文提示、不自动重试；“断开连接”只清 UI 的 ESP 识别状态，不停 esp 后端、不影响 ARM。
- **Q3 认可（按讨论稿推荐）**：本步只读展示 ESP 的 `port/chip/capabilities/transports`；不提供尚无实际作用的 transport 切换下拉（后续 Flasher/Debug 切片再接）。
- **Q4**：先完成连接功能；本步不把 ESP 带入 Zone `mode='start'` 调试会话配置；页面后续单独讨论（候选 Commander 命令页只作为后续讨论，不在本步实现）。
- **Q5 认可**：打开连接配置/手动刷新时同时扫 ARM+ESP；ESP 后端可用时设备扫描每 5s 轮询 channels（弹窗打开期间也持续刷新）；当前 ESP 通道仍在列表则保留选中，消失则清空 info；本步不做跨重启记忆。

## 1. 范围与候选文件

- 交付：在现有 `DeviceSwitcher` 与 `ConnectionConfigDialog` 中适配 ESP：
  - 设备扫描：同一次扫描/刷新同时拿到 ARM 探针（link `/api/probes`）与 ESP 通道（esp `/api/esp/channels`），按来源分组展示；ESP backend 不可用或未发现 ESP 时行为/外观退回当前 ARM 界面。
  - 连接配置：现有 `ConnectionConfigDialog` 对 ESP 显示适配字段（COM 端口、芯片、序列号/能力/transports 摘要等），隐藏 ARM 专用的目标芯片、SWD/JTAG 接口、速度、连接模式与 J-Link 设备名；ARM 选中时显示原表单（不删减、不改变行为）。
  - ESP “确认并连接”走显式 `/api/esp/{uid}/info`（esptool 识别）并展示芯片/Flash 信息；“断开连接”只清除 UI 的 ESP 会话/识别状态，不停止 esp 后端、不影响 ARM。
- 预计涉及文件（待方案确认后再动）：
  - `src/services/esp.ts`（现有通道/识别客户端；按确认的字段补充）
  - `src/stores/esp.store.ts`（新，独立的 ESP 扫描/连接状态；不并入 `probe.store.ts`）
  - `src/hooks/useEspBackendStatus.ts`（新/复用，判断 ESP 服务是否可用）
  - `src/components/layout/DeviceSwitcher.tsx`（侧边栏设备扫描/切换入口；是否合并为单一设备列表取决于待确认模型）
  - `src/components/ConnectionConfigDialog.tsx`（按选中的设备类型分支；可抽出 `EspConnectionFields.tsx`，避免继续膨胀 697 行的 ARM 表单）
  - `src/components/layout/StatusBar.tsx` / `src/layouts/MainLayout.tsx` **仅当**采用统一活动设备模型时，改最小状态展示/导航门控
  - `src/stores/esp.store.test.ts` 及必要的组件渲染测试
  - `debug_plan/records.md`、本 step 与 `step-m23-12` 状态
- **明确不做**：不新增 `/esp` 或其他新路由/新页面；不迁移 Flasher/Serial/Debug/Monitor/RTT/RTOS；不改 ARM 原有页面/服务/store 的连接语义；不退役 `omni-link-esp`；不改 backend/CLI；不在本步做 ESP 写入 Flash 或调试会话。
- 完成标志：用户确认方案后，`npm run typecheck`/`npm test`/`npm run build` 通过；真机 ARM 探针 + ESP COM15 都能在既有扫描/连接配置入口里看到并正确分支；ARM 路径行为与改前一致，原先无 ESP 时外观不变。

## 2. 参考/现状对照

| 维度 | 参照（现状事实） | 本仓现状 | 处理（建议） |
|---|---|---|---|
| ARM 设备扫描 | `probe.store.ts::fetchProbes` → link `/api/probes`，`useProbeWs` 推热插拔；`ConnectionConfigDialog` 用 `probes/selectedUid/pendingTarget/...`；`DeviceSwitcher` 从同一 store 取当前探针 | link 侧扫描与连接状态完整；页面（Zone/Flash/RTT/Monitor/Commander）都绑定 `probe.store.selectedUid` | **不改** `probe.store` 和 ARM 页面的数据绑定；新增独立 ESP store/服务只做 ESP 扫描/配置 |
| ESP 设备扫描/连接 | `omni-link-esp/src/stores/channels.store.ts`：`/api/esp/channels` 刷新、选中；`connect()` 调 `/api/esp/{uid}/info` 后置 `connected=true`；`disconnect()` 只清 UI；`ConnectionConfigDialog.tsx` 用 ESP 下拉+确认/断开 | 新底座已能把 `/api/esp/channels` 暴露给 renderer（`src/services/esp.ts` 已有 `listEspChannels`/`identifyEspChannel`），但无页面/无 store | 复用 ESP 应用的交互语义：显式“确认并连接”才调用 `/info`；断开仅清 UI 状态；ESP service 始终由 app owner 管理 |
| 设备列表展示 | `omni-link-esp` 侧边栏 `DeviceSwitcher` 只列 ESP；现有 `omni-link` 只列 ARM | `omni-link` 的 DeviceSwitcher 仍只显示 ARM 探针；ConnectionConfigDialog 只支持仿真器选择 | 在同一连接配置弹窗里增加来源分组（ARM 调试探针 / ESP 设备）；**是否把侧边栏本身改为统一设备选择器待拍板** |
| 扫描/刷新节奏 | ARM：打开弹窗/状态变化触发 `fetchProbes` + WS；ESP app：进入 layout 先 `refresh` 并每 5s 轮询 | 无 ESP 轮询；连接配置弹窗打开时只调用 `fetchProbes` | 打开连接配置和点击刷新时调用两边；弹窗打开期间每 5s 轮询 ESP channels（或复用 ESP 的状态轮询）；无 ESP backend/通道时隐藏 ESP 分组，不弹错 |
| 连接状态归属 | ARM `probe.state` + `zone` 会话；ESP app store 的 `connected/info` 只是识别结果，不占长租约 | `probe.store` 管 ARM；ESP 没有 UI 状态 | ESP 单独 store 含 `channels/selectedUid/info/loading/identifying/error`；`connect()` 成功=info 返回，失败保留通道并展示后端错误（409/409 等原文）；不自动重试 |
| 连接配置表单 | ARM 697 行弹窗：仿真器/目标/J-Link/接口/速度/连接模式 + `mode='start'` 的 ELF/会话；ESP 旧弹窗只有设备 Select + 确认/断开 | 当前 `mode` 有 `config`（侧边栏）与 `start`（Zone 工具栏调试会话） | 先只让 ESP 出现在 `mode='config'`；`mode='start'` 保持 ARM 既有流程（是否显示 ESP 占位禁用待拍板）。通过 `device.kind` 分支，不改 ARM 字段 |
| 布局/页面能力 | Phase 3 最终目标：单一 OMNI Link，按 kind/capabilities 显示页面；ESP 无 Zone/ARM Debug 能力 | 现有 ARM 页面都直接读 `probe.store.selectedUid` | **本步不接 ESP 页面**；如果侧边栏允许把 ESP 设为活动设备，必须先确定 ARM 页面如何禁用/隔离（见 §4 Q1），否则保持 ARM/ESP 独立入口 |

## 3. 建议实现顺序（待确认后才执行）

1. 补 `esp.store`（扫描/选择/连接=identify/断开/错误）+ 单测；`refresh` 保留仍存在的 selectedUid，否则取首个/空；选中变化清空 `info`/`error`；`disconnect` 只清 `info/connected`。
2. 抽象小的“统一设备选项”只读视图/hook（ARM probes + ESP channels），供弹窗渲染分组；不改 `probe.store` 数据。
3. 改造 `ConnectionConfigDialog`：按设备来源切换表单；ESP 省略 ARM-only 字段，按钮状态/错误/确认逻辑按 ESP 分支；ARM 分支保持现有事件处理与校验逻辑。
4. 适配 `DeviceSwitcher`（按确认后的模型：A 保留原 ARM 入口并增加 ESP 块，或 B 统一设备选择器 + 页面门控）；同步必要状态栏展示。
5. 单测 → typecheck → build → 真机（ARM 探针 + ESP COM15）→ 更新 records/step；把 diff 交给用户检查前不进入下一功能切片。

## 4. 待讨论 / 待拍板（请用户确认）

- **Q1（活动设备模型）**：A. **推荐先做**：保留原 ARM `DeviceSwitcher` 和 ARM 页面完全不变，只在同一侧边栏/同一 `ConnectionConfigDialog` 增加独立的 ESP 设备块与 ESP 连接配置；ESP 连接不改变 ARM 的 `probe.store.selectedUid`，也不改 ARM 页面路由。等第一个 ESP 功能页（如 Flash）接入时，再把侧边栏合并为单一活动设备并做能力门控。B. 本步就合并为单一 `DeviceSwitcher` 活动设备；若选中 ESP，ARM-only 导航项需禁用/隐藏，并决定现有页面显示什么（可能需要在既有布局里加临时提示，不能新建 `/esp` 页面）。两条路对 ARM 页面影响差异很大，请你选 A 或 B。
- **Q2（ESP“连接”的含义）**：推荐与 ESP 应用一致——“确认并连接”才显式调用 `/api/esp/{uid}/info`（esptool 识别，成功后显示芯片/Flash/MAC 并置为已连接；不保持长占用；失败原文提示、不自动重试）；“断开连接”只清 UI 状态，不杀 esp 后端、不断 ARM 探针。是否同意？还是希望选中即视为连接（不点确认不做识别）？
- **Q3（ESP 配置字段/传输方式）**：推荐本步只**只读展示** `port/chip/serial/capabilities/transports`（例如 `cdc` 默认、`usb-jtag` 可用/不可用及原因），不提供尚无实际作用的传输切换开关；`CDC/esptool` 的 identify 只读。是否要在本步就提供“传输方式：CDC/USB-JTAG”下拉（先持久化给后续 Flasher/Debug 用；选 USB-JTAG 不会在本步启动 OpenOCD/GDB）？
- **Q4（`mode='start'` / Zone 调试会话入口）**：本步保持原样（ARM-only，不把 ESP 带进调试会话配置）；若选 Q1-B，ESP 活动时需禁用 Zone/Flash 等 ARM-only 入口，确保不会在 ESP 选中时误操作 ARM 探针。是否按此处理？
- **Q5（扫描节奏与选中记忆）**：推荐打开连接配置/手动刷新时同时扫 ARM+ESP；弹窗打开期间 ESP channels 5s 轮询；若当前 ESP 通道仍在列表则保留选中，通道消失则清空 info；不在本步做跨重启记忆。是否有不同期望？

## 5. 验收（确认后回填实际值）

- 命令：`npm run typecheck`；`npm test`（现有 38 项 + 新增 ESP store/分支测试）；`npm run build`；安装/启动当前 OMNI Link。
- 真机（ARM 探针在线 + ESP32-S3 COM15）：
  - 仅有 ARM/无 esp bundle 时：设备扫描与连接配置界面与当前一致；ESP 分组隐藏；ARM 连接/断开、Zone/Flash/RTT/Monitor 原路径回归通过。
  - ARM+ESP 并存：同一连接配置弹窗出现两个来源分组；选中 ESP 显示 COM15、chip=esp32s3、能力/transports 只读信息；点击“确认并连接”后 `/info` 成功并显示 `ESP32-S3 (QFN56) (revision v0.2)`、`16MB`、`USB-Serial/JTAG`、MAC 等（以实际响应为准）；断开只清 UI，esp 后端仍在；ARM 条目仍是原表单与行为。
  - 无 ESP 设备或服务不可用：空态/隐藏分组、无未处理异常、刷新可恢复；ARM 不受影响。
- 行为证据：真机截图/页面文本、进程/端口（link+esp 各自 owner）、`/api/esp/channels` 与 `/info` 返回、原 `typecheck/test/build` 结果；原始值写 `records.md`。
- 未验证/阻塞：无硬件时 ESP 实机项标阻塞；不包含 Flasher/Serial/Debug 的任何写入或调试验收。

## 6. 风险与回滚

| 风险 | 处理 / 验证 |
|---|---|
| 改共享 `ConnectionConfigDialog` 回归 ARM | 用 `device.kind` 明确分支；ARM 分支逻辑/字段保持原样；保留现有 38 项测试并补 ARM 分支渲染断言；真机 ARM 回归 |
| ESP 扫描报错影响 ARM 界面 | ESP 独立 store；错误只落在 ESP 分组；esp service 不存在/启动失败不弹全局错；A 模型不改 ARM store |
| `/info` 占用目标与其他 owner 冲突 | 仅用户点击确认时调用，展示后端 409/租约错误原文，不自动重试、不杀其他 owner；断开/关闭后不残留长占用 |
| 误把 ESP 当作 ARM 页面输入 | 本步不做 ESP 页面；若选择 B，必须先完成 ARM-only 入口禁用/隔离再放开切换 |
| 状态目录/安装器 | 底座已在前面完成；本步不改 backend 协议。改动未提交，安装包生成物只在构建侧重建 |

- 回滚边界：本步只改渲染层组件/store/测试（以及选定模型下的 MainLayout/StatusBar 条件显示）；回滚这些 UI 改动即可回到当前 ARM 原界面。不涉及 backend bundle/CLI/数据库迁移。

## 7. 用户确认结果

用户回复：1.B、2.认可、3.认可、4.先做完连接功能再考虑页面、5.按建议。按 §0 实施；后续页面（含是否先做 Commander 命令页）另开 step 讨论。

## 8. 实施结果（2026-12-29 已回填）

- **实际改动（均未提交）**：
  - 新增 `src/stores/device.store.ts`（活动设备 `arm|esp`）、`src/stores/esp.store.ts`（独立 ESP 扫描/连接状态）、`src/hooks/useEspBackendStatus.ts`、`src/lib/device-routes.ts`；`src/services/esp.ts` 提供 `listEspChannels`/`identifyEspChannel`。
  - `ConnectionConfigDialog.tsx`：`espAvailable` 时设备下拉分 `ARM 调试探针` / `ESP 设备` 两组；ESP 分支显示串口、芯片、capabilities、只读 transports（CDC 默认、USB-JTAG 可用/原因），隐藏 ARM-only 字段；确认=显式 `connectEsp()`(esptool `/info`)、成功关闭弹窗；失败原文留在弹窗内（`probeError` 不被 5s 轮询清除），断开只清 UI。ARM 选中时原表单与逻辑保持。
  - `DeviceSwitcher.tsx`：随活动设备显示 ARM 探针或 ESP 设备（连接态/COM/芯片摘要）；ESP 后端可用时每 5s 只读扫描 channels（不触发 esptool）；`确认/断开` 按设备族分派。
  - `MainLayout.tsx`：ESP 活动时隐藏 ARM-only 导航（Zone/Flash/Commander/RTT/Monitor），保留 Tools/Settings；访问 ARM-only 路径自动 `replace` 到 `/settings`；ARM 活动时原导航恢复。`StatusBar.tsx`：ESP 活动时显示 ESP Connection/COM/chip/Flash 摘要，原 ARM 状态栏分支保留。
  - 后端未改；保留此前 link+esp owner 底座、IPC 与 installer lock。
- **验证结果**：
  - `omni-link`：`npm run typecheck` 通过；`npm test` **9 files / 42 tests passed**（原 35 + service-bridge 3 + esp.store 3 + device-routes 1；esp.store 中间版曾被删后重写，最终计数为 42）；`npm run build` 与 `pwsh ./build.ps1` 通过。
  - 最终安装包（2026-12-29 12:39 重建）：`OMNI Link-0.5.19-x64-setup.exe` 493,737,644 B / 470.86 MiB / SHA-256 `D77379F9B0EE3C37839BA488E12B220F7C48F54F4E5307FE37795AD8CF4C9ACF`（包含 esp bundle，无新增 ESP 页面）。安装到隔离目录 exit 0；对**已安装包**执行桌面回归通过。
  - 桌面回归（`tmp/m2312a-e2e/full-e2e.mjs` → `ui-results.json`，Electron CDP 操作现有 UI；最终对安装包版本跑）：初始 `#/zone`、ARM 原 6 项导航与 CMSIS-DAP 显示；打开连接配置下拉同时列出 4 个 ARM 探针 + `ESP32-S3 USB Serial/JTAG (COM15)`；选 ESP 后进入 `/settings`、导航只剩 `#/settings`、弹窗显示 COM15/esp32s3/能力/只读 cdc+usb-jtag；点“确认并连接”成功关闭弹窗，状态栏显示 `Connected / ESP · COM15 / ESP32-S3 / 16MB`；强设 `#/zone` 被重定向 `#/settings`；点断开后 `Disconnected` 且 esp 后端仍在；重新选回 CMSIS-DAP 后 ARM 字段和原 6 项导航恢复、Zone 页面恢复；控制台错误 0。截图/文本在 `tmp/m2312a-e2e/{dialog-arm,dialog-esp,esp-connected,arm-zone-restored}.png` 等。
  - 无 esp bundle 回归（临时仅 link store，source Electron）：仅出现 link 后端；初始 ARM 导航/页面不变；连接配置显示“仿真器”标签与原 ARM 字段，无 ESP 字段/分组；关闭后无后端残留。启停期间 owner 进程均为 app 主进程子进程（link/esp 各一），应用退出后均退出。
- **原始记录**：`debug_plan/records.md` 2026-12-29 “M23-12a 设备扫描/连接配置实施与验收” 节。
- **遗留/未验证**：真实 409 目标占用/租约冲突下的 ESP 连接失败 UI 未用另一个 owner 实际制造；单测覆盖 connect failure 状态，代码保留原文到下次用户操作。没有迁移/改造 Flasher/Serial/Debug，也没有停用或删除 `omni-link-esp`。`mode='start'` Zone 调试会话仅保持 ARM 原路径，未在 ESP 下开放。变更未提交、未推送。
- **回滚确认**：本步仅渲染层/store/hooks/测试与引用它们的布局；保留 D42 后端底座。需要完整回退本次功能时删除新增 UI 文件并恢复 `ConnectionConfigDialog`/`DeviceSwitcher`/`StatusBar`/`MainLayout` 即可（此处未单独回滚验证）。

## 9. 用户复审修订（2026-12-29 已确认并实施）

- 布局（已实施）：改用 ARM `ConnectionConfigDialog` 同款顺序/组件——设备下拉、目标设备（整行、Cpu 图标）；**不放连接模式**；删除能力列表、transports 只读列表与连接状态块（保留按钮区与错误提示）。**接口/速度列不放入连接配置**（用户已确认方向：transport 选择留到实际使用它的功能页；本次没有扩后端 transport/baud 参数）。
- 目标设备（2026-12-29 用户确认）：不提供选择；固定显示 `ESP32-S3`，并在副标题**显示完整 MAC/序列号**（如 `D8:3B:DA:A0:5B:68`，来自 `channel.serial`，识别后可用 `info.mac` 校正/补全；下拉中的截断值保持不变）。
- 接口语义（用户已确认按建议）：ESP32-S3 在 USB 上是单一复合设备，同时暴露 CDC (COM) 和 JTAG，两者可以并存，**连接配置里不是必须选 COM 或 JTAG**。操作归属不同：识别/信息、Serial、完整烧录/校验/擦除/回读目前走 CDC/esptool；Debug（halt/run/step/bp/regs/mem）走 USB-JTAG/OpenOCD；烧录可用两种 transport，但 JTAG 目前只支持 program（含校验/复位）和 reset，单独 verify/erase/read 仍 501。因此连接配置不放全局接口/速度列，把 transport 选择放到真正使用它的 Flasher 页（默认 CDC/esptool，USB-JTAG 按能力可用时），Serial 固定 CDC、Debug 固定 USB-JTAG。
- 接口/速度若保留时的官方名建议：`USB Serial/JTAG (COM)` → 后端 `cdc`/esptool；`USB-JTAG` → 后端 `jtag`/OpenOCD。若某通道的 `usb-jtag` transport 不可用/驱动缺失，选项禁用并给出原因提示。
- 速度事实（本机源码核对）：
  - esptool 5.7.0 `--baud` 默认 `115200`；当前后端 `_flash_options`/`identify`/`reset` 均没有传 `--baud`，要支持 COM 波特率需扩后端 API 和 CLI/UI；ESP32-S3 内置 USB Serial/JTAG 是固定功能 USB CDC，波特率不是实际 USB 带宽，是否保留该项待确认（可固定显示/禁用，避免假配置）。
  - OpenOCD `esp_usb_jtag` 驱动支持 `adapter speed`（base/divisor，官方 `interface/esp_usb_jtag.cfg` 设 `adapter speed 40000`，40 MHz）；当前 `openocd_runner` 未暴露速度，若要提供 USB-JTAG 速度选项需扩后端/OpenOCD 启动参数。
  - 当前 `/api/esp/{uid}/info` 只走 esptool CDC，不支持 transport/baud；接口选择若只保存为后续 Flasher/Debug 的首选 transport 则可用，若「连接」要按所选接口真正建立 JTAG 会话，需要另设语义/后端 API。
- 额外信息（已实施）：目标设备字段显示 `ESP32-S3` + 副标题完整 MAC（`D8:3B:DA:A0:5B:68`，来源 `channel.serial`，识别后取 `info.mac` 并转大写；无值时显示“待识别”）；不再放能力/状态/Flash 信息块。UART ESP 设备（无 USB-JTAG、用外部 UART 桥烧录）不在本步范围，需另立 step 讨论通道发现/芯片识别/波特率/复位时序/串口租约。
- 修改后复验：`npm run typecheck`、`npm test`（9 files/42 tests）、`npm run build` 通过；用独立 `--user-data-dir` 启动当前源码 Electron（不干扰用户 dev 实例）做 CDP 回归：ESP 弹窗只显示设备、目标设备 `ESP32-S3`+完整 MAC、按钮区，断言不含连接模式/能力/传送方式/连接状态；确认连接/路径门控/断开/切回 ARM 全部通过、console errors 0。截图见 `tmp/m2312a-e2e/dialog-esp.png`。最终安装包重建为 495,765,945 B / 472.80 MiB / SHA-256 `1E6F2771DE006F3AB03093E0A1CB4E5B2978CEF946F7DEB7B1A9BEB08F186845`（未提交）。
- 分组命名（用户确认并实施）：`ARM 调试探针` → **`ARM 调试器`**，`ESP 设备` → **`ESP 调试器`**；空态/识别失败文案同步为 ESP 调试器。复验（独立 userData 实例）通过：下拉分组文本正确，其余连接/门控回归通过；最终安装包重建为 497,768,977 B / 474.71 MiB / SHA-256 `15B67EE1BFD8E62778864A347510B110879B1EDF397E81B7DD49B76785592B8C`（未提交）。
- UART/串口桥讨论（**2026-12-29 用户决定延后，未实施**）：UART 桥不能仅凭 VID/PID 就预先叫“ESP 调试器”（CH340/CP2102 可能接任意设备）。方向讨论为候选组 + 连接探测（esptool 5.7 `--chip auto`；成功才显示正常并读取芯片/MAC，失败返回“连接失败：未检测到 ESP 芯片或目标未进入下载模式”）；组名 `Custom` 不够准确（易被理解为用户自定义设备），若重新启动更适合叫 `UART 候选（待确认）` 或 `UART 串口`。用户当前只有 CH340、没有连接 ESP32 的串口模块，测试条件不足，认可/决定把 UART ESP 支持延后到有硬件后另立 step；本步不实现 UART。
