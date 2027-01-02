# OMNI Link

[![Version](https://img.shields.io/github/v/release/LuckkMaker/omni-link)](https://github.com/LuckkMaker/omni-link/releases/latest)
[![License](https://img.shields.io/github/license/LuckkMaker/omni-link)](https://github.com/LuckkMaker/omni-link/blob/main/LICENSE)

OMNI Link 是一站式嵌入式开发工作台，提供 Zone 代码和性能调试、 Flash 烧录、Commander 交互式命令行、RTT Viewer 实时数据收发、Monitor 变量波形监控等核心调试功能，支持 DAPLink、JLink 等工具接入，适用于 STM32、GD32、APM32、NXP 等主流 Arm Cortex-M MCU 系列，支持厂商提供的 Keil Pack 包扩展芯片型号。

![Advertisement](assets/images/advertisement.png)

## 功能概览

| 模块 | 说明 |
|------|------|
| Zone 调试工作台 | 源码调试、汇编窗口、寄存器、外设、调用栈、Watch 变量监视与内存查看整合于一个视图，全链路可视化调试 |
| Flash 烧录工具 | 固件烧录、擦除（chip/sector）、校验、回读、Hex 查看器、Fill Memory、Compare |
| Commander 命令行 | 交互式 REPL，`source` 命令配置源码路径 |
| RTT Viewer | RTT 实时数据收发，多 tab 通道管理，文件发送/录制 |
| Monitor 变量监控 | DWARF 符号解析、SWD/RTT 传输、uPlot 波形图、触发、游标测量 |
| Tools 工具集 | Fault Analyzer、Map Analyzer、Number Converter、File Checksum |
| Settings | 终端主题、版本信息、增加芯片支持 |

## 内置芯片支持

内置支持以下芯片型号：

### ST

**STM32F0 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| STM32F051 | Cortex-M0 | 64 KB | 8 KB |

**STM32F1 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| STM32F103C8 | Cortex-M3 | 64 KB | 20 KB |
| STM32F103CB | Cortex-M3 | 128 KB | 20 KB |
| STM32F103RB | Cortex-M3 | 128 KB | 20 KB |
| STM32F103RC | Cortex-M3 | 512 KB | 64 KB |
| STM32F103VE | Cortex-M3 | 512 KB | 64 KB |
| STM32F103ZE | Cortex-M3 | 512 KB | 64 KB |
| STM32F103ZG | Cortex-M3 | 1 MB | 96 KB |
| STM32F105RB | Cortex-M3 | 128 KB | 64 KB |
| STM32F105RC | Cortex-M3 | 256 KB | 64 KB |
| STM32F105VC | Cortex-M3 | 256 KB | 64 KB |
| STM32F107RB | Cortex-M3 | 128 KB | 64 KB |
| STM32F107RC | Cortex-M3 | 256 KB | 64 KB |
| STM32F107VC | Cortex-M3 | 256 KB | 64 KB |

**STM32F4 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| STM32F407xG | Cortex-M4 | 1 MB | 192 KB |
| STM32F412xE | Cortex-M4 | 512 KB | 256 KB |
| STM32F412xG | Cortex-M4 | 1 MB | 256 KB |
| STM32F429xG | Cortex-M4 | 1 MB | 256 KB |
| STM32F429xI | Cortex-M4 | 2 MB | 192 KB |
| STM32F439xG | Cortex-M4 | 512 KB | 256 KB |
| STM32F439xI | Cortex-M4 | 2 MB | 192 KB |

**STM32F7 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| STM32F767xx | Cortex-M7 | 2 MB | 512 KB |

**STM32H7 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| STM32H723xx | Cortex-M7 | 1 MB | 176 KB |
| STM32H743xx | Cortex-M7 | 2 MB | 480 KB |
| STM32H750xx | Cortex-M7 | 128 KB | 480 KB |
| STM32H7B0xx | Cortex-M7 | 512 KB | 1.25 MB |

**STM32L0 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| STM32L031x6 | Cortex-M0+ | 32 KB | 8 KB |

**STM32L4 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| STM32L432xC | Cortex-M4 | 256 KB | 64 KB |
| STM32L475xC | Cortex-M4 | 256 KB | 128 KB |
| STM32L475xE | Cortex-M4 | 512 KB | 128 KB |
| STM32L475xG | Cortex-M4 | 1 MB | 128 KB |

### Geehy

**APM32F4 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| APM32F402xB | Cortex-M4F | 128 KB | 32 KB |
| APM32F403xB | Cortex-M4F | 128 KB | 32 KB |
| APM32F405xG | Cortex-M4F | 1 MB | 192 KB |
| APM32F407xE | Cortex-M4F | 512 KB | 192 KB |
| APM32F407xG | Cortex-M4F | 1 MB | 192 KB |
| APM32F411xC | Cortex-M4F | 256 KB | 128 KB |
| APM32F411xE | Cortex-M4F | 512 KB | 128 KB |
| APM32F415xG | Cortex-M4F | 1 MB | 192 KB |
| APM32F417xE | Cortex-M4F | 512 KB | 192 KB |
| APM32F417xG | Cortex-M4F | 1 MB | 192 KB |
| APM32F423xG | Cortex-M4F | 1 MB | 384 KB |
| APM32F425xG | Cortex-M4F | 1 MB | 192 KB |
| APM32F427xG | Cortex-M4F | 1 MB | 448 KB |
| APM32F465xE | Cortex-M4F | 512 KB | 192 KB |

**G32F4 系列**

| 型号 | 内核 | Flash | RAM |
|------|------|-------|-----|
| G32F401C8 / G32F401T8 / G32F401K8 | Cortex-M4F | 64 KB | 16 KB |
| G32F462KC / G32F462CC / G32F462RC | Cortex-M4F | 256 KB | 128 KB |
| G32F463KC / G32F463CC / G32F463RC | Cortex-M4F | 256 KB | 128 KB |
| G32F464KC / G32F464CC / G32F464RC / G32F464CF / G32F464RF | Cortex-M4F | 256 KB | 128 KB |

> APM32F4xx 系列按 Flash 容量合并为通用型号：xB=128 KB、xC=256 KB、xE=512 KB、xG=1 MB，覆盖同容量不同封装的细分型号（如 APM32F407xE 覆盖 APM32F407RE/VE/ZE/IE）。


## Keil Pack 扩展芯片支持

支持通过厂商提供的 Keil Pack 包扩展芯片型号，在设置页面中选 "芯片管理" Tab，点击 "DFP 导入芯片" 按钮选择 `.pack` 文件即可。Pack 文件可从芯片厂商官网下载。

![Chip Import Page](assets/images/chip_import_page.png)

## Zone 调试和性能分析

支持源码调试、汇编窗口、寄存器、外设、调用栈、Watch 变量监视与内存查看整合于一个视图，全链路可视化调试。

![Zone 调试工作台](assets/images/zone_page.png)

## Flash 烧录工具

支持 bin/hex/elf 格式固件烧录，提供整片擦除与扇区擦除两种模式，烧录后可自动校验。Hex 查看器支持 1B/2B/4B 分组显示，配合 Fill Memory 与 Compare 功能完成数据级别的比对与填充操作。左侧视图栏的设备信息/Flash 信息分区展示探针连接状态与目标芯片信息，底部状态栏展示 SWD 接口、通信速率等连接参数。

![Flash 烧录工具](assets/images/flash_page.png)

## Commander 命令行

复用 pyOCD Commander 的交互式 REPL，支持 `reg`、`read32`/`write32`、`halt`/`continue`、`step`、`load`、`erase`、`disasm`、`where`、`symbol`、`elf`、`source` 等命令。`source` 命令参考 GDB 的 `directory`/`substitute-path` 设计，解决跨机器源码路径映射问题。左侧视图栏将 halt/step/reset 等常用命令归类为快捷按钮，并提供「调试」「断点调试」「解锁刷写」三套一键工作流，将多步命令链简化为单击操作。

![Commander 命令行](assets/images/commander_page.png)

## RTT Viewer

RTT 实时数据收发，支持多 tab 通道管理、terminal/bar 两种输入模式、文件发送、录制到 `.dat` 文件。RTT 会话在应用顶层启用，切换页面不中断数据流。左侧视图栏提供会话与目标设备控制，以及接收/发送配置（HEX 发送、定时发送、协议校验等）；终端区域按日志级别（info/debug/warn/error）着色显示，底部状态栏实时展示数据速率与帧计数。

![RTT Viewer](assets/images/rtt_viewer_page.png)

## Monitor 变量监控

通过 DWARF 符号解析自动从 ELF 文件提取变量地址，提供 SWD（HSS 非侵入模式）与 RTT（侵入高速模式）两种传输方式。波形图基于 uPlot 渲染，支持上升沿/下降沿/阈值触发、游标测量、CSV 导出。左侧视图栏的变量列表按源文件分组，勾选即可添加到监视列表；底部 Watch 表格实时显示变量当前值、最值与移动均值，并可展开每行配置偏移、缩放与触发。

![Monitor 变量监控](assets/images/monitor_page.png)

## Tools 工具集

- **Fault Analyzer** — Cortex-M 故障寄存器分析，解析 CFSR/HFSR/MMFSR/BFSR/UFSR 等寄存器，定位 fault 类型与原因
- **Map Analyzer** — ARM `.map` 链接器输出文件解析与可视化（基于 ECharts），分析 ROM/RAM/Stack 占用分布
- **Number Converter** — 十进制/十六进制/二进制互转，支持 32 位逐位点击编辑
- **File Checksum** — CRC32/MD5/SHA-1/SHA-256 校验和计算

Fault Analyzer 解析 Cortex-M 系列 MCU 的故障寄存器，帮助快速定位 HardFault/BusFault/UsageFault/MemoryFault 等异常类型与原因。用户可通过「寄存器值」或「异常类型」两种方式输入，工具将自动解析并显示详细信息。

![Fault Analyzer](assets/images/fault_analyzer_page.png)

Map Analyzer 顶部指标卡汇总 ROM/RAM 总量与 Code/RO Data/RW Data/ZI Data 分布，中部环形图展示 ROM 与 RAM 构成比例，底部柱状图按模块分类排列 Top 15 占用，帮助快速定位体积异常的代码段。

![Map Analyzer](assets/images/map_analyzer_page.png)

Number Converter 支持十进制、十六进制、二进制实时联动转换，32 位位网格可逐位点击翻转，并同步显示字节分解、八进制、ASCII 字符与置位计数。

![Number Converter](assets/images/number_converter_page.png)

## 环境要求

- **Node.js** 20+
- **Python 3.11 + PyInstaller**（仅从源码构建/调试后端时需要）
- **DAPLink 仿真器**（CMSIS-DAP v1 或 v2）
- **目标 MCU 开发板**（建议 STM32 系列用于测试）
- Windows 10 或更高版本

本仓库通过 `vendor/omni-backend` 子模块固定当前应用需要的后端源码，`build.ps1`
只构建 `link` 与 `esp`，解包结果放进应用自己的 `resources/backends`。应用运行时
直接启动随包后端，不安装、不查找 OMNI CLI，也不读取 CLI store。OMNI CLI 是用户
单独安装的独立工具，用它自己的 `omni backend install <zip>` 管理后端。

需要调试后端源码时，可通过 `OMNI_BACKEND_DIR` 指向后端目录，开发态会用 Python 直接
运行 `server.py`；未设置时使用 `build.ps1` 构建到 `build/omni-artifacts/backends` 的随包后端。

## 快速开始

### 安装

```bash
# 安装前端依赖
npm install

# 初始化固定版本的后端源码
git submodule update --init --recursive

# 构建随包后端（link + esp）
powershell -ExecutionPolicy Bypass -File build.ps1 -SkipFrontend
```

构建后端需要安装当前虚拟环境的依赖（含 PyInstaller）。完整打包：

```powershell
.\build.ps1                # 构建 link+esp -> electron-vite -> electron-builder NSIS
```

### 运行

```bash
# 启动 Electron 开发模式（启动应用自带的 link/esp 后端）
npm run dev
```

开发模式优先使用 `OMNI_BACKEND_DIR` 指向的 `server.py`（若存在），否则使用
`build/omni-artifacts/backends` 中构建好的随包后端。应用不需要本机安装 Python 运行时
才能使用打包后的后端。

### 单独运行 Python 后端（调试用）

```bash
# 直接运行后端源码（需先初始化 vendor/omni-backend 并安装依赖）
.venv\Scripts\python.exe -B vendor\omni-backend\link\server.py --port 8765
```

### 类型检查

```bash
npm run typecheck
```

### 端口占用与进程清理

若上次 backend 进程未正常退出或端口冲突，使用以下命令查看并清理占用端口的进程：

```powershell
# 1. 查看 9001 端口被哪个进程占用（记录 OwningProcess 列返回的 PID）
Get-NetTCPConnection -LocalPort 9001 -ErrorAction SilentlyContinue |
    Select-Object State, LocalAddress, LocalPort, OwningProcess

# 2. 查看占用进程的详细信息（确认是否为本项目遗留的 Python 进程）
Get-Process -Id <PID> -ErrorAction SilentlyContinue |
    Select-Object Id, ProcessName, Path, StartTime

# 3. 强制结束该进程
Stop-Process -Id <PID> -Force

# 4. 确认端口已释放（无输出即说明已释放）
Get-NetTCPConnection -LocalPort 9001 -ErrorAction SilentlyContinue
```

> 提示：`Stop-Process` 后端口可能因 `TIME_WAIT` 状态短暂占用，稍等 1-2 秒再启动即可。若存在多个遗留进程，可重复步骤 1-3 直到步骤 4 无输出。

### 打包

```bash
# 一体化打包（构建前端 + PyInstaller 打包后端 + electron-builder 生成 NSIS 安装包）
npm run package

# 清理后重新打包
npm run package:clean
```

```pwsh
# 直接用脚本打包（等价于 npm run package）
.\build.ps1
```

> 构建工具（cmake / ninja / 编译器）不在安装包里，运行时按 `OMNI_CMAKE` 等环境变量和系统 `PATH` 查找，可用 `omni toolchain` 查看解析结果。

> 未签名的安装包在 Windows 上会提示“未知发布者 / 有风险”（UAC 发布者未知、SmartScreen 拦截）。
> 配置代码签名证书后重新打包即可消除，参数与方案见 [docs/tech/code-signing.md](docs/tech/code-signing.md)。

## 支持的目标芯片

用户可通过厂商提供的 `Keil Pack` 包增加对新芯片的支持。

## 文档

- [`.agents/skills/omni-cli/`](.agents/skills/omni-cli/SKILL.md) — 让 AI 编码助手（Codex / Claude Code / Trae 等）用 `omni` 做烧录、RTT、源码级调试与实机冒烟测试的技能说明
- [docs/tech/architecture.md](docs/tech/architecture.md) — 架构与目录结构
- [docs/tech/modules.md](docs/tech/modules.md) — 功能模块详解
- [docs/tech/api.md](docs/tech/api.md) — 后端 REST / WebSocket API

## 许可证

OMNI Link 采用 [MIT 许可证](LICENSE)，Copyright (c) 2026 LuckkMaker。

backend 使用的内置 pyOCD 源码位于
[omni-backend](https://github.com/LuckkMaker/omni-backend)，采用 Apache 2.0 许可证，
Copyright (c) 2006-2026 pyOCD Authors。

## 赞赏

如果这个工具对你有帮助，可以请作者喝杯咖啡。

![Buy Me A Coffee](assets/images/buy_me_a_coffee.jpg)
