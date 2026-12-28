# Step 4：Bus、Motor、Link ESP 迁移

## 范围与优先顺序

先迁移安装器登记（只加 CLI 注册，不改业务进程），再迁移各自生产启动解析；每个应用
独立提交验证，不和 Link 的试点绑成一次大爆炸。

- OMNI Bus：bus bundle；安装器已有可选 CLI，不改 CLI 组件语义，只在成功后登记。
- OMNI Motor：motor bundle；当前无 CLI 集成，使用与 Link 相同的 CLI 安装包和可选安装
  做法前，先确保不会在无 CLI 时破坏现有必装后端流程。
- OMNI Link ESP：esp + bus 两个 bundle，分别从 `resources/python\esp` 与
  `resources/python\bus` 登记；必须避让工作区中已有的 UI/依赖改动，只改安装器和主进程
  解析所需文件。

## 验收

- 每个应用安装/无 CLI 回退的静态路径明确；CLI `installed` 能看到对应 service/version。
- Bus/Motor 的 typecheck/test（如存在）通过；Link ESP 不动用户已有改动且类型检查
  与现有基线一致后记录。
- 迁移完成一个服务后，旧 `autoinstall` 仍保留但不能比 managed bundle 优先。

## 回滚

按应用逐个撤掉登记段和 CLI 解析分支；旧私有后端在迁移窗口内保留，可独立回逐。
