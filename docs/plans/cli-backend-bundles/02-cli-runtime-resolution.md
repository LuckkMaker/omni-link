# Step 2：CLI 启动使用管理的 bundle

## 范围

让 `omni backend start`、`--managed` 和现有 `--managed` 包装命令在没有 GUI 的机器上
也能启动 CLI 自己安装的 backend；显式环境变量和源码开发布局不降级。

## 改动面

- `vendor/omni-cli/omni_cli/core/client.py` 的 `_backend_command`：
  显式 exe 覆盖 → 非 frozen 且存在 `server.py` 时源码 → `backend_bundles` 解析出的
  exe → 旧同目录/GUI exe 回退。
- 错误提示增加 `omni backend install <bundle>` 的修复路径。
- 不改 HTTP 健康/握手、不改运行登记表格式；`_candidate_backend_exes` 的旧逻辑保留
  为 fallback。

## 验收

- 临时 `OMNI_BUNDLE_HOME` 内安装假 bundle 后，解析命令返回其 exe；在冻结模拟下
  `_backend_command` 选中 managed exe。
- 存在源码时开发态仍优先 `server.py`；显式 `OMNI_BACKEND_EXE` 仍最高优先。
- 无 bundle 时仍能找到旧 GUI 安装的 exe（迁移回退不回归）。
- CLI 离线回归全绿。

## 回滚

仅恢复 `_backend_command` 的旧分支与错误提示；bundle 命令本身可保留但不被启动使用。
