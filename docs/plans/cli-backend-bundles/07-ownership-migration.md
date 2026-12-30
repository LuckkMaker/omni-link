# 所有权迁移完成记录（2026-12-28）

本文件是 `README.md` 与 01–06 中「应用仍带 vendor 子模块、保留私有 backend 回退」
等阶段性描述的最终覆盖：这些内容已完成迁移，不再代表当前仓库结构。

## 最终拓扑

- `omni-backend`：独立仓库；`feat(esp)` 的未提交内容已先提交并推送（34543bd）。
- `omni-cli`：通过 `vendor/omni-backend` submodule 固定并构建 backend；提交 94a0e75
  （修订后指向 34543bd）与 ffbecb1。`scripts/build-artifacts.ps1` 产出：
  `OMNI-CLI-0.70.0-x64-setup.exe`、四个服务 bundle zip、`omni-artifacts.json`、
  `SHA256SUMS.txt`。
- `omni-link` / `omni-bus` / `omni-motor` / `omni-link-esp`：不再包含
  `vendor/omni-backend`、`vendor/omni-cli`，不再有 `extraResources` 或私有
  backend 回退。各仓库以 `omni-artifacts.lock.json` 锁定 CLI 版本与所需 service
  bundle 的版本/协议；`scripts/omni-artifacts.ps1` 校验并暂存到 git 忽略的
  `build/omni-artifacts/`；`build.ps1` 只构建 Electron 并打 NSIS 安装包。
- 安装器把预构建 CLI setup 与所需 bundle zip 都作为 NSIS 载荷；运行时先确保 CLI，
  再调用 `backend install` 登记到 CLI store。app 退出/卸载不删除共享 CLI 与 bundle。

## 运行时解析

四个应用都先通过 `omni backend resolve <service> --protocol N --json` 获取 CLI
管理的 bundle 并 spawn 它；只有开发态显式配置外部源码目录时才使用 `server.py`。
生产态没有 CLI/bundle 时明确报错（安装器保证已交付），不再静默回退应用私有的
`resources\python`。

CLI 的旧 `autoinstall` 仍保留作为旧安装/显式 `OMNI_*_HOME` 的兼容探测，但不是应用
运行时依赖；后续可单独清理。

## 实际构建验证

- CLI 制品脚本实际产出四个 bundle，版本/协议：
  `link@1.0.1/2`、`bus@0.7.1/1`、`esp@0.3.0/1`、`motor@0.1.1/1`；
  真实 `system info --managed` 已用 CLI 安装的 link bundle 跑通。
- 四个应用均通过 `npm run typecheck`、`npm run test`、`build.ps1 -SkipFrontend`
  的制品校验/暂存，并实际通过新的 `build.ps1` 生成 NSIS 安装包（含 Link）；
  产物 `release/win-unpacked/resources` 均不再含私有 `python` 目录。
- 因为移除了私有 backend，`resources/python`/`vendor/*` 相关旧脚本和旧安装器的
  保留/覆盖逻辑在本轮提交中删除；这是明确的架构切换，不是隐式回退。

## 提交与未提交

- omni-backend：`34543bd`，已 push（dev）。
- omni-cli：`94a0e75`（含 submodule 指针）和 `ffbecb1`，已 push（dev）。
- omni-link：`d940170`，已 push（dev）。
- omni-bus：`7b71939`，已 push（dev）。
- omni-motor：`ea74bf2`，已 push（main）；为推送把本地 origin 从失效的 HTTPS
  改为与其它仓库一致的 SSH。
- omni-link-esp：`285af0d`，已 push（main）；只提交了本任务文件，原有 UI 工作树改动
  与 `package.json` 的用户 hunks 仍保持未提交。
- omni-cli 工作树也仍保留用户原有未提交的 `cli.py/runtime.py/...` 等改动，未纳入提交。
