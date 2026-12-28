# 实施记录与评审（2026-12-28）

## 结论

实现了「CLI 管理独立 backend bundle、应用消费 CLI 管理的 runtime」的第一版：

- **CLI 0.70.0**：新增 `backend install / installed / resolve / uninstall`、用户级
  bundle store、校验/筛选/原子替换；`backend start` 与 `--managed` 在没有 GUI 时
  也能启动 CLI 自己安装的 backend；旧 GUI 探测保留为回退。
- **link 用户数据隔离**：运行时确认 backend 会把 `user-devices.xml`、`packs/` 等
  写进 exe 同目录。已让 CLI 和 Link 的 managed 启动设置 `OMNI_DATA_DIR` 到
  `<状态目录>/data`，安装时迁出旧目录用户数据且不复制进 store。
- **Link / Bus / Motor / Link ESP**：打包态优先通过
  `omni backend resolve <service> --protocol N --json` 找 CLI store 的 backend；
  CLI 缺失、无匹配 bundle、输出不合法时回退随包后端。安装器成功后把随包 backend
  作为离线 bundle 交给 CLI 登记；store 里仍是独立版本化 bundle，不是 `omni.exe`
  内嵌全部后端。
- **Motor**：原来不集成 CLI；本版在 build 中增加 CLI 独立安装包，缺失 CLI 时
  安装器静默安装它，再登记 motor bundle。已安装旧版 CLI 不在 Motor 安装器中升级。

不包含在线 catalog/自动更新、运行实例 attach/owner 合并、把旧安装包回退到新验收。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| 新增 `tests/test_backend_bundles.py` | 13 tests OK（目录/zip/哈希/冲突/筛选/数据隔离/启动解析） |
| CLI 全量离线测试（21 个 `test_*.py`） | 19 个通过；2 个既有基线失败，见下 |
| Link `npm run typecheck` / `npm run test` / `npm run build` | 全部退出 0；35 tests，6 files |
| Bus 同上 | 全部退出 0；23 tests，3 files |
| Motor 同上 | 全部退出 0；21 tests，7 files |
| Link ESP 同上 | 全部退出 0；15 tests，4 files；没有改动其既有 UI 脏文件 |
| CLI 源码仓库新增测试 / `--version` | 13 tests OK；`omni 0.70.0` |
| CLI 冻结构建 | 用仓库内临时 TEMP 后构建、自检退出 0（`omni 0.70.0`）；见环境限制 |
| 真实 backend bundle 集成 | 冻结 CLI 安装真实 `link 1.0.1 / protocol 2` 后 `system info --managed --json` 退出 0；`db_path` 指向 `debug\user-data-link\user-devices.xml`，store 无 `user-devices.xml`/`packs` |

两个 CLI 全量既有失败：

1. `test_pack_support.py`：`RESULT: 1 FAILED -> ['只写入选中的 aaa']`。这是 CLI
   仓库 AGENTS 已声明的既有基线问题。
2. `test_config_cli.py`：`omni_cli/config 已删除` 失败。实际目录里只有
   2026-12-21 留下的 `omni_cli/config/__pycache__`（未跟踪的旧字节码，不是本轮
   生成）；源码 `omni_cli/config` 不存在，`commands/config.py` 也不存在。本轮未删除
   这个旧缓存，以免误动工作区历史产物。

未验证：

- 没有运行 `electron-builder`/NSIS 安装包；安装器的脚本（`nsExec`、`File`、路径）只做
  静态检查与语法核对。真实 Windows 交互/静默安装/升级/卸载仍待验收。
- 未用真实探针/串口硬件跑各应用；Link 只到了启动真实 backend 并读取 `system info`。
- 未改 `omni-backend` 业务源码，所以没有新增/重跑后端测试；实际启动其冻结 exe 的
  health/系统信息链路已验证。

环境限制：直接执行 `build-exe.ps1` 时，PyInstaller 自检的冻结 exe 在本轮 harness 的
默认 `%TEMP%` 下报 `Could not create temporary directory!`；把 `TEMP/TMP` 指到仓库内
临时目录后同一产物构建和自检退出 0。后续集成必须在这个限制下验证，不能把首次
`build_exe` 的退出码 1 误当成构建成功。

## 文件归属

- `omni-link`：plan 文档、`electron/cli-backend.ts`（+测试）、`electron/python-bridge.ts`、
  `build/installer.nsh`、`vitest.config.ts`。
- `omni-cli` 源码与各应用的 `vendor/omni-cli` 工作树：`core/backend_bundles.py`（+测试）、
  `core/backend.py`、`core/client.py`、`core/settings.py`、版本/README/changelog/skill。
- `omni-bus`、`omni-motor`、`omni-link-esp`：各自的 resolver、bridge/main、installer，
  Motor 另改 build 脚本；Link ESP 只碰 `electron/main.ts`、`build/installer.nsh` 及新增
  resolver 文件，未动它现有 UI 改动。

## 五类结论

- **阻断**：没有；本地测试/构建通过。
- **缺口**：NSIS 实装、真实硬件、在线/离线 bundle 分发服务器、运行实例共享、旧 CLI
  在 Motor 场景升级、旧用户数据在安装器先删除应用目录时的恢复，均未完成。
- **越界**：没有改 backend 业务、没有改 Link ESP 的 UI/依赖和用户已有改动；未提交。
- **噪音**：新增 electron resolver 测试并扩展了各应用的 vitest include；与功能直接相关。
- **设计偏离**：未偏离「薄 CLI + 独立 bundle」；Link 仍是自己 spawn/退出停止，安装
  去重已完成，但运行实例共享没有冒充完成。

## 需要用户/后续提交完成的事

1. 当前没有 Git 提交。`omni-cli` 源码的改动与用户原有未提交改动在同一工作树；
   各 GUI 的 `vendor/omni-cli` 工作树已本地同步但**指针未更新、内容未提交**。
   干净 clone 不能获得这些改动。经用户要求提交时，先在 `omni-cli` 只选本任务文件
   提交，再在各 GUI 仓库更新 vendor 指针并提交对应文件。
2. 现有 Link/Bus/Link ESP 安装器把 CLI 作为可选组件；新行为在跳过 CLI 时仍能回退，
   但还没有把 CLI 彻底改为必装。下一步应把安装器组件策略与产品决定定死，再实装机验证。
3. 若要共用运行实例，先在协议/生命周期层定义 attach/owner 和退出关停语义，不能仅靠
   共享 store 完成。
