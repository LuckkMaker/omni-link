# step-01：link 后端日志显式声明 source

> 状态（2026-12-29）：**源码已提交（`66c4291`）并通过测试；后端 bundle/lock 待发布**。所属方案见 [README.md](README.md)。
> 目标：`omni-backend/link` 的每条日志事件都在调用点显式声明页面来源，删除按消息关键词猜来源的逻辑；消息正文不再重复 `RTT:`/`Monitor:`/`Commander:`/`Zone ` 等来源前缀。
> 非目标：不改日志级别体系（后端仍只发 info/warning/error，debug 由前端内部诊断产生）；不改 ESP 日志（esp 服务无 WS log 事件）；不改 `bus`（有独立日志推断但本应用尚未接入）；不改 `omni-link` 渲染。

## 0. 现状与为什么先做

- 当前 `link/core/events.py:14–27` 用 `_infer_log_source(message)` 猜来源；`EventManager.log(level, message)` 在 `149–154` 把推断值塞进 WS `log` 事件。
- 当前 `link` 的非测试源码共有 **175 处 `event_manager.log(...)`**（2026-12-29 实测，不含 tests/pyocd）：
  - `core/pyocd_backend.py` 75、`core/rtt_backend.py` 58、`core/monitor_backend.py` 26、`api/rtt.py` 5、`core/soft_bp.py` 4、`core/probe_monitor.py` 3、`api/probes.py` 2、`api/flash.py` 1、`core/commander_backend.py` 1。
- 规则脆弱且有实际错分：`Erasing chip...`、`Reset and run` 未命中 `Erase`/`Flash` 等关键词，会被归到 `system`；`api/flash.py:87` 的“RTT: 已在 Flash 操作前自动停止”会因 `RTT` 优先匹配归为 `rtt`；后续新增文案还要同时维护后端和前端两份推断规则。
- 前端 [log.store.ts](../../../src/stores/log.store.ts) 也有同款 `inferSource()`（27–39 行）作为旧后端兜底，只有后端显式发出 source 后，前端来源列/页面筛选才可靠。

## 1. 目标契约

`link/core/events.py`：

```python
from typing import Literal

LogSource = Literal["system", "flash", "zone", "commander", "rtt", "monitor"]

def log(self, level: str, message: str, source: LogSource):
    self.emit("log", {
        "timestamp": datetime.now().isoformat(timespec="milliseconds"),
        "level": level,
        "message": message,
        "source": source,
    })
```

- `source` 为必填参数（不设默认值），确保每个发送点可见地说明归属；未知/新来源不得再靠猜。
- 删除 `_infer_log_source` 及调用；WS `log.data.source` 只来自显式参数。
- `level` 仍为 `info | warning | error`；不新增后端 debug 发送点。
- 消息正文去掉重复的来源前缀（`RTT: `、`Monitor: `、`Commander: `、`Zone ` 等）；消息中的操作细节、错误原文、数字/地址/状态不改。

## 2. 来源归属表

| 文件（`omni-backend/link/`） | 行范围/函数（现状） | source | 额外动作 |
|---|---|---|---|
| `core/rtt_backend.py` | 445–1815（58 处） | `rtt` | 删除消息开头的 `RTT: ` |
| `api/rtt.py` | 118–351（5 处） | `rtt` | 删除消息开头的 `RTT: ` |
| `core/monitor_backend.py` | 277–1969（26 处） | `monitor` | 删除消息开头的 `Monitor: ` |
| `core/commander_backend.py` | 354（1 处） | `commander` | 删除消息开头的 `Commander: ` |
| `core/soft_bp.py` | 337–360（4 处） | `zone` | 去掉 `Zone ` 前缀，保留 `Breakpoint ...`/`Logpoint ...` 等动作描述 |
| `api/probes.py` | 269–283（2 处） | `system` | 仅加显式 source |
| `core/probe_monitor.py` | 39–73（3 处） | `system` | 仅加显式 source |
| `api/flash.py` | 87（1 处） | `flash`（暂定，见 README Q1） | 改为“已在 Flash 操作前自动停止 RTT（Flash 算法需要独占 SWD）”之类的无前缀消息 |
| `core/pyocd_backend.py` | `cancel_operation` 151–154，Flash 操作区 1578–2731（含嵌套 `emit`） | `flash` | 加 source；消息内容保留 |
| `core/pyocd_backend.py` | 探测/连接/会话/target 区 430–1533（`detect_probe_changes`、`_probe_alive`、`_connect_impl`、`_run`、`_close_session`、`mark_link_fault`、`abort_connect`、`set_target` 等） | `system` | 加 source；消息内容保留 |

实施时用以下命令核对不漏：

```powershell
rg -n "_infer_log_source|event_manager\.log\(" D:\workspace\embedded\omni-backend\link -g "*.py"
```

验收要求：`_infer_log_source` 0 处；每个 `event_manager.log(` 都有第三个 `source` 实参；消息中不再有重复的 `RTT: ` 等来源前缀。

## 3. 逐文件改动

### 3.1 `omni-backend/link/core/events.py`

- 新增 `LogSource` 类型别名。
- `log(self, level, message, source)` 必填第三个参数；事件 payload `source` 直接用参数。
- 删除 `_infer_log_source` 函数与 docstring 里“来源由消息推断”的描述。

### 3.2 业务模块调用点

按 §2 表逐文件显式传 `source`，清理重复前缀。重复调用较多的模块（rtt_backend/rtt.py、monitor_backend、pyocd_backend）可在文件内引入小 helper 统一传固定 source，但 helper 必须把 `source` 写死在该模块，不再读取消息文本推断。示意：

```python
def _rtt_log(level: str, message: str) -> None:
    event_manager.log(level, message.removeprefix("RTT: "), "rtt")
```

如果采用 helper，需把该文件所有 `event_manager.log(` 改为 `_rtt_log(`，并保留 `rg` 审计结果；`api/flash.py` 单条日志直接传 `"flash"`。

### 3.3 测试

- 在 `omni-backend/link/tests/` 增加日志事件契约测试：构造/调用 `EventManager.log("info", "消息", "flash")`，断言 emit 的 `source == "flash"`、消息原样、timestamp/level 存在；同时断言 `events.py` 已无 `_infer_log_source`。
- 若后端测试用 fake `event_manager`（例如 `link/tests/test_session_integration.py` 当前 `log=lambda *a, **k: None`），确认新签名兼容（`*a` 可兼容）；如有固定签名 mock，需同步。
- 回归：`python -B -m pytest link/tests -q`（`omni-backend/AGENTS.md` 记录有 3 个既有 collection error 文件，按基线对比，不把既有错误算成本步引入）；运行涉及的 RTT/Monitor/Flash 相关测试；后端自检按仓库现有命令。

### 3.4 制品与消费侧

- 在 `omni-backend` 独立仓库提交后，按该仓库 release 流程构建 link backend 制品；再在 `omni-link` 侧按现有 `build-artifacts.ps1`/`omni-artifacts.lock.json` 流程更新 lock 与 bundle 版本/SHA，复测后端 health、ESP/ARM 回归并记录实际值。
- **不要**在 `omni-link` 内直接改 `D:\workspace\embedded\omni-backend` 的副本或把未发布制品当作已完成；制品版本/哈希号在实施时按实际值回填。
- 前端 step 2 完成前，旧前端仍能消费显式 source（`addLog` 原样保留 `source`，未知 source 显示为全部），不要求同时发版。

## 4. 验证

- `rg` 审计：无 `_infer_log_source`；无缺少 source 的 `event_manager.log(`。
- 后端单测/自检：
  - `EventManager.log` 三来源样例：`system/flash/rtt` 等显式 source 原样进入 WS payload。
  - 代表性模块：Flash `Erasing chip...` 不再归 `system`（显式 `flash`）；RTT `RTT: ` 前缀已剥离且 source 为 `rtt`；Monitor/Commander/Zone 同样。
  - 错误/警告级别、消息文本（除被剥离的重复前缀）不变。
- 行为证据：构建后的 bridge/端点日志 WS 抓取或单元测试记录事件 payload，保存到 `omni-embedded/tmp/` 下不提交；记录实际 bundle 版本/SHA 与测试结果。
- 回滚：仅后端仓库提交可独立回滚；`omni-link` 的 lock/bundle 更新单独回滚即可回到旧后端（旧 source 推断/前端兜底仍可工作）。

## 5. 记录区（实施后回填）

| 项目 | 结果 |
|---|---|
| 日期/执行者 | 2026-12-29 / root agent |
| 后端测试/自检 | `python -B link/tests/test_event_log_source.py` → 3 tests OK；`python -B -m pytest link/tests/test_rtt_scan.py link/tests/test_monitor_jscope_backend.py link/tests/test_session_integration.py -q` → 11 passed；变更模块 `compile()` 全部通过 |
| 制品版本/SHA | **未发布**：当前 `omni-artifacts.lock.json` 仍为 CLI 0.73.0 / link 1.0.1(protocol 2) / esp 0.4.0(protocol 1)；未改版本/构建 bundle/安装到 `D:\OMNI_WK`，待走后端 release 与 bundle 发布流程 |
| 显式 source 审计结果 | `_infer_log_source` 已从 `link/core/events.py` 删除；175 处原调用全部改为显式 source（rtt 63、monitor 26、commander 1、zone 4、flash 49、system 32，合计 175；含模块包装和直接调用）；`event_manager.log` 仅余 13 处 helper 定义/直接调用且参数个数全部为 3 |
| omni-link 消费回归 | 前端已兼容显式 source（`addLog` 保留合法 source/未知值兜底 `system`）；未用新 bundle 做 bridge 抓包/实机复核（依赖发布） |
| 未完成/踩坑 | 后端 bundle 未发布，隔离 UI smoke 使用已安装的旧 link 1.0.1 bundle；`bus` 的独立推断未纳入（未接入全局日志）；`omni-backend` 源码已提交 `66c4291`（后续 `df82cd8` bump link 版本至 1.1.0），未改 vendor |
