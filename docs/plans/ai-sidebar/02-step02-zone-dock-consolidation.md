# 步骤 02（已取消）— Zone 检查器并入辅助栏

> 状态：**已取消（2027-01-01 用户确认）**，不执行、不产生代码改动。

## 取消原因

- 核对源码后确认：Zone 右侧并非没有内容，而是页面自带的 `InspectorDock`（检查器：Disassembly / Registers / Core Peripherals / Peripherals），默认宽 440，可拖拽、双击收起：
  - ARM Zone：[src/pages/zone/index.tsx](../../../src/pages/zone/index.tsx#L315-L329)（`DOCK_DEFAULT_WIDTH = 440` 在第 27 行，`dockWidth` 在第 133 行）；
  - ESP Zone：[src/pages/zone/esp/index.tsx](../../../src/pages/zone/esp/index.tsx#L316-L330)（`DOCK_DEFAULT_WIDTH = 440` 在第 26 行，`dockWidth` 在第 125 行）。
- 用户明确要求：**不要动 Zone 页面本身的布局**；所有页面既有布局与右侧栏保持现状，AI 侧栏改为全局独立右栏、默认隐藏，展开时与页面原有右侧栏并排。总计划 §3.2 / §3.3 已修订。

## 影响

- 不删除/不迁移 Zone 与 ESP Zone 的本地 `dockWidth`、`handleDockResize`、`handleToggleDock`、右侧 `ResizeHandle` 与 dock 容器；`InspectorDock` 继续留在页内。
- 不引入 `PageConfigSidebar`、页面配置 portal 或配置 tab；不把“检查器”注册为共享辅助栏内容。
- 不修改 [UI 规则](../../rule/ui-rules.md) 的右侧边栏章节来统一辅助栏（AI 侧栏的样式规范在步骤 01/03 按需补充）。

## 后续

若未来希望把页面配置/检查器与 AI 合并到同一右侧栏 tab，需另行提出计划并重新获得用户确认，不在本次 AI 侧栏实施范围内。
