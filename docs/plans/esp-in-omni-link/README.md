# OMNI Link 并入 ESP（M23-12 系列）— 迁移交接

状态：M23-12a（`3422137`）、M23-12b 与 M23-12c 均已提交（`be51fcc`）。后续「日志与全局通知一致性整理」已按用户确认改为页面名筛选、`System/Flash · ESP` 来源列并移除独立 ESP 筛选，见 [log-notification-consistency](../log-notification-consistency/README.md)。**M23-12d（Commander 页面 ESP 适配）已实施并完成 COM15/隔离 UI 验收（待用户检查；未提交；官方 esp 0.5.0 制品/lock 待发布）；Serial Viewer 计划先后置（用户倾向由 OMNI Bus 承担）。**
迁移日期：2026-12-29 18:25（Asia/Shanghai）。
来源：`D:\workspace\embedded\omni-embedded\debug_plan\plan\step\`（原路径保留重定向卡片）。

## 本目录文件

- [step-m23-12-esp-pages-capabilities-phase3.md](step-m23-12-esp-pages-capabilities-phase3.md)：M23-12 总卡（Phase 3B/3C：能力驱动页面并入单 OMNI Link、退役 `omni-link-esp`），含切片状态。
- [step-m23-12a-device-scan-connection-config.md](step-m23-12a-device-scan-connection-config.md)：设备扫描与连接配置（ARM 调试器 / ESP 调试器分组、显式 `/info`、连接后门控）。
- [step-m23-12b-esp-flash-page.md](step-m23-12b-esp-flash-page.md)：现有 Flash 页面接入 ESP（CDC/esptool only、`.bin` only、Device Memory 交互、Read Back、Reset Run/Reset）。
- [step-m23-12c-esp-global-log.md](step-m23-12c-esp-global-log.md)：ESP 连接/识别/断开及全部现有 Flash 操作接入全局日志区，新增独立 `ESP` 筛选（已实施并验证，待用户检查）。
- [step-m23-12d-esp-commander-page.md](step-m23-12d-esp-commander-page.md)：ESP Commander 页面适配（复用现有 `/commander`；后端 esp 新增 Commander 适配层，OpenOCD 原生命令 + GDB-backed `disasm/stack/locals/elf`；右侧操作/例程/流程/路径插入同步为 ESP 版本；**已实施并通过 COM15 实机 + 隔离 UI/ARM 回归，待用户检查；未提交；esp 0.5.0 已本地构建安装，lock/官方发布待收口**）。
- [step-m23-12e-esp-debug-zone-page.md](step-m23-12e-esp-debug-zone-page.md)：**ESP Debug / Zone — 已实施（2026-12-30；支持面板已调通并完成 COM15/隔离 UI 验证，未支持面板保留，未提交）**。按用户后续要求直接复制 ARM Zone 壳和全部面板到 `src/pages/zone/esp/`，用 `espZone.service.ts`/`espZone.store.ts` 适配 ESP；已调通开始/暂停/运行/单步/复位、寄存器、内存、地址/源码断点、ELF、Source Files、Disassembly、Functions、SourceView、Call Stack 等；Memory Usage、Core Peripherals、Peripherals、Watch 仍保留待后续讨论。后端 `esp 0.5.1` 只增 `configured_breakpoints`。详见该卡 §7。

> 跨仓库/共享资料仍留在 `D:\workspace\embedded\omni-embedded\debug_plan\`：`records.md`（M23-12 全程实测记录）、`decisions.md`（D14/D39/D42 等）、`plan\M23-esp32.md`、`plan\release-artifacts.md`、`plan\step\step-m23-15-backend-owner-lifecycle.md`（三应用+CLI 共用 owner 生命周期）、`plan\step\step-m23-16-esp-debug-robustness.md`（其他并发会话的调试健壮性计划）。后端/CLI 计划仍归 `omni-embedded`（`omni-backend` / `omni-cli`）；本目录只维护 OMNI Link 前端/桌面应用接入计划。

## 迁移时工作树状态（重要）

- 仓库：`D:\workspace\embedded\omni-link`，分支 `dev`。
- **已提交**：`3422137 feat: own ESP backend and unify device connection config`（M23-12a 设备扫描/连接配置 + D42 link/esp owner 后端底座 + 对应测试/lock/installer 项）；以及此前 `245eaa5`、`cd10747` 两个并发会话提交（CLI 安装器/core/env 接入，更新 lock 到 CLI 0.73.0、esp 0.4.0）。
- **M23-12b 与后续用户反馈修订**（已随 `be51fcc` 提交；以下为提交前工作树记录，继续前先 `git status` 确认）：
  - `src/stores/espFlash.store.ts`、`src/stores/espFlash.store.test.ts`（新）
  - `src/pages/flash/esp/`（新：`EspFlashView.tsx`、`EspFlashInfoPanel.tsx`、`EspBinAddressDialog.tsx`、`EspReadBackRangeDialog.tsx`）
  - `src/services/esp.ts`、`src/shared/esp.ts`（新增 ESP Flash 客户端/结果类型）
  - `src/pages/flash/index.tsx`（`ArmFlashPage` 原逻辑 + `activeKind` 分派）
  - `src/components/ConnectionConfigDialog.tsx`（ESP 连接成功后跳 `/flash`）
  - `src/layouts/MainLayout.tsx`、`src/lib/device-routes.ts`、`src/lib/device-routes.test.ts`（`/flash` 对 ESP 开放，其他 ARM-only 页继续门控）
- `omni-embedded` 工作树另有文档改动/迁移重定向（`PLAN.md`、`HANDOFF.md`、`plan/M23-esp32.md`、`plan/release-artifacts.md`、`records.md`、原 step 路径重定向）；其他会话的 `step-m23-16-esp-debug-robustness.md` 不属于本计划，不要混入。
- **安装包状态**：本会话在并发提交前曾用 CLI 0.70 临时清单构建 `B5A8C89C…`（旧结果，已过时）。并发会话随后把 lock 更新为 **CLI 0.73.0 / esp 0.4.0** 并用同一工作树（含 12b 未提交代码）重打：当前 `omni-link/release/OMNI Link-0.5.19-x64-setup.exe` 为 **453,874,220 B（432.85 MiB）**，SHA-256 `2F43E780A908A7890F29774AEC6F513035DC02DAAEB938694F10D9F9DB36B6A8`（2026-12-29 17:37:50）。继续时仍以当前 lock 和 `..\omni-cli\dist\release` 清单重新 `npm run typecheck`、`npm test`、`npm run build`、`pwsh ./build.ps1` 并复测（后端 esp 0.4.0 与 CLI 0.73.0 下的 12b 实机尚未由本会话复验）。
- 此前验证工件在 `D:\workspace\embedded\omni-embedded\tmp\m2312a-e2e\`（`tmp/` 是 gitignore 临时目录，不在仓库中）：`esp-flash-feedback-results.json`（48 tests 后的 UI 回归）、`esp-flash-hardware2-results.json`、截图 `feedback-esp-flash-*.png` 等。

## 已完成行为（M23-12a/12b）

- 统一设备下拉：`ARM 调试器` / `ESP 调试器`；ESP 连接显式 esptool `/info`；ESP 活动时只显示已适配页面（当前 Flash + 工具/设置）。
- ESP 连接成功自动导航到 `/flash`（ESP 导航第一项）。
- Flash 页面按 `activeKind` 分支；ARM 原页面/`flash.store` 行为不变。
- ESP Flash 首版只走 USB Serial/JTAG 的 **CDC(COM)+esptool**（Flash 页不提供 USB-JTAG 选择；USB-JTAG/OpenOCD 留给后续 Debug）；
  `.bin` only，默认偏移 `0x000000`；只显示 Program / Program & Verify / Verify / Erase / Read Back(Entire Chip + Range) / Reset Run / Reset；不支持项直接隐藏。
- 与 ARM 同款 Device Memory 交互（用户反馈后补齐）：默认不可关闭 `Device Memory` 标签、空状态 `点击 Read Back 读取设备 Flash 内容`、`+` 菜单 `Open File...` / `New Device Memory`、Read Back 写入活动 Device Memory（不新增一次性 readback 标签）。
- 右侧信息栏：未连接整栏为空；ESP 连接后显示芯片/端口/完整 MAC/USB 模式/厂商/Flash 容量/制造商/型号。
- 验证：`npm run typecheck`、`npm test`（本计划验证时 10 files/48 tests；迁移时当前工作树含并发 CLI 修复，实测 **10 files/49 tests passed**）、`npm run build`；COM15 实机 Program&Verify、Verify、Erase Chip、Read Back Entire Chip+Range、Reset Run、Reset 全部通过（`embedded/tmp` 证据）；ARM Flash 页面回归通过、console errors 0。以上实机验证发生在 CLI 0.70/esp 0.3 时期，lock 升到 0.73/esp0.4 后尚未重新跑。
- 已知环境注意：另一并发会话在 omni-embedded 做 `step-m23-16` 调试健壮性时曾长时间持有 COM15 的 `jtag-debug` target lease；首次 Reset Run 曾真实 409，租约释放后全部复测通过。硬件操作前先看 `%LOCALAPPDATA%\omni-target\esp-usb-jtag_com15.json`，不要抢锁/杀其他会话进程。

## 最新切片：ESP 日志进入全局日志区（step-m23-12c，已实施待检查）

**用户原话/意图**：“全局日志区，目前仍然有 ESP 相关的日志”——澄清为 OMNI Link 应用中，**希望 ESP 的信息也像 ARM 芯片一样进入全局日志区**（不是移除 ESP 日志，也不是旧 `omni-link-esp` 应用）。

用户已确认：采用独立的 `ESP` 筛选项；范围=ESP 连接/识别/断开 + 全部现有 Flash 操作及其错误。已按 [step-m23-12c-esp-global-log.md](step-m23-12c-esp-global-log.md) 实施并验证，实际改动、测试/构建与实机观测见该卡 §7、§9。

实施前现状调研（18:20 左右，作为改前对照保留）：

- 全局日志区 = 底部 `src/components/GlobalLogConsole.tsx` + `src/stores/log.store.ts`（`LogFilter = all/system/commander/flash/monitor/rtt/zone`，没有 ESP 来源；`inferSource` 按消息文本推断）。
- 现有写入方：`useProbeWs.ts` 订阅 link 后端 WS `log` 事件 → `useLogStore.addLog`；ARM 本地页面 `probe.store.ts`、`zone.store.ts`、`ConsoleDock.tsx`、`DisasmView.tsx`、`useRttSession.ts` 写入。**没有发现 ESP 相关写入路径**。
- 新 ESP Flash 存储 `espFlash.store.ts` 目前只发右下角 `useNotificationStore` 通知（progress/success/error），**不写入 `useLogStore`**；ESP 连接/识别（`esp.store.ts`）也没有全局日志写入。ESP 后端没有 WS 事件通道（HTTP + 轮询 `/api/esp/channels`）；link backend 不认识 ESP 操作。
- 已实施 [step-m23-12c](step-m23-12c-esp-global-log.md)：新增 `src/stores/espLog.ts`（`source='esp'`、`[ESP] ` 前缀、ISO 时间戳），`esp.store.ts` 写连接/识别/断开，`espFlash.store.ts` 的 `runOperation` 写 Flash 操作开始 + 成功/失败终态（含后端错误原文与缺容量警告）；`LogFilter`/`GlobalLogConsole` 新增独立 `ESP` 筛选；`refresh()` 5 秒轮询、`select()`、`busy` 早退、文件/标签操作不写日志；通知与 Device Memory 行为不变；不改后端、不加 WS。
- 验证（2026-12-29）：`npm run typecheck` 通过；`npm test` **11 files / 57 tests passed**（基线 10/49）；`npm run build` 通过；隔离 `--user-data-dir` 源码 Electron + COM15 实机 UI smoke 通过：连接出现开始/成功两条 `[ESP]` 日志，`全部(3)/ESP(2)/Zone(1)`，`ESP` 筛选只剩 ESP 条目、`Flash` 不含 ESP；只读 `Read Back Range 0x0 256 B` 成功（1.23s）并新增开始/完成两条；断开新增 `已断开（COM15）` 且旧日志保留（`全部(6)/ESP(5)/Zone(1)`）；console errors 0，无残留进程/租约。未实机复跑烧写/擦除/Reset，错误/409 原文由单测覆盖；结果证据在 `omni-embedded/tmp/m2312c-e2e/`。

## 仍待排期/边界

- ESP Serial Viewer：计划先后置；用户倾向串口监视器直接由 OMNI Bus 承载、不在 OMNI Link 中新增串口页面（待确认具体归口，暂不写 Serial step）。
- ESP Debug / Zone：[step-m23-12e](step-m23-12e-esp-debug-zone-page.md) 已实施（完整复制 ARM Zone 壳/组件，支持面板已调通，未支持面板保留），**待用户检查；未提交**。
- ESP Commander：`step-m23-12d` 已实施并验收（后端 esp 0.5.0 本地构建/安装、OpenOCD + GDB-backed 命令、右侧 ESP 操作/例程/流程）；Debug 主页面、Zone/RTT/Monitor 仍未迁移，总卡 Phase 3B/3C 仍继续。
- `omni-link-esp` 独立应用退役：待上述迁移与验收后；当前其他会话仍在做后端/CLI 事项，勿混入。
- UART-only ESP 支持：因无接 ESP 的 UART 模块，**用户决定延后**，见 `omni-embedded/debug_plan/plan/backlog.md` §7（后续 UART 候选探测/波特率/复位等）。不在当前 Flash 首版。
- USB-JTAG Flasher：当前 Flash 首版不提供；USB-JTAG/OpenOCD 留给 Debug；未来若做需先验证官方能力（OpenOCD 只有 `program_esp` 含 verify，无独立 verify/erase/read 封装）。
- 用户偏好/协作：每个功能先写 step 计划讨论细节，再实现；适配既有页/组件、不擅自新增页面；不默认提交 git；改动需回填实测与计划；用户会在新会话继续。
