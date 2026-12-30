# step-m23-12d：ESP Commander 页面适配（后端 esp Commander 适配层，OpenOCD + GDB-backed 命令）

> 状态（2026-12-30）：**已实施并完成本机 COM15/隔离 UI 验证，待用户检查；尚未提交**。后端 `esp` 版本本地升至 0.5.0（已构建并安装到本机 CLI store）；官方发布/lock 尚未收口（见 §8）。Serial 后置。
> 依据：`step-m23-12`（Phase 3B）、[README.md](README.md)、M23-13/M23-16 已落地的 esp 调试 API；用户指出 ARM Commander 是后端复用 pyOCD 命令系统，要求 ESP 采用对应架构并适配右侧操作/例程/流程。
> 前置：ESP Flash（12b）与全局日志/通知统一整理已提交 `be51fcc`；本轮计划位于 OMNI Link 与 `omni-backend` 两个仓库，**本步需要修改 `omni-backend/esp`，不能只改前端**。

## 0. 范围与结论

- **目标**：让现有 `/commander` 页面支持 ESP USB-JTAG（OpenOCD）。架构对齐 ARM Commander：**前端只负责终端输入/历史/补全/展示，后端 esp 提供 Commander 命令注册表与执行器**，不再由前端把命令映射到散落的 debug REST API。
- **执行后端**：`omni-backend/esp` 新增 Commander 适配层；OpenOCD 原生命令由持久 OpenOCD TCL 会话执行/封装，GDB-backed 命令复用已有 `jtag_backend` 的 `disasm`/`stack`/`locals`/`elf` 实现。
- **前端**：复用现有 `/commander` 页面、xterm 终端、`CommandSidebar`、命令参考/示例弹窗；新增 ESP profile 与对应的**操作（快捷命令）、例程（示例）、流程（常用流程）、路径插入**。
- **非目标**：Serial Viewer（另行后置/倾向 OMNI Bus）；ESP Zone/Debug 主页面、Monitor/RTT/RTOS/外设面板；ARM Commander 行为/命令清单/示例/流程改动；`step over/out`、`reset break-symbol` 等后端未稳定能力；ESP 烧录走 JTAG；任意 OpenOCD TCL 直通（本步不做裸 TCL；见 §6 待确认）。

## 1. 现状证据（2026-12-30 实测）

- ARM Commander 的复用点在后端：`src/services/commander.service.ts:30–64` 前端只调 link `/api/probes/{uid}/commander/exec|commands|reset|cancel`；`omni-backend/link/core/commander_backend.py` 用 pyOCD `CommandExecutionContext` 执行并返回 `{success, output, error, command}`。
- 当前 `/commander` 对 ESP 隐藏：[device-routes.ts](../../../src/lib/device-routes.ts) 第 1–6 行 `ESP_HIDDEN_ROUTES=/zone,/commander,/rtt,/monitor`；Commander 是 keep-alive 页面，当前目标只读 `probe.store`（`src/pages/commander/index.tsx:26–44`）。
- 当前 Commander store 只有一个 `execute(uid, cmd)` / `fetchCommands(uid)`（`src/stores/commander.store.ts:40–80`），无 target kind/uid 缓存隔离；`Terminal` 无 uid 文案是 `Error: No probe selected`（`src/pages/commander/components/Terminal.tsx:292–297`），Ctrl+C 调 link `/commander/cancel`（`:610–623`）。
- 右侧栏当前是纯 ARM 语义：
  - `CommandSidebar.tsx:57–74` 写死 pyOCD 快捷命令（`halt/continue/step/break/where/reset/reg/read32/write32/unlock/erase/load/savemem/elf`）；
  - `:283–305` 路径转换固定插入 `load <path>`；
  - `:473–543` 写死三组 ARM 常用流程（含 `erase`/`load`/`unlock`/`savemem`）；
  - `:630–760` 的命令参考/例程弹窗读取后端 `CommandInfo.examples` 与 `extra_help`，本身可复用，但需要 ESP 后端提供 ESP 的目录与例程。
- ESP 调试后端现状：
  - `omni-backend/esp/api/esp.py:182–318` 暴露 session/stop、status/halt/run/reset/step、bp、source files/line/symbol、functions/callgraph/hover/watch eval、regs、elf、stack、locals、disasm、mem read/write。
  - `esp/core/jtag_backend.py` 已封装这些调试动作；`esp/core/openocd_runner.py` 维护持久 OpenOCD 进程（动态 `tcl port`，`telnet port disabled`）与 `OpenOcdSession._rpc()`（TCL socket，0x1A 结束）；GDB-backed 输出由 GDB/ELF runner 提供。
  - `esp/core/openocd_runner.py:30–35` 的 `JTAG_DEBUG_CAPABILITIES` 只列 `debug.status/halt/run/reset/regs/mem`，与 API 已实现能力不一致；本步一并校正或在 Commander 中显式记录（§6）。
- ESP 日志：esp 服务没有 WS `log` 流，前端可用现有 `LogSource='commander'`, `device:'esp'` 写入错误。

## 2. 后端 esp Commander 契约（新）

### 2.1 HTTP API（新增于 `omni-backend/esp`）

对齐 link 的 Commander 返回结构，让前端 Commander 的 service/store 只需切换 base/kind：

```text
GET  /api/esp/commander/commands            （无 uid；用于未连接时的命令参考）
GET  /api/esp/{uid}/commander/commands      （连接态；返回可用命令、帮助、ESP 示例）
POST /api/esp/{uid}/commander/exec          Body: {"command": "..."}
  -> {success: boolean, output: string, error: string|null, command: string}
```

- 不新增 `/commander/reset`、`/commander/cancel` 的 ESP 版本；ESP 不显示“重置命令上下文”，Ctrl+C 不调用取消接口（`stop` 或显式断开清理负责结束会话）。
- `exec` 的命令级错误（未知命令/用法错误/OpenOCD/GDB 错误/租约 409/OpenOCD 不可用）统一返回 HTTP 200 的 `{success:false, error:<后端原文>, output:<已有部分输出>}`，与 ARM Commander 行为一致；避免前端只看到 axios "Request failed with status code …"。未知 uid/服务不可用可走标准 HTTP detail，前端 service 提取原文。
- 执行必须置于线程/`asyncio.to_thread` 中，避免阻塞 esp 服务事件循环；与现有 `jtag_backend` 会话/锁/租约生命周期一致。

### 2.2 命令目录（`commands` 返回的 `CommandInfo` 兼容 ARM 结构）

`name/aliases/category/usage/help/extra_help/requires_connection/examples` 全部由 ESP 后端提供，前端不再硬编码 ARM 的 pyOCD 命令或示例。

**命名策略（建议）**：ESP-IDF 官方文档的调试命令并不是一套独立的“ESP 命令名”，而是 GDB 命令（如 `continue`、`break`、`bt`、`info registers`、`info locals`、`disassemble`，以及其启动脚本里的 `mon reset halt`、`thb`）和 OpenOCD 命令。因此首版：

- 以 **OpenOCD 原生命令为 canonical**（下表 A/B/C 的 name）。
- 接受 ESP-IDF 常用的 **`monitor` / `mon` 前缀**：`mon reset halt`、`monitor halt`、`mon mdw ...` 等等价于去掉前缀的 OpenOCD-backed 命令；不把任意 Tcl 通过该前缀透传。
- 提供**语义完全等价的 GDB 风格别名**（`aliases` 字段、帮助与补全同时列出）：
  - `continue`、`c` → `resume`
  - `backtrace`、`bt` → `stack`
  - `info registers` / `info reg` → `reg`
  - `info locals` → `locals`
  - `disassemble` → `disasm`
- 不强行添加语义不等价的别名：`break`/`hbreak`/`thbreak`（GDB 源码/符号断点 ≠ OpenOCD 地址硬件断点）、`next`/`finish`/`watch`、`x`（GDB 内存语法）首版不纳入；`break` 等若后续需要，用后端已有源码断点 API 单独设计。`esp32 apptrace` 等 Espressif OpenOCD 扩展、`idf.py` 命令不在本步。

**A. OpenOCD-backed（命令名/语义对齐 OpenOCD，持久 TCL 会话）**

| 命令 | OpenOCD 语义 / 后端映射 | 例程（后端提供） |
|---|---|---|
| `halt` | `halt` | `halt` |
| `resume` | `resume` | `resume` |
| `step` | `step` | `step` |
| `reset halt` / `reset run` | `reset halt` / `reset run` | `reset halt`、`reset run` |
| `reg [name...]` | OpenOCD `reg`；无参列全部，带参按寄存器名筛选 | `reg`、`reg pc`、`reg ps pc` |
| `mdw <addr> [count]` | word 读取（OpenOCD `mdw`） | `mdw 0x3FC88000 8` |
| `mww <addr> <value...>` | word 写入（OpenOCD `mww`） | `mww 0x3FC88000 0x12345678` |
| `bp [addr [length [hw]]]` | OpenOCD `bp`；无参列出断点，带参设置硬件断点（默认 `length=2`、`hw`） | `bp`、`bp 0x42000000 2 hw` |
| `rbp <addr>` 或 `rbp all` | OpenOCD `rbp` 删除指定/全部断点 | `rbp 0x42000000`、`rbp all` |

**B. 适配层扩展（仍需持久 OpenOCD 会话，不是 OpenOCD 原生命令）**

| 命令 | 说明 |
|---|---|
| `status` | 复用 `debug_status`，输出 `state`/`PC`/`debugcause`/`debug_reason`（等价 OpenOCD `esp32s3.cpu0 curstate` 的友好版；不暴露任意 target 前缀本身，只提供 `status`） |
| `stop` | 调用 `DELETE /debug/session` / `debug_stop` 释放 OpenOCD 调试会话；不改变目标代码/Flash 状态 |
| `help [command]` | 本地生成命令目录/用法/示例文本，不向 OpenOCD 发请求 |

**C. GDB-backed 扩展（复用现有 `jtag_backend` 实现，输出纯文本）**

| 命令 | 后端调用 | 输出 |
|---|---|---|
| `disasm <addr> [length] [count]` | `debug_disasm`（GDB/ELF） | 地址/字节/助记符/操作数逐行 |
| `stack [--locals]` | `debug_stack` | 调用栈帧，含 `--locals` 时逐个局部变量/形参 |
| `locals` | `debug_locals` | 当前函数局部变量/形参 |
| `elf load <path>` / `elf info` | `elf_load` / `elf_info` | 加载路径/状态/源文件计数；失败原文 |

- **不实现**：`step over/out`、`reset break-symbol`、`periph`/`monitor`/`rtt`/任何 pyOCD-only 命令、任意 Tcl 直通。OpenOCD 的 `wait_halt`/`shutdown` 等不在首版白名单；`stop` 是适配层安全封装，不允许 TCL `shutdown`。
- 参数解析：后端统一解析（空格分词、引号支持文件路径）；地址支持 `0x...`/十进制；数值范围/参数个数本地校验，错误进入 `{success:false,error}`。路径中的引号/反斜杠需正确保留，不接受命令分隔符/换行注入。
- 安全性：**不使用任意字符串直接 `_rpc(command)` 的通用透传**；每个命令有明确参数校验和允许的 OpenOCD 子命令，避免经 HTTP 暴露 `exec`/`source`/文件写入/Tcl 替换等危险能力。原生命令通过 `jtag_backend` 的既有安全封装或针对白名单命令的专用方法执行；输出不稳定时在后端格式化，前端只展示文本。
- 能力声明：同步把 `JTAG_DEBUG_CAPABILITIES` 补齐到本步实际支持的命令能力（至少 `debug.step`、`debug.bp`、`debug.elf`、`debug.disasm`、`debug.stack`、`debug.locals` 等），并加测试保证声明与 API/Commander 目录一致；具体字段以现有命名风格为准。

### 2.3 生命周期/错误（对齐 ARM 的默认行为）

- `status`/控制/查看命令按现有 `jtag_backend` 规则确保会话/target lease（保持 `step-m23-16` DI 恢复逻辑）；所有输出保留 409/503 的后端原文。
- **与 ARM 对齐的清理规则**：ARM 探针断开/被移除时 link 后端会 `commander_backend.reset_context(uid)` 并释放上下文；ESP 在用户显式断开 ESP 时（若 Commander 已建立过 `jtag-debug` 会话）由前端/后端 best-effort 调 `debug_stop`，之后页面回到未连接态；这是 12a “断开只清 UI”之外的必要补充（仅在确有 Commander 调试会话时）。**切换 activeKind 到 ARM 不等同于断开 ESP，不自动 `debug_stop`**（与 ARM 已连接探针不因切换页面/视图而断开一致）；显式 `stop` 命令也关闭会话。Flash 接入时现有 esp 后端会自动停止自身 `jtag-debug` 会话（`esp_backend.py` 253–260 附近），随后 Commander 下一条命令按需重建。
- 未连接/未识别：与 ARM 一致，页面仍可进入、侧栏快捷/流程按钮禁用、命令参考可用（ESP 无 uid 目录用 `/api/esp/commander/commands`）；终端执行命令返回 `ESP 调试器尚未连接` 之类的明确错误，不抛未捕获异常。`usb-jtag` 不可用时补 `reason` 提示。
- **日志/通知与 ARM 一致**：命令失败只在终端显示 `Error: ...`（保留后端原文），前端不额外写全局日志、不弹 toast；ARM 原本就是该行为，撤回上版“ESP 失败写全局日志”的建议。后端仅用 Python logger 记录锁超时/内部故障（esp 无 WS log），成功命令只输出到终端。若以后要统一写全局日志，另立日志增强 step。
- ARM 的“重置命令上下文”用于重建 pyOCD Commander 上下文；ESP 适配层无对应持久上下文，ESP 下隐藏该按钮（差异可接受）；Ctrl+C 取消在 ARM 调 link `/commander/cancel`，ESP 首版因 OpenOCD/GDB 取消能力未实现而返回“不支持中途取消，请等待或使用 stop”，不调用 link 接口。

## 3. 前端适配契约

### 3.1 目标解析与服务层

- `CommanderPage` 按 `useDeviceSelection.activeKind` 选择 ARM/ESP target：
  - ARM 保持 `useProbeStore` 现有逻辑；
  - ESP 取 `useEspStore` 的 selected channel uid + `info`；`connected` 至少要求 `info`；`usb-jtag` transport 不可用时页面只读并展示 `reason`。
- `CommanderPage` 在 ESP 下显示（从 `ESP_HIDDEN_ROUTES` 移除 `/commander`，`/zone,/rtt,/monitor` 仍隐藏），导航顺序仍为 Flash → Commander → 工具/设置；不新增页面。
- `commander.service.ts` 改为 `execCommand(uid, command, kind: 'arm'|'esp')` / `listCommands(uid|null, kind)`：
  - ARM 请求 `/api/probes/{uid}/commander/...`（行为不变）；ESP 通过 `espClient()` 请求 `/api/esp/{uid}/commander/...`（无 uid 用 `/api/esp/commander/commands`）。
  - `resetContext`/`cancelCommand` 仅在 ARM 调用；ESP 路径前端 no-op/提示不支持，不构造 link 请求。
- `commander.store.ts` 的 `execute`/`fetchCommands` 接受 target kind；以 `kind:uid` 作为命令缓存/失效 key；ARM↔ESP 或 uid 变化时清旧命令/加载新目录并重绘 banner（防止 keep-alive 页面残留）；历史可保留但只对当前目录命令补全。
- `Terminal.tsx`：新增可选 `targetKind`/`emptyTargetMessage`（或 `profile`）；无目标时 ESP 显示 `ESP 调试器尚未连接`；Ctrl+C 在 ESP 下显示不支持，不调用 link cancel；保留 Zone ConsoleDock 的默认 props 兼容。

### 3.2 右侧栏“操作 / 例程 / 流程”的 ESP 版本

`CommandSidebar` 增加 `profile: 'arm' | 'esp'`（默认 arm）。ESP 下：

1. **操作（快捷命令区）** 替换 `QUICK_COMMANDS` 为 ESP 专属集合（复用现有按钮网格/图标样式），建议：
   - `Run Control`：`status`, `halt`, `resume`, `step`, `reset halt`, `reset run`, `stop`
   - `Registers / Memory`：`reg`, `mdw `, `mww `, `disasm `
   - `Breakpoints / Stack / ELF`：`bp `, `rbp `, `elf load `, `elf info`, `stack`, `locals`
   （带尾空格表示点击后插入终端等待补参数；实际集合与后端 `commands` 目录一致，前端单测校验每个快捷命令名存在。）
2. **例程（示例弹窗）** 完全由 ESP 后端 `CommandInfo.examples`/`extra_help` 驱动：显示运行控制、寄存器、内存、断点、反汇编、调用栈、ELF 的 ESP 示例；不再使用 link/pyOCD 的命令帮助/例程。示例弹窗布局、复制按钮保持现状。
3. **流程（常用流程区）** 替换为 ESP 流程，不再出现 `erase`/`load`/`unlock`/`savemem`：
   - **暂停看现场**：`halt` → `status` → `reg` → `stack` → `locals`
   - **断点调试**：`elf load ` → `bp ` → `reset halt` → `resume` → `step` → `disasm `
   - **复位控制**：`reset halt` → `status` → `reset run` → `status`
   步骤按钮复用 `WorkflowStep`：带尾空格的插入不执行，其余按现有逻辑执行/插入。
4. **路径转换区** 在 ESP 下保留但改变动作：按钮文字/标题改为“插入 elf load”（或等价文案），把转换后的路径以引号/转义包裹生成 `elf load "<path>" `；不再插入 ARM 的 `load`。
5. **隐藏** ESP 不适用的“重置命令上下文”；清屏保持；空状态/命令参考区仍显示 ESP 目录。

- ARM 下以上四处保持当前实现/外观/命令，不做顺手清理。
- 上下文/错误：ESP 下无命令列表请求失败/无 `usb-jtag` 时显示可读错误，不清空 ARM 命令缓存；`list` 继续本地拦截。

### 3.3 日志与通知

- 与 ARM Commander 保持一致：失败/租约错误只在终端显示（后端原文）；前端不额外写 `useLogStore`、不弹右下角通知；成功命令只输出终端。后端 Python logger 用于内部诊断，esp 无 WS log。通知/日志规范保留给未来统一增强。
- ARM Commander 日志/通知/终端文案不变。

## 4. 改动面清单

### 后端（`omni-backend/esp`）

| 文件 | 改动 |
|---|---|
| `esp/core/commander_backend.py`（新） | 命令注册表/文档/例程/解析白名单；OpenOCD-backed 与 GDB-backed 执行、输出格式化；`get_commands(uid?)`、`execute(uid, command)` 返回 ARM 同形结果 |
| `esp/core/jtag_backend.py` / `openocd_runner.py` | 如缺少命令级方法则增加受控的 OpenOCD 会话读取/命令封装；确认 `reg`/`mdw`/`mww`/`bp`/`rbp` 的 TCL 调用与输出解析；补齐 `JTAG_DEBUG_CAPABILITIES` 与测试 |
| `esp/api/esp.py` 或新 `esp/api/commander.py` + `server.py` | 注册 `/api/esp/{uid}/commander/commands|exec` 与 `/api/esp/commander/commands`；请求模型/响应结构；`asyncio.to_thread` |
| `esp/tests/test_esp_commander.py`（新/扩展） | 命令目录/示例一致性；命令解析与白名单负向（`exec`、换行、分号、未知命令、错误参数）；OpenOCD-backed 与 GDB-backed mock 执行/输出/错误原文；capability 一致性；HTTP 路由契约 |
| ESP 版本/制品 | 按仓库规则 bump esp 服务版本，重建 esp bundle；在 `omni-link` 更新 lock/安装清单后才能实机验收（当前 lock 仍是 esp 0.4.0/link 1.0.1） |

### 前端（`omni-link`）

| 文件 | 改动 |
|---|---|
| `src/lib/device-routes.ts`、`device-routes.test.ts` | ESP 显示 `/commander`；其余隐藏路由/ARM 断言更新 |
| `src/services/commander.service.ts` | target kind 分派；ESP Commander REST 客户端；reset/cancel 仅 ARM |
| `src/stores/commander.store.ts` | kind/uid 缓存失效；ESP 目录来自后端；执行结果/错误透传；新测试 `commander.store.test.ts` |
| `src/pages/commander/index.tsx` | 目标解析按 activeKind + selected ESP；ESP 只读条件/banner/命令加载；切换目标清理/重绘 |
| `src/pages/commander/components/Terminal.tsx` | 可选 target/profile/空目标文案；Ctrl+C 分支；默认 ARM/ConsoleDock 兼容 |
| `src/pages/commander/components/CommandSidebar.tsx` | ESP quick commands / 路径转换 `elf load` / 隐藏 reset context / ESP workflows / 示例来自后端目录；ARM 保持 |
| `src/services/esp.ts`（或新增 espCommander client） | 若需要封装 port/status；不新增 ESP Commander 解析逻辑（解析在后端） |
| 日志/通知调用 | 不新增前端全局日志/通知（对齐 ARM；失败仅在终端显示） |

## 5. 验证

### 5.1 后端

- `python -B link/tests...` 无关；本步在 `omni-backend` 运行：
  - `python -B -m pytest esp/tests/test_esp_commander.py -q`（及现有 `esp/tests` 回归）全绿。
  - 对命令解析做负向：空/未知/不支持、`exec`/`source`/`shutdown`/`;`/换行/Tcl 替换、引号路径、非法数值/地址/位宽，全部返回 `success:false` 且不调用 OpenOCD/GDB。
  - Mock `jtag_backend` 验证每个 OpenOCD-backed 命令的 TCL/方法调用与输出；GDB-backed 的 `disasm/stack/locals/elf` 使用现有方法并保留错误原文；`stop` 调 `debug_stop`；`status`/`help` 输出。
  - capability 列表与 `/commands` 返回（或 API 清单）一致；更新后无旧 `JTAG_DEBUG_CAPABILITIES` 缺口。
- 制品：新 esp bundle 构建/安装后，用隔离实例确认 `/api/esp/{uid}/commander/commands|exec` 实际响应；未发布前 UI 实机不能算通过。

### 5.2 前端

```powershell
npm run typecheck
npm test
npm run build
```

- `commander.store.test.ts`：kind/uid 路由 URL（ARM link vs ESP esp）、切换目标清旧 commands、失败原文保留；ESP 不发 link 请求；无 uid 时使用无 uid commands。
- `CommandSidebar`/纯逻辑测试（能测的部分）：ESP quick/workflow 命令名均在 ESP 命令目录 fixture 中；路径插入生成 `elf load "<path>" `；ARM 常量/流程不变；`device-routes.test.ts` 更新。
- 全量现有测试保持通过（当前基线 14 files/66 tests）；计划/记录回填实际命令输出。

### 5.3 实机/隔离 Electron（COM15 USB-JTAG，空闲租约）

- ESP 连接后导航显示 Commander；右侧操作/例程/流程均为 ESP 内容（不出现 `read32`/`write32`/`load ...`/`unlock`/`erase`/`savemem` 等 ARM 项）；`help`/命令参考显示 ESP 示例。
- Commander 执行：`status`、`halt`、`resume`、`step`、`reg pc`、`mdw 0x… 4`、`disasm 0x…`、`stack`、`locals`、`elf load <console.elf>`/`elf info`、`bp`/`rbp`、`reset halt`/`reset run`；至少验证控制/查看 + 一个 GDB-backed 命令真实输出；写内存/断点/复位按安全路径验证，不破坏固件/不抢其他会话。
- 错误/边界：`exec ...`/`source ...`/`shutdown` 等危险或未列命令被拒绝；错误参数/不存在地址/未加载 ELF/未连接/USB-JTAG 不可用显示原文或清晰 `reason`；不做未捕获异常/无后端进程残留。
- 切换 ARM↔ESP：终端清屏/命令列表切换/历史不串；ARM Commander 原有命令、示例、流程、`load` 路径插入、Ctrl+C 取消和 Zone Console 仍正常。
- 日志：ESP Commander 失败只在终端显示，不新增全局日志/不弹 toast（与 ARM 一致）；后端 Python logger 可记录内部锁超时。
- 硬件不可用/租约占用时如实记录待实机验收，不抢锁。

## 6. 已确认决策（2026-12-30 用户确认“按计划开始”）

- **命令命名/别名**：按 §2.2 采用 OpenOCD 原生命令为 canonical，接受 `monitor`/`mon` 前缀和语义等价的 GDB 别名（`continue/c`→`resume`、`backtrace/bt`→`stack`、`info registers/reg`→`reg`、`info locals`→`locals`、`disassemble`→`disasm`）；`break`/`next`/`finish`/`x` 首版不纳入。
- **白名单与适配层**：只暴露受控命令，不做任意 Tcl 透传；保留 `status`/`stop`/`help`。
- **右侧栏**：ESP 快捷操作、后端 ESP 例程/帮助、三条 ESP 流程（暂停看现场/断点调试/复位控制）、路径转换 `elf load "<path>"`；隐藏 reset context。ARM 保持不变。
- **生命周期/默认行为**：显式断开 ESP 时清理已建立的 Commander 调试会话；切换 ARM/ESP 视图不主动断开；未连接页面可进、侧栏禁用、命令返回未连接错误；失败只在终端显示、不写全局日志/不弹 toast；`Ctrl+C` 暂不支持中途取消；隐藏“重置命令上下文”。与 ARM 现有行为对齐或记录为明确差异。
- **后端制品**：补全 `JTAG_DEBUG_CAPABILITIES`，esp 版本 bump 至 0.5.0；已本地构建并安装用于实机验收。**`omni-artifacts.lock.json` 仍为 esp 0.4.0，未发布官方制品/未更新 lock**，见 §8 遗留项。

## 7. 风险与回滚

| 风险 | 处理 |
|---|---|
| 后端改动涉及新 esp 版本/制品发布，实机验收延后 | 先完成后端单测与 mock，再按现有发布链构建 esp bundle/更新 lock；未发布前明确标记 `待实机验收` |
| 暴露任意 OpenOCD Tcl 的命令注入/`exec` 风险 | 禁止通用 Tcl 透传；后端命令注册表+严格解析/参数校验；负向测试注入字符/命令；仅白名单命令可调用 |
| OpenOCD 原生命令在版本间输出格式/参数差异 | 用当前 esp backend 已锁定的 OpenOCD 版本实测，命令解析/格式化以后端单元测试固定；不稳定输出改用现有 `jtag_backend` 封装但仍保留命令名 |
| GDB-backed 命令与 OpenOCD 会话互相干扰/租约 | 复用 `jtag_backend` 现有线程锁/会话；保持 `asyncio.to_thread`；不绕过 target lease；测试 409 原文 |
| 前端 keep-alive 页面切换设备残留命令/输出 | kind:uid 作为缓存 key；切换清 commands/终端/重绘 banner；单测 + ARM/ESP 互切 smoke |
| 右侧栏 ESP/ARM profile 串用 | `profile` 默认 arm；ESP 独立 quick/workflow/path 行为；单测确保 ESP 命令都存在后端目录；ARM 回归不变 |
| 误改 ARM Commander/pyOCD 行为 | ARM service/命令目录/侧栏默认参数不动；全量测试 + 实机 ARM 命令列表/流程验收 |
| 制品/版本不匹配（esp 0.4.0 无新端点） | 前端在 404/不可用时显示清楚原因，不崩溃；最终验收要求新 bundle；记录 lock/版本/SHA |

回滚：后端 esp 新 Commander 路由/模块可单独回退（版本回到旧 esp bundle）；前端回滚 `commander.service/store`、页面/侧栏/profile 与路由门控即可恢复 ARM-only Commander；无数据库/持久化迁移。

## 8. 记录区（实施后回填）

| 项目 | 结果 |
|---|---|
| 日期/执行者 | 2026-12-30，编码代理（omni-link + omni-backend 工作树未提交） |
| 用户确认 | 按修订计划开始：白名单、`status/stop/help`、GDB-backed 命令、右侧栏 ESP 版本、OpenOCD canonical + `monitor` 前缀 + GDB 等义别名、与 ARM 对齐的默认行为 |
| 后端 esp tests | `python -B -m pytest esp/tests/test_esp_commander.py esp/tests/test_jtag_backend.py esp/tests/test_esp_backend.py -q` → **47 passed**（其中 `test_esp_commander.py` 新增 11 tests）；覆盖目录/别名/前缀、OpenOCD 与 GDB-backed 输出、409/错误原文、危险命令/换行/分号拒绝、能力声明 |
| 后端版本/本地 bundle | `esp/server.py BACKEND_VERSION = 0.5.0`；`docs/protocol.md` 增补 §11 Commander 路由与能力；`esp/build.py HIDDEN_IMPORTS` 加 `core.commander_backend`；本地 PyInstaller 构建 `dist/esp-commander/omni-esp-backend`（14814590 B exe + 复用 0.4.0 的官方 sidecars：OpenOCD/GDB/esptool），manifest sha256 `ff7e5556…c60c67e`；`omni backend install` 到 `D:\OMNI_WK\backend\esp\0.5.0` 并 `omni backend resolve esp --protocol 1` 返回 0.5.0。**该 bundle 为未提交源码的本地构建，manifest commit 仍是 df82cd8；不是官方发布制品。** |
| 前端 typecheck/test/build | `npm run typecheck` 通过；`npm test` 当前全量 **16 files / 76 tests passed**（其中本次新增 `commander.service.test.ts` 3、`commander.store.test.ts` 4，并更新 `device-routes.test.ts`；工作树同时含其他会话的 espFlash 未提交改动，未纳入本次修改）；`npm run build` 通过 |
| 后端实机 API（COM15） | 用本机安装的 esp 0.5.0 直接起后端探测：`help`、`halt`、`status`、`reg pc`、`reg`、`mdw 0x40374BB5 4`、`bp`、`elf load`、`elf info`、`disasm 0x40374BB5 32 8`、`stack`、`locals`、`monitor resume`、`stop` 全部 HTTP 200 且 `success:true`；`elf` 用 `omni-embedded/examples/basic/console/.../omni.elf`；证据 `omni-embedded/tmp/m2312d-commander-e2e/backend-probe-results.json` |
| 隔离 Electron UI smoke（COM15 USB-JTAG） | `omni-embedded/tmp/m2312d-commander-e2e/commander-ui-smoke.mjs` → `commander-ui-results.json` **passed=true、console errors=0**：ESP 0.5.0 已选/已连接；ESP 导航 `flash/commander/settings`；右侧 17 个 ESP 快捷操作齐全且无 ARM 项；三条 ESP 流程出现且无 ARM 流程；`help`/`status`/`halt`/`reg pc`/`mdw`/`elf load`/`elf info`/`disasm`/`stack`/`locals`/`monitor resume`/`stop` 真实执行；`shutdown` 被拒绝；路径转换出现 `插入 elf load` 并插入 `elf load "C:/fw/app.elf"`；`status` 开调试会话后点击断开，`omni-target` 无 COM15 租约且无 OpenOCD 残留。截图 `02-commander-open.png`、`04-esp-workflows.png`、`08-disasm.png`、`09-stack-locals.png` 等 |
| ARM Commander UI 回归 | 隔离新实例（未连接 ARM 探针）打开 Commander：ARM banner/快捷命令（continue/break/read32/write32/unlock/erase/load/savemem/where）/Reset/路径插入 `插入 load`/三条 ARM 流程均存在，无 ESP banner/命令/流程；`arm-regression-results.json` **passed=true、errors 0**。未做 ARM 探针实机命令执行（本次硬件为 ESP32-S3；ARM 代码路径仅默认参数/UI 回归） |
| 遗留/踩坑 | ① `omni-artifacts.lock.json` 仍 esp 0.4.0，官方 0.5.0 制品/CLI 安装器与 lock 更新需走发布流程；当前 app 运行时按 CLI store 最新版本解析，本地验收使用 0.5.0。② 测试中一次在调试会话活动时直接用 CDP `Browser.close` 退出测试实例，遗留了该次测试自己的 OpenOCD 子进程（已定位父进程后清理）；用户在 UI 显式断开/stop 的验收路径无残留。app 被强杀时 OpenOCD 子进程清理是既有进程终止边界，可另立生命周期增强。③ Ctrl+C 取消首版不支持、reset context 隐藏为已确认差异；`step over/out` 等未稳定命令不在首版。 |
