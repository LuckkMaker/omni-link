---
name: "desktop-size-memory-budget"
description: "压缩 Electron/React 桌面应用的安装包与运行内存：先测整包和完整进程树，再清理构建/打包残留、去掉重复 node_modules、按路由与首次使用懒加载重页面和重库、按需启动可选后端，最后复测。用于 OMNI Link/Bus/Motor 或同类 electron-vite + electron-builder 项目出现“安装包太大、app.asar 太大、内存太高、启动占用高”，或要把已验证的包体优化移植到另一个 Electron 项目时；不用于用换框架代替测量，也不先裁 Python 后端功能。"
---

# Electron 桌面应用包体与内存预算（OMNI 适配版）

适用范围：Windows 优先的 Electron + React/TypeScript 桌面应用，尤其是 `electron-vite`
构建、`electron-builder` 打 NSIS 安装包、Python 后端作为 sidecar 的 OMNI 项目。

核心原则：**先修确定性浪费，再改加载时机，最后才考虑框架替换或后端裁剪。**
安装包体积和运行内存是两本账：删除旧构建只降磁盘；换 UI 框架未必降 Python 后端和 WebView 内存。
每项结论都要有改前/改后的同一口径数据，不能引用 Hello World 或单进程数字。

## 1. 先取基线，不改代码

1. 在项目根运行 `git status --short --branch`，分清已有修改（尤其 `vendor/` 子模块）与本次范围。
   未经用户要求不提交、不清理别人的工作区改动。
2. 记录安装包、`win-unpacked`、`app.asar` 和 `out/` 的实际字节/目录大小。`out/renderer`
   按修改时间分组，区分当前构建和旧构建。旧 `release` 若不是当前配置/后端生成的，应先在
   **未改代码前**重打一次基线，并在记录里写明。
3. 解包统计 `app.asar` 的顶层占用，不靠猜：

   ```powershell
   node -e "const a=require('@electron/asar');const h=a.getRawHeader(process.argv[1]);function sum(n){if(n.files)return Object.values(n.files).reduce((s,v)=>s+sum(v),0);return n.size||0}for(const[k,v]of Object.entries(h.header.files))console.log(k,sum(v))" release/win-unpacked/resources/app.asar
   ```

4. 查看编译后的 `out/main/index.js`、`out/preload/*.js` 里实际的
   `require("...")`：只有 `electron`、`fs`、`path`、`child_process` 等内建模块才说明
   主进程没有 npm 运行时依赖。不要用 `package.json` 的依赖列表代替这个检查。
5. 运行态用同一台机器、同一访问顺序记录完整进程树：
   - 主进程、renderer、GPU、utility、每个 Python 后端分别记录 `PrivateMemorySize64`
     与 `WorkingSet64`；Working Set 求和会重复计算共享页，Private 更适合做可加的粗略对比。
   - 条件必须写清：冷启动默认页、可选后端尚未启动/已启动、是否开着配置弹窗、访问过哪些页面。
     同一配置下改前改后对比；不要拿“改前带可选后端”对比“改后不带可选后端”当纯 UI 收益。
   - `ELECTRON_RUN_AS_NODE=1` 会令 `OMNI*.exe --remote-debugging-port=...` 被当 Node 启动。
     启动 Electron 前在命令会话 `Remove-Item Env:ELECTRON_RUN_AS_NODE`。
   - 可用 CDP（`/json/list` + `Runtime.evaluate`）切 HashRouter 路由并读取
     `performance.memory.usedJSHeapSize`；只把它当渲染堆的辅助指标，不要当整进程内存。

## 2. 磁盘优先：先消除重复打包

### 2.1 构建前清 `out/`

- Vite 的 `build.emptyOutDir` 设为 `true`；打包脚本在 `electron-vite build` 前删除 `out/`，
  与 Vite 配置形成双保险。
- 典型症状：`out/renderer` 有数百到上千个旧哈希文件，`app.asar` 占用远大于当前构建。
  OMNI Link 实测 `out/renderer` 1,241.4 MiB，其中当前构建只有 31.2 MiB，旧文件 1,210.1 MiB；
  仅清理旧产物，安装包从 436,255,097 字节降到 217,609,846 字节。
- `electron-builder` 会把 `out/**/*` 原样打包；`release` 清掉但 `out` 没清是最常见的膨胀源。

### 2.2 不让 `node_modules` 进入 `app.asar`

- Vite 已经把 renderer 的 React、Radix、ECharts、Monaco、xterm 等打进 `out/renderer/assets`；
  `files` 里再写 `node_modules/**/*` 并把前端库放在 `dependencies`，会把它们第二次装进 asar。
- 若第 1 步确认编译后的 main/preload 只 require Electron/Node 内建模块：把纯前端依赖移到
  `devDependencies`，让 `dependencies` 为空/移除，然后用 `npm install --package-lock-only
  --ignore-scripts` 同步 lockfile。electron-builder 日志应出现 “no node modules returned”。
- 有 native 模块、主进程直接 require 的库或运行时需要 unpack 的二进制时，保留在
  `dependencies`；不要为瘦身破坏运行。
- 顺带删除确认无引用的依赖（例如只在 `package.json`、全仓没有 import 的 ECharts/uPlot）。
- OMNI Link 实测 asar 内 `node_modules` 193.0 MiB（Monaco 92.6 + ECharts 55.6 + 其他），
  移走后 asar 从 1,437.1 MiB 到 29.9 MiB。Bus/Motor 也是同样结构。

### 2.3 再看后端和额外资源

- 先算账：后端压缩包/解压后的 `resources/backends` 可能比前端整个 asar 还大。不要在没确认
  支持范围时直接删 GDB、SVD、固件数据或驱动；这会改变产品能力，应由后端负责人确认后单独做。
- 仅验证 UI/打包改动时可用 `build.ps1 -SkipBackends` 复用未改的后端产物，并在报告里写明
  “后端未重建”；发布前要跑完整 `build.ps1`。构建脚本日志中的 `version=existing` 仅说明复用了
  已有产物，不代表真实协议版本。

## 3. 内存：按“何时需要”加载

### 3.1 路由级懒加载

- 用 `React.lazy(() => import('./pages/xxx'))` 拆页面，`Suspense` 提供轻量加载占位。
- 普通路由：在 `App.tsx` 的页面 import 改为 lazy；给持久布局的 `<Outlet />` 外层加
  `Suspense`，切换页面时会保留布局和全局状态。
- keep-alive 页面（如 Zone/Commander，首次进入后隐藏而不是卸载）：不能只在 `App.tsx` 写
  lazy，必须同时改布局。维护 `visited` 集合：
  - 当前激活的页面立即渲染/挂载；
  - `useEffect` 把当前 key 记入 `visited`，之后切走只加 `hidden`，不卸载；
  - **每个懒页面有自己的 `<Suspense>` 边界**。不要把所有常驻页面放进同一个 Suspense，
    否则新页面加载时旧页面会被 fallback 替换并丢失状态。
- 例如 Bus 原始 `AppContent` 在启动时同时渲染 Serial/Network/Modbus/USB/Settings，改成
  visited-first-load 后保留保留状态语义，但首次只加载 Serial。Motor 的页面是 Router 路由，
  给每个路由 element 单独包 Suspense 即可。

### 3.2 重库只在实际功能出现时加载

- ECharts：不要 `import * as echarts from 'echarts'`；用 `echarts/core` +
  `echarts/charts`（只 Bar/Pie 等实际图表）+ `echarts/components`（Tooltip/Legend/Grid）+
  `echarts/renderers`（CanvasRenderer），`echarts.use([...])` 注册。并把只用于某个页面的
  图表库随该页面懒加载。
- Monaco / xterm / uPlot 等浏览器重库：跟随其独占页面懒加载；若重库在默认页也可能被加载，
  再做组件级“首次真正需要”包装。OMNI Link 的 `SourceViewLazy` 仅在
  `openFiles.length > 0 || elfPath !== null || state !== 'disconnected'` 时加载 Monaco 实现，
  保留 PC 自动打开/跟随源码的行为；没有打开文件时不再初始化编辑器。截断条件的副作用
  必须核对原组件的全局副作用/自动打开逻辑，不要只包个 `lazy` 就结束。
- 验证实际加载：初始 DOM 没有重库节点（如 `.monaco-editor`），下次打开功能才出现对应 chunk；
  smoke 所有路由并检查错误边界没有显示“渲染错误”。

### 3.3 可选后端按需启动

- 只对**可选**后端做：主后端（Link/Motor/Bus 的唯一后端）启动时即被页面依赖，通常保持常驻。
  可选后端（如 Link 的 ESP）先在基线里单看其 Private/WS；实测 42.6/60.3 MiB，约占初始
  Private 13% 时值得延迟。
- 必须区分 “bundle 存在（available）” 与 “进程运行中（running）”。UI 不能用 running
  决定是否显示入口，否则用户永远点不到第一次启动。
- 主进程：启动阶段不调用 `start()`；首次 `getPort` 的 IPC handler 变成 async 并调用
  `ensure...()`，由 `ServiceBridge.start()` 自己合并并发启动；`status` 只报告，不触发启动。
  失败只影响该可选后端，不阻塞主后端。
- 渲染层：把 `available` 用于展示/允许打开配置，把 `running && port` 用于周期扫描和已连接状态；
  打开配置弹窗或首次取端口触发启动。启动中允许 loading，之后恢复原行为。后端一旦启动不会
  因闲置自动回收（除非单独立项）；报告冷启动和中途启动后的两组数据。
- 改完必须实测：冷启动进程列表没有可选后端 → 打开设备配置/调用 getPort 后出现后端且
  `running:true` → 关闭弹窗、退出后所有子进程被回收。

## 4. 验证门槛

- `npm run typecheck`、`npm test`、`npm run build` 全部通过。
- 至少在打包后的 `release/win-unpacked` 上启动一次（不是只跑 dev），实际访问所有路由/页面；
  用 CDP 或手工确认无白屏、无错误边界、懒加载 chunk 正确加载。
- 若改打包脚本：执行完整 `build.ps1 -SkipBackends`（仅复用未改后端）或完整 `build.ps1`；
  记录安装包字节与 `app.asar` 顶层清单，确认没有 `node_modules`。
- 实测正常关闭窗口后没有遗留的 `OMNI*.exe`、`omni-*-backend.exe`；Electron 退出可能需
  10 秒左右，勿刚关闭就武断判失败。
- `git diff --check` 无真实空白错误（仓库本身以 CRLF 跟踪的 Markdown/脚本可能对新增行报
  trailing whitespace，确认不是多打空格即可）；`git status --short` 不含 `out/`、`release/`、
  截图、临时日志；不触碰 origin 不清空的 `vendor/omni-backend` 等工作区已有改动。
- 只测了 UI/Electron 的安装包对比时，不要把 `-SkipBackends` 前后包装成后端版本更新。

## 5. 什么时候停止，是否换框架

- 先做完 §2 再看：如果 `app.asar` 已从几百 MB/GB 降到约几十 MB，安装包主项变成 Electron
  运行时 + Python 后端（或其 sidecar），换壳不会解决主要矛盾。
- 如果剩余内存主要是 Chromium 的 GPU/renderer 基线（优化后仍需数百 MiB），而目标只是
  压体积/内存：不要立刻重写 UI。MyGO WebView 模式仍运行 WebView2 + Python sidecar；
  NSH 原生虽可能降渲染内存，但要重写依赖 DOM 的 React/Radix/Monaco/xterm/uPlot/ECharts
  代码，与“只省资源”的目标不匹配。仅当用户愿意为长期原生架构投入完整 UI 重写并接受
  前瞻性风险（NSH 仍 0.x；MyGO WebView 仍需 WebView2）时才做独立 spike，并有自己的指标。
- 正式报告用表格写清：安装包字节/比例、`app.asar`、`win-unpacked`、初始 Private/WS、
  访问页面后 Private/WS、JS heap、每个可选后端占用；注明测试条件、采样波动、
  `-SkipBackends` 与否和未做的后端裁剪。

## 6. 已验证案例

| 项目 | 安装包（字节） | `app.asar` | 冷启动 Private / WS | 说明 |
|---|---|---|---|---|
| OMNI Link 0.5.21 | 436,255,097 → 217,369,404（-50.2%） | 1,437.1 → 29.9 MiB | 452.4 → 323.4 MiB / 697.9 → 569.7 MiB | 清旧 out、去 node_modules、路由/Monaco/ECharts 懒加载、ESP 可选后端按需启动；访问主要页面后 Private 495.1 → 411.5 MiB |
| OMNI Bus 0.2.7 | 151,079,268 → 92,697,670（-38.6%） | 130.3 → 1.9 MiB | 352.2 → 312.5 MiB / 541.3 → 502.3 MiB | 清理旧 out、去 node_modules、删除未用 ECharts/uPlot、五个常驻页改为首次激活才加载；访问全部页面后内存回到与基线相近 |
| OMNI Motor 0.1.1 | 136,568,622 → 133,512,079（-2.2%） | 35.5 → 1.1 MiB | 275.8 → 263.7 MiB / 512.9 → 499.4 MiB | 清理 out、去 node_modules、页面与 uPlot 按路由懒加载；本身已小，安装包主要被 Electron + Python 后端占据，访问全部页面后内存也回到基线附近 |

Link 还实测 JS heap used 47.4 → 20.5 MB，并确认初始没有 `omni-esp-backend.exe`，打开设备
配置后才启动。Bus/Motor 各只有一个主后端，启动即被页面依赖，因此保留常驻，不做“可选后端”
那一步。

这组数字说明：在这种应用里，最有效的优化往往不是换框架，而是**构建产物卫生 + 不重复打包 +
按需加载**。先量后改，做完再量。
