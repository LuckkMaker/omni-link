# 调试后端框架设计

本文是 `vendor/omni-backend/link` 的跨模块设计参考，描述探针生命周期、暂停归属、RTT 与 Monitor 数据通路的约束。改动 `core/probe_registry.py`、`core/rtt_backend.py`、`core/monitor_backend.py`、`core/pyocd_backend.py` 或 `api/zone.py` 前先读这里。

## 设计目标

- **每个探针只有一个状态源**：连接态、固件代际、协调锁、暂停归属都挂在 `ProbeContext` 上，不允许各模块再按 uid 维护平行字典。
- **不反向写别人的内部状态**：模块之间通过 registry API 和事件协作，禁止 Zone 直接改 RTT 会话字段这类旁路。
- **不在持锁时做硬件 I/O**：清理钩子、停止轮询线程都在锁外执行。
- **断开清理统一收口**：探针断开由 `ProbeRegistry.teardown` 依次清理 RTT / Monitor / Commander，避免各自监听导致遗漏。
- **流式数据单一消费者**：RTT 控制块只由 RTT 轮询线程读取；其它模块（Monitor、前端、CLI）只能按游标读 capture 环。

## ProbeRegistry / ProbeContext

`core/probe_registry.py` 维护 `uid -> ProbeContext`。

| 字段 | 语义 |
|------|------|
| `state` | `connecting` / `connected` / `error` / `disconnected` |
| `generation` | 固件运行周期版本号：每次连接成功、每次 `device.reset` 都会 +1 |
| `op_lock` | 该探针唯一的调试/刷新协调锁（原在 pyocd_backend 中按 uid 维护） |
| `target` / `connect_params` | 连接结果与参数 |
| `meta` | 最近一次复位原因/时间、断开原因等 |
| `cleanups` | 子系统注册的额外清理钩子 |
| `halt_owners` | 当前声明“有意暂停”的子系统集合（见下文） |

生命周期：

```text
begin_connect(uid, params)         state=connecting，保留条目供 UI 展示
  ├─ mark_connected(uid, target)   state=connected，generation+1，清空 halt_owners
  └─ mark_error(uid, error)        state=error

reset(uid, reason)                 generation+1 + emit("device.reset")
teardown(uid, reason)              移除条目 → RTT → Monitor → Commander → 自定义 cleanups
forget(uid)                        仅移除条目（物理拔出等）
```

约束：

- `state` / `generation` 只由 `pyocd_backend` 和复位路径写，其它模块只读 `snapshot()`。
- `op_lock` 由用户操作阻塞获取；周期任务（RTT 轮询）`try-acquire`，拿不到就跳过本轮，避免并发访问 pyOCD target。
- `teardown` 先摘除条目再执行清理，清理异常互不影响。
- 子系统清理使用函数内惰性导入，避免模块间循环依赖。
- `GET /api/probes/{uid}/state` 返回快照（含 `halt_owners`、RTT/Monitor 状态、当前活动），供前端对账。

## 事件与前端对账

- `core/events.py` 提供 `subscribe` / `unsubscribe`；`emit` 先把事件分发给进程内订阅者，再广播。
- `device.reset` 载荷为 `{uid, generation, reason}`，由 registry 在复位后同步发出。
- `rtt_backend` 订阅 `device.reset`，在后台线程停止对应 RTT 会话（`reason="reset"`），不再依赖轮询“发现”复位。
- 前端 `useRttSession` 在挂载、WebSocket `ws.connected`、探针重连时用 `/state` 对账，处理后端重启/页面重开后的状态漂移。

## 暂停归属（halt owner）

目标被暂停后，RTT 轮询线程每 3s 会检查一次：若暂停不是用户操作的结果（如硬件复位后的 reset-catch），就自动 `resume` 并停止会话。为了让“用户有意暂停”可跨模块识别，统一使用 `halt_owners`：

| owner | 入口 |
|-------|------|
| `zone` | `/zone` 的 halt / run / step / reset / run-to-cursor |
| `rtt` | `/rtt/device/halt`、`/reset` 的 halt 分支 |
| `monitor` | `/monitor/device/halt`、`/reset` 的 halt 分支 |

规则：

- 子系统让目标进入“有意暂停”时调用 `acquire_halt(uid, owner)`。
- 任何显式恢复运行（Zone continue、RTT/Monitor run、RTT 启动结束时的 resume）都调用 `clear_halt(uid)`：恢复动作已经改变硬件状态，其它 owner 的暂停主张一并失效。
- RTT 轮询线程只在 `halted_by(uid)` 为空时才执行自动 resume。
- 内部瞬态 halt（RTT 启动/扫描、Monitor 的直读）不登记 owner，函数结束自行 resume。
- `mark_connected` 与 `teardown` 会清空/丢弃归属。

历史实现是 `rtt_backend.set_user_halted` 私有布尔，由 Zone 反向写 RTT 会话字段；现在已经移除，新增暂停来源只需定义 owner 字符串并接入 acquire/clear。

## RTT 引擎

`core/rtt_backend.py` 是探针 RTT 的唯一引擎。

- **启动**：halt 目标 → 遍历所有 RAM region 搜索控制块 → 建立会话 → 恢复运行。Monitor 的 SWD 采样运行中时拒绝启动。
- **扫描/挂接**：`POST /rtt/scan` 返回全部候选控制块；`POST /rtt/attach` 指定地址。常见错误码：`not_connected` / `multiple_candidates` / `no_control_block` / `busy` / `timeout` / `cancelled` / `internal`。
- **上行 capture**：每个探针一个 64 KiB 环形缓存，按 up channel 与单调 `seq` 记录；`read_capture(uid, since, max_bytes, channel)` 是**非消费式游标读**，`stop` 后仍可回看历史，`lost` / `dropped_bytes` 表示被覆盖。
- **轮询线程**：10ms 一轮读取所有 up channel，写 capture 并 emit `rtt.data`；每 300 轮（约 3s）做一次目标状态检查，处理复位、暂停、控制块失效（app/boot 互跳）。
- **停止来源**：用户停止、`device.reset` 事件、Flash 前置停止（`rtt_stopped`）、目标切换检测。
- **并发约束**：RTT 控制块只能有一个消费者（轮询线程）。其它模块要取 RTT 数据时必须读 capture，不得自行 `RTTControlBlock` + `up_channel.read()`。

## Monitor 两种模式

`core/monitor_backend.py` 支持两种传输：

| 模式 | 数据来源 | 目标访问 |
|------|----------|----------|
| SWD（HSS） | 周期性读内存（流水线批量读） | 直接读 target，不 halt |
| RTT | 固件按帧写入 RTT up channel 0 | 不直接读 target，消费 rtt_backend capture |

RTT 模式的约束：

- 固件帧格式：`[t_ms:u32][n:u8][{var_id:u8, value:f32} * n]`，`var_id` 为变量列表顺序。
- `monitor/start` 在返回前**同步**启动或复用 `rtt_backend` 会话；失败直接返回错误，不留下“显示运行中但没有采样”的悬空状态。同步启动也让 Flash 的前置检查能看见该会话。
- `_rtt_owned` 记录会话归属：由 Monitor 启动的会话在停止采样时一并停止；复用 RTT 页面/CLI 已有会话时保留。
- Flash 等操作停止 RTT 后，Monitor 检测到 `running=false`，清除自身运行状态并发 `monitor.stopped(reason="rtt_stopped")`。
- 采样线程异常退出时必须清除对应 `_running` 事件，避免状态悬空。

并发关系：

| 组合 | 行为 |
|------|------|
| Monitor SWD ↔ RTT | 互斥，两个方向都拒绝（400） |
| Monitor RTT ↔ RTT Viewer | 共享同一 capture 环，可同时查看 |
| Flash ↔ RTT | Flash 操作前自动停 RTT（`rtt_stopped=true`） |
| Flash ↔ Monitor | Flash 期间暂停采样；RTT 模式会因 RTT 停止而结束 |

## 扩展约定

- 新增子系统清理：在 `ProbeRegistry.teardown` 中按同样模式接入，或通过 `add_cleanup` 注册；清理代码在锁外执行。
- 新增“用户暂停”来源：定义 owner 字符串，halt 时 `acquire_halt`，任何 run 时 `clear_halt`，不要新增旁路布尔。
- 新增 RTT 数据消费者：只读 capture + 游标，禁止直接读控制块；需要历史回看时用 `read_capture` 而不是 `rtt.data` 事件。
- 新增前端对账逻辑：优先使用 `/probes/{uid}/state` 的 `state` / `generation` / `halt_owners`，不要根据单次请求结果推断全局状态。

## 相关文档

- [api.md](../tech/api.md)：REST / WebSocket 接口
- [architecture.md](../tech/architecture.md)：整体架构与目录
- [monitor-performance.md](../tech/monitor-performance.md)：Monitor 采样性能设计
- [command.md](command.md)：Commander 命令参考
