# step-02：全局日志契约、来源列、页面筛选与调试开关

> 状态（2026-12-29）：**已实施并验证，已提交（`be51fcc`）**。所属方案见 [README.md](README.md)。依赖 step-01 的显式 source 数据；step-01 新 bundle 尚未发布，前端已兼容当前旧 bundle。
> 目标：固定 `[DBG]/[INF]/[WRN]/[ERR]`；来源只作为页面字段与来源列；筛选按页面名；提供“显示调试日志”；复制/保存带来源与级别；前端 ESP/RTT/Disasm 日志显式归类。
> 非目标：不改通知区（step-03）；不重写后端日志文案（前缀由 step-01 清理）；不改变日志条数上限（仍 1000）和清除行为。

## 0. 现状证据（2026-12-29，12c 之后）

- 级别标签/颜色各有副本：`src/components/LogConsole.tsx:8–19`（`INFO/WARN/ERR `，保存/复制 `.trim()`）；`src/pages/zone/components/ConsoleDock.tsx:10–23`；`src/pages/flash/components/LogConsole.tsx:9–19`（旧组件，已无任何 import）。
- `src/shared/types.ts:180–189`：`LogEvent.level` 只有 `info|warning|error`，`source?: string`；`internal` 与 level 分离。
- `src/stores/log.store.ts:4–5` 的 `LogFilter` 目前含 `esp`、无 `debug` 过滤逻辑；`:27–39` 复制了后端的 `inferSource`；`:45–51` 保留上限与 source 原样透传。
- `src/components/GlobalLogConsole.tsx:7–15` 固定筛选项（当前含独立 `ESP`）；`:27–36` 只按 `source` 过滤；`:47–57` 计数不受调试开关影响（目前没有开关）。
- 前端日志写入：`src/stores/espLog.ts:5–12` 写 `[ESP]` 前缀；`src/stores/esp.store.ts:56–78` 连接/断开；`src/stores/espFlash.store.ts:106–149` Flash 生命周期；`src/hooks/useRttSession.ts:45–173` 多处 `logEvent()` 不传 `source`；`src/pages/zone/components/DisasmView.tsx:20–30` 的 `zoneDbg` 用 `internal: true` + info/error 级别 + `[Disasm]` 前缀；`probe.store.ts:22–27` source system；`zone.store.ts:21–27` source zone。
- `src/components/LogConsole.tsx:85–103` 与 `:172–178` 决定显示/保存/复制；`src/pages/flash/components/LogConsole.tsx` 无引用，可随本步删除，避免旧映射残留。

## 1. 目标契约

### 1.1 共享类型与元数据

新增共享模块（建议 `src/shared/log.ts`；纯类型/纯数据，可被 store/组件/测试引用）：

```ts
export type LogLevel = 'debug' | 'info' | 'warning' | 'error'
export type LogSource = 'system' | 'flash' | 'zone' | 'commander' | 'rtt' | 'monitor' | 'tools' | 'settings'
export type DeviceKind = 'arm' | 'esp'

export const LOG_LEVEL_META: Record<LogLevel, { tag: string; tone: 'debug' | 'info' | 'warning' | 'error' }> = {
  debug:   { tag: 'DBG', tone: 'debug' },
  info:    { tag: 'INF', tone: 'info' },
  warning: { tag: 'WRN', tone: 'warning' },
  error:   { tag: 'ERR', tone: 'error' },
}

export const LOG_SOURCE_META: Record<LogSource, { label: string; logFilter: boolean }> = {
  system: { label: 'System', logFilter: true },
  flash: { label: 'Flash', logFilter: true },
  zone: { label: 'Zone', logFilter: true },
  commander: { label: 'Commander', logFilter: true },
  rtt: { label: 'RTT', logFilter: true },
  monitor: { label: 'Monitor', logFilter: true },
  tools: { label: 'Tools', logFilter: false },
  settings: { label: 'Settings', logFilter: false },
}
```

- `LogEvent` 改为 `level: LogLevel`、`source?: LogSource`、`device?: DeviceKind`；`internal?: boolean` 保留。`GlobalLogEntry.source` 为归一化后的 `LogSource`（未知/旧值兜底 `system`）。
- 页面筛选从 `LOG_SOURCE_META` 生成，只列 `logFilter: true` 的项；顺序沿用“全部/系统固定在前，其余按现有字母序”（Commander、Flash、Monitor、RTT、Zone）。**不再有独立 `ESP` 筛选项**。
- 来源列显示 `label`，有 device 时 `label · ARM` / `label · ESP`；导出/复制同一格式，不出现方括号包来源。

### 1.2 显示、筛选、调试开关

- `src/lib/logFormat.ts`（新，纯函数）：
  - `normalizeLogSource(source): LogSource`：白名单归一 + 未知兜底 `system`；兼容旧后端/旧写入。
  - `filterGlobalLogs(logs, filter, showDebug): GlobalLogEntry[]`：先按 level（`showDebug=false` 时排除 `debug`），再按 source filter；`all` 返回全部（受调试开关约束）。
  - `countGlobalLogs(logs, filter, showDebug)` 或复用同一过滤逻辑保证计数与可见条数一致。
  - `formatLogLine(entry, { includeSource }): string`：复制/保存用统一格式。
- UI 行：`HH:mm:ss.SSS`、`[TAG]`（`LOG_LEVEL_META.tag`，固定 3 字母）、来源列（`LOG_SOURCE_META` + device）、message。颜色：debug 用 muted/灰，info 前景色，warning yellow，error red；`LogConsole` 与 `ConsoleDock` 共用 level meta（ANSI 由 tone 映射）。
- `GlobalLogConsole` 标题栏新增“显示调试日志”复选框（默认 `false`，建议放在来源筛选左侧/右侧；使用现有 `Checkbox` 或原生复选框遵循 UI 规则）；`log.store` 增加 `showDebug` 与 `setShowDebug`。开关关闭时 debug 条目仍保留在 store，只是不显示/不计数；切换设备、清空日志保持既有语义（清空会连 debug 一起清）。
- `LogConsole.tsx` 的复制/保存改为 `formatLogLine`，**不再**用 `.trim()` 补级别宽度；Ctrl+A 全选文本不变。行内来源列用 muted，时间/标签固定宽避免跳动。
- Zone `ConsoleDock` 继续只消费 `source === 'zone' && !internal` 的日志；行格式改为 `时间 [TAG] 消息`（上下文固定 Zone，不重复来源列）；保存/复制若涉及终端输出，也使用同一 `LOG_LEVEL_META`，不重复 `Zone` 前缀。

### 1.3 前端写入迁移

| 写入方 | 迁移后 source/device | 其他 |
|---|---|---|
| `stores/esp.store.ts` 连接/识别/断开 | `system`，`device: 'esp'` | `espLog` 去掉 `[ESP] ` 前缀 |
| `stores/espFlash.store.ts` Flash/读回/复位（含未连接/缺容量警告） | `flash`，`device: 'esp'` | 消息正文不变（只由 helper 去掉前缀）；通知行为不变 |
| `stores/espLog.ts` | helper 接受 `(level, source, message)`（或 options 对象）并固定补 `device: 'esp'` | 不再自动加前缀 |
| `hooks/useRttSession.ts` | 每条显式 `source: 'rtt'` | 不再依赖 `inferSource` |
| `pages/zone/components/DisasmView.tsx` 的 `zoneDbg` | `zone`，`device` 不填，`internal: true` | 级别改 `debug`（默认按 README Q3 方案；若确认保留 error 则仅 info 诊断改 debug），消息去掉 `[Disasm]`，改自然中文“反汇编：…” |
| `probe.store.ts` | 已有 `system` | 不改消息；标签显示自动统一 |
| `zone.store.ts` / `ConsoleDock` 内联 addLog | 已有 `zone` | 不改消息；标签显示自动统一 |
| `log.store.inferSource` | 保留为旧后端/未知事件兜底 | 不再新增依赖；返回白名单 source |

- 过滤/计数逻辑从组件抽到 `logFormat`（纯函数），新增 `src/lib/logFormat.test.ts`：四级别标签、页面白名单、debug 默认排除/开启显示、`all` 与各页面计数、来源归一、复制/保存行格式（含/不含 device）、未知 source 兜底。
- 更新 `src/stores/log.store.test.ts`、`src/stores/esp.store.test.ts`、`src/stores/espFlash.store.test.ts` 的期望（`[ESP]` 前缀移除、source/device 变化、debug 级别）；`npx vitest` 定向 + 全量 `npm test`。
- 若有组件测试条件可加 `LogConsole` 标签/来源列渲染断言（当前 Vitest 是 node 环境，无 jsdom；以纯函数测试 + 隔离 UI smoke 为主）。

## 2. 逐文件清单与顺序

1. `src/shared/log.ts`（新）：类型、`LOG_LEVEL_META`、`LOG_SOURCE_META`；`src/shared/types.ts` 引用 `LogLevel/LogSource/DeviceKind` 并更新 `LogEvent` 注释。
2. `src/lib/logFormat.ts`（新）+ `logFormat.test.ts`：归一、过滤、计数、复制/保存格式化。
3. `src/stores/log.store.ts`：`LogFilter` 改页面集合（移除 `esp`），加 `showDebug`/`setShowDebug`，`GlobalLogEntry.source` 归一；`addLog` 保留 source/device。
4. `src/components/LogConsole.tsx`：消费 `LOG_LEVEL_META`、来源列、`formatLogLine`；删除本地 levelTag/levelColor 映射。
5. `src/components/GlobalLogConsole.tsx`：来源选项由 meta 生成；使用 `filterGlobalLogs`/count；“显示调试日志”开关；`headerExtra` 布局保持紧凑。
6. `src/pages/zone/components/ConsoleDock.tsx`：消费共享 level meta/ANSI 映射，显示 `[TAG]` 固定为三字母。
7. 写入方：`espLog.ts`、`esp.store.ts`、`espFlash.store.ts`、`useRttSession.ts`、`DisasmView.tsx`；检查全仓 `useLogStore.getState().addLog` 调用点都有显式 source（`rg -n "addLog\\(|logEvent\\(|zoneDbg\\(" src`）。
8. 删除 `src/pages/flash/components/LogConsole.tsx`（已确认无 import；避免旧 `INFO/ERR ` 映射复活）；确认无 `pages/flash` 引用后 typecheck。
9. 重启隔离实例做 UI smoke（见 §3）。

## 3. 验证

### 3.1 静态/单测/构建

```powershell
npm run typecheck
npm test
npm run build
```

期望：全绿；基线（12c 后）为 11 files / 57 tests，新增 log-format 测试后记录实际数量。无新增 console 错误/类型错误；旧 Flash LogConsole 删除后无失效 import。

### 3.2 行为证据（隔离源码 Electron + COM15，不抢锁）

- 默认状态：全局日志筛选为 `全部 / System / Commander / Flash / Monitor / RTT / Zone`，无 `ESP`；每行有固定 3 字母级别标签与来源列；初始 Disasm 内部诊断（`反汇编：…`）为 `[DBG]` 且因开关关闭不显示、不计入 `全部`/`Zone`。
- ESP 连接（COM15）：显示 `[INF] System · ESP 正在连接（COM15）：esptool 识别` 与 `[INF] System · ESP 连接成功（COM15）：…`；`System` 筛选计入这两条，`Flash` 不计入；`全部` 同时保留 ARM/其他来源日志。
- ESP 只读 Read Back Range：新增 `Flash · ESP` 两条 `[INF]`（开始/完成）；切到 `Flash` 筛选能看到（与 ARM Flash 同页），不再由 ESP 专属筛选承载。
- 打开“显示调试日志”：`[DBG] Zone 反汇编：…` 出现，`Zone`/`全部` 计数随之增加；关闭后消失但 store 仍保留，再次打开仍可见（除非被 1000 上限淘汰）。
- 复制/保存：`全部` 和 `Zone` 筛选下各保存/复制一次，文本格式为 `[HH:mm:ss.SSS] [TAG] 来源[ · 设备] 消息`；不再出现 `[ESP]`/`[Disasm]`/`ERR ` 补位；保存内容与当前可见筛选集合一致（沿用现有行为）。
- 控制台错误 0；隔离实例关闭后无残留进程、COM15 无租约。

### 3.3 负向/兼容

- 旧后端/未知 source（无 source 的 WS log）仍落入 `system`，不崩溃；`source: 'esp'` 旧数据兜底到 `system` 或映射（实施时测试明确选择，不静默丢日志）。
- `showDebug=false` 时 debug 不参与计数/筛选；`showDebug=true` 时 `all` 与各页面过滤正确。
- 清空日志连同 debug 清空；切换 ARM/ESP、断开连接后日志保留不变。
- 反向检查：`rg -n "\\[ESP\\]|\\[Disasm\\]|levelTag|LEVEL_TAG|INFO|WARN|ERR " src` 不应在日志显示/写入路径命中旧标签（测试里验证新文本的期望除外）。

## 4. 风险与回滚

| 风险 | 处理 |
|---|---|
| 直接移除 `ESP` 筛选后找不到 ESP 日志 | 页面筛选 + 来源列 `· ESP` 标识；先用 `Flash`/`System` 找到；若用户后续需要按设备过滤，再另开二级筛选，不在本步混入 |
| 调试开关导致计数/筛选不一致 | 过滤和计数共用 `filterGlobalLogs` 纯函数，加测试确保 count 与可见条数一致 |
| 旧组件映射/旧测试期望残留 | 删除未引用 Flash LogConsole；`rg` 清扫 `[ESP]`/`[Disasm]`/`INFO/WARN/ERR `；更新 12c 相关测试 |
| 改变 Zone Console 已有交互 | 只替换标签/颜色和 debug 归类，不改过滤 source/`internal` 逻辑与命令；单测 + UI smoke 对比 |
| 调试日志被误当普通日志展示 | 默认 `showDebug=false`；`zoneDbg` 设 `debug`+`internal`；仅显式打开才显示 |
| 12b/12c 未提交改动被覆盖 | 只按文件/hunk 增量编辑；回滚本步用对应 hunk，不整体 checkout `esp.store.ts`/`espFlash.store.ts` 等文件 |

回滚：删除新增 `src/shared/log.ts`、`src/lib/logFormat.ts` 与其测试；恢复 `log.store.ts`/`GlobalLogConsole.tsx`/`LogConsole.tsx`/`ConsoleDock.tsx` 的显示与过滤改动；恢复各写入方的 prefix/source/device/level（12c 的 `[ESP]`/`esp` source 状态）；旧 Flash LogConsole 可恢复。无持久化/后端依赖。

## 5. 记录区（实施后回填）

| 项目 | 结果 |
|---|---|
| 日期/执行者 | 2026-12-29 / root agent |
| 静态检查/单测/构建 | `npm run typecheck` 通过；`npm test` **14 files / 66 tests passed**（基线 11/57）；`npm run build` 通过；新增 `logFormat.test.ts`（4 tests），更新 log/esp 测试；旧 Flash LogConsole 已删除 |
| UI smoke（默认/开启 DBG、ESP 连接/读回、来源列、复制保存） | `omni-embedded/tmp/m2313-log-notify-e2e/log-ui-results.json` `passed=true`、errors 0：筛选项 `全部/System/Commander/Flash/Monitor/RTT/Zone` 无 ESP；初始 DBG 隐藏、开启显示 `[DBG] Zone 反汇编：…`、关闭再隐藏；连接 COM15 后 `全部(2)/System(2)/Flash(0)`，日志显示 `[INF] System · ESP`，无 `[ESP]`；`Flash` 筛选排除连接日志；全局日志复制实测得到 `[19:39:42.346] [INF] System · ESP 已断开（COM15）`（同一 formatter 也用于保存） |
| 后端显式 source 联调 | **部分**：前端显示/归类已实测；新显式 source bundle 尚未发布，未用新 bundle 抓取 WS payload；旧 bundle（1.0.1）下仍可正确消费 |
| 未完成/踩坑 | 原生保存对话框未自动化触发（保存与复制共用 `formatLogLine`，单测覆盖格式）；debug 日志只在全新 profile 首次启动时产生，旧 profile reload 后须有实际诊断日志才可观察开关效果；前端改动已提交 `be51fcc`；后端 bundle/lock 待发布 |
