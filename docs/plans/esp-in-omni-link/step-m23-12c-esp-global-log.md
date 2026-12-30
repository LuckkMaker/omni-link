# step-m23-12c：ESP 日志接入全局日志区（独立 ESP 筛选）

> 状态（2026-12-29）：**已实施并验证，待用户检查；未提交**。用户已确认：采用独立的 `ESP` 筛选项；范围=ESP 连接/识别/断开 + 现有全部 Flash 操作及其错误。实际改动、命令输出与实机观测见 §7、§9。
> 依据：`step-m23-12`（Phase 3B/3C）、本目录 [README.md](README.md)「当前下一步」；用户 2026-12-29 18:13 提出“全局日志区目前仍然没有 ESP 相关日志”，本次会话确认筛选与范围。
> 前置工作树：M23-12b 及其修订仍在工作区（未提交）；本步只在其上增量追加日志能力，不改写、不提交 12b。

## 0. 为什么先做这一步

- ESP 的 Flash 操作目前只出现在右下角通知里，关闭通知后没有可回看、可筛选、可保存的全局记录；排查烧录失败/租约冲突时缺一条时间线。
- 全局日志区是跨页面共享的既有设施，只改渲染层即可复用；不需要等待 ESP Serial/Debug 页面迁移，也不应为此扩后端协议。
- 先把“哪些 ESP 事件写日志、写到哪个来源、哪些不写”定成可测试契约，再改 store；否则容易在弹窗和侧边栏各写一次、或把 5 秒轮询错误刷进日志。

## 1. 目标契约

### 1.1 来源与筛选

- `LogFilter` 增加 `'esp'`；全局日志筛选下拉新增 `ESP`，位于 `Commander` 与 `Flash` 之间（保持“全部/系统固定在前，其余按字母序”的既有规则）。
- ESP 日志统一写入 `useLogStore.addLog`，字段固定：
  - `source: 'esp'`
  - `timestamp: new Date().toISOString()`（显示仍由 `LogConsole` 转本地时间）
  - `level: info | warning | error`
  - `message` 由 `espLog()` 统一加 `[ESP] ` 前缀；即使导出/复制不带 `source` 列，也能在正文识别来源。
- 显式传入的 `source: 'esp'` 不被 `inferSource()` 覆盖；`inferSource()` 规则本身不改（它只服务于 link 后端未带 source 的兜底消息）。
- `全部` 仍包含所有来源；`ESP` 只显示 `source === 'esp'` 的条目，计数与其他来源一致。

### 1.2 事件矩阵（必须精确到条数）

| 事件 | 触发点 | 级别 | `message`（`espLog` 自动加 `[ESP] ` 前缀） | 条数 |
|---|---|---|---|---:|
| 连接开始 | `useEspStore.connect()` 选中 uid 后、调用 `/info` 前 | info | `正在连接（{port}）：esptool 识别` | 每次尝试 1 |
| 连接成功 | `identifyEspChannel(uid)` 返回后 | info | `连接成功（{port}）：{chip_type \|\| chip \|\| 'ESP32'}` | 每次成功 1 |
| 连接失败 | `identifyEspChannel(uid)` 抛错后 | error | `连接失败（{port}）：{后端原文}` | 每次失败 1 |
| 断开连接 | `disconnect()` 且此前 `info` 非空 | info | `已断开（{port}）` | 每次真实断开 1 |
| Flash 操作开始 | `runOperation()` 通过忙/连接门控后、发请求前 | info | `{title}：{startMessage}`（如 `编程并校验：正在通过 USB Serial/JTAG (COM) 调用 esptool...`） | 每次执行 1 |
| Flash 操作成功 | `result.success === true` | info | `{title}完成：{successMessage(result)}` | 每次成功 1 |
| Flash 业务失败 | `result.success !== true` | error | `{title}失败：{result.error \|\| '未知错误'}` | 每次失败 1 |
| Flash 请求异常 | service reject / 抛错 | error | `{title}失败：{错误原文}`（含 409/租约冲突原文） | 每次异常 1 |
| 未连接门控 | `runOperation()` 发现 ESP 未激活/未选通道/无 `info` | warning | `{title}未执行：ESP 调试器尚未连接` | 每次被拦 1 |
| 缺少读回容量 | `doReadBackChip()` 解析不到 Flash 容量 | warning | `读回整片未执行：未读取到 Flash 容量，请重新连接 ESP 调试器` | 每次被拦 1 |

- `title` 使用现有操作标题：`编程`、`编程并校验`、`校验`、`整片擦除`、`读回整片`、`按范围读回`、`Reset Run`、`Reset`。
- `port` 优先取当前 ESP 通道的 `port`，取不到回退 uid / `info.port`；连接前从 `channels` 中按 `selectedUid` 取，断开时从当前选中通道或 `info.port` 取。
- 成功/失败终态消息与通知共用同一次计算出的 `detail` / `message`，保证两处一致；`readBack` 的 `successMessage` 有写回 Device Memory 的副作用，**只能调用一次**。
- 手动 `disconnect()` 即使此前没有 `info`，仍保持原有的清错误行为，但不写“已断开”日志（避免假断开记录）。

### 1.3 明确不记录的事件

- `useEspStore.refresh()` 的 5 秒轮询、打开弹窗/点击刷新、`select()` 切换：无论成功或失败都不写日志（否则后端短暂不可用会每 5 秒刷一条错误；`refresh` 仍只更新既有 `error` 状态）。
- `runOperation()` 的 `busy` 早退：保持原有静默行为，不写日志。
- 文件打开/地址确认/另存为/标签切换/Device Memory 操作等 UI 通知：本步不扩成文件操作日志。
- 通知保持现状：进度通知仍 `push`/`update`，成功/失败通知文案不改；日志是追加的时间线，不代替通知。

### 1.4 保留与导出

- 切换 ARM/ESP、ESP 断开或重新连接时**不清空**全局日志；仅“清除日志”按钮清空。保留上限仍为既有 `MAX_LOGS = 1000`。
- `LogConsole` 的显示/复制/保存格式不改；ESP 条目靠消息里的 `[ESP]` 前缀自描述。筛选后保存/复制沿用当前可见日志集合的既有行为。

## 2. 改动面（实测）

| 文件 | 当前行号锚点 | 改什么 |
|---|---:|---|
| `src/stores/log.store.ts` | 4–5、26–39、45–51 | `LogFilter` 加 `'esp'`；`addLog` 已保留显式 source，无需改 `inferSource` |
| `src/components/GlobalLogConsole.tsx` | 6–15、33–36、47–57 | 筛选选项加 `ESP`；过滤/计数逻辑无需改 |
| `src/shared/types.ts` | 180–189 | `LogEvent.source` 注释补 `esp`（仅注释） |
| `src/stores/espLog.ts`（新） | — | 统一 ESP 日志 helper：时间戳、`[ESP] ` 前缀、`source: 'esp'` |
| `src/stores/esp.store.ts` | 18–68 | `connect`/`disconnect` 写日志；`refresh`/`select` 保持不写 |
| `src/stores/espFlash.store.ts` | 95–153、155–204、379–401 | `runOperation` 统一写开始/终态/异常/门控日志；缺容量提示写 warning；其余通知路径不改 |
| `src/stores/log.store.test.ts`（新） | — | 显式 `source: 'esp'` 保留断言 |
| `src/stores/esp.store.test.ts` | 24–92 | 连接成功/失败/断开日志、刷新不写日志 |
| `src/stores/espFlash.store.test.ts` | 82–201 | 操作开始/成功、业务失败、异常原文、未连接门控、缺容量、覆盖全部操作 |

现状证据（2026-12-29 18:36 左右实测）：

```text
npm run typecheck            → 通过（node + web）
npm test                     → Test Files 10 passed (10), Tests 49 passed (49)
git status --short --branch  → dev；M23-12b 相关文件未提交；docs/plans/esp-in-omni-link 为未跟踪目录
```

关键现状核对：

- `log.store.ts:4–5` 来源联合类型没有 `esp`；`GlobalLogConsole.tsx:7–15` 静态选项没有 ESP；`log.store.ts:27–39` 的文本兜底会把含 “Flash/烧录/擦除/Program/Erase/Verify” 的未标来源消息归入 `flash`，所以 ESP 必须显式写 `source: 'esp'`。
- 日志写入方只有 link 的 WS `log`（`useProbeWs.ts:96–99`）和 ARM 本地 store/页面（`probe.store.ts`、`zone.store.ts`、`ConsoleDock.tsx` 等）；ESP 服务是纯 HTTP 客户端（`services/esp.ts:19–28`），没有 WS 日志通道。
- `esp.store.ts:49–65` 的 `connect` 只调 `/info` 并更新状态/错误；`disconnect` 只清 `info`/`error`。`espFlash.store.ts:95–153` 的 `runOperation` 只推通知，`doReadBackChip` 的容量警告在 `389–398`；均未调用 `useLogStore`。
- `LogConsole.tsx:85–103` 的复制/保存只拼时间、级别、消息；`GlobalLogConsole.tsx` 把筛选后的 `visibleLogs` 传给 `LogConsole`，所以 ESP 正文前缀与筛选后导出都依赖消息本身。
- `esp.store.ts:26–42` 的 `refresh` 被 `DeviceSwitcher.tsx:87–93` 每 5 秒调用，也被 `ConnectionConfigDialog.tsx:309–313` 在打开时调用——这是禁止在 `refresh` 写日志的直接原因。

## 3. 逐文件改动

### 3.1 `src/stores/log.store.ts`（及 `src/shared/types.ts` 注释）

```diff
--- a/src/stores/log.store.ts
+++ b/src/stores/log.store.ts
@@
-export type LogFilter = 'all' | 'monitor' | 'flash' | 'rtt' | 'commander' | 'zone' | 'system'
+export type LogFilter = 'all' | 'monitor' | 'flash' | 'rtt' | 'commander' | 'zone' | 'esp' | 'system'
```

`addLog()` 保持现有 `source: entry.source ?? inferSource(entry.message)`；显式 `'esp'` 优先级正确。`inferSource()` 不改：ESP 写入方始终显式带 source，未来若 ESP 后端新增无 source 的 WS 日志再另议兜底规则。

`src/shared/types.ts:185` 注释改为：

```diff
-    /** 日志来源（后端按消息内容推断）：monitor / flash / rtt / commander / system */
+    /** 日志来源（后端按消息内容推断或前端显式写入）：monitor / flash / rtt / commander / zone / esp / system 等 */
```

### 3.2 `src/components/GlobalLogConsole.tsx`

```diff
@@
   { value: 'system', label: '系统' },
   { value: 'commander', label: 'Commander' },
+  { value: 'esp', label: 'ESP' },
   { value: 'flash', label: 'Flash' },
```

过滤仍是 `logs.filter((l) => l.source === filter)`；`all` 不加限制；计数行自动显示 `ESP (n)`，无需改 `LogConsole.tsx` 或增加来源列。

### 3.3 新增 `src/stores/espLog.ts`

```ts
import type { LogEvent } from '@shared/types'
import { useLogStore } from './log.store'

/** 写 ESP 来源全局日志：统一时间戳、来源与可独立识别的正文前缀 */
export function espLog(level: LogEvent['level'], message: string): void {
  useLogStore.getState().addLog({
    timestamp: new Date().toISOString(),
    level,
    message: `[ESP] ${message}`,
    source: 'esp',
  })
}
```

放在 store 边界复用：`esp.store` 与 `espFlash.store` 都调它，避免弹窗/侧边栏各写一次或两处格式漂移。

### 3.4 `src/stores/esp.store.ts`

改动范围仅 `connect`/`disconnect`；`refresh`/`select` 原样：

```diff
@@
 import { identifyEspChannel, listEspChannels } from '@/services/esp'
+import { espLog } from './espLog'
@@
   connect: async () => {
     const uid = get().selectedUid
     if (!uid) return false
+    const channel = get().channels.find((c) => c.uid === uid)
+    const port = channel?.port || uid
     set({ identifying: true, error: null })
+    espLog('info', `正在连接（${port}）：esptool 识别`)
     try {
       const info = await identifyEspChannel(uid)
       if (get().selectedUid === uid) set({ info, identifying: false })
       else set({ identifying: false })
+      espLog('info', `连接成功（${port}）：${info.chip_type || info.chip || 'ESP32'}`)
       return true
     } catch (err) {
+      const message = err instanceof Error ? err.message : String(err)
       set({
         identifying: false,
-        error: err instanceof Error ? err.message : String(err)
+        error: message
       })
+      espLog('error', `连接失败（${port}）：${message}`)
       return false
     }
   },

-  disconnect: () => set({ info: null, error: null })
+  disconnect: () => {
+    const { info, selectedUid, channels } = get()
+    const port = channels.find((c) => c.uid === selectedUid)?.port || info?.port || selectedUid
+    set({ info: null, error: null })
+    if (info) espLog('info', `已断开（${port}）`)
+  }
```

不改返回值、`identifying`/`error` 状态、`/info` 调用次数；只增加日志副作用。`refresh()` 仍可能每 5 秒恢复 `error: null`/切选中，不写日志；`select()` 仍只清 UI 状态，不写日志。`DeviceSwitcher.tsx:96–103` 与 `ConnectionConfigDialog.tsx:406–435` 两条入口都经过这两个 action，因此不在组件里重复加日志。

### 3.5 `src/stores/espFlash.store.ts`

1. `runOperation()`（当前 95–153 行）统一处理日志与通知：

```diff
@@
 import { useNotificationStore } from './notification.store'
+import { espLog } from './espLog'
@@
   if (useDeviceSelection.getState().activeKind !== 'esp' || !esp.selectedUid || !esp.info) {
+    espLog('warning', `${title}未执行：ESP 调试器尚未连接`)
     useNotificationStore.getState().push({
@@
   const notif = useNotificationStore.getState()
   const notifId = notif.push({ type: 'progress', title, message: startMessage })
+  espLog('info', `${title}：${startMessage}`)
   useEspFlashStore.setState({ busy: true, result: null })
   try {
     const result = await fn(esp.selectedUid)
     useEspFlashStore.setState({ result })
     if (result.success) {
+      const detail = successMessage(result)
+      espLog('info', `${title}完成：${detail}`)
       notif.update(notifId, {
         type: 'success',
         title: `${title}完成`,
-        message: successMessage(result),
+        message: detail,
         autoClose: true,
         autoCloseDelay: 5000
       })
     } else {
+      const message = result.error || '未知错误'
+      espLog('error', `${title}失败：${message}`)
       notif.update(notifId, {
         type: 'error',
         title: `${title}失败`,
-        message: result.error || '未知错误',
+        message,
         autoClose: true,
         autoCloseDelay: 7000
       })
@@
   } catch (err) {
     const message = errorMessage(err)
     useEspFlashStore.setState({ result: { success: false, error: message } })
+    espLog('error', `${title}失败：${message}`)
     notif.update(notifId, {
@@
   } finally {
     useEspFlashStore.setState({ busy: false })
   }
```

`detail`/`message` 各算一次：尤其 `readBack` 传入的 `successMessage` 会写回 Device Memory（180–195 行），重复调用会重复 setState。日志级别与通知级别对应：开始/成功 info，业务失败/异常 error，未连接门控 warning。

2. `doReadBackChip()`（当前 388–401 行）的缺容量分支补 warning，通知不变：

```diff
   const size = parseEspFlashSize(useEspStore.getState().info?.flash_size)
   if (!size) {
+    espLog('warning', '读回整片未执行：未读取到 Flash 容量，请重新连接 ESP 调试器')
     useNotificationStore.getState().push({
```

3. 不动的路径：`openFileTab`/`confirmBinAddress`/`saveTabAs`/`addDeviceTab` 等文件/标签通知不写日志；`readBack` 的 `size <= 0` 早退保持原样（UI 范围校验已有，不引入新行为）；`runOperation` 的 `busy` 早退不写日志。这样 8 个现有操作变体（`编程`、`编程并校验`、`校验`、`整片擦除`、`读回整片`、`按范围读回`、`Reset Run`、`Reset`）都经同一个出口得到“开始 + 终态”日志。

## 4. 关键设计决策

| 方案 | 含义 | 结论 |
|---|---|---|
| A（采用） | 新增 `source='esp'` + 独立 `ESP` 筛选 | 可一次筛出连接/烧录/错误；与现有 `flash`/`system` 等模块来源并列，改动仅在筛选类型和选项 |
| B | 把 ESP 日志归入 `flash`/`system` | 无独立筛选，ESP 信息与 ARM 信息混杂，用户已明确否定 |
| A（采用） | 在 ESP 前端 store 的 action 边界写日志 | 弹窗、侧边栏、测试都走同一入口；无需后端新增 WS/日志事件，当前 esp 后端只有 HTTP |
| B | 等后端增加 WS 日志/逐阶段进度事件 | 超出本步，后端/CLI/子模块/协议版本都要动；阶段日志后续另立 step 评估 |
| A（采用） | 保留通知，日志只追加“开始 + 终态” | 通知体验不变；全局日志可回看、可筛选、可保存；不把进度通知逐条刷进日志 |
| A（采用） | 轮询/选择/标签/文件操作不写日志 | 避免 5 秒轮询错误洪泛和无关噪音；只记录用户可识别的连接与烧录动作 |

## 5. 验证

### 5.1 静态检查与纯逻辑测试（实施后实际运行）

```powershell
npm run typecheck
npm test
```

期望：

- `typecheck`（node + web）全绿；`LogFilter`、`FILTER_OPTIONS` 的 `esp` 均通过类型检查。
- 基线 10 files / 49 tests 全绿；新增/扩展用例后全部通过（实际文件/用例数、日期写入记录区，不凭估算）。
- 定向命令：`npx vitest run src/stores/log.store.test.ts src/stores/esp.store.test.ts src/stores/espFlash.store.test.ts` 全绿。
- 新增用例至少覆盖：
  - `log.store.test.ts`：`source: 'esp'` 即使正文含 `Flash/Verify` 也不被 `inferSource` 改成 `flash`，且显式 source 原样保留。
  - `esp.store.test.ts`：成功时 `正在连接` + `连接成功` 两条且含端口/芯片；失败时 `连接失败` 一条且含 `目标被占用` 原文，状态 `error` 仍为原文；断开时 `已断开` 一条；`refresh()` 成功/失败都不新增 ESP 日志；未选中 uid 的 `connect` 可保持无日志。
  - `espFlash.store.test.ts`：成功操作产生开始 info + 完成 info，通知仍只 push 一次/update 一次；业务失败（`{ success: false, error: '目标被占用...' }`）和 reject 异常各产生且仅产生一条终态 error，原文被保留；未连接门控产生 warning 且不调用 service；缺 Flash 容量产生指定 warning 且不调用 read；8 个操作变体/7 个 store 方法都命中日志（表驱动或逐个断言）。
- 反向断言：`refresh()` 重复调用 3 次后 ESP 日志条数不变；`busy` 早退不新增日志；readBack 成功日志只写一次且 Device Memory 数据仍只写回一次。

### 5.2 构建

```powershell
npm run build
```

期望：electron-vite 生产构建通过。本步只改渲染层 TypeScript，不改后端 bundle、CLI、lock、installer/build.ps1，因此不要求重建 NSIS 安装包；若用户随后要发安装包，再按既有流程复跑并回填 SHA。

### 5.3 行为证据（真实 UI / 隔离实例）

改前：全局日志筛选只有 `全部/系统/Commander/Flash/Monitor/RTT/Zone`；连接 ESP、Program/Erase/Read Back/Reset 后，筛选列表没有 `ESP`，`全部` 中也没有对应 ESP 条目。

改后（用隔离 `--user-data-dir` 启动源码 Electron 或按项目现有 CDP 脚本方式，不干扰用户 dev 实例）：

1. 初始下拉出现 `ESP (0)`（或当前计数）；`全部` 仍显示原有 ARM/系统日志，未连接时不产生 ESP 日志。
2. 在连接配置中确认连接 ESP COM15：日志新增 `[ESP] 正在连接（COM15）：esptool 识别` 与 `[ESP] 连接成功（COM15）：...`；`ESP` 筛选只显示这两条（以及此前已有的 ESP 条目），计数与 DOM 选项一致；`Flash`/`System` 筛选不包含它们。
3. 依次验证 `Program & Verify`、`Verify`、`Erase Chip`、`Read Back Entire Chip`、`Read Back Range`、`Reset Run`、`Reset`（空闲设备可只验证部分，其余靠单测；不抢他人租约）：每个操作在 `全部` 和 `ESP` 中各出现一条开始 info 与一条完成 info；通知仍为原有进度→成功表现；失败/409 用例在单测中校验错误原文进入 error 日志。
4. 点击断开：新增 `已断开（COM15）`；切换 ARM/ESP 后旧日志仍在；点击清除日志后 `ESP (0)`；筛选 `ESP` 时保存文件/复制只包含当前可见的 `[ESP] ...` 行（格式与现有日志一致）。
5. `npm run build` 后至少以源码/隔离实例复验一遍筛选与过滤行为；控制台无新增错误。

硬件不可用或 COM15 被其他会话占用时：**不抢锁、不杀进程、不发破坏性操作**；记录环境阻塞，把真机 UI 行为标“待实机验收”，单测/静态/构建结果不能写成实机通过。硬件恢复后补验并回填记录。

### 5.4 负向/兼容性

- 负向：连接 `/info` reject、Flash 返回 `{ success: false }`、请求 reject、未连接调用、容量为空、`refresh` 连续失败——都应符合 1.2/1.3 的条数与级别，且不改变原有状态、返回值、通知和 Device Memory 行为。
- 兼容：ARM 活动时的日志写入/筛选/保存路径不变；`source` 为 `undefined` 的 link WS 日志仍走原 `inferSource`；旧日志格式与 `MAX_LOGS` 不迁移。
- 检查：

```powershell
git diff --check
git status --short
```

确认没有改动 `12b` 既有逻辑之外的无关文件、没有生成物/临时截图进入仓库、没有触碰 vendor/后端/CLI。

## 6. 风险与回滚

| 风险 | 处理 / 验证 |
|---|---|
| `refresh()` 5 秒轮询失败刷日志 | 明确不在 `refresh`/选择/轮询写日志；单测断言 refresh 成功/失败不增加 ESP 日志 |
| 弹窗与侧边栏双写/漏写 | 日志只放 `useEspStore.connect/disconnect` 和 `runOperation`；组件不直接写日志；单测经 store 调用验证条数 |
| `readBack` 的 `successMessage` 副作用被调用两次 | 先算 `detail` 一次，再同时给日志与通知；补 Device Memory 数据断言 |
| 后端错误被格式化丢失 | 日志直接使用 `errorMessage(err)` / `result.error` 原文，保留 409/租约文本；负向用例断言原文 |
| `source='esp'` 仍被文本兜底覆盖 | `addLog` 使用 `entry.source ?? inferSource(...)`；新增显式 source 测试；不修改 `inferSource` |
| 日志噪音/挤掉旧日志 | 只写用户动作的开始+终态，不写中间进度/轮询/文件操作；保留上限不变，行为变更在记录区注明 |
| 12b 未提交，回滚误伤 | 本步增量改动必须按 hunk 回退；不要 `git checkout --` 整个 `espFlash.store.ts`/`esp.store.ts`，否则会丢掉 12b；不自动提交，12b 的提交由用户决定 |

回滚：删除 `src/stores/espLog.ts` 和新增测试文件；按本步 hunk 回退 `log.store.ts`、`GlobalLogConsole.tsx`、`shared/types.ts` 注释、`esp.store.ts`、`espFlash.store.ts` 的日志改动即可回到改前行为。无持久化数据、无后端/CLI/子模块/安装器迁移需要清理。

## 7. 记录区（实施后回填）

| 项目 | 结果 |
|---|---|
| 日期/执行者 | 2026-12-29 / root agent（按用户确认的 12c 计划实施） |
| 静态检查/单测 | `npm run typecheck` 通过（node + web）；`npm test` **11 files / 57 tests passed**（基线 10/49，新增 8 项）；定向 `npx vitest run src/stores/log.store.test.ts src/stores/esp.store.test.ts src/stores/espFlash.store.test.ts` 3 files / 17 tests passed |
| 构建/打包 | `npm run build` 通过（electron-vite 生产构建；仅既有动态 import 警告）；未重建 NSIS：本步无后端/CLI/lock/installer 改动 |
| 关键行为观测值（日志条数/来源/级别/文本） | 隔离 UI 连接：`全部 (3) / ESP (2) / Zone (1)`，ESP 仅显示 `[ESP] 正在连接（COM15）：esptool 识别`、`[ESP] 连接成功（COM15）：ESP32-S3 (QFN56) (revision v0.2)`；Flash 筛选不含 ESP 条目，`全部` 同时保留原 Zone 日志。只读 `Read Back Range` 后 `全部 (5) / ESP (4) / Zone (1)`；断开后 `全部 (6) / ESP (5) / Zone (1)`，新增 `[ESP] 已断开（COM15）`，此前连接与读回日志保留 |
| 硬件/环境实测 | ESP32-S3 COM15（`VID_303A&PID_1001`）实机、隔离 `--user-data-dir` 源码 Electron、CDP 9225：显式连接/识别成功；只读 `Read Back Range 0x00000000..0xFF` 成功，读取 256 B，耗时 1.23s；断开成功；console errors 0；操作前后无 `esp-usb-jtag_com15` 残留租约。证据：`D:\workspace\embedded\omni-embedded\tmp\m2312c-e2e\log-connect-results.json`、`log-readback-results.json`、`esp-filter-selected.png`、`esp-readback-logs.png`、`esp-disconnected-logs.png` |
| 未完成/踩坑 | 本轮未实机复跑 Program / Program & Verify / Verify / Erase Chip / Read Back Entire Chip / Reset Run / Reset 的完整硬件链路，也未制造真实 409；这些操作的开始/终态日志与错误原文由单元测试覆盖，硬件侧只跑了安全的 Range 读回。`LogConsole` 未改动，筛选后保存/复制沿用既有格式（ESP 前缀在正文中），未自动化触发原生保存框。12b 仍留在未提交工作树，本步未提交任何内容 |

## 8. 下一步

本步已按计划实施并验证，等待用户检查上述结果与遗留项。检查通过后继续按 `step-m23-12` Phase 3B/3C 的剩余条目推进（Serial/Debug/Commander 等页面仍未迁移）；本步不做这些页面，也不改后端。所有改动仍未提交，12b 亦保持未提交状态。

## 9. 实施结果（2026-12-29）

- 实际修改：
  - 新增 `src/stores/espLog.ts`：统一 `[ESP] ` 前缀、ISO 时间戳、`source: 'esp'`。
  - `src/stores/log.store.ts`：`LogFilter` 增加 `'esp'`；`inferSource` 与 `addLog` 的显式 source 保留逻辑未改。
  - `src/components/GlobalLogConsole.tsx`：筛选选项新增 `ESP`（位于 Commander 与 Flash 之间）；来源注释同步。
  - `src/shared/types.ts`：`LogEvent.source` 注释同步补 `zone/esp`。
  - `src/stores/esp.store.ts`：`connect()` 写连接开始/成功/失败日志，`disconnect()` 仅在原先存在 `info` 时写断开日志；`refresh()`/`select()` 未加日志。
  - `src/stores/espFlash.store.ts`：`runOperation()` 写开始、成功、业务失败、请求异常与未连接门控日志；`doReadBackChip()` 缺容量写 warning；通知、返回值和 Device Memory 写回行为不变。
  - 测试：新增 `src/stores/log.store.test.ts`；扩展 `src/stores/esp.store.test.ts`（3→6 tests）与 `src/stores/espFlash.store.test.ts`（6→9 tests）。
- 与计划一致，未改后端/CLI/子模块/安装器/构建脚本；未运行 Program/Erase 等有写入风险的实机操作，也未抢 COM15 租约。隔离 Electron 实例已关闭，无残留进程或租约。
