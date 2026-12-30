# OMNI CLI 统一管理 backend bundle

状态：CLI store/runtime、Link/Bus/Motor/Link ESP 的 bundle 消费与安装器登记已实现并
通过本地离线验证；Windows 安装包实装与真实硬件未验收（见 `05-verification.md`）。
日期：2026-12-28。

## 结论

OMNI CLI 是 backend 的唯一安装/版本管理器；各桌面应用只声明自己需要的服务，并消费
CLI 管理的 bundle。`omni-backend` 仍是独立的四服务仓库，`omni-cli` 仍是瘦客户端，
不合并源码、进程或可执行文件。

采用类似 ST STM32CubeCLI 的「薄管理器 + 独立版本 bundles」模型，但保留两点 OMNI
差异：

- 网络不保证可用：应用安装器把所需 bundle 作为离线载荷交给 CLI 安装到共享 store，
  不能要求用户首次启动必须联网下载。
- backend 是持久的硬件服务，不是按项目使用的编译器：不照搬 per-project lock。
  同一台机器每个服务共用一个兼容运行实例的方向保留，安装去重先行。

## 现状证据

- OMNI Link 生产态固定启动应用私有 `resources/python/omni-link-backend.exe`：
  `electron/python-bridge.ts:324-350`。
- Link 安装器的 CLI 是可选组件：`build/installer.nsh:458-485`；Bus、Link ESP 同样
  可选，Motor 当前不安装 CLI。
- OMNI CLI 安装包只有 `omni.exe` 等文件：`vendor/omni-cli/scripts/installer.nsi:69-75`；
  portable 包不包含调试后端：`vendor/omni-cli/README.md:133-134`。
- CLI 通过已安装 GUI 的注册表和目录探测 backend：
  `vendor/omni-cli/omni_cli/core/autoinstall.py:1-12`；
  `core/settings.py:262-303` 把 GUI 后端作为源码布局之后的回退。
- `core/client.py:306-379` 的启动命令会优先使用源码，再使用同目录/GUI 内的 backend exe。

这不是错误实现，而是「GUI 拥有 runtime、可选 CLI 借用」的过渡态。它不能支持
「只装 OMNI CLI 也能完成硬件操作」的产品承诺，并产生多份副本、版本错配和安装器
保留/覆盖逻辑。

## 终态契约

### Bundle 产物

backend 构建产物（目录或 zip）至少包含：

- `backend-manifest.ini`：已有 `schema=1` 的 `[backend]` 段，含 `service`、`version`、
  `protocol`、`commit`、`artifact`、`sha256`、`built_at`；
- manifest 指向的 backend 可执行文件，以及它的 `_internal` 等同目录运行文件。

manifest 由 backend 构建脚本生成，CLI 不反推版本。CLI 安装时校验服务身份、可执行
文件存在、版本可用于目录名、SHA-256 匹配；zip 不接受越出目标目录的成员。

### 共享 store

根目录优先级：

1. `OMNI_BUNDLE_HOME`（测试、便携或企业重定向）；
2. Windows：`%LOCALAPPDATA%\omni\bundles`；
3. 其它系统：`$XDG_DATA_HOME/omni/bundles` 或 `~/.local/share/omni/bundles`。

布局为 `<store>/<service>/<version>/<bundle files>`。版本目录不可变；同版本同哈希
重复安装幂等，同版本不同哈希拒绝，除非显式强制替换。

backend 的**可写用户数据不进入版本目录**。link 的用户设备库、Pack、FLM 由
`OMNI_DATA_DIR` 指向用户目录（显式值优先；默认 `<link 状态目录>/data`，通常
`%LOCALAPPDATA%\omni-link\data`）。CLI 启动后端和 Link 直接启动 CLI bundle 都要设置
该环境变量；`install` 从旧目录安装时迁移已有 `packs/`、`flm/`、`user-devices.xml`
到用户目录（不覆盖已有文件），复制到 store 时忽略这些运行时条目。zip 不携带用户数据。

### CLI 命令

- `omni backend install <目录或 zip> [--force]`：校验并原子安装一个 bundle。
- `omni backend installed [SERVICE] [--verify]`：列出 store 内 bundle。
- `omni backend resolve [SERVICE] [--protocol N] [--min-version V]`：解析最高兼容 bundle；
  `--json` 是应用消费的稳定机器接口，返回版本、协议、bundle 目录、executable、哈希等。
- `omni backend uninstall SERVICE VERSION`：移除指定版本；服务正在运行时拒绝。

选择规则：先按 service，再按精确 protocol（若指定）、最低版本（若指定），最后取
最高语义版本。运行中的版本由现有健康检查/服务身份校验继续兜底。

### 启动解析顺序

1. 显式环境变量（`OMNI_BACKEND_EXE` / `OMNI_BACKEND_DIR` 等）——开发和排障覆盖；
2. 非 frozen 源码态且找到 `server.py`——保持当前开发体验；
3. CLI 管理的 store 内最高版本 bundle；
4. 旧的回退路径：CLI 同目录 exe、已安装 GUI 的私有 exe（迁移窗口保留）。

### 应用消费

Link 先试点：安装器把随包 link 后端作为**离线载荷**交给 `omni backend install` 注册到
共享 store；生产态优先通过 `omni backend resolve link --protocol 2 --json` 启动那个
可执行文件；CLI 缺失/无兼容 bundle 时回退随包后端。这样新路可单独验证、旧安装包
仍可运行，且不需要将 backend 并入 `omni.exe`。

同一个窗口内，Bus、Motor、Link ESP 安装器将各自的离线 bundle 交给 CLI 登记；随后
删除应用私有副本与旧保留逻辑。CLI 的 `autoinstall` 只作为迁移窗口的旧安装回退。

## 不变量

- backend 服务源码/协议版本继续只属于 `omni-backend`，CLI 不复制业务逻辑。
- 不改变后端 stdout 首行 `{"port": N}` 握手、`/api/health`、协议与服务身份校验。
- 不要求 OMNI Link 的开发态（`ELECTRON_RENDERER_URL`）离开源码后端。
- 不提交、不清理用户已有的未提交改动；不把本计划实现写成跨仓 Git 提交，除非用户
  明确要求。需要提交时：先提交 `omni-cli`（以及必要的 backend 改动），再更新主仓
  vendor 指针。

## 实施顺序与验收

1. **CLI bundle store**（`01-cli-bundle-store.md`）：新模块与安装/列举/解析/卸载命令；
   离线测试用假 bundle 覆盖校验、幂等、冲突、恶意 zip、版本/协议筛选。
2. **CLI 启动**（`02-cli-runtime-resolution.md`）：`backend start`/`--managed` 优先用
   store；保留显式环境和旧 GUI 回退；离线测试 `_backend_command` 与 store 优先级。
3. **Link 试点**（`03-link-pilot.md`）：先接安装器登记和运行时解析；跑 CLI 测试、
   Link typecheck/test；断网路径仍有随包回退。运行目录不提交构建产物。
4. **其他应用**（`04-other-apps.md`）：Bus/Motor/Link ESP 的安装器登记与消费逐步迁移，
   不碰 Link ESP 当前与后端无关的 UI 脏改动。
5. **验证与评审**（`05-verification.md`）：跑受影响的测试、typecheck；记录真实命令
   输出、未完成项、回滚方式。安装器/NSIS 与实际硬件的验证不能以静态检查代替。

## 当前取舍

- 第一阶段不做在线 catalog/下载服务，也不做自动升级；`install` 接受本地目录/zip，
  应用安装器提供离线载荷。未来的在线目录只需要在同一 store/API 上增加来源。
- 第一阶段不改变 Link 的「启动自己后端、退出时停止」生命周期；运行实例合并需要
  owner/attach/退出语义，另行作为台阶，不能把安装去重冒充运行共享。
- Motor 安装器在缺少 CLI 时静默安装本次随包构建的 CLI；已安装旧版 CLI 不在此处升级
  （由 Link/Bus 安装器或 CLI 自身更新负责），旧版缺少 `backend install` 时保留随包回退。
- 当前 Windows 安装器是主要打包目标；CLI store 逻辑保持跨平台可测。
