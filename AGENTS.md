# AGENTS.md

本文件是面向 AI 编码助手的项目工作指南。开始修改前先读这里，再按需查阅 `docs/` 下的详细文档。

> **架构更新（2026-12-28）**：本仓已移除 `vendor/omni-backend` 与 `vendor/omni-cli`
> 子模块，也不再自行编译 backend/CLI。预构建的 CLI 安装器与 backend bundle 由
> `omni-cli` 仓库的 `scripts/build-artifacts.ps1` 产出；本仓只保留
> `omni-artifacts.lock.json`、`scripts/omni-artifacts.ps1` 和 `build.ps1` 的制品消费
> 链路，安装器用 `omni backend install` 把 bundle 交给 CLI 管理。下文涉及
> `vendor/omni-backend`、`vendor/omni-cli`、PyInstaller 后端或 `python:install` 的
> 历史说明均已失效；需要改后端/CLI 时请到独立的 `omni-backend` / `omni-cli` 仓库。
> 运行时解析、迁移与验收见 `docs/plans/cli-backend-bundles/07-ownership-migration.md`。

## 项目定位

OMNI Link 是一站式嵌入式开发工作台（Windows 桌面应用），面向 Arm Cortex-M 调试与烧录，支持 DAPLink / JLink 等探针，兼容 STM32、GD32、APM32、NXP 等芯片，并可通过厂商 Keil Pack 扩展型号。
2026-12-29 起逐步并入 ESP32-S3 支持：设备扫描/连接、Flash（CDC/esptool）已实现；Serial、USB-JTAG Debug 等仍待迁移。

核心模块：Zone 调试工作台、Flash 烧录、Commander 命令行、RTT Viewer、Monitor 变量监控、RTOS、Tools 工具集、Settings。

本仓负责 OMNI Link 的桌面界面、启动/打包编排以及 ESP 设备模型/页面接入（迁移中；计划见 [docs/plans/esp-in-omni-link/README.md](docs/plans/esp-in-omni-link/README.md)）。ESP 烧录/调试由独立 `esp` 后端服务提供，旧 `omni-link-esp` 独立应用暂留为待退役回退；`link` 服务不包含 ESP 路由，本仓通过 `ServiceBridge` 同时拥有自己的 `link` 与 `esp` 后端。

## 技术栈与架构

- 桌面框架：Electron（electron-vite 构建） + Vite 5 + TypeScript 5（strict）
- 前端：React 18 + React Router 6 + Tailwind CSS 3 + shadcn/ui（Radix）+ Zustand 5
- 终端/图表：xterm.js（`@xterm/xterm`）、uPlot（Monitor 波形）、ECharts（Map Analyzer）
- 后端：Python + FastAPI + uvicorn，源码在独立仓库 `vendor/omni-backend` 的 `link/` 服务；pyOCD 源码内置在 `vendor/omni-backend/link/pyocd/`（**不通过 pip 安装**）；本仓不改后端业务代码
- 通信：Electron 主进程 spawn Python 后端，后端 stdout 首行输出 `{"port": 12345}`；前端经 preload 暴露的 IPC 拿到端口后，用 HTTP（Axios）发命令、WebSocket（ws）收事件
- 打包：PyInstaller 打后端 + electron-builder/NSIS 打安装包（`build.ps1`）

```
electron/main.ts       窗口、生命周期、IPC
electron/preload.ts    contextBridge 暴露 API
electron/python-bridge.ts  Python 子进程管理 + 端口发现

src/pages/*            路由页面（flash / zone / commander / rtt / monitor / rtos / tools / settings）
src/components/ui/     shadcn/ui 基础组件
src/components/        通用组件（LogConsole、NotificationContainer 等）
src/stores/            Zustand store，按模块拆分
src/services/          HTTP / WebSocket 服务层
src/hooks/             通用 hooks（RTT 会话为跨页面全局会话）
src/shared/            前后端共享类型
src/styles/globals.css 语义色 CSS 变量

vendor/omni-backend/   后端独立仓库（git submodule；本应用使用 link/，共享包在 common/）
vendor/omni-cli/       OMNI CLI 独立仓库（git submodule；core/ + domains/ + local/，测试在 tests/）

python/dist/           后端/CLI 打包产物输出目录（构建生成，安装包从这里取；不是源码目录）
```

说明：`/zone` 与 `/commander` 由 `MainLayout` 以 keep-alive 方式常驻渲染，路由表里只是占位（`element={null}`），实际内容在 `MainLayout` 内。切换页面不会卸载，避免丢失终端/调试状态。

## 后端、CLI 分布与开发方式

```text
omni-backend（独立仓库，四服务 link / bus / esp / motor）
   └─ link 服务（1.0.1 / protocol 2）── git submodule vendor/omni-backend ──▶ 本仓
        └─ build.ps1 调 link/build.py → python/dist/omni-link-backend/
             → extraResources 安装到 resources/python/（omni-link-backend.exe）

omni-cli（独立仓库；主线当前 omni 0.69.1 / BACKEND_PROTOCOL=2，实际以本仓 vendor 指针为准）
   └─ git submodule vendor/omni-cli ──▶ 本仓 build.ps1 构建独立安装包
        → python/dist/omni-cli/OMNI-CLI-<版本>-x64-setup.exe
             → 本仓 NSIS 安装器内嵌，按用户选择安装到独立目录并加入 PATH
```

- `build.ps1` 编排：后端 `link`（PyInstaller）→ CLI 独立 exe/安装包 → `electron-vite` 前端 →
  `electron-builder` NSIS 安装包（`release/`）。`vendor/` 是独立仓库子模块，不是可随手改的副本。
- 运行时 Electron 主进程（`electron/python-bridge.ts`）自己 spawn 后端并读取 stdout 首行
  `{"port": N}`，再轮询 `/api/health` 校验 `status=ok` 且 `service=link`；Electron 不读取
  `backend.json`，只有 CLI 通过用户级 `%LOCALAPPDATA%/omni-link/backend.json` 登记表发现已运行的
  后端（环境变量 `OMNI_BACKEND_PORT` / `OMNI_BACKEND_DIR` 可用于开发覆盖）。CLI 独立安装、可复用
  GUI 启动的 `link` 后端；不要在本仓再内置一份后端/CLI 业务。
- 开发：`git submodule update --init --recursive` 后安装前端依赖与 Python 依赖；改后端/CLI
  在独立仓库用 Python `-B` 跑测试，再同步子模块指针；本仓只跑前端 typecheck/test/build
  以及相关的集成/打包检查。不要提交 `node_modules/`、`out/`、`release/`、`python/dist/`。
- 后端主线当前为 `link 1.0.1 / protocol 2`，`omni-cli` 主线支持 protocol 2。**本仓实际
  使用的版本以 `git submodule status` 和 vendor 源码为准**（当前指针可能仍停在旧版本，升级需
  单独 plan/提交，不可把主线版本当成已随包发布）；更新 `vendor/omni-backend` 或
  `vendor/omni-cli` 后必须复跑前端 `npm run typecheck`、相关测试与打包脚本。

## 常用命令

```powershell
git submodule update --init --recursive
npm install                 # 安装前端依赖
npm run dev                 # 启动 Electron + 渲染进程（开发）
npm run typecheck           # 前后端 TS 类型检查（node + web）
npm run test                # Vitest 纯逻辑测试（src/**/*.test.ts(x)）
npm run build               # electron-vite 生产构建

npm run python:install      # 创建 .venv 并安装后端依赖
npm run python:dev          # 单独启动 Python 后端

npm run package             # 一体化打包（pyinstaller + electron-builder）
npm run package:clean       # 清理后重新打包
```

- 前端测试只覆盖渲染进程纯逻辑，位于被测文件同级的 `*.test.ts(x)`，不启动 Electron/后端。
- 后端回归测试在子模块里：`python -B vendor/omni-backend/link/tests/test_*.py`；后端自检
  `python -B vendor/omni-backend/scripts/selfcheck.py --service link`；共享契约
  `python -B -m unittest discover -s vendor/omni-backend/tests -v`。
- CLI 回归在子模块里：`python -B vendor/omni-cli/tests/test_*.py`（先读子模块自己的 AGENTS/README）。
- 提交前至少跑 `npm run typecheck` 和相关测试。

## 开发约定

### 前端

- 路径别名：`@/*` → `src/*`，`@shared/*` → `src/shared/*`（与 `tsconfig.web.json`、`vitest.config.ts` 保持一致）。
- 状态管理：每个功能模块一个 Zustand store（`src/stores/*.store.ts`），组件内用选择器订阅，避免整 store 订阅。
- 数据访问统一走 `src/services/`，不要在组件里直接拼 Axios/WebSocket 调用。
- 类型：共享类型放 `src/shared/`；禁止滥用 `any`，`npm run typecheck` 必须通过。
- className 合并必须用 `cn()`（`src/lib/utils.ts`），禁止模板字符串拼接。
- 全局通知必须用自研 `useNotificationStore` + `NotificationContainer`（支持历史记录与进度更新）；**禁止使用 sonner toast 或第三方通知库**。
- 图标统一用 `lucide-react`，尺寸用 `size-*` 简写，不用 `h-* w-*`。
- flex 滚动区域记得加 `min-h-0`，否则滚动失效。
- 不要把调试用的临时代码、`console.log`、截图产物提交进仓库。

### Python

后端源码在独立仓库 `vendor/omni-backend`（git submodule）。**不要在本仓库里改后端源码**：
改动要在独立 `omni-backend` 仓库提交，再回主仓 bump 子模块指针。

- 目录（历史说明；当前源码位于独立 `omni-backend` 仓库，`vendor/` 子模块已移除）：`link/`（入口 `server.py`、`api/`、`core/`、内置 `pyocd/`、`data/`、`flm/`）与 `esp/`；共享登记表/health/关停逻辑在 `common/omni_service.py`，COM 租约在 `common/com_lease.py`。本仓通过 `ServiceBridge` 同时拥有自己的 `link` 与 `esp` 后端（D42）；ESP 烧录/调试走独立 `esp` 服务 HTTP API（`/api/esp/...`），本仓不改后端源码。旧描述“本仓只使用 link，ESP 属于独立 omni-link-esp 应用”已过时；`omni-link-esp` 待退役。
- 新增接口：在 `vendor/omni-backend/link/api/` 下按模块加路由，并在 `link/server.py` 注册。
- 硬件能力通过 `link/core/interface.py` 的抽象层扩展，实现放 `link/core/`，不要在路由里直接操作 pyOCD 对象。
- `vendor/omni-backend/link/pyocd/` 为内置源码，修改需谨慎，避免破坏与上游版本的兼容性。
- 后端自检：`python -B vendor/omni-backend/scripts/selfcheck.py --service link`（任意 cwd，起服务 → health →
  登记表 → 优雅关停）；共享契约测试：`python -B -m unittest discover -s vendor/omni-backend/tests -v`。
- CLI 是独立仓库（`vendor/omni-cli` 子模块）：命令按服务放在 `omni_cli/domains/<service>/`（公共层
  `omni_cli/core/`、本地命令 `omni_cli/local/`），并在 `omni_cli/cli.py` 注册；旧 `omni_cli/commands/`
  只是兼容别名。CLI 独立安装/发布，不内置进本应用 `resources`，而是由安装器内嵌独立 CLI 安装包。
- CLI 通过用户级 `backend.json` 注册表发现 GUI 或其他已启动的 `link` 后端端口（Electron 自己 spawn
  后端并通过 stdout 端口 + health 服务身份校验，不读注册表）；后端接口新增/变更字段时同步
  `PROTOCOL_VERSION`（`link/server.py`）并更新 `vendor/omni-backend/docs/protocol.md`，同时同步 CLI 的
  `BACKEND_PROTOCOL`/`BACKEND_MIN_VERSION` 与发布文档。
- `vendor/omni-backend/link/core/toolchain.py` 与 CLI 仓库的 `omni_cli/core/toolchain.py` 是同源副本（PATH 注入），改动需两边同步。
- 版本：后端按服务独立发版（tag `link-vX.Y.Z`；主线当前 1.0.1 / protocol 2，实际版本看
  `vendor/omni-backend` 指针与 `link/server.py`），与前端 `package.json` 版本解耦；安装包按
  子模块 commit 固定后端版本。CLI 主线当前 0.69.1（支持 protocol 2），实际看 vendor 指针。
- 旧版 `python/` 目录不是后端/CLI 源码归属；不要在那里新增业务代码或把残留副本当真相。

## UI 设计规则

完整规范见 [docs/rule/ui-rules.md](docs/rule/ui-rules.md)，以下为必须遵守的要点：

- **信息表达优先靠布局**：避免不必要的次要标签和说明文字，让布局本身来传达信息。
- 语义色只用 token（`bg-primary`、`text-muted-foreground`、`border-border`），禁止硬编码；状态色（success/warning/error/info）可用 Tailwind 默认色板。
- 圆角：面板/Section 用直角 + 单方向 `border` 分隔；交互元素 `rounded-md`；Card `rounded-lg`；同层级不可混用。
- 字号：正文 `text-sm`，辅助文字 `text-xs`，Dialog 标题 `text-lg font-semibold`，页面标题 `text-2xl font-bold`。
- 右侧边栏（Commander / RTT / Monitor）统一以 `CommandSidebar` 为基准：Section 用 `border-b border-border last:border-b-0`，标题用 `text-xs font-medium text-muted-foreground`；禁止用 `<Separator />` 分隔 Section，禁止用 `<Label>` 当分区标题。
- hover 态加 `transition-colors`；空状态用居中的 `opacity-40` 图标 + `text-xs` 说明。
- 所有全局通知走 `useNotificationStore`（见上）。

## 提交规范

沿用仓库现有风格：Conventional Commits + 中文描述，格式 `type(scope): 描述`。

- type：`feat` / `fix` / `chore` / `docs` / `test` / `refactor` / `perf` / `style` / `build` / `ci`
- scope 常用：`omni cli`、`flash`、`zone`、`commander`、`rtt`、`monitor`、`build`、`config`、`pyocd`、`release`
- 描述聚焦「为什么改」，一句话说清，不加句号
- 只在用户明确要求时提交；提交前检查 `git status`，不要混入无关文件

## 文档索引

| 文档 | 内容 |
|------|------|
| `docs/tech/architecture.md` | 架构、技术栈、目录结构 |
| `docs/tech/modules.md` | 功能模块详解 |
| `docs/tech/api.md` | 后端 REST / WebSocket API |
| `docs/rule/ui-rules.md` | UI 设计规则（颜色、排版、布局、组件） |
| `docs/tech/pyocd-reference.md` | pyOCD 命令参考 |
| `docs/reference/framework.md` | 调试后端框架设计（探针生命周期 / 暂停归属 / RTT 与 Monitor 数据通路） |
| `vendor/omni-cli/docs/cli-coverage.md` | CLI 命令覆盖情况（独立仓库） |
| `vendor/omni-backend/docs/protocol.md` | 后端协议唯一来源（服务发现 / 版本 / 流式游标） |
| `vendor/omni-backend/docs/migration.md` | 后端迁出 GUI 仓库的记录与取舍 |
| `vendor/omni-cli/docs/backend-protocol.md` | 指向后端协议文档的一行链接 |
| `.agents/skills/incremental-refactor-coaching/SKILL.md` | 跨 Electron/React/Python/CLI/子模块大改的拆步、取证与评审方法 |
| `docs/tech/code-signing.md` | 代码签名流程 |
| `README.md` | 功能概览与内置芯片支持列表 |

## 注意事项

- 项目无 ESLint/Prettier 脚本，格式以现有代码风格为准（2 空格缩进、单引号、无分号）。
- 不要提交构建产物：`out/`、`release/`、`python/dist/` 已被忽略；`build/installer.nsh` 需随仓库分发。
- 不要在本仓库里直接修改 `vendor/` 下的子模块文件：在子仓库提交后回主仓 bump 指针（`git add vendor/<name>`）。
- 已有与本任务无关的用户未提交/已暂存改动时，不要整体提交、取消暂存或清理；只操作本次涉及的文件。
- 涉及硬件时序/协议的改动，优先查看 `vendor/omni-backend/link/core/` 与 `docs/tech/pyocd-reference.md`，不要凭猜测修改。
- 修改 UI 前先读 `docs/rule/ui-rules.md`，遵循已有 Section/工具栏/通知模式，避免引入第二套视觉语言。
