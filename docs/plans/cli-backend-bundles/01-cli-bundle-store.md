# Step 1：CLI backend bundle store

## 范围

只增加 CLI 侧的 bundle 安装/存储/查询能力；不改变应用安装器和现有运行中后端发现。

## 改动面

- 新增 `vendor/omni-cli/omni_cli/core/backend_bundles.py`：
  - store 根目录、bundle 数据模型、manifest 读取/校验、目录或 zip 来源；
  - `install_bundle`（临时目录/原子落位/同版本冲突保护）、`installed_bundles`、
    `remove_bundle`、`resolve_bundle`；
  - 校验使用已有 `backend-manifest.ini` 的 `[backend]` 字段，不重写后端产物。
- `vendor/omni-cli/omni_cli/core/backend.py` 增加：
  `backend install`、`backend installed`、`backend resolve`、`backend uninstall`。
  这些命令是本地 bundle 管理，不连运行中的 HTTP 后端。
- `vendor/omni-cli/tests/test_backend_bundles.py`：只用临时目录和假 exe，不启动真实
  后端或访问网络。

## 完成标志

- 把含合法 manifest/exe 的目录或 zip 安装到 `OMNI_BUNDLE_HOME` 后，重复安装幂等。
- 同服务同版本不同哈希不覆盖；`--force` 可修复，但运行中的服务在命令层被拒绝移除。
- `resolve` 选出最高语义版本，并能按 protocol/min-version 过滤；`--json` 字段固定。
- 损坏哈希、错误服务、路径穿越 zip 都不会写入 store。
- CLI 现有离线测试基线通过；新增测试失败时能指出验证/筛选/原子性原因。

## 回滚

删除新模块、命令注册和测试即可；不会迁移或修改任何已安装 GUI/后端产物。
