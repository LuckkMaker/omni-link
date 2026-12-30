# step-m23-12e：ESP Debug / Zone 主页面（第一片：核心调试闭环）

> 状态（2026-12-30）：**已实施（支持面板已调通并完成 COM15/隔离 UI 验证；未支持面板保留）；未提交**。用户后续要求改为直接复制 ARM Zone 壳和全部面板、不再先删面板，因此实际落地的 `src/pages/zone/esp/` 为 ARM Zone 的完整副本 + ESP 适配层；下方 §2 的四面板草案和 Q1 的“独立精简视图”仅保留为决策过程，**以本段和 §7 的实施记录为准**。
> 依据：[step-m23-12](step-m23-12-esp-pages-capabilities-phase3.md) Phase 3B、[README.md](README.md)、M23-12a–12d 已完成的设备连接 / Flash / 日志 / Commander 切片，以及 `omni-backend` 的 M23-13 / M23-16 调试能力。
> 前置：12a–12d 已在 OMNI Link 中落地（12d 已包含在提交 `08cc1c0`）；本机 OMNI Link 已自带 `link + esp` 后端，不再走旧的 CLI store/lock 收口流程。Serial Viewer 归口仍后置（倾向 OMNI Bus），不在本卡。

## 0. 为什么先做这一步

- Flash、Commander、设备扫描/连接已经能在同一个 OMNI Link 里使用；**ESP 的 `/zone` 仍被前端隐藏**，用户还无法在桌面应用里使用已经具备后端的调试能力。README 的剩余项中，Debug / Zone 主页面是下一项可独立开工的主路径。
- 后端 `esp` 已有 session/status、halt/run/reset/step、寄存器、内存、ELF、反汇编、断点和 GDB-backed 源码查询 API；本步的缺口主要是**前端调试工作台、ESP 适配层和会话生命周期**，不应重做后端调试实现。
- ARM Zone 与 `probe.store`、`zone.store`、`zone.service`、WS `zone.breakpoint.skip`、NVIC/SCB/外设等深度绑定。直接把它改成 ARM/ESP 双栈会把 ARM 回归、ESP 生命周期和 UI 改造混在一起；按 Flash 页面已有的“同一路由按 `activeKind` 分支”方式先交付一个小的 ESP 调试闭环，风险最小。

## 1. 现状证据（2026-12-30 实测）

### 1.1 基线

```text
工作树：git status --short --branch 干净；vendor/omni-backend 位于 b6d0072
npm run typecheck → 通过
npm test → 17 files / 81 tests passed
npm run build → 通过
python -B -m pytest esp/tests/test_esp_backend.py esp/tests/test_jtag_backend.py -q → 36 passed
```

### 1.2 前端

- [device-routes.ts](../../../src/lib/device-routes.ts) 第 1–6 行：`ESP_HIDDEN_ROUTES = ['/zone', '/rtt', '/monitor']`，所以 ESP 活动时 `/zone` 会被重定向到 `/settings`；`/flash`、`/commander` 已共享。
- 已有可复用的分派模式：[flash/index.tsx](../../../src/pages/flash/index.tsx) 第 292–295 行 `FlashPage` 按 `activeKind === 'esp'` 返回 `<EspFlashView />` 或 `<ArmFlashPage />`，ARM 原逻辑放在独立函数中。
- 当前 Zone 与 ARM 绑定，不只是 `uid`：
  - [zone/index.tsx](../../../src/pages/zone/index.tsx) 第 103–120 行从 `useProbeStore` 取 `selectedProbe` / `sessionProbe`，第 146–160 行按 `isConnected` 做 ARM 会话复位；
  - [zone/index.tsx](../../../src/pages/zone/index.tsx) 第 187–192 行在会话 active 时 250ms 轮询状态，第 202–219 行订阅 `zone.breakpoint.skip`，第 265–269 行挂载 Source Files / Functions / Memory Usage 专用面板；
  - [zone.store.ts](../../../src/stores/zone.store.ts) 第 814–823 行 `startSession` 调用 `pinProbe` 并执行 ARM `probeService.connectProbe`；第 644 行起 `stopSession` 断开 ARM 探针；第 509–610 行控制动作直接调用 `zoneService`；第 612 行起 `endSessionLocal` 清 ARM 会话并解除 `pinProbe`；
  - [zone.service.ts](../../../src/services/zone.service.ts) 第 181 行起全部使用 link `/api/probes/{uid}/zone/...` 路径，没有 ESP 分支。
- 当前 ESP 连接语义：[esp.store.ts](../../../src/stores/esp.store.ts) 第 74–80 行 `disconnect()` 是同步的，只清 `info/error` 并写一条日志，**不会调用停止调试会话**；[esp.ts](../../../src/services/esp.ts) 第 178–184 行已有 best-effort 的 `stopEspDebugSession()`，但当前前端没有调用点（全仓 `grep` 只命中定义）。
- `/zone` 由 MainLayout keep-alive：[MainLayout.tsx](../../../src/layouts/MainLayout.tsx) 第 129–140 行首次进入后持续挂载，第 294/303 行只在 `/zone` 显示；因此 ESP 调试视图离开页面时仍可能被挂载，轮询/清理不能依赖卸载。

### 1.3 后端

- [esp/api/esp.py](../../../vendor/omni-backend/esp/api/esp.py) 第 189–325 行已暴露 `/esp/{uid}/debug/*`：session/stop、status/halt/run/reset/step、bp、source files/line/symbol、functions/callgraph/hover/watch eval、regs、elf、stack/locals/disasm、mem read/write。
- [openocd_runner.py](../../../vendor/omni-backend/esp/core/openocd_runner.py) 第 31–37 行 `JTAG_DEBUG_CAPABILITIES` 已包含 status/halt/run/reset/regs/mem/step/bp/elf/source/stack/locals/disasm/functions/callgraph/eval，能力声明与主要 API 一致。
- 关键响应形状：
  - `GET /debug/status` 返回 `{success, connected, state, halted, pc, debugcause, debug_reason, gdb_port, tcl_port, transport}`（[openocd_runner.py](../../../vendor/omni-backend/esp/core/openocd_runner.py) 第 454 行起）；
  - `GET /debug/regs` 返回 `{success, registers: [{name, value, group, description}], transport}`；内存读返回 `{success, address, length, width, data_hex, transport}`；反汇编返回 `{success, address, rows: [{address, bytes, mnemonic, op_str}], count, transport}`；
  - `POST /debug/session` 会建立/返回当前持久 OpenOCD 会话；`DELETE /debug/session` 释放会话与目标租约（[jtag_backend.py](../../../vendor/omni-backend/esp/core/jtag_backend.py) 第 180–200、584–596 行）。
- 已存在、需在本步正确呈现的限制：
  - `debug_step` 只支持 `into`，`over/out` 返回 501；`reset` 只支持 `halt/run`，不暴露 `break_symbol`（[jtag_backend.py](../../../vendor/omni-backend/esp/core/jtag_backend.py) 第 310–316 行；[openocd_runner.py](../../../vendor/omni-backend/esp/core/openocd_runner.py) 第 493–498 行）；
  - `step`/寄存器/内存/反汇编/GDB-backed 查询要求目标 halted；目标运行时应禁用或提示先暂停（后端会 409/501 原文）；
  - `GET /debug/bp` 目前只转调 OpenOCD 活动断点列表（[jtag_backend.py](../../../vendor/omni-backend/esp/core/jtag_backend.py) 第 526–527 行；[openocd_runner.py](../../../vendor/omni-backend/esp/core/openocd_runner.py) 第 528–545 行），没有把 `_breakpoints` 中的 `enabled`/源码位置回给前端；`debug_bp_add_source` 只是把 `source` 放在当次响应里，未存入内存表（第 495–511 行）。这会导致前端无法正确展示 disabled 断点或源码行信息。现有 `stopEspDebugSession` 是此前留下的未使用 helper，适合迁移到新的 ESP debug service 后复用。
  - 内存读限制 1..4096 字节且要求 halted（[openocd_runner.py](../../../vendor/omni-backend/esp/core/openocd_runner.py) 第 610 行起）。
- ESP `GET /debug/status` / `POST /debug/session` 会在没有会话时创建 OpenOCD 会话（`EspJtagBackend._call → _session`）；**不能用未启动会话时的状态轮询做“探活”**，否则进入页面就会占用目标租约。

## 2. 目标契约（按推荐方案）

### 2.1 入口与页面结构

- 继续使用已有 `/zone` 路由，不新增 `/debug` 路由、不新建第二套应用壳。ESP 下侧栏文案先保持现有 `Zone`（是否改名 `Debug` 只是文案，可后续确认）。
- [device-routes.ts](../../../src/lib/device-routes.ts) 将 `/zone` 从 ESP 隐藏列表移除；`/rtt`、`/monitor` 仍隐藏（RTT/Monitor 不在本步）。
- `src/pages/zone/index.tsx`：现有 `ZonePage` 改成 `ArmZonePage`，新增 `ZonePage` 分派器，按 `useDeviceSelection.activeKind` 返回 `<EspDebugView />` 或 `<ArmZonePage />`（与 Flash 页面相同模式）。ARM 页面文件、`zone.store`、`zone.service` 不改为多架构。
- 新 ESP 视图放在 `src/pages/zone/esp/`，仅使用 `useEspStore` / `useDeviceSelection` 与新的 `espDebug` service/store；不读取 `useProbeStore`，不调用 `zoneService`，不订阅 ARM Zone WS 事件。
- 调试运行态放在模块级 `useEspDebugStore`，不依赖组件挂载存活：`activeKind` 变化时 `ZonePage` 会切换子组件并卸载当前视图，组件本地 state 会丢；store 保留时回到 ESP 可恢复状态轮询，若选择在卸载时清理，必须先显式 Stop，不能留下无人管理的后端会话。

### 2.2 目标解析与能力门控

- ESP 目标：`selectedUid` 来自 `useEspStore.selectedUid`，`info` 来自 `useEspStore.info`；只有 `selectedUid && info` 才算“已识别连接”。
- 从 `useEspStore.channels` 找当前 uid 的 channel，取 `channel.transports.find(t => t.kind === 'usb-jtag')`。仅当 `available === true` 且其 capabilities 包含 `debug.status` 时，允许启动调试会话；否则不调用任何 `/debug/*` 接口。
- 页面可进入但按状态给出空态：未连接/未识别 → 提示先在设备连接配置中连接 ESP；USB-JTAG 不存在或不可用 → 显示 `usb-jtag.reason` 或“当前通道未提供 USB-JTAG 调试传输”，所有调试按钮禁用。页面不静默跳转到 Settings。
- 不按 `info` 推断 USB-JTAG 能力；以 `channel.transports` 的后端声明为准（与 Commander 第 43–52 行的现有做法一致）。

### 2.3 调试会话生命周期

- **显式开始**：用户点击 `Start Session` 才调用 `POST /api/esp/{uid}/debug/session`，随后 `GET /debug/status` 取初始 `state/pc`；进入页面不自动启动 OpenOCD、不自动占用目标租约。
- **显式停止**：`Stop Session` 调 `DELETE /debug/session`，清空运行态（state/pc/寄存器/反汇编/内存）但保留 ELF 路径和已配置断点列表（与后端跨会话重下断点语义一致）。重新开始时重新拉取 `configured_breakpoints`。
- **显式断开 ESP**：在视图仍挂载期间监听 `useEspStore.info/selectedUid` 变为未连接；best-effort `DELETE /debug/bp`（清掉该 uid 的后端断点表）再 `DELETE /debug/session`，最后重置本地 ESP 调试状态。清理失败不能阻断设备断开/UI 回到未连接态；不得静默清掉 ARM 状态。
- **页面/设备切换**：切换到 ARM 或 Flash 不自动结束 ESP 调试会话（与 Commander 一致，keep-alive 保留现场）；但**离开 `/zone` 或 activeKind 变为 ARM 后必须暂停状态轮询**，避免隐藏页面持续抢锁。ESP Flash 后端在需要时会停止本后端自己的 `jtag-debug` 会话（[esp_backend.py](../../../vendor/omni-backend/esp/core/esp_backend.py) 第 256–260 行）；回到 Zone 时下一条操作/状态查询按后端会话规则重新建立，不假设旧会话仍存活。
- 会话 active 且页面可见时按现有 Zone 节奏 250ms 轮询 `GET /debug/status`；遇到 409/503 不抢占目标，保留错误并停止自动抢权重试，由用户手动重试或 Stop。非 active 状态下绝不轮询 status。
- 切换 uid 或设备类型必须忽略迟到的旧请求（用 uid + 请求序号/世代校验），清空旧 target 的断点、寄存器、反汇编和错误，不能把 A 设备的数据写到 B 视图。

### 2.4 首片功能与 API 映射

所有请求走 `src/services/espDebug.service.ts`（基于现有 `espRequest`），前端不拼 Axios，也不请求 link。

| 用户操作 | ESP API（全部 `/api/esp/{uid}` 前缀） | 说明 |
|---|---|---|
| Start Session | `POST /debug/session` → `GET /debug/status` | 不下载固件、不改变目标运行状态；只建立/读取调试会话 |
| Stop Session | `DELETE /debug/session` | 释放 OpenOCD 会话/目标租约；不删除已配置断点 |
| 刷新状态 | `GET /debug/status` | 显示 `state`、`pc`；仅 active 且可见时轮询 |
| Halt / Run | `POST /debug/halt`、`POST /debug/run` | Run 由后端处理陈旧 DI 自动恢复；显示恢复结果/错误原文 |
| Reset Halt / Reset Run | `POST /debug/reset {"mode":"halt"或"run"}` | 只暴露这两种模式；不提供 `break_symbol` |
| Step Into | `POST /debug/step {"mode":"into"}` | 仅 halted 时可用；不显示 Step Over/Out |
| 寄存器 | `GET /debug/regs` | 表格显示 Xtensa `name/value`；运行中禁用并提示先暂停 |
| 内存读 | `GET /debug/mem?address=&size=&width=8` | 地址输入 + 长度（≤4096）；十六进制显示；运行中禁用 |
| 加载 ELF | `POST /debug/elf {"path"}` | 使用现有 `window.electron.openFileDialog` 选 `.elf`；只保存路径，不要求目标 halted |
| 反汇编 | `POST /debug/disasm {"address","length","max_instructions"}` | 需已加载 ELF 且 halted；把后端 `rows` 规范化后展示 |
| 断点列表/新增 | `GET /debug/bp`、`POST /debug/bp` | 新增支持地址（`address/length`，硬件断点）或 `file/line`；`hardware=false` 不暴露 |
| 断点启停/删除/清空 | `PATCH /debug/bp`、`DELETE /debug/bp?address=`、`DELETE /debug/bp` | 用 `configured_breakpoints` 展示 enabled / source；删除单个或全部 |
| 会话/调试反馈 | 现有 `useNotificationStore` + 页内错误 | 不新增 sonner/第三方通知；错误显示后端 detail 原文（含 409/503/501） |

首片页面结构建议：顶部工具栏（Start/Stop、Halt、Run、Step Into、Reset Halt、Reset Run、ELF 选择/加载、状态与 PC）；主体四个面板（Registers、Memory、Disassembly、Breakpoints）。未连接、USB-JTAG 不可用、未开始会话、目标 running、未加载 ELF、无断点等均为明确空态或禁用态；不复制 ARM Zone 的源码编辑、函数树、外设、Core Peripheral、Watch、Callgraph、会话持久化 UI。

### 2.5 日志与通知

- 沿用现有 `source='zone'` 的全局日志能力记录会话开始/停止、Halt/Run/Step/Reset、ELF 加载、断点增删/清空（失败也写，保留后端 detail）；不新增日志来源或筛选。
- 不引入新通知系统；操作失败/进度使用现有 `useNotificationStore`，不弹错误到未捕获控制台。
- ARM Zone 现有日志文案和行为不改。

### 2.6 后端只增字段：断点配置快照

为了让 UI 能显示 disabled 断点和源码位置，同时不改变 Commander/CLI 对 `GET /debug/bp` 已有 `breakpoints`（活动 OpenOCD 断点）的消费方式：

- `EspJtagBackend._breakpoints` 的记录在 `debug_bp_add_source` 时保存 `source: {file, line}`（`debug_bp_add` 默认不写 source）；`debug_bp_set_enabled`/删除/清空继续以地址为键维护。
- `GET /debug/bp` 的响应**只增**：
  ```json
  {
    "success": true,
    "transport": "jtag",
    "breakpoints": [],
    "configured_breakpoints": [
      {"address": 1085399488, "length": 2, "hardware": true, "enabled": true,
       "active": true, "source": {"file": "main.c", "line": 53}}
    ]
  }
  ```
  上述 `breakpoints` 只是示意为空数组，实际保持当前活动断点数组不变；`configured_breakpoints` 包含已禁用（OpenOCD 中已移除）但仍保存在后端的条目，`active` 表示是否在本次活动列表中，`source` 可为空。
- 不改 `breakpoints` 字段内容，`Commander bp` 仍只列活动断点；CLI/旧调用方无需改动。若 `active` 目标 running 而需要额外调用 OpenOCD，沿用现有 `_call/_session` 规则，不新增锁。
- 建议 `esp` 版本 bump 到 `0.5.1`（只增响应字段，`PROTOCOL_VERSION` 保持 1），更新 `vendor/omni-backend/docs/protocol.md` 相应节；在独立 `omni-backend` 仓库提交后，再在 `omni-link` bump `vendor/omni-backend` 指针并重建后端暂存产物。此点需用户确认，见 §3 Q5。

### 2.7 本步不做

- Serial Viewer（倾向 OMNI Bus，归口未定）；RTT Viewer、Monitor、RTOS、Peripheral/Core Peripheral（NVIC/SCB/SysTick）页面；
- ARM Zone 原页面/`zone.store`/`zone.service` 的语义与行为修改；
- 源码编辑器、Source Files/Functions/Callgraph、Call Stack、Locals、Watch/Hover 的完整 UI；
- 内存写入 UI、内存使用统计、保存/加载调试会话（session 持久化）、运行到光标；
- `step over/out`、`reset break-symbol`、任意 GDB/TCL 透传、GDB 客户端启动器；
- 新后端调试能力、`omni-link-esp` 退役、安装包/自动更新等阶段收口项。

## 3. 已确认决策（2026-12-30 用户确认 Q1–Q5 按推荐）

| 编号 | 决策 | 推荐 | 备选及后果 |
|---|---|---|---|
| Q1 | ESP Debug 由谁承载 | **A：保留 `/zone` 路由，按 `activeKind` 分派到独立的 `EspDebugView`，使用独立 service/store；复用 Flash 的分支模式** | B：在原 `zone.store`/`zone.index` 上原地加 ESP 分支，UI 复用更多但 ARM 回归面大；C：新增 `/debug` 页面/路由，会多一套导航与壳，不符合“不擅自新增页面”的偏好 |
| Q2 | 首片范围 | **核心闭环：会话/控制、寄存器、内存读、ELF+反汇编、地址/源码行断点**；Call Stack/Locals/源码编辑器/Watch/Callgraph/内存写入放下一片 | 若首片也要 Call Stack/Locals/源码编辑，改动面和 COM15 验收项显著增大，建议另开 12f；若只要更小，可先去掉 ELF/反汇编，但调试可用性会明显下降 |
| Q3 | 没有 USB-JTAG/OpenOCD 时 | 页面仍可见，显示 `reason`，所有控件禁用；未连接/未识别时显示连接提示 | 也可在导航中隐藏 `/zone`，但用户无法从页面知道为什么没有 Debug，且验收要求有明确原因 |
| Q4 | 会话何时开始/结束 | **显式 Start/Stop**；进入页面不自动建会话；真正切换设备/离开页面不自动 Stop，但暂停轮询；显式断开 ESP 时清理断点+会话；Flash 后端自行停止冲突会话 | 进入页面自动 Start：会无意占用目标租约，可能让 Flash/其他会话 409；每次离开页面自动 Stop：会丢失 keep-alive 现场，但与当前 Zone 行为不同 |
| Q5 | 是否接受为断点元数据做小后端改动 | **接受**：`GET /debug/bp` 只增 `configured_breakpoints`，版本 0.5.1、protocol 仍 1，并加后端测试 | 要求 12e 只改前端：只能展示 OpenOCD 当前活动断点，disabled 断点/源码位置无法可靠持久显示，后续仍需补同一个小改 |

> 上述五项已按推荐确认；实施按此执行。若后续用户主动调整范围，再修订本卡。

### 3.1 为什么这些不做 / 后置（范围取舍说明）

这里区分两类：**当前 ESP 后端没有对应能力或语义不等价**（不能只接前端）；**后端已有基础能力，但首片先不做**（留给 12f，不是永久不做）。这样既不把 12e 做成一次性完成整个 ARM Zone 复刻，也避免把不可靠的近似数据当成正式能力。

| 不做的项 | 原因（当前事实） | 何时/怎样再做 |
|---|---|---|
| 源码编辑 | ARM 侧用 link `/zone/source/content` 读写源码（`zoneSourceContent/zoneSourceSave`，[zone.service.ts](../../../src/services/zone.service.ts) 第 371–389 行；[SourceView.tsx](../../../src/pages/zone/components/SourceView.tsx) 第 454、664 行）；ESP 后端只提供 `source/files|line|symbol`，**没有读取/保存源码内容的接口**（[esp/api/esp.py](../../../vendor/omni-backend/esp/api/esp.py) 第 252–265 行），而且源码路径可能来自构建机、未必在本机。 | 12f 若要编辑，需先定义 ESP 后端源码读取/保存安全边界（或明确只允许本机已存在文件），不能直接复用 link 接口 |
| 函数树 | ESP 已有 `GET /debug/functions`，但走 GDB `info functions`（[jtag_backend.py](../../../vendor/omni-backend/esp/core/jtag_backend.py) 第 457–466 行），解析出的函数记录 `size` 为 `None`、`file` 为空（[gdb_runner.py](../../../vendor/omni-backend/esp/core/gdb_runner.py) 第 216–217 行）；它可用但数据不完整且依赖目标 halted/GDB。 | 12f 候选：先补函数元数据，再复用 ARM 函数面板的列表/过滤交互；不是本片核心控制闭环 |
| 外设（Peripheral） | **ESP 目前并没有 SVD 外设解析实现**。ARM 的 `PeripheralBackend` 读取 pyOCD `session.target.svd_device`（[peripheral_backend.py](../../../vendor/omni-backend/link/core/peripheral_backend.py) 第 1–8、25–60 行），SVD 来自 CMSIS Pack/内置 target；ESP 后端没有 SVD 加载、外设元数据或外设寄存器路由。 | 另立 ESP 外设视图/后端能力：接入乐鑫 SVD（乐鑫已发布 [espressif/svd](https://github.com/espressif/svd)），解析外设→寄存器→位域，再用 `debug_mem` 读值；不能把 ARM SVD 结果套到 ESP |
| Core Peripheral | ARM 实现固定面向 Cortex-M：NVIC 基址 `0xE000E100`、SCB `0xE000ED04`、SysTick 等（[core_peripherals.py](../../../vendor/omni-backend/link/core/core_peripherals.py) 第 1–6、16–24、199–205 行）；ESP32-S3 是 Xtensa LX7，中断/定时器/系统控制寄存器不是 NVIC/SCB/SysTick 那一套，ESP 后端也没有这些路由（[esp/api/esp.py](../../../vendor/omni-backend/esp/api/esp.py) 第 189–325 行）。 | 另立 ESP 专用核心外设（中断矩阵、定时器等）评估；本步不把 ARM Core Peripheral 面板硬接过去 |
| Watch / Hover | ESP 后端有 `watch/eval`、`hover`，但要求目标 halted，值取自 GDB `print`/`whatis`；`children` 固定为空数组，结构体/数组成员不递归展开（[jtag_backend.py](../../../vendor/omni-backend/esp/core/jtag_backend.py) 第 415–435 行）；`watch set --register` 也未支持（M23-13 §12）。 | 12f 候选：先补聚合变量 children/可编辑寄存器，再接 Watch 面板；本片可先用寄存器/内存看标量现场 |
| Callgraph | `GET /debug/callgraph` 用 `info symbol` + 固定 `0x400` 字节窗口反汇编（[jtag_backend.py](../../../vendor/omni-backend/esp/core/jtag_backend.py) 第 468–476 行），callee 可能包含相邻函数调用，属于近似图；ARM 的数据源不同，直接展示会误导。 | 先改进函数边界/调用目标解析并补测试，再开 Callgraph UI |
| 会话持久化 UI | ARM 的 `/api/zone/sessions` 保存的是界面配置（ELF、内存窗口、Watch tab 等），不是目标调试状态；ESP 后端没有会话存储接口（[esp/api/esp.py](../../../vendor/omni-backend/esp/api/esp.py) 第 189–325 行只有调试会话启停），当前调试会话是运行中的 OpenOCD 资源。 | 后续可把“界面偏好”（ELF 路径、内存地址等）放前端本地持久化；不要把它和 `debug/session` 的启停/租约混为一谈 |

**外设视图实现参考（2026-12-30 查 Espressif 官方 VS Code 扩展）**：官方 ESP-IDF 扩展的 “ESP-IDF: Peripheral View” 并不依赖 OpenOCD/GDB 内置外设树，而是扩展宿主机侧自己解析 SVD：

- 用户在 `idf.svdFilePath` 指定 SVD（默认 `${workspaceFolder}/esp32.svd`，文件来自 [espressif/svd](https://github.com/espressif/svd)）；文档说明见 [Debug Your Project](https://docs.espressif.com/projects/vscode-esp-idf-extension/en/latest/debugproject.html)。
- 扩展用 `xml2js` 解析 SVD 为 `Peripheral → Register/Cluster → Field` 节点，处理 `derivedFrom`、`dim/dimIncrement`、`bitOffset/bitWidth`、`bitRange`、`msb/lsb`、`enumeratedValues` 等（[svdParser.ts](https://github.com/espressif/vscode-esp-idf-extension/blob/master/src/debugAdapter/svd/svdParser.ts)）。
- 调试器停下时只刷新已展开的外设：把寄存器地址范围按 gap 合并、切成 ≤4KB 的块，经 DAP `readMemory` 自定义请求批量读原始字节（[peripheral.ts](https://github.com/espressif/vscode-esp-idf-extension/blob/master/src/debugAdapter/svd/nodes/peripheral.ts)、[utils.ts](https://github.com/espressif/vscode-esp-idf-extension/blob/master/src/debugAdapter/svd/utils.ts)）；寄存器按小端 uint8/16/32 解码（[register.ts](https://github.com/espressif/vscode-esp-idf-extension/blob/master/src/debugAdapter/svd/nodes/register.ts)），字段用 mask/shift 从寄存器值取值。
- `debugStopped` 触发更新，`debugContinued` 不做轮询；展开/固定/数值格式状态在会话结束时写入工作区 `.vscode/.espidf.peripherals.state.json`（[peripheralTreeView.ts](https://github.com/espressif/vscode-esp-idf-extension/blob/master/src/debugAdapter/svd/peripheralTreeView.ts)）。写寄存器则经 DAP `write-memory` 请求。

对 OMNI Link 的参考：我们可以沿用“**SVD 只提供静态元数据，值从目标内存批量读、在前端/后端做 mask/shift 解码**”的思路；`esp` 现有 `GET /debug/mem` 的 4096 字节上限正好与官方按 ≤4KB 分块一致，可映射为批量读接口（注意它要求目标 halted；官方也是停在 `debugStopped` 时刷新）。不要把 SVD 解析塞进 OpenOCD/GDB，也不要让 `esp` 直接依赖 link 的 pyOCD `SVDDevice`；实现时应放在 `esp` 或独立共享的纯 SVD 解析层，并评估随包内置 `ESP32-S3.svd` 还是沿用用户路径配置。此为后续外设 step 的设计参考，不改变 12e 范围。

其他排除项的原因：

- **Serial Viewer**：用户已决定后置，倾向由 OMNI Bus 承接；没有确定归口前不写页面；与 Debug 的租约/连接也不应混做。
- **RTT Viewer / Monitor / RTOS**：ESP 后端没有对应实现/路由；RTT 需要固件提供 RTT 控制块，Monitor 需要变量采样/波形通路，RTOS 需要任务感知（此前 GDB FreeRTOS 线程信息并不完整）。这些是独立功能，不是 Phase 3 验收前提。
- **内存写入 UI**：ESP 后端已有 `POST /debug/mem`（[esp/api/esp.py](../../../vendor/omni-backend/esp/api/esp.py) 第 323 行）和 Commander 的 `mww`，能力并非没有；首片先做只读以避免写入校验/误写风险，写入 UI 留给 12f。
- **内存使用统计**：ARM 的 `/zone/memory/usage` 来自 link ELF section 解析（[link/api/zone.py](../../../vendor/omni-backend/link/api/zone.py) 第 1058 行起）；ESP 后端没有对应路由/模型，需另做 ELF 段解析，不是核心调试闭环。
- **运行到光标（run-to-cursor）**：ARM link 有 `/zone/debug/run-to-cursor`；ESP 后端没有该接口，需要临时断点 + 恢复/等待状态机，先不做。
- **`step over/out`、`reset break-symbol`**：ESP 后端明确不支持（`debug_step` 只有 `into`；GDB `next/finish` 在本固件上实测挂起；reset 只支持 halt/run，见 [jtag_backend.py](../../../vendor/omni-backend/esp/core/jtag_backend.py) 第 310–316 行和 [openocd_runner.py](../../../vendor/omni-backend/esp/core/openocd_runner.py) 第 493–498 行）。展示按钮会让用户误以为可用，故不暴露。
- **任意 GDB/TCL 透传、GDB 客户端启动器**：透传有命令注入风险，Commander 已有受控白名单；官方 GDB 可直接用后端状态中的 `gdb_port` 连接，集成 GDB 客户端不是本步核心；`reset`/`shutdown` 等命令不开放。
- **`omni-link-esp` 退役、安装器/自动更新**：属于 Phase 3C 或阶段收口，依赖 Debug/Serial 等主路径和发布决策，不在 12e 中顺手做。
- **UART-only ESP**：此前因缺少硬件，用户已决定延后；不在本步。

## 4. 改动面（实测）

### 4.1 文件清单

| 文件 | 行号锚点 | 处数 | 改什么 |
|---|---:|---:|---|
| `src/lib/device-routes.ts` | 1–6 | 1 | `/zone` 从 `ESP_HIDDEN_ROUTES` 移除，更新注释 |
| `src/lib/device-routes.test.ts` | 1–13 | 1 | 断言 `/zone` 对 ESP 不再隐藏，`/rtt`、`/monitor` 仍隐藏 |
| `src/pages/zone/index.tsx` | 103–362 | 2 | 现有默认 `ZonePage` 改名 `ArmZonePage`；新增默认 `ZonePage` 分派器和 import |
| `src/pages/zone/esp/EspDebugView.tsx`（新） | — | 新 | 页面容器/工具栏/空态/轮询/生命周期；连接 `useEspStore` 与 `useDeviceSelection` |
| `src/pages/zone/esp/components/*.tsx`（新） | — | 新 | Registers、Memory、Disassembly、Breakpoints 面板（可拆成独立组件） |
| `src/services/esp.ts` | 178–184 | 1 | 把当前无调用点的 `stopEspDebugSession` 迁移到 `espDebug.service.ts`（或保留转导出），避免两个同名导出服务各自实现 |
| `src/services/espDebug.service.ts`（新） | — | 新 | `/api/esp/{uid}/debug/*` 类型化封装；响应规范化；不触碰 `zone.service.ts` |
| `src/stores/espDebug.store.ts`（新） | — | 新 | ESP 调试状态/动作/uid 世代隔离/错误与清理 |
| `src/services/espDebug.service.test.ts`（新） | — | 新 | 路径、method、payload、响应规范化、409/501 错误保留 |
| `src/stores/espDebug.store.test.ts`（新） | — | 新 | 会话生命周期、uid 切换、busy/错误、断点/寄存器/内存状态；不会调用 ARM 服务 |
| `vendor/omni-backend/esp/core/jtag_backend.py` | 180–200、492–528 | 3 | 断点记录可选保存 `source`；`debug_bp_list` 返回只增 `configured_breakpoints`；不改变 `debug_stop` 语义 |
| `vendor/omni-backend/esp/tests/test_jtag_backend.py` | 520 起 | 新增用例 | 配置断点列表含 disabled/source；`breakpoints` 兼容形状不变；清理/重下行为 |
| `vendor/omni-backend/esp/server.py` | 29–30 | 1 | 建议 `BACKEND_VERSION = "0.5.1"`；`PROTOCOL_VERSION` 不改 |
| `vendor/omni-backend/docs/protocol.md` | 303 附近 / Commander 后 | 1 | 记录 0.5.1 的 `configured_breakpoints` 字段与语义（若保留的命令节合适也可放 ESP debug 小节） |

> 以上后端文件在独立 `omni-backend` 仓库修改并提交后，再在 OMNI Link 中更新 `vendor/omni-backend` 子模块指针；不得把未提交的 vendor 改动当交付。前端不修改 `src/stores/zone.store.ts`、`src/services/zone.service.ts` 或 ARM Zone 组件。

### 4.2 关键改动示意

路由分派（与 Flash 页一致）：

```diff
--- a/src/pages/zone/index.tsx
+++ b/src/pages/zone/index.tsx
@@
-export default function ZonePage() {
+function ArmZonePage() {
   // 现有 ARM Zone 主体保持不变
 }
+
+export default function ZonePage() {
+  const activeKind = useDeviceSelection((s) => s.activeKind)
+  return activeKind === 'esp' ? <EspDebugView /> : <ArmZonePage />
+}
```

ESP 服务契约（节选，实际类型以 `src/services/espDebug.service.ts` 为准）：

```ts
export interface EspDebugStatus {
  success: boolean
  connected?: boolean
  state: 'disconnected' | 'running' | 'halted' | 'unknown'
  pc: number | null
}

export interface EspConfiguredBreakpoint {
  address: number
  length: number
  hardware: boolean
  enabled: boolean
  active?: boolean
  source?: { file: string; line: number } | null
}

export async function startEspDebugSession(uid: string): Promise<EspDebugStatus>
export async function stopEspDebugSession(uid: string): Promise<void>
export async function getEspDebugStatus(uid: string): Promise<EspDebugStatus>
export async function haltEspDebug(uid: string): Promise<EspDebugStatus>
export async function runEspDebug(uid: string): Promise<EspDebugStatus>
export async function resetEspDebug(uid: string, mode: 'halt' | 'run'): Promise<EspDebugStatus>
export async function stepEspDebug(uid: string): Promise<EspDebugStatus>
export async function readEspCoreRegisters(uid: string): Promise<EspCoreRegister[]>
export async function readEspMemory(uid: string, address: number, size: number): Promise<EspMemoryRead>
export async function loadEspDebugElf(uid: string, path: string): Promise<EspElfLoadResult>
export async function disassembleEsp(uid: string, address: number, length?: number): Promise<EspDisasmRow[]>
export async function listEspBreakpoints(uid: string): Promise<EspConfiguredBreakpoint[]>
export async function addEspBreakpoint(uid: string, target: { address: number; length?: number } | { file: string; line: number }): Promise<void>
export async function setEspBreakpointEnabled(uid: string, address: number, enabled: boolean): Promise<void>
export async function removeEspBreakpoint(uid: string, address: number): Promise<void>
export async function clearEspBreakpoints(uid: string): Promise<void>
```

Store 必须自行维护 `uid`、`sessionActive`/`busy`/`error`、目标状态、寄存器和已加载 ELF；不能用 `zone.store` 的持久化状态代替，也不能在 uid 变化时把旧响应写入新目标。

后端断点快照（只增返回字段，示意）：

```diff
--- a/vendor/omni-backend/esp/core/jtag_backend.py
+++ b/vendor/omni-backend/esp/core/jtag_backend.py
@@
     def debug_bp_add_source(self, uid: str, file_path: str, line: int,
                             length: int = 2) -> dict:
@@
         result = self.debug_bp_add(uid, address, length, True)
+        with self._lock:
+            for bp in self._breakpoints.get(uid, []):
+                if int(bp["address"]) == int(address):
+                    bp["source"] = {"file": file_path, "line": int(line)}
         result["source"] = {"file": file_path, "line": int(line)}
         return result

     def debug_bp_list(self, uid: str) -> dict:
-        return self._call(uid, lambda s: s.list_breakpoints())
+        data = self._call(uid, lambda s: s.list_breakpoints())
+        with self._lock:
+            stored = [dict(bp) for bp in self._breakpoints.get(uid, [])]
+        active = {int(bp["address"]) for bp in data.get("breakpoints", [])}
+        data["configured_breakpoints"] = [
+            {**bp, "active": int(bp["address"]) in active} for bp in stored
+        ]
+        return data
```

（实现时注意删除、清空、reset 后重下和重启会话路径仍要维护同一 `_breakpoints` 表；不要把 disabled 条目重新放进 `breakpoints`。）

## 5. 验证

### 5.1 静态检查与纯逻辑测试

```powershell
cd D:\workspace\embedded\omni-link
npm run typecheck
npm test
```

期望：typecheck 通过；`npm test` 全绿（当前基线 17 files / 81 tests，新增 service/store/route 测试后数量增加）；不因新增 ESP 分支破坏现有 81 项。后端在 `vendor/omni-backend`（或独立仓库）运行：

```powershell
python -B -m pytest esp/tests/test_esp_backend.py esp/tests/test_jtag_backend.py -q
```

期望：当前 36 passed 基础上新增断点配置快照用例全绿；Commander `bp` 文案/活动断点断言不变。

### 5.2 构建/后端暂存

```powershell
cd D:\workspace\embedded\omni-link
npm run build
pwsh ./build.ps1 -SkipFrontend   # 更新 vendor 后重建 link+esp 后端到 build/omni-artifacts/backends
```

若只是未更新后端的纯前端改动，`-SkipFrontend` 可跳过；若包含 Q5 的后端小改，必须重建 esp 暂存产物后再做 UI smoke，不能拿旧 bundle 冒充实机验证。是否打 NSIS 包由阶段门禁决定（本步模板不强制）。

### 5.3 行为证据（隔离实例 + COM15 实机）

用独立 `--user-data-dir` 启动当前源码 Electron（不干扰用户 dev 实例），连接 ESP32-S3 COM15、USB-JTAG 可用且无其他目标 lease，记录页面文本/截图/HTTP 结果到 gitignored 的 `omni-embedded/tmp/m2312e-e2e/` 或本仓库忽略目录；不要提交截图。

- 导航：ESP 连接后出现 `/zone`，点击显示 ESP Debug（不是 ARM Zone 内容）；`/rtt`、`/monitor` 仍不可用；切回 ARM 后原 Zone 完整恢复。
- 空态/门控：未连接 ESP 时页面显示连接提示且控件禁用；模拟/实际 `usb-jtag.available=false` 时显示 `reason`，不发 `/debug/*` 请求。
- 会话：点击 Start 后出现目标 `state/pc`；Stop 后页面回到未开始态；显式断开 ESP 后不再有该设备的 OpenOCD 进程/目标租约，`%LOCALAPPDATA%\omni-target\esp-usb-jtag_com15.json` 不存在或不再由本实例持有。
- 控制：Halt → 记录 PC 与状态；Step Into → PC 变为下一条指令（记录前后值与指令）；Run/Reset Halt/Reset Run 各执行成功，状态与 PC 实际变化；`step over/out` 在 UI 上不可用，不发送请求。
- ELF/反汇编/寄存器：加载 `console` 示例 ELF 后反汇编当前 PC，出现真实指令（记录地址/助记符）；暂停后寄存器表出现 `pc/ps` 等名称和实际值；未加载 ELF 时反汇编给出明确提示，不崩溃。
- 内存：读取一个可读地址范围（例如 PC/已确认 RAM 地址，记录地址/长度/`data_hex`）；运行中读取被禁用或返回“先暂停”的明确提示；不测 0x0 等无意义地址。
- 断点：设置硬件地址断点与源码行断点（如 `main.c:53`，以实际 ELF 符号为准）；`configured_breakpoints` 列出 source/enabled/active；禁用后不再在 OpenOCD 活动列表、重新启用后恢复；Run 命中断点后 PC 等于断点地址；删除/清空后后端列表为空；重启会话后已配置断点仍能重下（若保留）。
- 冲突/错误：用已有占用或只读场景验证 409/503 返回的 detail 原样显示在页面，不误报成功、不抢锁；不在测试中杀别人的进程或改用户固件。
- 资源清理：Stop、显式断开、应用退出后无本实例遗留 OpenOCD 进程或 ESP 目标 lease；console errors 0。

> 没有 ESP 硬件或 USB-JTAG 驱动不可用时，逻辑/单测可完成，但上述 COM15 项必须标“待实机验收”，不能写通过。ARM 实板 Zone 回归同理：没有 ARM 探针时只能做离线回归并标记缺口。

### 5.4 反向/负向测试

- 删除或故意绕过 capability 检查，确认无 USB-JTAG 的测试会失败且没有发出调试请求。
- 让后端返回 409（目标被占用）/501（step overout）/畸形或空响应，确认错误原文被保留、旧 uid 响应不会覆盖当前 uid。
- 让会话在隐藏页面期间保持 active，确认轮询已暂停、没有新的 `/debug/status` 请求；只有页面可见且 active 才轮询。
- 构造 disabled + source 断点，确认 `breakpoints` 仍只有活动项、`configured_breakpoints` 包含全部配置；旧 Commander 输出不回归。
- 显式断开清理接口失败时，确认 UI 仍完成断开且不阻断 ARM/Flash。

### 5.5 兼容性与格式

```powershell
git diff --check
git -C vendor/omni-backend diff --check   # 如包含后端改动
```

- ARM Zone 原页面在无 ESP 场景及选中 ARM 时行为不变；`device-routes` 的其余隐藏路由不变。
- 不修改后端 protocol 版本；`GET /debug/bp` 原 `breakpoints` 字段保持兼容，新增字段可被旧前端忽略。
- 若改动子模块，确认 `git submodule status` 指向已提交的后端 commit，且不含生成物/临时测试文件。

## 6. 风险与回滚

| 风险 | 处理 |
|---|---|
| 改造 Zone 伤到 ARM 页面/会话 | 采用独立 `EspDebugView` + 独立 store/service，ARM 文件不改语义；测试 + 切回 ARM UI smoke |
| 进入/隐藏页面时轮询自动创建 OpenOCD、抢占目标或干扰 Flash | 只在显式 Start 后 active 且页面可见时轮询；离开页面暂停；Flash 后端已有自动停会话逻辑；409 不自动重试 |
| GDB-backed 命令慢/目标 running 导致 409/挂起 | 只在 halted 时调用 regs/mem/disasm/源码断点；UI 给“先暂停”提示；后端 `asyncio.to_thread`/超时保持不动；不在本步新增 GDB 原生命令 |
| 断点字段改动破坏 Commander/CLI | 只增 `configured_breakpoints`，`breakpoints` 保持原形状；新增回归断言 |
| 旧 uid 的异步响应串到新设备 | store 用 uid + 请求世代校验，切换时清空并取消/忽略迟到结果 |
| 断开清理接口失败留下 OpenOCD/租约 | best-effort 清理并在日志/页面保留诊断；后端 `debug_stop` 幂等；不阻断 UI 断开，不清理其他 owner 的租约 |
| 当前 COM15 被其他会话占用，测试误判 | 先查目标 lease/OpenOCD 进程，不抢锁、不杀其他会话；记录阻塞并延后硬件验收 |

回滚：前端删除 `src/pages/zone/esp/` 副本与 `src/services/espZone.service.ts`、`src/stores/espZone.store.ts`，恢复 `ZonePage` 直接渲染 `ArmZonePage`，并把 `/zone` 放回 `ESP_HIDDEN_ROUTES` 即可回到 12d 状态，无持久化数据迁移（ESP 副本使用独立的 `esp-zone-config` 持久化键）。后端字段为只增；回退后端 commit/子模块指针并重建 esp 暂存即可，旧前端不受影响。

## 7. 记录区（做完填）

| 项目 | 结果 |
|---|---|
| 日期/执行者 | 2026-12-30，编码代理；代码未提交 |
| 静态检查/单测 | `npm run typecheck` 通过；`npm test` **19 files / 88 tests passed**（含新增 `espDebug.service` / `espZone.service` 适配测试） |
| 后端单测/版本/暂存 | `esp` 版本 `0.5.1`（protocol 1）；`python -B -m pytest esp/tests/test_esp_backend.py esp/tests/test_jtag_backend.py esp/tests/test_esp_commander.py -q` → **48 passed**；已用 `pwsh ./build.ps1 -SkipFrontend` 重建 link/esp 暂存产物 |
| 构建/打包 | `npm run build` 通过；未打 NSIS 安装包 |
| 关键行为观测值（PC/指令/寄存器/内存字节/断点地址） | 最终一轮 COM15：暂停 PC `0x40374922`；Registers 显示 Xtensa 40 个寄存器（pc/ps 等）；Memory `0x3FC9_1AE0 · 256 B` 读取成功（含 48 0E 28 1E 等字节）；地址断点 `0x40374B3F` 可新增/禁用/删除且后端 `configured_breakpoints` 同步；ELF 加载后 Source Files 列出源文件、Disassembly 显示真实指令（含 `retw.n`/`entry` 等）、SourceView 显示 `irq.c` 内容、Functions 列出函数、Call Stack 显示 `irq_connect` 等帧；源码行断点 `main.c:53` 可从复制后的 BreakPointsPanel 新增并显示、可禁用/删除 |
| 硬件/环境实测（ESP COM15、USB-JTAG、ARM 回归） | 隔离 `--user-data-dir` + `--remote-debugging-port=9230` 启动当前源码 Electron，COM15 连接/开始会话/暂停/寄存器/内存/断点/ELF/反汇编通过；`full-ui-core-results.json` `passed:true`、console errors 0；最终断开后无 COM15 租约。ARM 实板本轮未操作，仅靠类型检查/全量纯逻辑测试/共享组件未改语义约束 |
| 未完成/踩坑 | **保留但尚未支持/未完整验证的面板：Memory Usage、Core Peripherals、Peripherals、Watch（适配已接线但未完整真机面板验收）**；源码内容/保存仍走现有本地文件接口（未改造为 ESP 专属接口）。一次连续脚本中源码断点曾出现 `configured.enabled=true` 但 `active=false`（随后直接后端重建/回读 active=true），需后续排查 GDB 后台刷新与 OpenOCD 硬件断点的竞态；`Call Stack` 在 ELF 加载前会先报缺少 ELF，加载后已修正为重新刷新。 |
| 设计偏移（2026-12-30 已修正） | ① 工具栏独立 `Load ELF` 按钮已移除；② `Start Session` 已改为打开「调试会话配置」弹窗，ESP 在会话页选 ELF 后点「连接并启动」，ESP 启动流程先建立会话再加载 ELF，隐藏不适用的「运行到 main()」；③ BreakPoints 面板已恢复 ARM 原组件的样式与右键/启停/删除交互，断点新增改回 SourceView 行号槽，已通过 COM15 点击 `irq.c:53` 验证新增且后端 active=true。 |

## 8. 下一步

1. 已完成：复制 ARM Zone 壳和全部面板到 `src/pages/zone/esp/`，保留未支持面板；`espZone.service.ts`/`espZone.store.ts` 适配 ESP 支持项；后端断点配置快照 `0.5.1`。
2. 待用户检查后决定剩余不支持面板：Memory Usage、Core Peripherals、Peripherals、Watch 的完整交互（以及源码断点 `active` 竞态、源码保存策略）；再评估 RTT/Monitor、Serial 归口与 `omni-link-esp` 退役（Phase 3C）。
