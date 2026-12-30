# step-m23-12：Phase 3 —— 能力驱动的页面与单 OMNI Link 迁移

> 状态（2026-12-28）：计划，未实施。依赖 `step-m23-11`（ESP USB-JTAG 后端 + 调试 API）与 `step-m23-10`（CLI 统一路由）。
> **拆分（2026-12-28 讨论）**：原 3A（完整调试能力/GDB 可行性）拆为 `step-m23-13`；esptool/OpenOCD sidecar 打包与 CLI 重打包/子模块同步拆为 `step-m23-14`。**本卡只覆盖 3B/3C（能力驱动页面并入单 OMNI Link、退役 `omni-link-esp`），必须等 `step-m23-13` 与 `step-m23-14` 通过后启动。**
> 目标：最终回归**一个 OMNI Link 应用**，按通道 `kind/capabilities` 显示 Flash / Serial / Debug / Monitor 等页面；`omni-link-esp` 在能力迁移完成后退役；D14 随之修订。

> **功能切片（2026-12-29 起，每片先写 step 计划，与用户讨论确认后再实现）**：
> 1. [step-m23-12a：统一设备扫描与连接配置（ARM 探针 + ESP 通道）](step-m23-12a-device-scan-connection-config.md) —— **已实施并提交（omni-link `3422137`、记录 `042a723f`），待用户检查**（用户确认 Q1=B 统一活动设备，Q2/Q3/Q5 认可，Q4 先完成连接）。适配既有 DeviceSwitcher/ConnectionConfigDialog 与状态栏：ARM/ESP 分组扫描、ESP 显式 `/info` 连接、ESP 活动时 ARM-only 导航门控；不新建路由/页面，不迁移 Flasher/Serial/Debug。此前临时 `/esp` 页已删除；D42 多服务 owner 底座已提交。
> 2. [step-m23-12b：现有 Flash 页面接入 ESP](step-m23-12b-esp-flash-page.md) —— **已实施并通过功能/UI/实机验收（含用户反馈修订），待用户检查（2026-12-29，未提交）**。同一 Flash 页面按 `activeKind='arm'|'esp'` 分支；Flash 首版只走 CDC(COM)/esptool（USB-JTAG 留 Debug），`.bin` only，Read Back Entire Chip+Range，Start App→Reset Run，未连接信息栏为空；不新建页面，不改 ARM 原流程。**连接 ESP 成功自动进入 `/flash`（第一项导航）；补齐默认 `Device Memory` 标签、`+` 菜单 Open File.../New Device Memory、空状态提示；Read Back 写入活动 Device Memory**。`typecheck`/**48 tests**/build 通过；COM15 实机 Program&Verify、Verify、Erase Chip、Read Back Entire Chip+Range、Reset Run、Reset 全部成功（含 Erase 后恢复固件与最终 Reset Run），ARM 回归通过、console errors 0；并发调试租约冲突已解除并复测；最终安装包 `B5A8C89C…`/480.49 MiB。详见 §7–§8。
> 3. [step-m23-12c：ESP 日志接入全局日志区](step-m23-12c-esp-global-log.md) —— **已实施并验证，待用户检查（2026-12-29，未提交）**。独立 `ESP` 筛选项 + `source='esp'` 日志；范围=ESP 连接/识别/断开 + 全部现有 Flash 操作及其错误；仅在 ESP 前端 store 边界追加日志，保留现有通知，不改后端/页面路由，轮询/选中/文件与标签操作不写日志。`typecheck` 通过、`npm test` 11 files/57 tests passed、`build` 通过；COM15 隔离 UI smoke 验证连接、只读 Read Back Range（256 B，1.23s）、断开与筛选/计数/保留，console errors 0；未实机复跑写入/擦除/Reset，错误/409 原文由单测覆盖。详见 12c §7/§9。
> 4. [step-m23-12d：ESP Commander 页面适配](step-m23-12d-esp-commander-page.md) —— **已实施并验证（2026-12-30，未提交，待用户检查）**。架构对齐 ARM Commander：`omni-backend/esp` 新增 Commander 适配层（`/api/esp/{uid}/commander/commands|exec` + 无 uid 目录），受控 OpenOCD 原生命令（halt/resume/step/reset/reg/mdw/mww/bp/rbp）+ `status/stop/help` + GDB-backed `disasm/stack/locals/elf`；前端复用 `/commander`，右侧操作/例程/流程/路径插入改为 ESP 版本。能力声明补齐、esp 0.5.0 本地构建并安装；COM15 实机 API 与隔离 Electron UI smoke（含断点/路径/断开清理）通过，ARM UI 回归通过；后端 47 tests、前端当前 16 files/76 tests、typecheck/build 通过。**`omni-artifacts.lock.json` 官方发布仍待收口（esp 0.4.0）；Serial Viewer 后置。**
> 5. [step-m23-12e：ESP Debug / Zone](step-m23-12e-esp-debug-zone-page.md) —— **已实施（2026-12-30；支持面板已调通并完成 COM15/隔离 UI 验证，未支持面板保留；未提交）**。用户后续要求直接复制 ARM Zone 壳和全部面板到 `src/pages/zone/esp/`，用 `espZone.service.ts`/`espZone.store.ts` 适配 ESP；已调通会话/控制、寄存器、内存、地址/源码断点、ELF、Source Files、Disassembly、Functions、SourceView、Call Stack 等；Memory Usage、Core Peripherals、Peripherals、Watch 仍保留待后续讨论。后端 `esp 0.5.1` 只增 `configured_breakpoints`；详见该卡 §7。

## 1. 范围与交付

- **Phase 3A：ESP 后端能力补齐**（已拆至 `step-m23-13`，本卡不重复实施）：
  - 调试扩展（step/断点/GDB/ELF 等）与 GDB 可行性验证在 `step-m23-13`；
  - 视产品需要再加 Monitor（变量轮询/波形）、RTT（固件 RTT 控制块）、Commander/Zone 等 ESP 对应能力，逐项评估；每项先在 capabilities/`transports` 声明，未实现返回 501。
  - esptool/OpenOCD sidecar、驱动引导、CLI 重打包与子模块指针同步在 `step-m23-14`；本卡启动前应确认其已完成。
- **Phase 3B：前端统一**：
  - 启动/设备选择：一个 OMNI Link 列出 ARM 探针（CMSIS-DAP/J-Link）与 ESP 设备（COM/CDC + USB-JTAG）；`DeviceSwitcher` 切换；
  - Flasher：ESP 接入现有 OMNI Link Flash 体验（默认 esptool/CDC；JTAG 作为可用 transport）；Serial Viewer：复用现有串口页/ESP CDC 语义；
  - Debug 页（或 `omni debug` 对应页面）：ESP 支持 halt/run/reset/regs/mem/bp/GDB 指示，能力不足的子页隐藏/置灰；ARM 各页面回归不变；
  - 页面按 capabilities 启用，不为 ESP 复制一套独立壳；ESP 应用现有组件（Flasher/Serial/Settings）迁入共享 UI 包或 dsh UI 层，避免两套 store；
  - `@omni-link/ui` 可继续作为主应用内共享包（若保留多应用再考虑 `omni-ui` 独立仓库）。
- **Phase 3C：退役 `omni-link-esp`**：
  - 确认 ESP 在 OMNI Link 中 Flasher/Serial/Debug 等主路径通过真实硬件与 ARM 回归；
  - 移除独立 Electron 壳/构建/安装器/自动更新/文档入口；`omni-link` 单应用发布；更新 D14 与 README/HANDOFF/backlog；
  - 保留川流/后端服务 `esp` 与 `bus`，只是前端不再有第二个应用。

## 2. 能力矩阵（单应用页面门控依据）

| 页面/命令域 | ARM（link/pyOCD） | ESP CDC（esptool） | ESP USB-JTAG（OpenOCD） | 不支持时 |
|---|---|---|---|---|
| Flash / Program/Verify/Erase/Read/Reset | ✅ pyOCD | ✅ 默认（esptool） | ✅ program/verify/reset（Phase 2；erase/read 按验证结果） | 缺 transport 时隐藏/提示 |
| Serial | ARM VCP 经 bus | ✅ CDC COM | CDC 可共存（Serial 仍走 COM） | — |
| Debug（halt/run/reset/regs/mem） | ✅ link debug | — | ✅ Phase 2 subset；Phase 3 扩展 step/bp/GDB | 不支持的子命令报 capability |
| Monitor / RTT / Commander / Zone / rtos | ARM 已有 | 后置评估 | 后置评估（RTT 需固件 RTT 控制块；不把 CDC Serial 当 RTT） | 隐藏/置灰，后续 step |
| Build/Toolchain | ✅ omni build/toolchain | ✅ 已通用 | — | — |

## 3. 实施顺序

1. **3A**：先在 esp 服务补齐 Debug 页面所需 API（step/bp、GDB port、内存写入、ELF 解析可在 CLI/前端做）和测试；Monitor/RTT 另立子卡，不阻塞合并。
2. **3B-1**：在现有 `omni-link-esp` 中把页面改成 capability/transport 驱动（作为孵化，不直接改 ARM 主应用）；验证 ESP Flasher（CDC+JTAG）、Serial、Debug 页面真实硬件。
3. **3B-2**：将 ESP 通道发现接入 OMNI Link 的 probe/device store 与启动/切换流程：统一 channels 聚合（复用后端 `kind/capabilities/transports`；主应用调用 esp 服务与 link 服务）；`omni-link` 启动/切换路径支持 ESP；对应页面在 ESP 选中时显示/隐藏正确；
4. **3B-3**：迁移 ESP 页面组件/服务/测试/文案到 OMNI Link（能复用 ARM 页面则复用；ESP 专属调试/串口配置保留）；`@omni-link/ui` 共享组件使用；typecheck/test/build/UI smoke 真机验证。
5. **3C**：删除 `omni-link-esp` 壳/构建/安装脚本/文档/子模块引用；更新 D14、`PLAN.md`、M23 卡、HANDOFF、changelog；保留 `esp` 服务；全量回归（ARM 探针 + ESP COM15）。

## 4. 验收

- 后端：Phase 3A API 单测；能力声明与实现一致（没有出现 capability 声称支持但返回 501 的页面）。
- 前端：`omni-link`（改造后）`npm run typecheck`/`npm test`/`npm run build` 通过；headless UI smoke/截图：
  - 仅接 ARM DAPLink：原 Zone/Flash/RTT/Monitor/Commander 行为与改前一致（ARM 回归）；
  - ESP32-S3（COM15 + USB-JTAG）被列出：Flash 默认 esptool 成功（备份/回读/擦除/校验/复位按能力）、Serial 读写/回显、Debug 页 halt/run/regs/mem（+ 已有 bp/step 若已实现）通过，并记录 PC/寄存器/内存实际值；
  - 无 JTAG 能力/驱动缺失时 Flash(CDC)/Serial 仍可用，Debug 页面显示明确原因；ARM 页面在 ESP 选中时不显示/正确置灰；
  - 切换 ARM ↔ ESP、两设备并存无 COM/目标租约冲突（409 有清晰提示，释放后可继续）。
- 退役：`omni-link-esp` 构建/安装产物不再发布，README 指向单应用；`git status` 无生成物；计划/决策/记录（`records.md`）回填实测值。
- 文档：D14 更新为单应用/能力路由；M23-4b 卡与 `omni-link-esp` 的 README/AGENTS 标明并入/归档。

## 5. 风险与回滚

- 单应用改动面大（路由/store/凭据/页面门控），先孵化后合并、按能力开关逐步放开；任何一步失败可保留 `omni-link-esp` 作为回退安装包，直到全部验收通过再退役。
- RTT/Monitor/Zone 等语义与 ARM pyOCD 不同，不能只改 logo；不具备能力时明确隐藏，避免用户误以为可用。
- 两个后端版本/协议不一致导致页面误判：统一读 `capabilities`/`transports` 并在后端返回可操作错误；更新版本门禁。
- 回滚：3B 阶段只在 feature flag/通道能力下启用 ESP；3C 删除前先 archive `omni-link-esp` 与构建产物（不删除历史提交）；必要时恢复独立应用发布。

## 6. 本步不做

- 把全部 ARM 专属能力（FreeRTOS 感知、RTT 控制块、Zone 全功能、Monitor 全量）一次性搬到 ESP；
- OpenOCD/probe-rs sidecar 打包与签名（D38 的独立打包 step，可并行）；
- 无线/Wi-Fi/BLE、USB OTG 等 M23-8 内容。
