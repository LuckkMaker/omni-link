# Step 3：OMNI Link 试点消费 CLI bundle

## 范围

- Link 安装器装好 CLI 后，把随包的 link 后端目录交给 `omni backend install` 注册到
  共享 store；安装器失败时记录日志，不影响随包回退。
- Link 生产态优先调用已安装 CLI 的 `backend resolve link --protocol 2 --json`，
  使用返回的 executable 启动；CLI 不存在、无匹配 bundle 或 JSON 不合法则继续用
  `resources/python/omni-link-backend.exe`。
- 保留 `resources/python` 作为迁移期离线回退，不把 `omni.exe` 放进应用 resources。
- 开发态继续使用源码 `server.py`。

## 验收

- CLI 安装器被调用时，解析器能返回 Link bundle；缺失 CLI 时 Link 仍可启动随包后端。
- `npm run typecheck` 和既有前端测试通过；CLI 的 `resolve --json` 测试覆盖字段。
- 安装器的 `omni backend install "$INSTDIR\resources\python"` 路径在静态脚本中可读，
  且 CLI 安装失败/被跳过时不阻塞应用启动。

## 注意

NSIS 真机安装与无 CLI 的旧安装需要 Windows 上实跑；本轮没有构建安装器时在评审中
如实标注「待验收」。运行实例共享/附加不在本步，不能把共享安装目录宣称为共享进程。

## 回滚

移除安装器登记段和运行时 CLI 解析分支即回到原随包启动；CLI store 里的副本可保留供
CLI 使用，不影响旧应用。
