# 验证模式（OMNI 多仓库）

本项目的验证不能只套一个“编译通过”。按台阶实际触及的层面选择，并在步骤文档/评审记录写出命令与真实输出摘录。以下命令是通用起点，**当前仓库的准确命令以该仓库 `AGENTS.md`/README/脚本为准**。

## 1. 基线检查（执行前看 `git status`）

| 仓库类型 | 基线命令（示例） |
|---|---|
| Electron/React/TS GUI（`omni-link` / `omni-bus` / `omni-motor` / `omni-link-esp`） | `npm run typecheck`（node + web 两套）；`npm test`；按需 `npm run build` |
| `omni-backend`（四服务） | `python -B -m unittest discover -s tests -v`；`python -B scripts/selfcheck.py --service <link\|bus\|esp\|motor>`；对应服务的 `python -B -m pytest ...` |
| `omni-cli` | `python -B tests/test_*.py`（逐个脚本运行）；`python -B -m compileall -q omni_cli`；`python -B -m omni_cli --version` |

- 有子模块的仓库（如 `omni-link-esp`、`omni-motor`）必须先 `git submodule status`，确认干净 clone 会取到当前需求的提交；开发态允许平级 `../omni-backend` 回退，但发布前必须更新子模块指针。
- `dist/`、`out/`、`release/`、`python/dist/`、`.venv/`、`__pycache__/`、`.pytest_cache/` 等生成物不入库。
- 已有失败（例如仓库已记录的测试基线问题）要写明“既有，不是本步引入”，并给复现依据；不能静默忽略。

更重的 `npm run build` / `npm run package` / 全量打包在步骤需要或阶段门禁时运行；不要用“上一步跑过”代替本步证据，也不要求每个小步都打 NSIS 安装包。

## 2. 按层验证

| 层面 | 最低证据 | 备注 |
|---|---|---|
| 纯 TypeScript/React 逻辑 | `npm run typecheck` + 对应 vitest/纯逻辑测试 | 组件交互用运行观察；不只看类型 |
| Electron 主进程/preload/renderer | `typecheck:node` + `typecheck:web` + `npm run build` + 实际启动 `npm run dev` 或说明无法启动的原因 | IPC 改动同时核对 main handler、preload API、`global.d.ts`、renderer 调用点 |
| Python 纯函数/协议 | 对应步骤测试/fixture；失败用例覆盖畸形/边界 | 不依赖真实硬件的逻辑不应需要硬件才能测 |
| Python API/事件/会话 | 单测 + 服务自检/health 实际输出 | 流/线程/关闭路径要有反复运行的证据；注意 COM 租约释放 |
| CLI 命令 | 离线 stub 测试（payload/路由/退出码/`--json`/`--quiet`）+ 有后端时只读集成冒烟 | 测试服务路由（domain_service）和旧语法拒绝；不要依赖真实硬件 |
| UI | 构建 + 运行截图/录屏（浅色/暗色各一次如适用）+ 交互行为 | 仅 typecheck 不能证明视觉对齐；错误提示需实际可见 |
| 打包/安装器 | `extraResources`/安装器路径与运行时一致；需要时构建 installer 并实际升级/覆盖/卸载冒烟 | 核对内嵌版本、启动资源、旧后端迁移、进程结束 |
| 性能/长稳 | 固定输入规模、时长、内存/计数采样、是否 UI 可交互 | 记录环境，不伪装成普适保证 |
| 硬件（探针/ESP/串口/电机） | 设备/驱动/固件信息 + 操作日志/抓包/波形 + 资源释放 | 缺硬件时标 ⚠️ 待验收；fake/mock/replay 只能证明逻辑 |

## 3. 验证探针：不先污染真实工作区

- **类型/IPC 契约探针**：写最小类型签名或临时测试，确认故意改名会报错；IPC 四处（main/preload/types/renderer）同步核对。不要留临时文件。
- **协议解码探针**：给纯解码函数输入真实/手造字节样本，断言通道值、粘包余量与错误；再喂一个错误样本确认测试会失败。
- **慢消费者/阻塞探针**：用假连接/假驱动模拟慢写、阻塞读、断线，同时请求 `/api/health` 或另一路流，确认不会被卡住；让假驱动永远阻塞，证明线程隔离真的生效。
- **CLI 契约探针**：用 stub 记录 GET/POST 路径与 payload；覆盖 `--uid`/`--port` 选择、多通道/空通道、`--json`、`--quiet`、非法数字、缺失文件、服务不可用。不要用真实设备测试破坏性命令。
- **UI 视觉/错误探针**：运行前记录窗口尺寸/主题；改后截同尺寸同主题；故意制造后端版本不兼容/缺失，确认用户能看到可操作提示，而不是只在主进程 stderr。
- **安装器迁移探针**：核对 `extraResources` 目标路径、安装器检测/备份/恢复/进程结束的每个路径；如无法实际跑 NSIS，明确标未验证，不把静态检查当安装通过。
- **硬件探针**：先用官方工具/参考驱动确认设备本身可收；再走新接口。硬件异常先保存驱动/固件/原始错误，不先断定是应用 bug。

临时脚本、输出、截图放在步骤 `artifacts/` 或 `.gitignore` 覆盖的路径；提交前确认没有进入 diff。

## 4. 反向测试

任何新测试至少想一个“删掉/破坏关键行为后，这个测试应当失败”的反例：

- 帧长度越界/非法尾标 → 解码测试失败。
- 队列无界增长 → 内存/上限测试失败。
- 慢写不取消/不排队 → 超时/丢弃计数断言失败。
- 真实阻塞调用仍在事件循环 → 健康检查延迟断言失败。
- 主动会话与抓包误绑同一个独占锁 → 并行测试失败。
- 删除旧语法拒绝/旧路由已移除/协议版本检查 → 对应回归测试失败。
- 后端不兼容只写日志不返回错误 → UI/配置接口测试失败。

如果删除关键实现后测试仍通过，该测试不能作为完成证据。

## 5. 硬件/外部证据缺口

- 没有真实 ARM 探针：相对路径/离线单测可完成逻辑部分；真机烧录、RTT、调试保持 ⚠️ 待验收，不写“通过”。
- 没有真实 ESP32-S3/esptool：ESP 通道/esptool mock 可完成逻辑部分；program/verify/erase/read/reset 真机项保持 ⚠️ 待验收。
- 没有真实串口/USB 设备或驱动：fake transport/测试数据可推进接口；真实 COM/USB 行为保持 ⚠️ 待验收。
- 没有 NSIS/CI 打包环境：可以跑 typecheck/后端构建，但安装包升级/卸载未验证必须记录。
