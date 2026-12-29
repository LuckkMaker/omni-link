# 全局日志与通知一致性整理 — 方案与切片

状态（2026-12-29）：**前端与后端源码已提交（omni-link `be51fcc`、omni-backend `66c4291`）；前端隔离 UI smoke 通过；后端 bundle 尚未发布**。用户确认：日志按“来源列 + 页面筛选（方案 A）+ 固定级别标签 + 调试日志开关 + 后端显式 source”整理；全局通知区的格式和描述一并统一；来源显示名全部用英文（`System`/`Flash`/`Zone`/`Commander`/`RTT`/`Monitor`/`Tools`/`Settings`），`全部` 保留中文。

背景：12c 把 ESP 日志接入了全局日志区，但现有日志体系长期把“级别”和“来源”都写成类似 `[tag]` 的形式：`LogConsole` 是 `INFO/WARN/ERR `，ESP 在使用 `[ESP]`，Disasm 在使用 `[Disasm]`，后端还有 `RTT:`/`Monitor:`/`Commander:` 消息前缀；后端与前端各自按消息文本推断来源，通知区则是 20+ 个文件手写 `title`/`message`，中英文、标题与描述重复、复制格式都不一致。本次把这三层一起收敛成一套契约。

## 1. 已确认决策

### 1.1 日志

- **级别固定为四个标签**：`[DBG]`、`[INF]`、`[WRN]`、`[ERR]`，三字母等宽；屏幕、复制、保存完全一致，不再用 `ERR ` 空格补位、不再在保存时 `.trim()`。
- **来源按页面/功能模块**（方案 A）：`System`、`Flash`、`Zone`、`Commander`、`RTT`、`Monitor`；`Tools`/`Settings` 用于通知来源预留。筛选下拉显示页面名，**移除独立的 `ESP` 顶层筛选项**。
- **设备族是第二维**：可选的 `device: 'arm' | 'esp'`；只用于来源列显示（如 `Flash · ESP`、`System · ESP`）和后续按需扩展，不再和设备族混进页面筛选。首版不做设备二级筛选。
- **来源列**：日志行显示 `时间 | 级别标签 | 来源列 | 消息`；全局日志的复制与保存带来源和级别。
- **显示调试日志开关**：全局日志标题栏提供“显示调试日志”开关（建议默认关闭）；`debug` 级日志仍进入 store，只是默认不在列表/计数中显示，打开开关后按页面筛选显示。
- **级别与来源解耦**：正文不再用 `[ESP]`、`[Disasm]` 伪装来源；`RTT:`/`Monitor:`/`Commander:` 等重复来源前缀随后端改造移除。一次性/描述性消息保留自然语言正文。
- **后端显式 source**：`omni-backend` 的 link 后端在 `event_manager.log` 调用点明确传来源，删除 `_infer_log_source()`；前端 `inferSource()` 仅作为旧后端/未知事件的兼容兜底，不再作为新写入路径的依据。
- **ESP 归属**：连接/识别/断开 = `source: 'system', device: 'esp'`；Flash 操作/回读/复位 = `source: 'flash', device: 'esp'`；ESP 日志消息去掉 `[ESP]` 前缀。
- 现有 `LogEvent.internal` 继续表示“内部诊断、不进入 Zone 混合控制台”，与 `level` 独立；`DisasmView` 的 `zoneDbg` 改为 `debug`。

标签与级别映射：

| `LogEvent.level` | 标签 | 语义 |
|---|---|---|
| `debug` | `[DBG]` | 内部诊断/排障细节（默认隐藏，开关开启可见） |
| `info` | `[INF]` | 正常生命周期、操作开始/成功 |
| `warning` | `[WRN]` | 可恢复、降级、被拦截、取消 |
| `error` | `[ERR]` | 失败、异常、后端错误原文 |

### 1.2 全局通知区

- 通知继续用图标/色条表达 `info / success / warning / error / progress`，**不在 toast 里套日志方括号标签**；但 toast、通知历史、复制文本共用一套来源映射和类型元数据。
- `Notification` 增加 `source`（必填，供类型检查强制每个发送点补齐）和可选 `device`；来源列/复制与日志使用同一 `SourceId` 和显示标签。
- **标题**表达“对象/操作 + 状态/结果”，**描述**只给细节或原因，不重复标题；Progress → Success/Error 使用同一动作名。
- 通知历史复制格式与日志对齐：`[HH:mm:ss.SSS] [TAG] 来源[ · 设备] 标题：描述`；`success/info/progress → INF`，`warning → WRN`，`error → ERR`（仅复制/历史文本用；toast 仍用图标色条）。
- 统一中文（保留 USB/CDC/SWD/JTAG/ELF/RTT/CSV/MAC/Flash/Zone/Monitor/Commander/Reset Run 等技术名），去除 `Halt failed`、`Step failed`、`Stop failed` 等中英混杂标题；后端原始错误文本保持原样。

通知标题/描述规范：

| 类型 | 标题 | 描述 |
|---|---|---|
| progress | `正在{动作}`（如“正在编程并校验”“正在启动 RTT 会话”） | 可选阶段说明，不写句末标点/不复述标题 |
| success | `{动作}完成` 或 `{对象}已{状态}`（如“编程并校验完成”“RTT 会话已启动”） | 结果参数，用 ` · ` 分隔，如“写入 54.7 KB · 耗时 2.42s · 已校验” |
| warning | `{动作}未执行` / `无法{动作}` / `{对象}不可用` | 原因与下一步建议 |
| error | `{动作}失败` / `{对象}读取失败` | 后端/具体错误原文；与标题重复时省略 |
| info | 状态变化陈述（如“共享 Y 轴已开启”） | 解释影响或注意事项 |

详细规则与示例映射见 [step-03-notification-format-and-copy.md](step-03-notification-format-and-copy.md)。

## 2. 切片与顺序

| 顺序 | 切片 | 范围 | 依赖/说明 |
|---|---|---|---|
| 1 | [step-01-backend-explicit-log-source.md](step-01-backend-explicit-log-source.md) | `omni-backend/link` 显式 source、删除来源推断、清理消息来源前缀、补测试与制品 | 独立后端仓库；需要自己提交/发版/更新制品，不能在本仓内直接改 |
| 2 | [step-02-frontend-global-log-schema.md](step-02-frontend-global-log-schema.md) | 统一级别/来源/`LogEvent` 类型；固定标签 meta；来源列、页面筛选、调试开关；复制/保存格式；迁移前端日志与 ESP 归类；前端消费显式 source | 可先在源码层开发，但最终验收依赖 step 1 的显式 source bundle |
| 3 | [step-03-notification-format-and-copy.md](step-03-notification-format-and-copy.md) | 通知类型元数据、来源字段、toast/历史/复制格式、标题描述规范与全量生产者迁移 | 与 step 2 共用 `SourceId`/标签格式化；无后端通知发送方需要改 |

每步单独提交、单独验收；`omni-link` 不直接改 `omni-backend` 源码。后端制品更新与 `omni-artifacts.lock.json`/bundle 的版本、SHA 在 step 1 实施时按现有 release/artifacts 流程回填，不能凭估算填写。

## 3. 日志来源映射（最终态）

| 来源 `source` | 页面/模块 | 典型日志 |
|---|---|---|
| `system` | 设备连接/后端/系统 | Probe 连接/断开、ESP 连接/识别/断开、后端生命周期、target 设置 |
| `flash` | Flash 页面 | ARM/ESP Program、Verify、Erase、Read Back、Fill、Compare、Check Blank、Reset、取消操作；Flash 操作前自动停止 RTT（`api/flash.py`） |
| `zone` | Zone 页面 | Zone 命令、断点、会话、ELF；Disasm 内部诊断（`debug` + `internal`） |
| `commander` | Commander 页面 | Commander 警告与错误 |
| `rtt` | RTT Viewer | RTT 会话/控制块扫描/启动/停止/错误；消息中的 `RTT: ` 前缀由 step 1 移除 |
| `monitor` | Monitor 页面 | Monitor 采样/暂停/恢复/停止/错误 |
| `tools`、`settings` | 工具/设置（通知用） | 工具、芯片/包管理通知；目前没有全局日志写入 |

- 后端 `link` 当前只有 `info/warning/error`，没有 `debug` 日志事件；`debug` 由前端内部诊断使用，未来后端加 debug 时复用同一契约。
- `esp` 后端没有 WS `log` 事件流，ESP 日志仍由前端 store 写入；`bus` 后端有独立的推断逻辑但不接入本应用的全局日志，本计划不改 `bus`。
- 统一后 `LogEvent.source` 只接受 `SourceId`（兼容期可把未知值兜底到 `system`）；`GlobalLogEntry.source` 为归一化后的 `SourceId`。

## 4. 行为验收总述

- 日志：`npm run typecheck`、`npm test`、`npm run build` 通过；过滤/计数/调试开关/来源列/复制/保存都有纯逻辑测试；隔离 Electron 实机 smoke 在开启调试日志和关闭调试日志两种状态下都能正确显示与筛选 COM15/ARM/dev 日志；控制台无新增错误。
- 后端：相关测试/自检通过；发送的 `log` 事件必须有显式 `source`，不再存在 `_infer_log_source`；Flash/探测/RTT/Monitor/Commander/Zone 的代表性日志归类正确；RTT/Monitor/Commander/Zone 前缀不重复出现。
- 通知：每个 `push` 都有 `source`，toast/历史共用元数据；至少覆盖 `success`、`warning`、`error`、`progress` 四类实机通知，来源、标题、描述、复制文本符合规范；后端错误原文不被改写；现有自动关闭/进度/取消行为不变。
- 回滚：每步独立文件与 hunk 回滚；12b/12c 未提交改动不得被整体 `checkout` 覆盖。

## 5. 待用户确认（实施前）

## 5. 用户确认结果（2026-12-29）

1. `api/flash.py` 的“已在 Flash 操作前自动停止 RTT”归 **flash**（由 Flash 操作触发）。
2. 通知 toast 显示来源（如 `Flash · ESP`），通知历史/复制带 `[INF]/[WRN]/[ERR]` 级别标签。
3. `DisasmView` 内部诊断全部降为 `debug`（`[DBG]`，默认隐藏，需要时打开“显示调试日志”）。
4. 来源显示名改为英文 `System`/`Flash`/`Zone`/`Commander`/`RTT`/`Monitor`/`Tools`/`Settings`；筛选里的 `全部` 保持中文。

按 step 1 → 2 → 3 执行；实施中如发现与本文假设不符的行号/接口以实测为准并回填记录。

## 6. 实施状态（2026-12-29）

- step-01 后端源码：已实施并通过针对性测试；`link/core/events.py` 删除来源推断，175 处日志调用改为显式 `source`/模块包装；**后端 bundle 与 lock 版本尚未发布/更新**（当前 lock 仍 CLI 0.73.0 / link 1.0.1 / esp 0.4.0），因此前端隔离 UI 验收使用当前已安装的旧 link bundle（前端兼容其显式/推断 source）。
- step-02 前端日志：已实施；`npm run typecheck` 通过、`npm test` **14 files / 66 tests passed**、`npm run build` 通过；隔离 UI smoke `log-ui-results.json` `passed=true`、console errors 0：页面筛选英文名、调试日志默认隐藏/开启可见、ESP 连接归类 `System · ESP`、复制/保存格式化统一、LogConsole 复制实测带 `[INF] System · ESP`。
- step-03 通知：已实施；117 个通知 `push` 调用点（26 个生产者文件）补齐显式 `source`（ESP 相关补 `device:'esp'`），toast/历史/复制共用元数据与格式；标题描述已按规范中文化/收敛（`Halt failed`→`暂停失败` 等）。隔离 UI smoke `notification-ui-results.json` `passed=true`、console errors 0：进度/成功 `Flash · ESP`、warning `Tools`、历史来源与复制格式 `[19:46:51.407] [WRN] Tools 移位位数无效：移位位数需为 0-31 的整数` 实测通过。
- 前端与文档已提交 `be51fcc`，后端源码已提交 `66c4291`（随后 `df82cd8` 将 link 版本 bump 到 1.1.0）；后端制品发布、已发布 bundle 的实机复核、错误类通知 toast 与原生保存对话框自动化未做，见各 step 记录区。
