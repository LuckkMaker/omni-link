# step-03：全局通知区的格式、来源与描述统一

> 状态（2026-12-29）：**已实施并验证，已提交（`be51fcc`）**。所属方案见 [README.md](README.md)；依赖 step-02 的 `LogSource`/`DeviceKind`/标签映射（共享类型与来源标签）。
> 目标：toast、通知历史、通知复制三处使用同一来源/类型元数据和格式；所有通知补齐 `source`；标题/描述按统一中文规范收敛，去掉重复、混用英文和名词式标题。
> 非目标：不改变通知的自动关闭时长、进度/取消/action 行为、历史保留数量（100）；不把 toast 改成日志表格；不做全应用国际化改造（有 `t()` 的文案同步更新中英文，没有的保持中文）。

## 0. 现状证据（2026-12-29）

- [notification.store.ts](../../../src/stores/notification.store.ts)：`NotificationType = info|success|warning|error|progress`（3 行）；`Notification` 只有 `title/message/progress/timestamp/autoClose/autoCloseDelay/action`（5–19 行），没有来源；`push` 58–77 行、`update` 79–87 行、`dismiss` 89–100 行；`history` 在 push/dismiss 时写入，上限 100。
- [NotificationContainer.tsx](../../../src/components/NotificationContainer.tsx)：`typeConfig` 图标/色条/标题色在 8–14 行；toast 布局 35–101 行，只显示 title/message/进度/action；[StatusBar.tsx](../../../src/components/layout/StatusBar.tsx) 的 `NotificationHistory` 又维护一份 `typeConfig`（14–20 行），复制文本是 `title\nmessage\n[time]`（140–143 行），时间只到秒（22–25 行）；历史/ toast 的类型颜色不一致。
- [useProbeWs.ts](../../../src/hooks/useProbeWs.ts#L101-L117)：兼容消费后端 `notification` WS 事件，当前仓库外未查到 link/esp 的发送方；桥接时也没带来源。
- 生产者约 **30 个文件**（含 store/UI 自身）：`stores/*`（flash/espFlash/probe/zone/monitor + notification）、`hooks/useProbeWs.ts`/`useRttSession.ts`、`components/LogConsole.tsx`、`components/layout/TitleBar.tsx`、`pages/flash/*`、`pages/zone/*`、`pages/rtt/*`、`pages/monitor/*`、`pages/commander/components/CommandSidebar.tsx`、`pages/settings/*`、`pages/tools/number-converter.tsx`。改动前用 `rg -l "useNotificationStore|pushNotification" src` 复核文件全集。
- 描述不统一的实例（当前工作树实测）：
  - 中英混杂：`zone.store.ts` 有 `Halt failed`、`Step failed`、`Continue failed`、`Reset failed`、`Stop failed`、`Breakpoint failed`、`Run to cursor failed`、`Update breakpoint failed`、`Remove breakpoint failed`、`Start session failed`，同文件其余为中文；`Run to Cursor 失败` 也是混写。
  - 名词式标题：ESP `读回`/`ESP 固件`/`另存为`，Flash `扇区擦除`/`比较`/`填充内存` 等；看不出是进行中、成功还是失败。
  - 标题重复描述：`probe.store.ts:237–243` 失败时 title 与 fallback message 都是“获取仿真器列表失败”；`zone.store.ts` 多处 title `Halt failed` 与 message 同文案；`probe.store.ts:389–395` title “断开仿真器失败” message 再次类似语义。
  - 进度标题不统一：`TitleBar` 用“正在重启后端”，`ConfigPanel` 用“RTT 会话启动中”，`monitor/index.tsx` 用“Monitor 采样启动中”，`flash.store.ts` 用裸标题；成功/失败才变成 `${title}完成/失败`。
  - 复制/历史格式：通知复制没有来源/级别，时间在末尾且无毫秒；toast 与历史两套类型配置。

## 1. 目标契约

### 1.1 数据模型与共享元数据

```ts
// src/stores/notification.store.ts
import type { LogSource, DeviceKind } from '@shared/log'

export type NotificationType = 'info' | 'success' | 'warning' | 'error' | 'progress'

export interface Notification {
  id: string
  type: NotificationType
  source: LogSource          // 必填：与全局日志同一页面/功能枚举
  device?: DeviceKind        // ESP 通知可标 esp；不参与通知筛选，仅来源标签
  title: string
  message?: string
  progress?: number
  timestamp: number
  autoClose: boolean
  autoCloseDelay: number
  action?: { label: string; onClick: () => void }
}
```

- `push` 的入参类型增加必填 `source`；`update` 保持部分更新（通常不更新 source）。这样 `npm run typecheck` 会列出所有漏填的生产者。
- 新建共享纯模块（建议 `src/lib/notificationMeta.ts` / `notificationFormat.ts`）：
  - `NOTIFICATION_TYPE_META`：`info/success/warning/error/progress` 的图标、色条、图标色、标题色、复制用级别标签；`NotificationContainer` 与 `StatusBar` 共用，删除各自重复的 `typeConfig`。
  - `NOTIFICATION_COPY_TAG`: `info/progress/success → 'INF'`、`warning → 'WRN'`、`error → 'ERR'`（只用于历史/复制文本，不在 toast 内套方括号标签）。
  - `sourceLabel(source, device?)` 复用 step-02 的 `LOG_SOURCE_META`，输出 `System`/`Flash · ESP` 等。
  - `formatNotificationCopy(n)`：`[HH:mm:ss.SSS] [TAG] 来源[ · 设备] 标题[：描述]`。
- 通知来源映射：
  - `TitleBar`、`LogConsole` 日志保存、`probe.store`、`useProbeWs` 桥接归**系统**；`useRttSession` 归 **RTT**；具体到调用点写显式值。
  - `flash.store`、`espFlash.store`、Flash 页面 `HexViewer`/日志保存等 → `flash`，ESP 的 `device: 'esp'`。
  - `zone.store`、Zone 页面/SourceView、Zone Console 相关 → `zone`。
  - RTT 页面/ConfigPanel/RttTerminal/SendFile/录像 → `rtt`。
  - Monitor 页面/ChannelPanel/WatchPanel/monitor.store → `monitor`。
  - Commander CommandSidebar → `commander`。
  - Settings 页面 → `settings`；Tools → `tools`。
  - `useProbeWs` 收到的后端 `notification` 事件没有 source 字段时补 `system`；若后端以后发 source 则原样透传（step-01 不涉及该事件）。

### 1.2 展示

- toast（[NotificationContainer.tsx]）：保留现有图标 + 左侧色条 + 标题/描述 + 进度/取消 + action 布局；标题前或标题行内增加一个小号 muted 来源标签（如 `Flash · ESP`）；`title` 仍按类型着色，描述用 muted。来源不参与布局挤压，长来源可 truncate + title 提示。
- 通知历史（[StatusBar.tsx]）：与 toast 使用同一 `NOTIFICATION_TYPE_META` 图标/颜色；每条显示 `来源 · 标题`、描述、时间（建议 `HH:mm:ss.SSS` 与日志一致）、复制/删除按钮；空历史与标题不变。
- 复制：使用 `formatNotificationCopy`，包含来源与级别标签；例：
  - `[19:05:12.345] [ERR] Flash · ESP 编程并校验失败：目标被占用`
  - `[19:05:12.345] [INF] System 后端已重启：服务端口 51234`
- `NotificationContainer` 的 progress 取消按钮当前硬编码 `useFlashStore.cancelOperation()`；本步只统一格式，不改该行为（若需要按来源取消另立 step）。

### 1.3 标题/描述规范

**结构**：`标题 = 对象/动作 + 结果/状态`；`描述 = 细节/原因`；描述为空就省略，重复标题时只保留标题/具体错误原文。

| 场景 | 当前示例 | 统一后 |
|---|---|---|
| 进度开始 | `编程并校验` / `RTT 会话启动中` / `Monitor 采样启动中` / `正在复位目标...` | `正在编程并校验` / `正在启动 RTT 会话` / `正在启动 Monitor 采样` / `正在复位目标` |
| 成功 | `扇区擦除`→`${title}完成`；`另存为` | `${动作}完成`（`编程并校验完成`）或状态式（`RTT 会话已启动`）；`另存为成功` |
| 失败 | `Halt failed`；`Run to Cursor 失败`；`Monitor 错误` | `暂停失败`；`运行到光标失败`；`Monitor 采样失败`；`编程并校验失败` |
| 被拦截/警告 | `校验` + `ESP 调试器尚未连接`；`ESP 固件` + `.bin only`；`读回` + 缺容量 | `校验未执行` + `ESP 调试器尚未连接`；`无法打开固件` + `ESP Flash 当前仅支持 .bin 文件`；`读回整片未执行` + 原因 |
| 状态提示 | `采样已暂停` / `共享 Y 轴已开启` | `Monitor 采样已暂停` / `共享 Y 轴已开启`（状态即可） |
| 错误描述 | title `连接失败`, message `连接仿真器失败`（重复） | title `连接仿真器失败`（或 `连接失败`），message 仅后端原文；只有与标题完全相同/同义且无额外信息时省略 |

文字规则：

1. 简体中文；保留技术缩写/产品名（USB、CDC、SWD、JTAG、ELF、RTT、CSV、MAC、Flash、Zone、Monitor、Commander、Reset Run 等）。
2. 标题中文化：`Halt`→`暂停`、`Step`→`单步`、`Continue`→`继续运行`、`Reset`→`复位`、`Run to Cursor`→`运行到光标`、`Stop debug session`→`停止调试会话`；不再出现 `failed`。
3. 标题不带句末 `。`/`...`；进度标题用“正在…”，成功用“完成/已…”，失败用“失败”，被阻止用“未执行/无法…”。
4. 描述使用具体错误原文或结果参数；结果参数用 ` · ` 分隔并带单位（沿用 `KB/MB/s/ms/Hz` 等现有单位）；不要在同一条中重复标题。
5. 进度更新只改阶段描述，不改动作名；成功/失败更新使用同一动作名（如开始 `正在编程并校验` → 成功 `编程并校验完成` / 失败 `编程并校验失败`）。
6. `t()` 文案同步更新 `src/i18n/messages/*` 的中英文键值；没有翻译的硬编码文案保持中文，不新增半套 i18n。
7. 逐文件审阅而非全局无脑替换：后端/设备原始错误文本不翻译、不截断、不改写；只改应用自己的标题和说明。

### 1.4 生产者迁移清单（按文件分组）

执行时用 `rg -l "useNotificationStore|pushNotification" src` 复核；以下为当前全部触及通知的源文件（不含测试与纯 UI `NotificationContainer`/`StatusBar`）：

| 分组 | 文件（当前行范围/代表点） | source / device | 重点修改 |
|---|---|---|---|
| 通知基础设施 | `src/stores/notification.store.ts`、`src/lib/notificationMeta.ts`（新）、`src/lib/notificationFormat.ts`（新）、`NotificationContainer.tsx`、`StatusBar.tsx` | 共享元数据 | 加 source/device 必填、统一 meta/复制/历史时间格式 |
| Flash / ESP Flash | `stores/flash.store.ts`（344–970）、`stores/espFlash.store.ts`（107–400）、`pages/flash/components/HexViewer.tsx`（105–113）、`components/LogConsole.tsx`（110） | `flash`；ESP 加 `device:'esp'`；日志保存为 `system` | 进度标题“正在…”、去掉 `另存为`/`读回`/`ESP 固件` 等名词式标题、同步 esp 测试期望 |
| 系统 / 设备 | `stores/probe.store.ts`（237–416）、`components/layout/TitleBar.tsx`（80–124）、`hooks/useProbeWs.ts`（101–117） | `system` | 去掉重复 failed 描述；更新 `t()` 中英文；WS 桥接补 system |
| Zone | `stores/zone.store.ts`（522–1002）、`pages/zone/index.tsx`（224）、`pages/zone/components/SourceView.tsx`（574、1219、1230） | `zone` | 全部英文失败标题改中文；进度标题统一；保留错误原文 |
| RTT | `pages/rtt/index.tsx`（77–108）、`ConfigPanel.tsx`（320–467）、`MultiStringDialog.tsx`（103–131）、`RttTerminal.tsx`（163、412）、`SendFileButton.tsx`（81）、`hooks/useRecordToFile.ts`（53）、`hooks/useRttSession.ts`（59 等） | `rtt` | “正在启动/启动中”统一；来源必填；标题更新需要同步相关断言 |
| Monitor | `pages/monitor/index.tsx`（192–407）、`ChannelPanel.tsx`（多处）、`WatchPanel.tsx`（227–289）、`stores/monitor.store.ts`（264） | `monitor` | `Monitor 错误`→`Monitor 采样失败`；去 `采样启动中`；保留数据细节 |
| Commander | `pages/commander/components/CommandSidebar.tsx`（312–339） | `commander` | 标题统一 + source |
| Settings / Tools | `pages/settings/ChipManagement.tsx`（42–99）、`CustomChipDialog.tsx`（118–191）、`PackDeviceSelectDialog.tsx`（66–134）、`pages/tools/number-converter.tsx`（89）、`src/i18n/messages/{shell,settings}.ts` | `settings` / `tools` | 逐条补 source；i18n 中英文同步；标题规范核对 |

`pages/flash/components/LogConsole.tsx` 是旧的未引用组件，step-02 删除后不再迁移其通知。

## 2. 实施顺序

1. 新增 `src/shared/log.ts` 后的来源/级别 meta（step-02 交付）与通知格式化/类型 meta（新文件）、测试。
2. 修改 `notification.store.ts`：`source` 必填、`device` 可选；更新 `NotificationContainer`/`StatusBar` 使用共享 meta 和来源标签、时间格式、复制函数。
3. 分批迁移生产者：Flash/ESP → 系统/probe/TitleBar → Zone → RTT → Monitor → Commander → Settings/Tools；每批跑 `typecheck`。所有 `push` 显式补 source；`update` 更新为规范后的标题/描述；出现 `t()` 的键同步改中英文。
4. 全量审计：`rg -n "useNotificationStore|pushNotification|notify\\(" src`、`rg -n "Halt failed|Step failed|Reset failed|Continue failed|Stop failed|failed\\b" src/stores src/pages` 确认无残留英文标题/旧名词标题；更新测试断言。
5. `npm run typecheck`、`npm test`、`npm run build`，再做隔离 UI smoke。

## 3. 验证

### 3.1 纯逻辑/类型

- `npx vitest run src/lib/notificationFormat.test.ts src/lib/notificationMeta.test.ts src/stores/notification.store.test.ts`（新增）通过；覆盖：
  - 五种 `type` 的复制标签/输出格式、有无 message、带 device、特殊字符/换行不丢；
  - 来源标签与日志一致；`push` 必填 source、`update` 保留 source、历史/自动关闭/替换行为的既有测试；
  - 12c 的 `espFlash.store.test.ts` 中通知标题/描述断言更新为新文案（并验证 source='flash', device='esp'）。
- `npm run typecheck`：若有遗漏的 push 缺 `source`，编译必须失败并逐项修完；最终 0 错误。

### 3.2 行为 smoke（隔离源码实例）

- 触发至少四类通知各一次（可用现有操作/COM15：ESP 未连接点击 Verify 得 warning；一次 ESP 连接/读回得 progress→success；模拟或触发失败得 error；Monitor/RTT/设置等处一次 info）。观察：
  - toast 显示来源标签（如 `Flash · ESP`）、规范后的标题、描述不重复；图标/色条/标题颜色来自共享 meta 且与历史一致。
  - 打开通知历史：显示来源、标题、描述、毫秒时间；复制按钮输出 `formatNotificationCopy` 的结果（如 `[19:05:12.345] [ERR] Flash · ESP 编程并校验失败：目标被占用`）；自动关闭/进度/取消行为不回归。
  - 英文 `t()` 语言下 TitleBar/Settings 通知标题也按新规范显示，不出现中英混用；后端原始错误内容保持原文。
- 控制台错误 0；isolated 实例关闭后无残留进程/租约。

## 4. 风险与回滚

| 风险 | 处理 |
|---|---|
| 改动约 30 个文件/大量文案，回归面大 | 先改类型/元数据/UI，再按页面分批迁移；每批 typecheck + 相关测试；保留原通知行为和原始错误内容 |
| 漏改 push 的 source 或 `t()` 中英文漏一边 | `source` 设为 push 必填，由 typecheck 强制；`t()` 两边字典用现有 `Record<keyof zh>` 校验；`rg` 复核 `t()` 调用 |
| 标题改动破坏现有测试/用户认知 | 更新并检查 `flash.store.test.ts`/`espFlash.store.test.ts`；惯用动作名保留（Flash、RTT、Monitor、ELF 等），只统一词序、结果词和中文 |
| 复制格式/历史时间改动的兼容 | 纯格式化函数测试 + UI smoke；不改 notification.action/autoClose/进度语义 |
| 误改后端错误文案 | 规则只改本地标题/说明；`err.message`/后端 detail 原样传递，不截断不翻译；测试断言原文保留 |
| 与 step-02 并行冲突 | 先落 step-02 的 `src/shared/log.ts`；通知迁移只依赖它的类型/标签；`globalLog` 相关文件按 hunk 增量修改，不整体 checkout |

回滚：本步只改 renderer store/components/i18n；按批次回退 `notification.store.ts`/UI meta/各生产者 hunk；新增纯函数文件可直接删除；无后端/持久化数据需要迁移。若只回退通知步骤，step-01/02 的日志改造保持独立可用。

## 5. 记录区（实施后回填）

| 项目 | 结果 |
|---|---|
| 日期/执行者 | 2026-12-29 / root agent |
| 静态检查/单测/构建 | `npm run typecheck` 通过（`push` 缺 `source` 由编译强制）；`npm test` **14 files / 66 tests passed**（含新增 `notificationFormat.test.ts` 2、`notification.store.test.ts` 2）；`npm run build` 通过 |
| 通知生产者迁移清单核对（含 i18n） | 117 个通知 `push` 调用点（26 个生产者文件）已补齐 `source`，ESP 相关补 `device:'esp'`；新增共享 `src/lib/notificationMeta.ts` / `notificationFormat.ts`；toast/历史删除重复 `typeConfig`；标题/描述已规范（如 `Halt failed`→`暂停失败`、`Monitor 错误`→`Monitor 采样失败`、进度 `正在…`）；未改已有 `t()` 英文键（TitleBar 文案原本已符合规范），未改后端通知路径 |
| UI smoke（toast/历史/复制/四类通知/错误原文） | `notification-ui-results.json` `passed=true`、errors 0：`Flash · ESP 正在按范围读回`（progress）→ `Flash · ESP 按范围读回完成：读取 256 B · 耗时 1.20s`（success）；Tools warning `移位位数无效：移位位数需为 0-31 的整数`；历史显示来源；复制实测 `[19:46:47.765] [INF] Flash · ESP 按范围读回完成：读取 256 B · 耗时 1.20s` 与 `[19:46:51.407] [WRN] Tools 移位位数无效：移位位数需为 0-31 的整数` |
| 未完成/踩坑 | 实机 smoke 未触发真实 error 类通知（错误文案/复制标签由 `notificationFormat.test.ts` 与类型/代码路径覆盖）；CSS 细节以截图/代码为准；前端改动（含 12b/12c）已一并提交 `be51fcc` |
