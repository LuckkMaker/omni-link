# Step 5：验证与评审记录

## 必跑

- CLI：`python -B vendor/omni-cli/tests/test_backend_bundles.py`、相关既有
  `test_backend_identity.py` / `test_multi_service.py` / 全量离线测试。
- CLI 帮助与命令入口：`python -B -m omni_cli backend -h`、新子命令帮助。
- Link：`npm run typecheck`、`npm run test`；不启动 Electron/后端（除非有明确的
  本机运行条件）。
- backend 仓库：本轮不改后端业务；若改 manifest/schema，再跑对应 `tests`。
- 安装器/打包：没有实际构建安装包时只做脚本/静态核对，明确标注未实跑项。

## 评审要列

实际 diff（含子模块工作区）、每项改动归属、失败/阻塞、未完成的后继台阶、回滚命令。
不以静态检查代替安装器或真实硬件验证；不以本机开发 store 的偶然残留证明隔离。

## 收口条件

- CLI 可独立安装/解析/启动 managed bundle，并有离线测试。
- Link 至少在代码与安装器路径上优先消费 CLI bundle，有明确旧路回退。
- 其余应用要么同台阶完成，要么在记录的未闭环项中明确剩余工作，不冒充完成。
