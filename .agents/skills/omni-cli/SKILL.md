---
name: "omni-cli"
description: "用 omni CLI（omni-cli 0.61.0+）在真实硬件上联调：经本地 HTTP 后端连接探针、烧录/校验/对比/擦除 Flash、抓取 SEGGER RTT 日志、执行 pyOCD Commander 命令、采集 Monitor 变量波形、查看 RTOS 任务/状态/栈剩余，以及基于 ELF 的源码级调试（断点、寄存器、内存、外设、调用栈）。同时覆盖串口调试（收发/游标续读/清空缓冲/后端录制/定时发送）、网络调试（TCP 服务器与客户端、UDP、ICMP ping、TFTP 传文件）和 USB 调试（USBPcap 抓包、描述符解析/校验/生成、CDC/HID/WinUSB 请求、USB DFU 下载/上传、HID 批量读/CDC 压测、离线 pcap 与真机内置回归用例），以及本地工程命令（build/boards/modules/toolchain；配置与导出经 build 的 CMake target）。适用于实机冒烟测试、串口/网络协议对读、RTT 日志断言、USB 枚举/描述符/请求排查、RTOS 任务与栈排查、运行中目标的寄存器级排查，以及 flash→verify→RTT→断言 的可脚本化 CI 循环。"
---

# OMNI CLI 实机联调

`omni` 把探针、烧录、RTT、Commander、源码级调试和 Monitor 采样统一成命令行，每条命令都带 `--json` 和明确的退出码，因此**实机验证可以写成脚本、放进 CI**。同一二进制还提供 `build` / `boards` / `modules` / `toolchain` 等本地命令，它们**不需要后端和探针**；旧的 `config` 命令已移除。

和 `.agents/skills/jlink-live-debug/` 的分工：

| 需求 | 用哪个 |
|------|--------|
| 烧录 / 校验 / 对比 / 全片擦除 | **omni**（内置 flash 算法、自动校验、超时语义） |
| RTT 日志抓取与断言 | **omni**（环形缓存 + 游标 + JSONL） |
| 源码级断点、变量求值、外设寄存器、调用栈 | **omni**（ELF 会话保存在后端，跨命令可用） |
| 变量波形、周期采样（1 Hz–1 kHz） | **omni monitor**（SWD HSS 非侵入 / RTT 高速） |
| µs–ms 级连续采样、halt 下直接驱动外设做 A/B | jlink-live-debug（pylink 直连） |

原因：每次 `omni` 调用都是一个新进程 + HTTP 往返，**实测单条命令 0.7–1.1 s**（Python 启动占大头），不适合高频逐条采样；`commander shell --command "a; b; c"` 能在一个进程里批量执行多条命令，`monitor` 则在**后端进程内**连续采样，两者都不受进程启动开销限制。

## 环境与自检

| 项 | 本机实测值 |
|----|-----------|
| CLI | `omni 0.60.0`（Python 包名 `omni_cli`，独立仓库 `D:\workspace\embedded\omni-cli`） |
| 安装位置 | wheel：`powershell -File scripts\cli-package.ps1`（在 omni-cli 仓）；源码态用 `python -m omni_cli`（`PYTHONPATH` 指向 omni-cli 仓） |
| 后端 | 独立仓库 `D:\workspace\embedded\omni-backend`，两个服务：`link`（探针/烧录/RTT/调试）与 `bus`（串口/网络/USB）；源码态 `link/server.py`、`bus/server.py` |
| 后端版本基线 | link `0.5.2` / bus `0.5.0`；低于基线只提示、不阻断（命令按缺失字段降级） |
| 后端接入 | 常驻 `omni backend start [link\|bus]` / `--managed`（临时拉起）/ `--backend-port`（接管已有） |
| Python | 3.11（技能脚本只用标准库，`python` 在 PATH 即可） |
| 探针 | SEGGER J-Link Compact PLUS（UID `852001270`）；Geehy CMSIS-DAP（DAPLink，`VID_314B&PID_0101`） |
| 目标 | STM32F407IG → `--target stm32f407xg` / `--jlink-device STM32F407IG`；G32F463RC → `--target g32f463xc` / `--jlink-device G32F463xC`；APM32F407 → `--target apm32f407xg` |
| 固件 | `Objects\stm32f407\omni.hex` / `omni.axf`（Keil）或 `build\stm32f407ig\AC6\Debug\`（CMake） |
| USB 抓包 | USBPcap 1.5.4+（默认 `D:\Program Files\USBPcap`）；`capture start` 先直接抓，USBPcapCMD 报 access denied 时再用**管理员终端** |
| USB 设备 | `examples/usb/usbd_winusb`（C251:0002）、`usbd_hid_custom`（C251:0001）、`usbd_cdc_acm`（C251:0001→COMx） |

```powershell
omni --version
omni backend status     # exit 0=运行中，1=未运行；--json 每服务含 minVersion/outdated
omni system info        # 后端/数据库/Python/pyOCD 版本
omni probe list
omni probe jlink-devices --search STM32F407    # 查 SEGGER 设备名
omni target info stm32f407xg
omni toolchain          # cmake/ninja/编译器最终解析来源
```

> [!IMPORTANT]
> `--jlink-device` 是 **SEGGER 数据库里的设备名**，和 CMSIS-Pack 的型号字符串不一定相同（本机 STM32F407 恰好同名，换芯片时用 `omni probe jlink-devices --search <前缀>` 查）。
> `probe connect` 的 `--target` 是必填项（调试/烧录的芯片型号），与本地命令 `-b/--board`（构建目标板）不是一回事。
> 换芯片先查两处名字，别照抄板名：`omni device list --search <型号>` 给 `--target`（小写、可带 `x` 通配，如 `g32f463xc`），`omni probe jlink-devices --search <前缀>` 给 `--jlink-device`（SEGGER 写法，如 `G32F463xC`）。板级目录名 `g32f463rc` 只是 `-b` 的构建名，两处都不能用。

## 开发循环（改 CLI / 后端时）

调试阶段**不要**打包安装，两边都走源码：

```powershell
# 管理员 PowerShell，omni-cli 仓库根
.\scripts\dev-bus.ps1          # 停掉现有后端，改用 omni-backend/bus/server.py
python -m omni_cli usb capture bind --device USBPcap1
python -m omni_cli usb capture transfers --follow
```

装好 CLI 后，开始菜单的「OMNI CLI Shell」就是终端入口（等价 ESP-IDF Command Prompt）：
打开即是一个已配置好 PATH 的终端，`omni` 直接可用；USB 抓包右键该快捷方式选
「以管理员身份运行」。它会优先在 Windows Terminal 里打开——conhost 的滚动历史会被新输出
顶走，WT 不会，`--follow` 时往上翻才看得住；想留在当前控制台加 `-NoTerminal`。
源码调试时也可以直接 `powershell -NoExit -File scripts\omni-shell.ps1`
（此时 `omni` 指向 `python -m omni_cli`）。

| 改了什么 | 怎么生效 |
|---|---|
| CLI（`omni_cli/**`） | 重跑 `python -m omni_cli ...`，无需重启 |
| 后端（`omni-backend/bus/**`） | 重跑 `.\scripts\dev-bus.ps1`（约 2 秒，会中断当前抓包） |

- 只有发版、验证 frozen 产物、或给 OMNI Bus GUI 用时，才需要 `build.ps1` / `bus/build.py`。
- 安装版 `omni.exe` 是 frozen 的，只会复用安装目录里的后端；源码后端只在
  `python -m omni_cli` 下才会被探测到。两者共用 `%LOCALAPPDATA%\omni-bus\backend.json`，
  **谁先启动谁被复用**——GUI 先开会把它自带的 0.2.0 后端拉起来。
- 安装版装在非默认盘符时：`$env:OMNI_BUS_HOME = "D:\Program Files\OMNI Bus"`（CLI 会去
  `resources\python\omni-bus-backend.exe` 找后端；新版也会从注册表反查安装位置）。
- 想用打包好的后端但不想安装：`$env:OMNI_BUS_BACKEND_EXE = "D:\...\omni-bus-backend.exe"`，
  它优先于安装目录里的 exe。

## 最小闭环

```powershell
omni backend start                    # 默认 link 服务
omni probe connect 852001270 --target stm32f407xg --jlink-device STM32F407IG --speed 4000000
omni probe connect 150710717 --target g32f463xc --jlink-device G32F463xC --speed 4000000
omni flash program .\Objects\stm32f407\omni.hex --json
omni rtt start
omni rtt read --follow --duration 5 --json
omni rtt stop
omni probe disconnect 852001270
omni backend stop
```

构建后直接烧录（runner 会调用 `omni flash program`，仍需后端）：

```powershell
omni build -b stm32f407ig --project-dir examples\basic\template -t flash
```

> [!NOTE]
> `probe connect` 实际默认 `halt`（后端 `connect_mode or 'halt'`，复位并暂停；只有 `-M attach` 才保留现场）。
> 想让它跑起来要 `omni debug run`；而 `omni debug reset` 默认 `--mode halt`，`omni flash reset` 默认复位后运行。

## 命令地图

**硬件类（需要后端）**：

| 区域 | 常用命令 |
|------|---------|
| 后端 | `backend start\|stop\|status [link\|bus]`、`backend list`、`system info` |
| 探针 | `probe list\|status\|connect\|disconnect\|target\|jlink-devices` |
| 芯片 | `target list --search stm32f4`、`target info <part>` |
| Pack/设备库 | `pack list\|preview\|import\|remove`、`device list\|info\|summary\|custom\|flm-info` |
| Flash | `flash program\|verify\|compare\|erase\|blank-check\|read\|fill\|reset\|cancel` |
| RTT | `rtt start\|stop\|status\|channels\|read\|send\|device run\|halt\|status\|reset` |
| Commander | `commander exec <cmd...>`、`commander shell --command "a; b"`、`commander reset\|cancel` |
| 调试 | `debug status\|halt\|run\|step\|reset\|run-to-cursor`、`elf load\|info`、`src files\|line\|content\|search\|symbol`、`bp add\|list\|del\|enable\|disable\|clear`、`regs`、`mem read\|resolve\|usage`、`stack\|locals`、`disasm`、`functions`、`callgraph`、`hover`、`watch eval\|set`、`periph list\|regs\|nvic\|scb\|systick`、`session list\|save\|load\|del` |
| RTT | `rtt status\|scan\|start\|stop\|channels\|read\|send\|device run\|halt\|reset\|status` |
| Monitor | `monitor status\|elf load\|symbols\|var add\|start\|read\|export` |
| RTOS | `rtos status\|list\|show\|follow`（需目标已暂停 + 已加载 ELF；`--rtos auto\|freertos\|rtx5\|threadx\|zephyr\|argon`；`list --stack` 读 FreeRTOS 栈剩余） |
| 串口（bus） | `serial ports\|open\|close\|status\|send\|read\|update`、`serial record start\|stop\|status`、`serial auto-send start\|stop\|update` |
| 网络（bus） | `net interfaces\|ping`、`net tcp-server start\|stop\|status\|send\|kick\|echo\|auto-send`、`net tcp-client connect\|disconnect\|status\|send\|auto-send`、`net udp start\|stop\|status\|send\|echo\|auto-send`、`net read`、`net tftp server-start\|server-stop\|server-status\|server-files\|get\|put` |
| USB（bus） | `usb doctor`、`usb list`、`usb capture start\|stop\|status\|transfers\|detail\|devices\|open\|save`、`usb desc parse\|validate\|build\|emit\|template\|from-capture`、`usb winusb list\|info\|open\|control\|read\|write\|pipe\|echo\|close`、`usb dfu list\|open\|close\|status\|detach\|download\|upload\|leave`、`usb hid list\|open\|read\|write\|feature\|close`、`usb cdc list\|open\|send\|read\|break\|stress\|close`、`usb test run\|list` |
| 文件（后端解析） | `file info <bin/hex/elf>` |

**本地类（不需要后端、不需要探针）**：

| 区域 | 命令 |
|------|------|
| 工程配置/导出 | `build -b <board> --project-dir <project> --configure-only`；`-t export`；`-t menuconfig`（交互终端；改动写回 `prj.conf` / `boards/<board>/board.conf` 后重新 configure） |
| 构建 | `build -b <board> [-c ac6\|gcc\|clang\|ac5] [-t size\|clean\|flash\|run\|rom-report\|ram-report\|footprint\|stack-report\|export\|menuconfig\|<cmake target>]` |
| 板定义 | `boards list\|show\|check\|sync` |
| 模块注册表 | `modules list\|check\|generate [--check]` |
| 工具链 | `toolchain [--json]` |
| 文件 | `file checksum <file>`（纯本地）、`tool map <file.map>` |

### 构建产物与体积

配置生成物都在构建目录里，源码树只留 `prj.conf` / `board.conf` / `Kconfig`：

| 入口 | 生成目录 |
|------|----------|
| `omni build` | `build/<board>/<CC>/<type>/omni/`（`include/generated/omni_config.h`、`.config`、`board_facts.conf`、`build_type.conf`、`omni_sources.json` 等） |
| `omni build -t export` | `out/<board>/omni/generated/`（Keil/cbuild 读取的导出快照） |

`omni build` 结束会打印内存区域占用（20 格 ASCII 条 + 已用/上限/百分比），区域名来自
链接脚本；`--json` 里是 `memory_regions`：

```text
构建完成  18 步  3.0s
  FLASH  [##..................]  30176 B / 256 KB  11.51%
  RAM    [#...................]   9192 B / 128 KB   7.01%
  size          Code=29052 RO-data=1004 RW-data=116 ZI-data=9076
```

条下面的 `size` 行是段级细账（AC6 `Code=`/`RO-data=`/…，GCC/CLANG `text=`/`data=`/`bss=`）；
增量构建没有重新链接时，区域值由 map 的段地址求和或上一次链接的缓存得出。
`-t size` 先构建再跑 size 工具，同样打印这几行。

按**符号**看体积（0.47.0+；构建完成后分析，不占用构建目标）：

```powershell
omni build -b stm32f407ig --project-dir examples\basic\template -t footprint          # ROM + RAM 两份
omni build -b stm32f407ig --project-dir examples\basic\template -t rom-report
omni build -b stm32f407ig --project-dir examples\basic\template -t ram-report --json   # footprint.{rom,ram}
```

输出前 20 个符号 + 其余合计 + 未归入符号（栈/堆/对齐）；`-t footprint` 一次给两份，
也可 `-t rom-report,ram-report`。实现直接读 ELF 符号表，
AC6 `.axf` 与 GCC/CLANG `.elf` 同一套，不依赖 `nm` / `fromelf`；`-t` 的其它值原样透传给
`cmake --build --target`。

按**调用链**看栈深度（0.57.0+；构建完成后分析，不占用构建目标）：

```powershell
omni build -b stm32f407ig --project-dir examples\basic\template -t stack-report
omni build -b stm32f407ig --project-dir examples\basic\template -t stack-report,rom-report
omni build -b stm32f407ig --project-dir examples\basic\template -t stack-report --json
omni build -b stm32f407ig -t stack-report --stack-task uart_thread=1024
omni build -b stm32f407ig -t stack-report --stack-root my_callback --stack-size 2048
```

首次用 `-t stack-report` 时，CLI 会给当前构建目录注入分析开关（AC6 链接 `--callgraph`，
GCC `-fcallgraph-info=su -fstack-usage`，clang `-fstack-usage`），可能触发一次重编译或
重链接；之后增量构建正常。输出按根（`main`、中断、`*Thread`/`*Task`）给最坏深度、
调用链和主栈百分比；任务栈容量不知道时只给深度，可用 `--stack-task` 补。

可信度必须区分：

- AC6：`omni.htm` 的 `Max Depth`，静态**上界**；未含异常帧和中断嵌套；
- GCC：`.ci` 调用图，静态**下界**；函数指针、汇编、预编译库未计入；
- clang：只有 `-fstack-usage` 函数帧，**没有调用链**。

`--json` 的 `stack.confidence` 是 `upper` / `lower` / `partial`；`stack.unknown` 列出
函数指针、递归、汇编等缺口。旧 `omni.htm`/`.ci` 会被拒绝，提示 `--clean` 重建。
分析开关写入构建目录缓存，换编译器/构建类型时各自独立。

**服务路由**：命令组自动决定连哪个后端——`serial` / `net` 走 `bus`，其余走 `link`；
任何叶子命令都能用 `--service link|bus` 覆盖。两个服务是**独立进程、独立登记表**
（`%LOCALAPPDATA%\omni-link\backend.json` 与 `\omni-bus\backend.json`），互不影响。

完整参数见 `D:\workspace\embedded\omni-cli\README.md`，或 `omni <cmd> -h`。

## 串口与网络（bus 服务）

两类命令都走 `bus` 后端，与 GUI 的串口页/网络页**共用同一个后端实例和同一份接收
环形缓存**——GUI 抓着的日志，CLI 也能按游标读到；反之亦然。

### 串口

```powershell
omni serial ports                                    # 枚举（含 VID:PID、厂商）
omni serial open --port COM73 --baud 460800 --id cdc # 多口并行时各给一个 --id
omni serial open --port COM14 --baud 460800 --id ch340
omni serial send --id cdc --text "AT+GMR"            # 文本（默认补 
，--no-newline 关闭）
omni serial send --id cdc --hex "DE AD BE EF"        # 十六进制
omni serial send --id cdc --file .\payload.bin       # 二进制文件
omni serial read --id ch340 --wait 500 --hex         # 等 500ms 内的新数据
omni serial read --id ch340 --latest                 # 只看从现在开始的新数据
omni serial read --id ch340 --follow --out rx.bin    # 持续接收并落盘
omni serial clear --id ch340                         # 清空接收缓冲（释放后端环形缓存）
omni serial close --id cdc                           # 缓存保留，仍可 read 回看
```

**四种接收模式的区别**（选错了会白等）：

| 模式 | 语义 | 典型用途 |
|------|------|---------|
| `read`（无参） | 读缓冲区里**已有**的数据 | 抓完再看 |
| `read --wait MS` | 最多等 MS 毫秒**新**数据，首批到达即返回 | 「发一条、收一条」的 AT 命令式交互 |
| `read --follow` | 轮询直到 `--duration` 或 Ctrl+C | 长时间跟踪日志 |
| `read --latest` | 只读**命令启动之后**到达的数据 | 串口日志很吵，只想看刚触发的输出 |

**游标记忆**：`read` 默认续读上次位置（记录在 `%LOCALAPPDATA%\omni-<svc>\.read_cursor.json`），
所以「send 后 read」不会重放历史；首次读从最旧数据开始；`--since 0` 强制从头，
`--since N` 覆盖记录。`rtt` / `serial` / `net` 三个流式命令共用这一行为。

缓冲被灌满（1 MiB）后，游标被覆盖的读端会从最旧可用数据返回（带 `lost` 警告），
旧日志很容易被误当成刚收到的内容：用 `--latest` 只看新数据，或先 `serial clear` 彻底
清空（bus ≥ 0.4.0；旧后端只推本地游标并在 stderr 说明缓存未释放）。

**后端录制 vs 客户端落盘**：

| | `read --out FILE` | `record start --out FILE` |
|---|---|---|
| 落盘方 | CLI 进程 | 后端读取线程 |
| 关掉终端 | 停止 | **继续** |
| 客户端卡顿 | 可能丢 | 不受影响（与显示解耦） |
| GUI 可见 | 否 | 是 |

长时间抓包（挂着抓一夜、抓偶发问题）用 `record`；临时抓一段用 `--out` 更省事。

```powershell
omni serial record start --id cdc --out D:\log\rx.dat
omni serial record status --id cdc      # 路径 + 已写字节
omni serial record stop --id cdc        # 本次字节数
```

### 网络

```powershell
omni net interfaces                                    # 本机 IPv4
omni net ping 192.168.1.100 -n 4                       # 时延 min/avg/max + 丢包率
omni net ping --last                                   # 查最近一次结果（不重新 ping）

# 本机当服务器，等设备连进来
omni net tcp-server start --port 6000
omni net tcp-server status                             # 客户端 id / 对端地址 / 收发字节
omni net tcp-server send --text "hello"                # 广播；--target c1 指定单个
omni net read --kind tcp-server --peer 192.168.1.101:52036 --hex

# 连设备上的服务器
omni net tcp-client connect --host 192.168.1.100 --port 6000
omni net tcp-client send --text "AT" && omni net read --kind tcp-client --wait 500

# UDP（支持广播）
omni net udp start --port 5000
omni net udp send --to 192.168.1.255 --port 5000 --hex "FF"

# TFTP：给板子传固件/配置，或从板子取文件
omni net tftp server-start --root D:\share             # 本机当服务器（板子来取）
omni net tftp server-files
omni net tftp get --host 192.168.1.100 --remote fw.bin --local D:\tmp\fw.bin
omni net tftp put --host 192.168.1.100 --local D:\tmp\cfg.ini --remote cfg.ini
```

**`net read` 的 `--kind` 必填**（默认 `tcp-client`）：`tcp-server` / `tcp-client` / `udp`
三者各有独立缓存与游标；TCP Server 多客户端时用 `--peer host:port` 只看其中一个。

**定时循环发送放在后端**（`auto-send`），不是 CLI 前台循环：

```powershell
omni net tcp-client auto-send start --hex A1B2 --interval 100
omni net tcp-client auto-send stop     # 返回发送/失败计数
omni serial auto-send start --id cdc --hex 55AA --interval 100
omni serial auto-send stop --id cdc
```

关掉终端仍继续、间隔精度不受客户端调度影响、GUI 同步可见——做心跳/压力测试时
比 `while` 循环可靠。

## USB（bus 服务）

抓包、描述符、请求、回归测试都在 `omni usb` 下。先看系统里有什么设备用 `omni usb list`
（VID/PID、驱动服务、**所属 hub、USB 地址**；`--vid/--pid/--driver` 过滤）。bus 后端 0.3.0+
直接通过 Windows hub IOCTL 读取 `bus.device`（如 `2.47`），**无需启动抓包**；后端查询失败或版本较旧时，
CLI 回退到实时抓包描述符映射。`--json` 的每个设备用 `captureAddresses` 数组返回地址。
`omni usb list --all` 按
root hub 分组树形展示（`├──` 连接线，控制器名 + `USBPcapN` + 当前绑定标记），**bind 前用它确认设备挂在
哪颗 hub 上**；抓包期间枚举到的设备树用 `omni usb capture devices`。**发请求有三条通道，
能力不同**：

| 通道 | 设备条件 | 能做什么 | 不能做什么 |
|---|---|---|---|
| `winusb` | 接口绑定 WinUSB（固件 MS OS 2.0 或 INF） | 任意控制传输、批量/中断收发、pipe 控制、echo | 等时传输；被其它驱动占用时打不开 |
| `hid` | 系统 HID 驱动（免驱） | Input/Output/Feature 报告 | 任意 SETUP |
| `cdc` | 系统 `usbser`（免驱） | 数据收发、BREAK、打开时设置 line coding | 任意 SETUP |

### USB DFU（WinUSB，bus ≥ 0.6.0）

omni 的 `usbd_dfu`（`0xC251:0x0018`）、`usbd_dfu_runtime`（运行时 `0xC251:0x001A`，DFU 模式
`0xC251:0x001E`）在固件里带 MS OS 2.0 WinUSB 描述符，Windows 自动绑定系统 `winusb.sys`，无需
自研驱动或签名。`usbd_dfu_mal`（`0x0483:0xDF11`）留给 ST 官方驱动和 STM32CubeProgrammer，不在
`omni usb dfu` 内。

```powershell
omni usb dfu list                              # 列出 omni DFU WinUSB 设备
omni usb dfu open --id dfu --pid 0x0018        # 打开，自动选择 DFU 接口
omni usb dfu status --id dfu                   # 布局/传输大小 + GETSTATUS
omni usb dfu download --id dfu --address 0x08020000 --file app.bin
omni usb dfu upload --id dfu --address 0x08020000 --length 4096 --out readback.bin
omni usb dfu leave --id dfu                    # manifest/leave，设备可能复位
omni usb dfu close --id dfu

# DFU runtime：先在运行时接口发 DETACH，设备会重新枚举为 DFU 模式（PID 0x001E）
omni usb dfu open --id rt --pid 0x001A
omni usb dfu detach --id rt
omni usb dfu open --id rt                       # 自动选唯一 DFU 设备
omni usb dfu download --id rt --address 0x08020000 --file app.bin
```

`download` 默认按布局擦除目标扇区（`--no-erase` 可关），发完数据后要再 `leave` 才提交 manifest；
`upload` 的 `--out` 写二进制文件，`--json` 的 `dataB64` 是 base64。`detach` 后旧句柄失效，必须重新
`open`；runtime 正常运行与 DFU 模式使用不同 PID（`0x001A` → `0x001E`）。`usb dfu` 需要后端
`bus >= 0.6.0`。

### 抓包（USBPcap）

```powershell
omni usb doctor                                  # 环境诊断（USBPcap / 管理员 / WinUSB）
omni usb capture bind --device USBPcap1          # 绑定默认 root hub（之后 start 不用 --device）
omni usb capture unbind                          # 取消绑定
omni usb capture start --device '\\.\USBPcap1'   # 管理员；多 root hub 时必须指定
omni usb capture transfers                       # URB 列表，带「数据」列（8 字节/行）
omni usb capture transfers --follow              # 实时滚动（Ctrl+C 结束）
omni usb capture transfers --data-per-line 16    # 宽终端可放宽到 16 字节/行
omni usb capture transfers --data-bytes 0        # 隐藏数据列（窄终端）
omni usb capture detail 37                       # SETUP / hex / 解码树
omni usb capture devices                         # 从描述符重建的设备树
omni usb capture open --pcap customer.pcap       # 离线分析，不需要 USBPcap/管理员
omni usb capture save --out session.pcap
```

要点：

- `--device` 写 `USBPcap1` 或 `\\.\USBPcap1` 都行（CLI 会补全成设备路径）；`doctor` 打印的
  就是设备路径，可直接复制。root hub 优先级：显式 `--device` > `capture bind` 的绑定 >
  只有一个时自动选择；多个又没绑定会报错并列出可选值。
- 表格按 Bus Hound 的 **Phase** 组织：控制传输拆成 `CTL`（SETUP 八字节）和 `IN`/`OUT`
  （数据阶段）两行，批量/中断只有一行；`--no-setup` 可只保留数据阶段。
- 「描述」列：控制传输给请求名（如 `GET_DESCRIPTOR(DEVICE)`、`SET_CONFIGURATION(1)`），
  批量/中断只保留 MSC/CDC 这类型级解码，`BULK IN 18B` 这类噪音不再显示；
  完整解码（bmRequestType/bRequest/...）用 `detail`。
- 「数据」列显示 payload 的 hex，默认每行 8 字节（`--data-per-line 4|8|16`），窗口过窄时
  自动降到 4 字节，超长部分标 `…`；
  `--data-bytes N` 控制显示字节数（默认 64，0=隐藏）。列表里的数据是后端预览（前 64 字节），
  完整内容用 `detail`；零长度传输显示 `-`。
- **先直接抓，被拒再提权**：USBPcap 1.5.4 起普通用户可抓，`capture start` 先照常执行；
  USBPcapCMD 报 access denied（后端 `not_elevated`）时再以管理员身份重开终端。权限检查在
  后端进程里，客户端提权不会改变已常驻后端的权限，必要时从管理员终端重启 bus 后端。
- 列表接口不返回 `dataHex` 的旧后端，数据列显示 `-` 并在 stderr 提示升级后端。
- 总线状态：USBPcap 只抓 URB，**suspend/resume 不是 URB、抓不到**；reset 可看 hub 的
  `SET_FEATURE(PORT_RESET, port N)`，或 `URB` 行里的 `RESET_PIPE` /
  `SYNC_RESET_PIPE_AND_CLEAR_STALL` / `ABORT_PIPE`。`URB` 行的 Function 名已解码
  （如 Windows 枚举时的 `GET_MS_FEATURE_DESCRIPTOR`）。
- 状态列常见 `CANCELED` / `DEV_NOT_RESPONDING` / `DEVICE_GONE` / `INVALID_PARAMETER`：
  多是设备拔插或复位后栈在拆管道，`长度` 是 URB 请求长度（如 16384），数据可能是残留缓冲。
- 复合设备（`0xEF/0x02`）的控制请求按接口类补全解码：RNDIS（`0xEF/0x04`）的
  `SEND_ENCAPSULATED_COMMAND` / `GET_ENCAPSULATED_RESPONSE`、CDC/HID/MSC 都能显示请求名。
- `--follow` 默认只跟**新**传输；看历史用 `transfers`，或 `--follow --since 0`。
- 视图按设备过滤：`--device 7`（USB 地址）或 `--vid 0xC251 --pid 0x0005`（用抓包里的
  设备描述符映射到地址）。USBPcap 本身只支持 root hub + 地址过滤，没有 VID/PID 维度；
  VID/PID 过滤要求抓包时抓到该设备的 GET_DESCRIPTOR（先 start 再插拔）；抓包里没有时
  `--follow` 会在启动时立即提示（不会静默等待），重新插拔仍没有就换另一个 root hub。
- `--follow` 直接在终端里滚动查看历史；想不被打断，用 Windows Terminal（见下文终端入口）。

### 描述符

```powershell
omni usb desc parse --hex "80 06 00 01 00 00 12 00"      # Setup 包
omni usb desc parse --hex "12 01 00 02 00 00 00 40 ..."  # 自动识别设备/配置/字符串/BOS
omni usb desc template list
omni usb desc template show cdc-acm --json > cdc.json
omni usb desc validate --file cdc.json                   # 规则校验，退出码即结果
omni usb desc build --file cdc.json                      # 生成分节 hex
omni usb desc emit --file cdc.json --format hex
omni usb desc from-capture --pcap enum.pcap              # 抓包 → 可编辑文档
```

`desc parse` 的人读输出覆盖 BOS 与 MS OS 2.0：BOS 打印总长与能力列表，平台能力解出 UUID；
MS OS 2.0 平台能力解出 Windows 版本、描述符集长度、vendor code 与 alt enum；`msos20`
文档渲染配置子集、函数子集、兼容 ID（如 `WINNCM`）、注册表属性与未识别子描述符。
完整原始字节用 `--json`（或 `desc build`/`emit`）取。

### 请求

```powershell
# WinUSB：枚举 → 打开 → 控制/批量 → echo
omni usb winusb list                         # 只看绑定 WinUSB 的接口
omni usb winusb list --all                   # 全部 USB 设备 + 驱动服务（分诊用）
omni usb winusb open --vid 0xC251 --pid 0x0002
omni usb winusb control --request 0x06 --value 0x0100 --length 18
omni usb winusb write --pipe 0x01 --data "01 02 03 04"
omni usb winusb read  --pipe 0x81 --length 4
omni usb winusb echo  --out-pipe 0x01 --in-pipe 0x81 --size 64 --count 100
omni usb winusb echo  --out-pipe 0x01 --in-pipe 0x81 --size 512 --count 5 --pipeline 32
omni usb winusb pipe  --pipe 0x81 --reset

# HID：报告级
omni usb hid list --vid 0xC251
omni usb hid list --vid 0xC251 --usage-page 0x0001 --collection 0
omni usb hid open --vid 0xC251 --pid 0x0001 --interface 1
omni usb hid write --report-id 1 --data "01 02 03"
omni usb hid read  --length 64 --count 1 --timeout-ms 500
omni usb hid read  --count 1000                 # 批量读，打印 rateHz
omni usb hid read  --follow --duration 5 --json # JSONL，每批一行
omni usb hid feature --get --report-id 2

# CDC：复用串口后端
omni usb cdc list
omni usb cdc open --port COM73
omni usb cdc send --text "hello omni"
omni usb cdc read --hex --wait 500
omni usb cdc break --duration-ms 100
omni usb cdc stress --size 4096 --count 500     # 吞吐 + 一致性
```

`--capture` 可在 `winusb control/echo` 上同时启停 USBPcap，并核对本次请求产生的 URB
（需要管理员终端）。

### 回归用例

一条用例可以是「离线 pcap 断言」，也可以是「真机动作」，或两者组合：

```json
{
  "name": "winusb-echo-smoke",
  "device": { "channel": "winusb", "vid": "0xC251", "pid": "0x0002", "timeoutMs": 1000 },
  "steps": [
    { "open": {} },
    { "control": { "requestType": "0x80", "request": "0x06", "value": "0x0100", "length": 18 },
      "expect": { "ok": true, "hexStartsWith": "12 01" } },
    { "write": { "pipe": "0x01", "data": "01 02 03 04" } },
    { "read":  { "pipe": "0x81", "length": 4 }, "expect": { "hex": "01 02 03 04" } },
    { "echo":  { "outPipe": "0x01", "inPipe": "0x81", "size": 64, "count": 20 },
      "expect": { "mismatches": 0 } },
    { "close": {} }
  ]
}
```

```powershell
omni usb test list                               # 内置用例与变量（* 必填）
omni usb test run --case enumeration --set pcap=captures\enum.pcap
omni usb test run --case cdc-echo --set port=COM73 --set count=500
omni usb test run --case hid-report-rate --set vid=0xC251 --set pid=0x0001
omni usb test run --file winusb-echo-smoke.json --junit report.xml
omni usb test run --file case.json --keep-going      # 默认失败即停
omni usb test list --schema                          # 自定义用例格式
```

`device.channel` 取 `winusb` / `hid` / `cdc`；动作支持
`open/control/write/read/readBatch/echo/close`，返回值断言支持
`ok/length/minLength/hex/hexStartsWith/mismatches/bytesWritten/iterations/count/minCount/minRateHz`。
内置用例：`enumeration` / `msc-flow`（离线 pcap）、`cdc-echo` / `cdc-throughput` /
`hid-report-rate`（真机）。
样例在 `omni-backend/docs/examples/usb/`。

> 实测（STM32F407IG）：`usbd_winusb` 的 echo 64B×100 约 100–235 KiB/s；
> `--pipeline 32` 在 `usbd_winusb` 上会超时（单缓冲缺陷，**这是预期信号**）；
> `usbd_hid_custom` 可写 64B 报告并读到周期报告；`usbd_cdc_acm` 枚举为 COMx 并回显。

## 核心技巧

### 1. `--json` 是断言接口

| 命令 | 可断言字段 |
|------|-----------|
| `probe status --json` | `state`（connected/disconnected）、`target.part_number`、`target.flash_size` |
| `flash program --json` | `success`、`bytes_written`、`duration_ms`、`rtt_stopped` |
| `flash verify --json` | `success`、`bytes_verified` |
| `flash compare --json` | `success`、`equal`、`mismatch_count`、`first_mismatch`、`compared_bytes`、`total_bytes`、`diffs[].address/.expected/.actual` |
| `flash erase --json` | `bytes_erased`（chip 擦除 = 整片大小） |
| `flash blank-check --json` | `is_blank`、`first_nonblank_addr`、`scanned_bytes`、`total_bytes` |
| `flash read --json` | `success`、`bytes_read`、`base_address`、`output_path`（仅 `--out` 时；`base64_data` 被 CLI 省略） |
| `rtt status --json` | `capture.next_seq` / `buffered_bytes` / `dropped_bytes` / `oldest_seq` |
| `rtt read --json` | `seq`、`channel`、`cursor`、`text`、`lost`、`truncated`、`session_reset`、`oldest_seq`、`next_seq`、`dropped_bytes`、`chunks[].data`(base64) |
| `debug status --json` | `state`（halted/running）、`pc` |
| `debug regs --json` | `registers[].name` / `.value`；目标运行中时返回 `skipped: true` |
| `debug mem read --json` | `address`、`length`、`data_hex`（小端原始字节）；偶发 `skipped: true` |
| `debug mem resolve --json` | `address`、`name`、`size` |
| `debug watch eval --json` | `info.value` / `info.available` / `info.address` |
| `debug periph regs --json` | `values[].address` / `.value` |
| `rtos status --json` | `success`、`detected`、`rtos.id` / `.name`、`halted`、`scheduler_running`、`stack_supported`、`count`；未检测到时有 `reason` |
| `rtos list --json` | 与 `status` 相同，另含 `total`（过滤前总数）与 `tasks[]`：`id`、`name`、`state`、`state_kind`、`state_id`、`priority`、`current`、`sp`、`description`、`kind`、`stack` |
| `rtos show --json` | 与 `list` 相同，另含 `task`（单任务对象） |
| `monitor status --json` | `running`、`rate_hz`、`actual_rate_hz`、`variable_count`、`buffer_size`、`latest_t_ms` |
| `monitor read --json` | `segments[].vars[]`、`segments[].samples[].t_ms` / `.values[]`；`--follow --json` 每行是 `{t_ms, values}` 的 JSONL |

退出码：`0` 成功、`1` 业务/运行失败、`2` 用法错误（含多目标未指定 `-b`）；`omni_config.py` 启动器环境问题返回 `3`。

> [!WARNING]
> `flash compare --json`、`flash blank-check --json`、`flash read --json` **退出码恒为 0**（人类可读模式下 compare 不一致、blank-check 失败才返回 1）。CI 断言必须看 `success`，再叠加 `equal` / `mismatch_count` / `is_blank`。
> `boards check` 在板目录存在时即使有漂移也返回 0（只有缺板目录才返回 1）；`modules generate --check` 漂移时返回 2；`build -t menuconfig` 在非交互终端或带 `--json`/`--quiet` 时返回 2；旧 `omni config ...` 返回 2 并给出迁移提示。

`--quiet` 只留退出码，适合 `if ($LASTEXITCODE -ne 0)`。

### 2. RTT：游标、缓存，以及“烧录会打断它”

- 控制块**默认自动检测**；想更快更稳就用 ELF 里的符号直接给地址：

  ```powershell
  omni debug elf load .\Objects\stm32f407\omni.axf
  omni debug mem resolve "_SEGGER_RTT" --json     # {address, size}
  omni rtt start --address 0x20010020
  ```

- 多份固件/旧 app 的控制块可能同时留在 SRAM 里：先 `omni rtt scan` 看候选
  （地址 / up / down / ELF 匹配），再用 `rtt start --address 0x...` 选中当前固件。
  `scan` 只短暂 halt 目标，不启动会话。

- **地址会随链接布局变化**。fatfs 例程把 RAM 盘改成 `.bss.noinit` 后，`_SEGGER_RTT` 从
  `0x20000020` 移到 `0x20010020`；写死地址就会读到旧内容或找不到控制块。
- 后端维护 64 KiB 上行环形缓存，REST / CLI / WebSocket 共用；`lost` / `truncated` 说明被覆盖。
- `rtt start` 会清空抓取缓存，但**同一后端进程内 `seq` 单调递增**：`stop` → `start` 后直接 `read` 就是本轮日志，旧会话的 `next_seq` 也能继续当 `--since` 游标。
- 后端**重启**后 seq 从 1 重新开始：`rtt read --json` 返回 `session_reset: true` 和 `warning` 字段，并自动从当前最旧数据重读。`--json` 的 stdout 始终是纯 JSON/JSONL，警告在字段里，不会污染解析。
- `--since` 由服务端按缓存定位、不被消费；`--follow` 自己用返回的 `cursor` 续读。
- `--max-bytes` 单次字节预算（默认 65536，按整块返回，可能略超）；`--follow --json` 输出 JSONL；`--out` 追加原始字节；`--encoding` 只影响文本渲染。
- **Flash 操作前会自动停 RTT（响应 `rtt_stopped: true`）**，缓存仍可读；要继续收日志必须重新 `rtt start`。
- 想看**开机日志**：先 `rtt start`，再 `flash reset`（不能用 program 前置 start——烧录会把它停掉）；
  目标复位不会停 RTT，抓取会在复位后自动恢复。
- 反向发送：`rtt send --text/--base64/--file`，`--no-newline` 控制文本换行。
- 日志默认带 ANSI 颜色（`CONFIG_LOG_USING_COLOR=y`），断言前先剥掉：

  ```powershell
  $text = $read.text -replace "`e\[[0-9;]*m", ''
  ```

### 3. Flash 的语义

| 命令 | 默认 HTTP 超时 | 行为 |
|------|---------------|------|
| `program` | 180 s | 擦→写→校验→复位运行；`--no-reset` 停在复位态；`--erase sector`（默认，只擦镜像覆盖的扇区）/ `chip`（整片）；`--json` 返回 `erase_ms`/`program_ms`/`verify_ms` |
| `erase` | 180 s | `--type chip`（默认）/ `sector --addr` / `sector_range --addr --size`；结束后 `reset_and_halt`（**停在 paused**） |
| `verify` | 120 s | 只读；Flash 数据先 `reset_and_halt` 再读，**结束后目标停在 paused** |
| `compare` | 180 s | 只读；按地址对齐比对，返回差异列表，不写目标；同样以 `reset_and_halt` 收尾 |
| `blank-check` / `read` | 120 s | 只读；Flash 地址先 `reset_and_halt`，结束后保持 paused |
| `fill` | 120 s | Flash 路径先 `reset_and_halt`，按扇区擦除后写入，结束后再复位暂停 |
| `reset` | 30 s | `--type hw|sw`，默认复位并运行；`--no-run` 暂停 |
| `cancel` | 30 s | 取消正在进行的 Flash 操作（长擦除/僵死时的出口） |

- 1 MiB 全片擦除实测 **约 15–16 s**，`program` 约 0.4–2 s。
- 超时只是**客户端等待**，后端线程会继续执行；但同一探针的 Flash 操作是串行的，重复请求立即 409，不会排队。
- 想“真正冷启动”不能只靠复位：复位保留 RAM（`.bss.noinit`、未初始化变量都还在），要清 RAM 需断电或重新烧录（Flash 算法会占用低端 RAM）。
- 0.23.0 起已包含此前的 Flash 修复（校验前复位、`fill` 导入路径、`erase` 用 `bytes_erased`），不再需要 `--no-verify` 降级兜底。
- 0.25.0 起 `rtt read` 默认改为**原始字节直写 stdout**（与 `serial read` 一致）；要文本解码显示用 `--encoding utf-8`。
- 0.26.0 起流式读取有**游标记忆**；0.27.0 起有 `net tftp` 与各角色 `auto-send`、`serial record`。

> [!IMPORTANT]
> 除 `program`（默认复位运行）和 `flash reset`（默认运行）外，**所有 Flash 操作结束时目标都停在 paused**：
> `verify` / `compare` / `blank-check` / `read` / `erase` / `fill`。紧接着抓 RTT 前要 `omni debug run`。
> `fill` 会擦除涉及的扇区，别填到固件所在的扇区（本机固件占 `0x08000000–0x08007127`）。

### 4. 符号与地址：不用再解析 `.map`

```powershell
omni debug elf load .\Objects\stm32f407\omni.axf        # 后端按 uid 保存会话
omni debug mem resolve "&disk_ram1_storage" --json      # {address: 536870912, size: 65536}
omni debug hover main --json                            # 函数地址/大小
omni debug watch eval "fat_fs.fs_type" --json           # 变量值（需目标暂停才可靠）
omni debug src line --addr 0x0800638E --json            # 地址 → 源文件/行/函数
omni debug src files --filter app --json
omni debug src content main.c --start 60 --end 90       # 直接读源码上下文
omni debug src search "disk_ram1" --limit 20            # 全源文件文本搜索
omni debug src symbol main --json                       # 名字 → 定义位置
omni debug callgraph --addr main --json                 # 直接被调函数
```

> [!WARNING]
> ELF 会话存在后端里。`backend stop`/重启后必须重新 `elf load`，否则 `hover` / `watch eval` 返回
> `state: "disconnected"`、`info: null`，而不是报错——脚本里要检查 `success` 和 `info`。

### 5. 断点与现场

```powershell
omni debug bp add --file app.c --line 69 --json     # 返回实际落点地址
omni debug bp add --file app.c --line 69 --condition "count > 3"   # 条件断点
omni debug reset --mode break-symbol                # 复位运行，停在入口符号（8 s 内未命中会提示固件/ELF 不匹配）
omni debug run                                      # 命中后自动暂停
omni debug status --json                            # state=halted, pc
omni debug stack --locals                           # 调用栈 + 每帧局部变量
omni debug locals
omni debug disasm --addr main --count 20
omni debug run-to-cursor --file app.c --line 93     # 运行到指定行后暂停
omni debug bp enable --address main                 # 也支持 --file + --line 定位
omni debug bp clear                                 # 会连 commander 设的断点一起清掉
```

`bp del` / `bp enable` / `bp disable` 支持 `--address`（hex 或符号）或 `--file` + `--line`；
两类地址常落在同一函数的不同位置，命令内部按「精确 → Thumb 位归一 → 同函数」三级匹配。

### 5.1 RTOS 任务视图

```powershell
omni debug elf load .\Objects\stm32f407\omni.axf
omni debug reset --mode run
Start-Sleep -Seconds 1
omni debug halt                                    # RTOS 视图要求目标暂停
omni rtos status                                   # RTOS 类型 / 调度器 / 任务数
omni rtos list                                     # 任务 / 状态 / 优先级 / 当前 / 栈指针 / TCB
omni rtos list --stack                             # 附加栈剩余（扫描 FreeRTOS 0xA5 填充）
omni rtos list --json
omni rtos show LED                                 # 单任务详情（含栈剩余）
omni rtos follow --interval-ms 500 --count 10      # 采样刷新（Ctrl+C 退出）
omni rtos list --rtos freertos --filter uart --sort priority
```

`state_kind` 统一为 running/ready/blocked/suspended/terminated/handler/unknown，`state` /
`priority` 保留 RTOS 原始语义；FreeRTOS 与 CMSIS-FreeRTOS 共用 `freertos` 插件。
`stack` 仅 FreeRTOS 有值（从 TCB 的 `pxStack` 向上扫描 0xA5 填充，`free_bytes` 为
高水位剩余，`truncated` 表示扫描到上限），其他 RTOS 为 `null`。
`--json` 的 `count` 是过滤后数量、`total` 是过滤前总数；`follow --json` 输出 JSONL。
未暂停时命令返回 1 并提示先 `omni debug halt`；未检测到 RTOS 时检查调度器是否启动、ELF 是否与固件一致。

### 6. 内存与外设

```powershell
omni debug mem read --addr 0x20000000 --size 16 --json    # data_hex 小端；默认阻塞读（0.41.0 起）
omni debug mem read --addr 0x20000000 --size 16 --no-block  # 被占用就跳过（GUI 语义）
omni debug periph list --json
omni debug periph regs GPIOE --filter ODR --json          # values[].value = 64 → bit6
omni debug periph nvic / scb / systick
omni debug mem usage --json                               # flash_used / ram_used / sections
omni debug watch set --address 0x40021014 --value 0x40    # 暂停下写内存
omni debug watch set --register r0 --value 0x1234
```

Commander 能做的事更多，但有几条硬规则（都是实测踩出来的）：

| 写法 | 结果 |
|------|------|
| `read32 0x08000000 4` | ✅ 长度是**字节数**，必须是宽度 4 的倍数；`read32 ... 2` 报 `length (2) is not aligned to width (4)` |
| `read32 0x40021000 64` | ✅ 一次读**一段连续区域**（64 字节 = 16 个寄存器），不必逐个地址调用 |
| `read8 0x20000524 16` | ✅ 宽度 1 时长度任意 |
| `find 0x20000524 65536 104 101 108` | ✅ BYTE 参数用**十进制或 `0x` 前缀**；`6c` 会报 `invalid argument '6c'` |
| `read16 0x20000524+510 2` | ❌ 不支持地址算术，先自己算成 `0x20000722` |
| `commander exec list` | ⚠️ 这是 pyOCD 的**探针/目标列表**；列命令用 `commander exec help` |

### 7. Monitor：比逐条读内存快得多的采样

`debug mem read` 每条约 0.7–1.1 s（约 1 Hz），看波形、找跳变经常不够。`monitor` 在后端进程内采样，
支持 SWD（HSS 非侵入）与 RTT（侵入高速）两种传输，最高默认 1 kHz。

```powershell
omni monitor elf load .\Objects\stm32f407\omni.axf
omni monitor symbols --filter counter --type object
omni monitor var add --symbol g_counter g_buf          # 一次可加多个（数组仍要单独加）
omni monitor var add --symbol g_buf --index 3          # 数组必须给索引
omni monitor start --rate 1000 --transport swd
omni monitor read --limit 20 --json
omni monitor read --json --by-name                     # values 的键用变量名而不是 id
omni monitor read --follow --duration 5                # 只跟新样本，不重复回放
omni monitor export .\monitor.csv --mode recent --recent 10 --force   # 最近 10 秒
omni monitor stop
omni monitor device run|halt|reset|state
```

- `var add --symbol` 精确匹配符号；数组缺 `--index` 或索引越界会直接拒绝。
- `start` 会先 `resume` 兜底（connect/Flash 操作可能把内核留在 halt，否则变量值冻结）；也可显式 `monitor device run`。
- `read` 默认只显示 200 个样本（`--limit 0` 全部）；`--follow` 默认从最新样本之后开始，回放历史需显式 `--start-ms 0`。
- **采样率高于变量刷新率时同一值会重复出现**（例如固件每 500 ms 更新一次，`--rate 1000` 就会看到成片的相同值）：这不是卡住，想看细变化要缩小固件的刷新周期，而不是提高 `--rate`。
- `--json` 的 `samples[].values` 后端用变量 id 作键；`--by-name` 会换成变量名（`--follow` 本来就是名字）。
- 采样数据落盘，`read/export` 可跨会话读取；读取前后端会 flush 当前文件，采样中也能看到最新样本。

### 8. 临时挂包与设备库

```powershell
# 临时挂包：只注册到当前后端进程，不写设备库；backend 重启后失效
omni probe connect 852001270 -t g32f020k8 --pack .\Geehy.G32F020_DFP.0.0.11.pack

# 持久导入/卸载（与 GUI「设置 → 芯片管理」共用设备库）
omni pack preview .\Geehy.G32F020_DFP.0.0.11.pack --search g32f020
omni pack import .\Geehy.G32F020_DFP.0.0.11.pack --parts stm32f103c8,stm32f103rb
omni pack list
omni pack remove Geehy.G32F020_DFP -y

# 自定义芯片
omni device flm-info .\G32F463.FLM
omni device custom .\G32F463.FLM --part-number MYCHIP --flash-base 0x08000000 `
    --flash-size 1024 --ram-base 0x20000000 --ram-size 128
```

同一后端内的后续 `flash/debug/commander/rtt` 直接可用，无需重复 `--pack`。内置型号优先于 Pack 同名型号。

### 9. 批量与轮询

```powershell
# 一个进程执行多条 Commander 命令（开销≈单条）
omni commander shell --command "read32 0x40021014 4; reg pc; read32 0x08000000 4"

# 一条命令读一段连续寄存器区（LEN 为字节数，16 个寄存器一次返回）
omni commander exec read32 0x40021000 64

# 多个不连续地址：写成一行一条的文件，交给后端批量执行（失败不中断，逐条有输出）
omni commander exec run_batch .\regs.txt

# 长命令/僵死命令的出口
omni commander cancel
omni commander reset          # 目标切换/重连后重置 Commander 上下文

# 低频轮询（实测 0.7–1.1 s/次，约 1 Hz）
omni debug mem read --addr 0x40021014 --size 4 --json
```

要更快：`rtt read --follow`（设备侧连续输出）、`monitor start --rate`（后端内采样）或 jlink-live-debug 的 pylink 直连（~0.2–1 ms/次）。

### 10. 句柄与收尾

后端运行期间**独占探针**。用 Keil / Ozone / `JLink.exe` 之前先 `omni backend stop`；脚本里用 `finally` 收尾。
注意 `backend stop` 会停掉**当前记录的那个后端**，包括 OMNI Link 桌面端拉起的——`omni_hw_smoke.py` 因此只清理
「自己启动的后端 / 自己连的探针 / 自己开的 RTT」，复用的资源保持原样：

```powershell
try { ... } finally {
    omni rtt stop
    omni probe disconnect $uid
    omni backend stop      # 仅在你确认这个后端是本脚本/CI 拉起的时候
}
```

`omni backend stop` 不依赖运行时记录：端口在监听但 HTTP 无响应时也能按端口定位进程树强杀，确保 J-Link 句柄释放。
`probe disconnect` 会等待后端真正关闭底层句柄再返回。

## 陷阱（全部实际发生）

| 现象 | 原因 | 处理 |
|------|------|------|
| 刚 `connect` 后 `probe list` 仍显示 `disconnected` | 列表来自 1–2 s 的监控快照 | 以 `probe status <uid>` 为准；或 `probe list --refresh` |
| `rtt read --since <旧 next_seq>` 读到 0 字节或 `session_reset` | 后端重启后 seq 从 1 重新编号 | 接受 `session_reset` 并从当前最旧数据重读；同进程内跨 `rtt start` 游标仍有效 |
| `rtt start` 报找不到控制块 / 读到乱码 | 写死了旧的 `_SEGGER_RTT` 地址 | 不传 `--address` 自动检测，或 `mem resolve "_SEGGER_RTT"` |
| 烧录后 RTT 没日志 | Flash 操作前自动停 RTT（`rtt_stopped: true`） | 重新 `rtt start` |
| 校验/擦除/回读后抓不到 RTT | 这些 Flash 操作结束时目标 halted（`program` 例外） | 先 `omni debug run`，再 `rtt start` |
| `flash compare/blank-check/read --json` 失败但退出码为 0 | 这三个命令的 `--json` 分支恒返回 0 | 断言 `success`，再叠加 `equal` / `mismatch_count` / `is_blank` |
| `flash blank-check` 非空白但退出码 0 | 结果是信息性的（人类可读模式也不报错） | 断言 `is_blank` |
| `debug mem read --json` 偶发 `skipped: true`、`data_hex` 为空 | 有其它调试操作正在占用目标 | 重试即可；`omni_reg_watch.py` 内置了 5 次重试 |
| `debug regs` / `locals` / `stack` 报错或 `skipped` | 目标在运行 | 先 `omni debug halt` |
| `hover` / `watch eval` 返回 `info: null` | 没 `elf load`，或后端重启丢了会话 | `elf load` 后重试 |
| 目标像“死机”、RTT 没新日志 | `probe connect` 默认 halt，或执行了 `debug reset`（默认暂停） | `omni debug run`；要保留现场用 `probe connect -M attach` |
| `find` 参数非法 | 字节用了裸十六进制（`6c`） | 十进制或 `0x6c` |
| `commander exec list` 输出的是探针表 | 那是 pyOCD 的 list 命令 | 列命令用 `commander exec help` |
| `bp clear` 把手工断点也删了 | 与 `commander exec break` 共用 pyOCD 断点管理器 | 只清自己的断点时用 `bp del --address/--file --line` |
| `reset --mode break-symbol` 8 s 未命中 | 固件与 ELF 不匹配，或断点地址不执行 | 确认固件/ELF 一致，先用 `src line` 核对地址 |
| 脚本断言 RTT 失败但人眼看得到 | 文本里有 ANSI 转义和 `\r\n` | 先剥 ANSI（`omni_cli.strip_ansi()`），正则容忍行尾 |
| `probe connect` 报 `Target type ... not recognized` | `--target` 写了板名（如 `g32f463rc`），设备库/pyOCD 用 `x` 通配型号 | 改 `-t g32f463xc`（`omni device list --search 463` 确认） |
| `probe connect` 报 `Unsupported device selected` | `--jlink-device` 不在 SEGGER 设备库（`G32F463RC` 就没有） | 用 `omni probe jlink-devices --search G32` 查到的 `G32F463xC`；名字大小写不敏感，但 `RC` 后缀不认 |
| `probe connect` 报目标未支持 | 型号不在内置库，也没挂 Pack | `pack import` 持久导入，或 `--pack` 临时挂包 |
| `device info` 查不到型号 | 设备库型号为小写 | 用 `g32f463xc` 这类小写写法 |
| Keil/Ozone 连不上探针 | 后端占着 J-Link | `omni backend stop` |
| `probe connect` 报 `J-Link is already open` | pylink 的 PID 锁文件残留（`%TEMP%\.pylink-usb-<serial>.lck`），或 nrfutil-device / JLink.exe / Keil / Ozone 占着探针 | 0.51.0 起命令直接打印排查：删锁文件 → 查占用进程 → 拔插 USB → `omni backend stop link && omni backend start link` |
| `backend status` 提示「低于本 CLI 验证的 0.3.x」 | 复用了 GUI/旧安装自带的后端 | 升级对应后端；不升级也能跑，命令会按缺失字段降级 |
| 手工 `backend stop` 把 OMNI Link 桌面端的后端也停了 | `stop` 停的是当前记录的后端，不区分谁拉起 | 脚本只停自己启动的资源；手工执行前确认 GUI 没在用 |
| `--managed` 下挂的临时 Pack 下一步就没了 | 命令结束即关停后端 | 多步操作先 `omni backend start` |
| `omni config ...` 报“命令已移除” | 0.60.0 起配置只走 CMake | `omni build ... --configure-only` / `-t export` / `-t menuconfig`；多板工程加 `-b/--board` |
| PowerShell 终端里中文乱码 | CLI 管道输出已是 UTF-8，但控制台按 cp936 解码 | 先 `chcp 65001`（或 `[Console]::OutputEncoding=[Text.Encoding]::UTF8`）；脚本用 `subprocess(encoding="utf-8")` |
| `serial read` 每次都把历史重放一遍 | `--since` 默认 0 = 从最旧数据开始 | 已改为**游标记忆**（默认续读上次位置）；要历史用 `--since 0` |
| `serial read` 回了一大段旧日志，像刚收到的 | 缓冲被灌满后游标被覆盖，`read` 从最旧可用数据返回（有 `lost` 警告但不显眼） | 用 `serial read --latest` 只看新数据；或 `serial clear` 清空缓冲（bus ≥ 0.4.0，旧后端只推本地游标并提示） |
| `serial read --wait` 等不到刚发的响应 | 改成「从当前末尾等新数据」后，响应可能比命令启动更快 | 已改为游标记忆，两者兼顾；若仍空，确认 `status` 里 `buffered_bytes` 在涨 |
| `net read` 报 `session_reset` 警告 | 后端重启后 seq 从 1 重新编号 | 正常；会从最旧数据重读，游标自动纠正 |
| `net tcp-client connect` 报「已连接」但发不出去 | 旧连接还占着（连的是上一个目标） | 先 `net tcp-client disconnect` 再 connect |
| 重启后端后串口/网络状态全丢 | 后端进程内的连接/监听不持久化 | 重开后要重新 `serial open` / `net tcp-server start` |
| TFTP 传输显示成功但文件不对 | 后端把传输做成后台任务，POST 立即返回 | CLI 已改为轮询 `/tftp/client/status` 直到完成再报字节数 |
| 中文 Windows 下 `ping` 时延恒为空 | 系统 ping 输出是 GBK，后端按 utf-8 解码会吞掉「时间」 | 已修（按系统首选编码解码）；GUI 网络页同样受益 |
| `omni.exe` 在仓库目录里报 `Could not create temporary directory!` | PyInstaller onefile 在工作区内的解包限制 | 拷到 `%TEMP%` 再运行；打包脚本已改为在 TEMP 里自检 |
| `npm run package` 在中文系统解析 `.ps1` 失败 | PowerShell 5.1 读无 BOM 的 UTF-8 中文脚本 | 脚本已存为 UTF-8 with BOM |
| 在技能 `scripts/` 目录里跑 `python -m omni_cli` 静默无输出 | 该目录曾有同名 `omni_cli.py`，遮蔽了真正的 CLI 包 | 辅助模块已改名 `omni_runner.py`；仍建议在别的目录执行 `-m omni_cli` |
| `usb capture start` 报 `not_elevated` | USBPcapCMD 拒绝访问（USBPcap 1.5.4 普通用户通常可抓，被拒才需要提权） | 先直接抓；报 access denied 后从管理员终端重启 bus 后端（GUI 用“管理员重启”） |
| `usb capture start` 报 `device_busy` | 上次异常退出留下 USBPcapCMD 占用 root hub | 管理员任务管理器结束 `USBPcapCMD.exe`，或重启 |
| 非管理员直接跑 `USBPcapCMD.exe` | 会启动提权 worker 并锁住 pcap，普通权限杀不掉 | 只通过 `omni usb capture` 调用（报 access denied 时用管理员终端） |
| `usb winusb list` 为空但设备管理器里有 | 接口未绑定 WinUSB，或固件 GUID 与命令不一致 | `usb winusb list --all` 看驱动服务；固件补 MS OS 2.0 描述符或用 INF |
| `usb winusb open` 拒绝访问 | WinUSB 接口独占，被 Keil/厂商工具占着 | 关闭占用进程后重试 |
| `winusb echo --pipeline 32` 超时 | `usbd_winusb` 单缓冲，发送端等不到 IN 完成 | 预期缺陷（正是回归信号）；换环形缓冲固件或修固件 |
| HID 打不开 / 读不到报告 | 被系统 HID 驱动独占；或设备本来就没有 IN 报告 | 关闭占用程序；IN 报告需要设备主动上报 |
| CDC 打开失败 | COM 口被串口助手等工具占用 | 先关闭占用程序 |
| 想发 WinUSB 等时传输 | WinUSB 不支持等时端点 | 只能抓包观察，或上硬件分析仪 |
| `debug mem read` 返回 `skipped: true` 且 `data_hex` 为空 | 该命令走非侵入读取（try-acquire 探针锁），**RTT 抓取运行中约一半的读取会被跳过**（实测 6 次 3 次跳过）；0.39.1 之前还报成 `success: true` + 退出码 0 | 加 `--block`（0.40.0 起，阻塞等探针空闲，实测 6/6 成功）或先 `omni rtt stop`；也可用 `omni commander exec read32 <addr> <len>` |
| `debug watch eval` 返回 `success: true` 但 `info: null` / `available: false` | 后端重启会丢 ELF 会话（符号只在 `elf load` 后存在）；目标在跑时也读不到值。0.39.1 之前两种情况都静默 | 0.40.0 起退出码 1 并提示 `debug elf load` / `debug halt`；脚本仍应断言 `info.available`，别只看 `success` |
| `commander exec` 抛 `TypeError: unhashable type: 'list'` | 0.39.0 及更早：`commander exec <cmd...>` 的 `args.command` 是 list，被当 dict key 做服务路由 | 0.39.1 已修（list 取首元素）；旧版可改走 `commander shell --command "..."` |
| `probe status --json` 输出 20+ KB | 含 `sectors[]` 全量扇区表（256 KB Flash = 256 项） | 加 `--no-sectors`（0.40.0 起，25 KB → 0.75 KB，保留 `sector_count`） |
| `flash program` 报 `Target is not connected`，但 `probe status` 显示 connected | 探针被其它工具（JLink.exe/Keil）占用过后，后端记录的连接已失效；两处状态来源不同 | `probe disconnect <uid>` 再 `probe connect <uid> -t <part> -f 1000000`；错误信息本身不会提示这一步 |
| `net ping` 全丢包但设备正常 | 目标被 `debug halt`/`probe connect`（默认 halt）停住了 | `omni debug run` 后重试；0.40.0 起 ping 全丢包会提示先看 `debug status` |
| `debug status` 报 `Memory transfer fault @ 0xe000edf0`（DHCSR 读不出） | J-Link 在 1 MHz 下长时间 halt/run 反复操作后连接退化：同一会话里先能读，几次 halt 后开始 fault，随后 `flash`/`debug` 全失败 | `probe disconnect` + `probe connect -f 1000000` 通常恢复；反复出现就降到 `-f 500000`；仍不行 replug 探针。抓 RTT 期间尽量少 halt |
| `commander exec` / `flash` 报 `[Errno 5] Input/Output Error`，而 `probe list` 仍显示 connected | USB 链路已断但 pyOCD session 仍 `is_open`，状态与 `session_healthy()` 都发现不了。link 0.5.1 起会把状态标成 `error`，并在错误文本里附恢复命令 | `omni probe connect <uid> -t <型号> --force` 原地重连即可恢复，不必重启后端或拔插；旧后端只能 `backend stop link` + `backend start link` 后重新 connect |
| 设备与探针同时从系统里消失（`probe list` 为空、`usbipd` 里没有 C251） | 频繁复位/重枚举把 xHCI root hub 弄挂，或 hub 掉电 | 先 `pnputil /scan-devices`（需管理员）；不行就重插 USB 线/换口，必要时重启主机 |
| `backend start` 打印"已启动"但随后 `backend status` 显示未运行 | 0.40.0 及更早只等握手行（打印在 bind 之前）；0.41.0 起会在握手后再确认 3 s 存活并附后端日志尾部报错 | 若仍失败，看 `.backend.log` 尾部的 bind/依赖错误；在 DSH 等作业对象里，CLI 拉起的后端会随命令结束被回收，改用常驻后台启动 |
| 改 `omni/**/Kconfig` 后 `omni build` 仍用旧配置 | CMake 只在登记依赖变化时重配 | 运行 `omni build ... --configure-only` 或带 `--cmake`；`kconfig_sources.txt` 由 omni-embedded 的 `configgen.py` 写在构建目录 |
| `omni build -t menuconfig` 报需要交互式终端或拒绝 `--json`/`--quiet` | menuconfig target 是 curses 交互界面，非交互下不阻塞 | 在 PowerShell/CMD 运行；CI 直接改 `prj.conf` / `<board>_defconfig` 后构建。Windows 缺 curses 时给 CMake 的 Python 装 `windows-curses` |
| menuconfig 改完下次 configure 又变回去 | 只改生成的 `.config` 不会被 CMake 当作输入 | omni-embedded 的 `kconfig_menu.py` 把实际改动写回 `prj.conf`（原已设置的符号）或 `boards/<board>/board.conf` 受管块，随后 CLI 重新 configure；无 prompt 的派生符号不写回 |
| 重插后 `rtt start` 报"未检测到控制块"，PC 反复停在 `DAL_PCD_IRQHandler` | 固件镜像/复位状态异常（多次 `Memory transfer fault` 后出现），USB 中断里打转、应用没跑到 `SEGGER_RTT_Init()`；`flash reset` 不够 | 重新 `flash program` 一次即可恢复（实测 19.5 s，107744 B） |

## 打包脚本

| 脚本 | 用途 |
|------|------|
| `omni_runner.py`（本技能内） | 三个脚本共用的 CLI 包装：调用子命令、解析 `--json`、剥 ANSI；支持 `OMNI_CLI` / `OMNI_CLI_REPO`（源码态）/ PATH 三种调用方式 |
| `omni-cli\scripts\cli-package.ps1` | 构建 wheel → 装进 venv → 记录后端目录（装完即用） |
| `omni-cli\scripts\cli-smoke.ps1` | 全硬件冒烟（connect/read32/blank-check/RTT 一整串） |
| `omni-backend\scripts\selfcheck.py` | 后端契约自检（起服务 → health → 登记表 → 优雅关停），`--service link\|bus` |
| `omni-backend\scripts\build.py` | 按服务打 PyInstaller 产物 + `<exe> --help` 自检 |
| `scripts/omni_hw_smoke.py` | 一条命令跑完：后端→探针→（可选擦除）→烧录→校验→恢复运行→（可选 ELF）→RTT 抓取→正则断言→清理；失败返回非 0 |
| `scripts/omni_rtt_assert.py` | 只做 RTT：stop→start 开新会话→采样→断言→可选落盘；适合反复验证运行中的固件 |
| `scripts/omni_reg_watch.py` | 轮询一个寄存器/符号并按变化打印（`--symbol` 可自动解析 ELF 符号） |

```powershell
# 完整冒烟 + 两条日志断言（--expect 可重复）
python .agents\skills\omni-cli\scripts\omni_hw_smoke.py `
    --firmware .\examples\fatfs\fatfs_ram_disk\Objects\stm32f407\omni.hex `
    --jlink-device STM32F407IG `
    --elf .\examples\fatfs\fatfs_ram_disk\Objects\stm32f407\omni.axf `
    --expect "read from 6" --expect "free: \d+ clusters"

# 正则写进文件维护
python .agents\skills\omni-cli\scripts\omni_hw_smoke.py --firmware ... --expect-file .\expect.txt

# 只抓 5 秒日志并落盘
python .agents\skills\omni-cli\scripts\omni_rtt_assert.py --seconds 5 --out .\rtt.log --expect "mkfs|mkdir"

# 盯 GPIOE->ODR 10 秒
python .agents\skills\omni-cli\scripts\omni_reg_watch.py --addr 0x40021014 --seconds 10 --interval-ms 500
```

约定：`--uid` 省略时只用「唯一已连接」的探针，多个已连接会拒绝并列出候选（0.52.1 起）；
`--keep-session`（smoke）/ `--keep-rtt`（rtt）保留现场；
失败退出码非 0。只依赖标准库（Python 3.9+），`python` 在 PATH 即可；`omni` 不在 PATH 时可用
环境变量 `OMNI_CLI` 指定路径。`omni_hw_smoke.py` 在 `verify` 之后会自动 `debug run`，
因为校验结束会暂停目标（否则后续 RTT 采样拿不到新日志）。

## 实战配方：fatfs RAM 盘（2026-10-20 实机）

```powershell
# 1) 烧录并抓首启日志
omni flash program .\examples\fatfs\fatfs_ram_disk\Objects\stm32f407\omni.hex --json
omni rtt start
Start-Sleep 2
omni rtt read --json

# 2) 复位后只取新增日志（RTT 会话保持运行，seq 连续递增）
$n = (omni rtt status --json | ConvertFrom-Json).capture.next_seq
omni flash reset
Start-Sleep 2
(omni rtt read --since $n --json | ConvertFrom-Json).text

# 3) 不重启，直接校验 RAM 盘里的文件系统
omni debug elf load .\examples\fatfs\fatfs_ram_disk\Objects\stm32f407\omni.axf
$addr = (omni debug mem resolve "&disk_ram1_storage" --json | ConvertFrom-Json).address
omni commander exec find $addr 65536 104 101 108 108 111 32 102 97 116 102 115 10
omni commander exec read16 0x20000722 2      # 引导扇区签名 0xAA55
omni debug periph regs GPIOE --filter ODR --json   # bit6 在 0x40/0x00 间跳变（LED）
```

预期：首次 `mkfs: 0` / `mkdir: 0`；复位后无 `mkfs`、`mkdir: 8`（`FR_EXIST`）；
`find` 在 `0x20001324` 命中 `hello fatfs\n`；`GPIOE->ODR` 的 bit6 在 `0x40`/`0x00` 之间跳变（LED 在跑）。

## 实战配方：USB 网络类（RNDIS）例程（2026-11-19 实机）

用 `examples/usb/usbd_cdc_rndis`（g32f463rc，HS）验证：**主机侧 echo 服务用 `net tcp-server`
就够，不必再写 Python 脚本**；USB 侧用抓包核对描述符与 RNDIS 控制请求。

```powershell
omni probe connect <uid> -t g32f463xc -f 1000000
omni flash program .\build\g32f463rc\AC6\Debug\omni.hex --uid <uid> --json
omni usb list --vid 0xC251 --json            # 看 service(usbrndis6) 与所在 hub(USBPcapN)

# 主机侧当 echo 服务器（替掉 script/echo_server.py）
omni net tcp-server start --port 6000
omni net tcp-server echo on
omni net tcp-server status --json            # 客户端、rx/tx 字节
omni net read --kind tcp-server --hex        # 设备发来的内容

# 设备侧状态（halt 读，读完记得 run）
omni debug elf load .\build\g32f463rc\AC6\Debug\omni.axf
omni commander exec "read32 0x2000003C 4"    # link.link_up/speed：01020000 → up + HS
omni rtt start ; omni rtt read --json        # 枚举/INITIALIZE/OID 全流程

# 描述符核对：抓包 → 设备树
omni usb capture transfers --vid 0xC251 --pid 0x0005 --type control --limit 8
omni usb capture devices --json              # 2 接口 / 75 B / EF-04-01 / EP 0x82 int 8B
```

要点：

- `usb capture devices --json` 的树（0.41.0 起）会显示 `IAD 接口关联`（接口范围/功能类/iFunction
  字符串）与接口名、配置字符串——前提是抓包里真的出现了对应 STRING 描述符；Windows 会缓存
  设备字符串，重枚举时可能不再请求，这时树里没有名字属正常，用 `usb desc parse --hex` 看索引。
- RNDIS 控制请求会被解码成 `SEND_ENCAPSULATED_COMMAND` / `GET_ENCAPSULATED_RESPONSE`，
  `classHint` 为 `rndis`，前提是接口类为 `0xEF/0x04`。
- URL 型过滤（`--vid/--pid`）依赖抓包里出现过该设备的 `GET_DESCRIPTOR`；先 `capture start`
  再复位/插拔一次才能命中。
- 读设备内存前先 `omni rtt stop`（见陷阱表：RTT 抓取会让 `debug mem read` 被跳过）。

## 相关

- `D:\workspace\embedded\omni-cli\README.md` — CLI 完整命令参考；版本历史见 `docs/changelog.md`
- `D:\workspace\embedded\omni-backend\docs\protocol.md` — CLI ↔ 后端协议（服务发现 / 版本 / 流式游标）
- `D:\workspace\embedded\omni-backend\docs\usb-plan.md` — USB 能力里程碑、真机验证记录与用例格式
- `D:\workspace\embedded\omni-backend\docs\usb-raw-access.md` — 任意设备原始访问（UsbDk/自研驱动）的论证
- `D:\workspace\embedded\omni-backend\docs\examples\usb\` — 可直接运行的 USB 回归用例
- `D:\workspace\embedded\omni-backend\docs\migration.md` — 后端独立化过程与取舍
- `D:\workspace\embedded\omni-link\README.md` — OMNI Link 桌面端功能与安装
- `D:\workspace\embedded\omni-bus\README.md` — OMNI Bus 桌面端（串口/网络/USB 页面）
- `.agents/skills/jlink-live-debug/SKILL.md` — 需要 µs 级采样/寄存器级 A/B 时的直连方案
- `examples/fatfs/fatfs_ram_disk/` — 本技能实测所用的例程（RTT + RAM 盘 + `.bss.noinit`）

两个技能都用 Python 3.11：omni 侧只做 `subprocess` + `json` 的薄封装（零第三方依赖），
jlink 侧直接操作 `pylink-square`；需要跨平台或写 CI 时优先走 Python 版本。
