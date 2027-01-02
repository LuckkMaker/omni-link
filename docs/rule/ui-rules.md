# OMNI Link UI 设计规则

> 本文档总结项目的 UI 设计规范，作为后续开发和维护的参考标准。
> 技术栈：Electron + React 18 + TypeScript + Tailwind CSS + shadcn/ui

---

## 1. 颜色方案

### 1.1 语义色 Token（CSS 变量）

所有语义色通过 CSS 变量定义在 `src/styles/globals.css` 的 `:root`（浅色）与 `.dark`（暗色）中，使用 HSL 格式。Tailwind 配置将这些变量映射为语义类名。

| Token | 浅色 HEX | 用途 |
|-------|----------|------|
| `--background` | `#fafafa` | 页面 / 弹层基础背景 |
| `--workbench-gutter` | `#ededed` | 浅色工作区画布与面板间隙（中性浅灰底色） |
| `--workbench-chrome` | `#f5f5f5` | 顶部标题栏 / 底部状态栏（比画布略浅） |
| `--foreground` | `#0a0a0a` | 主文字色 |
| `--card` | `#ffffff` | 工作区面板 / 卡片表面 |
| `--popover` | `#ffffff` | 弹窗/下拉表面 |
| `--primary` | `#2563eb` | 主色（应用蓝），仅用于交互 |
| `--primary-foreground` | `#ffffff` | 主色上的文字 |
| `--secondary` / `--muted` | `#f5f5f5` | 次要背景 |
| `--accent` | `#f1f1f4` | hover / 选中底 |
| `--muted-foreground` | `#6b6b6b` | 辅助文字 |
| `--destructive` | `#ef4444` | 危险/错误色 |
| `--border` / `--input` | `#e8e8ec` | 边框色 |
| `--sidebar` | `#ffffff` | 左侧栏（白底） |
| `--statusbar-foreground` | `#6b6b6b` | 状态栏文字 |

**规则**：语义色必须使用 token 类名（`bg-primary`、`text-muted-foreground`、`border-border` 等），禁止硬编码。

### 1.2 透明度修饰

使用斜杠语法控制透明度，而非新建 token：
- 边框淡化：`border-border/50`（列表项分隔）
- 背景层叠：`bg-primary/5`、`bg-primary/10`、`bg-primary/20`（选中态）
- 静默背景：`bg-muted/20`、`bg-muted/30`、`bg-muted/40`
- 危险色淡化：`border-destructive/50`

### 1.3 状态色（允许硬编码）

状态语义色（info/success/warning/error）允许使用 Tailwind 默认调色板：
- 成功：`text-green-500`、`text-green-600`、`bg-green-500/5`、`border-green-500/30`
- 警告：`text-yellow-500`、`text-yellow-400`
- 错误：`text-red-500`、`bg-red-500/30`、`border-red-500/30`
- 信息：`text-blue-500`、`text-blue-400`
- 阶段色：`text-orange-500`、`text-purple-500`、`text-cyan-500`

**例外**：`StatusBar` 使用 `bg-chrome` 中性浅灰面 + `--statusbar-foreground` 文字，内部透明度修饰统一用 `text-statusbar-foreground/60`、`bg-statusbar-foreground/20`，不要再写 `text-white/*`。

### 1.4 暗色主题（`.dark`）

暗色采用 Genesis 中性分层：页面 `#0a0a0a`、侧栏 `#0f0f0f`、卡片 `#141414`、浮层 `#181818`、hover `#1f1f1f`、边框 `#262626`、主文字 `#f5f5f5`、次文字 `#a3a3a3`；主色提亮为 `#3b82f6`。

**规则**：
- 主题三态 `light / dark / system`，持久化 key `trae.ui.themeMode`；`system` 由 `matchMedia('(prefers-color-scheme: dark)')` 解析。
- `src/index.html` 的内联脚本在首屏前 toggle `html.dark`，`src/main.tsx` 再同步 store 并监听系统变化。
- 主色只用于交互（按钮、激活、焦点、链接），不铺大面积装饰面。
- 静态元素不使用阴影，靠页面/卡片/浮层三级表面 + 1px 边框表达层次。
- 浅色工作区以 `--workbench-gutter`（`#ededed`）中性浅灰为画布；顶部标题栏、底部状态栏使用 `--workbench-chrome`（`#f5f5f5`，比画布略浅）形成轻微差异，且标题栏/状态栏不使用 1px 分隔线。各工作区面板使用 `--card` 白色 + `rounded-md`；标题栏与状态栏自身也为 `rounded-md`，根容器 `p-1`、工作区与状态栏 `mt-1`，因此面板之间以及面板与标题栏、状态栏、窗口左右边缘之间都留 **4px** 间隙；不使用带蓝调的灰。暗色工作区间隙/栏位使用对应暗色 token。
- 禁止在组件里硬编码纯黑/纯白；浅色面板统一 `--card`（`#ffffff`）、工作区画布/间隔统一 `--workbench-gutter`（`#ededed`），暗色使用对应 token。
- 任何硬编码状态色必须同时提供 `dark:` 变体（如 `text-sky-700 dark:text-sky-300`）。
- 终端配色按色系选择（Slate / Solarized / One / Dracula / Monokai / Campbell），**默认色系为 One**，随界面明暗自动匹配（One Light / One Dark）；无浅色版的色系在浅色界面回退 Slate Light。

---

## 2. 边框与圆角

### 2.1 圆角策略（`--radius: 0.5rem` 基准）

| 类 | 用途 |
|----|------|
| `rounded-md` | **默认圆角**（6px）：按钮、输入框、下拉项、小容器、工作区级面板（全局导航 / 页面视图栏 / 主内容 / 底部面板 / AI 侧栏）以及标题栏 / 状态栏 |
| `rounded-xl` | Card 组件、Dialog 内容区（12px） |
| `rounded` | 小按钮组、logo 框 |
| `rounded-sm` | dropdown item、select item（subtle） |
| `rounded-full` | 状态点、进度条、radio 圈 |
| **无圆角** | 表格单元格、表头、HexViewer 网格、面板内部 Section |

**关键规则**：
- **工作区级面板、标题栏、状态栏**使用 `rounded-md`，彼此及窗口边缘之间留 4px 圆角间隙；**面板内部 Section、表格等**保持直角，用 `border` 分隔
- **交互元素**（按钮、输入框、下拉）使用 `rounded-md`
- **Card / Dialog** 使用 `rounded-xl`（12px），与 Genesis 规范一致
- **不要混用**：同一层级的面板必须统一圆角风格

### 2.2 边框规则

- 全局默认：`* { @apply border-border }`，所有元素 border 颜色统一
- 分区线：`border-b border-border`（面板内标题/Section）、`border-r border-border`（面板内列分隔）
- **工作台区域分隔**：标题栏与底部状态栏使用 `--workbench-chrome`（比 `--workbench-gutter` 画布略浅）且自身为 `rounded-md`；标题栏无底边、状态栏无顶边；全局导航、页面视图栏、主内容、底部面板、AI 侧栏以及标题栏/状态栏四周及彼此之间留 **4px** 间隙作为画布透出的浅灰分隔（拖拽条透明覆盖在间隙上，hover 才显示提示），不使用 1px `border`。浅色间隙为中性 `#ededed`，不要带蓝调。
- 淡分隔：`border-b border-border/50 last:border-b-0`（列表项之间）
- 虚线边框：`border-2 border-dashed`（文件拖拽区）

---

## 3. 排版

### 3.1 字号梯度

| 类 | px | 用途 |
|----|-----|------|
| `text-2xl` | 24 | 页面主标题（`font-bold`） |
| `text-lg` | 18 | Dialog 标题（`font-semibold`） |
| `text-sm` | 14 | **正文默认**：按钮、输入框、label |
| `text-xs` | 12 | 辅助文字：工具栏、tab、日志、状态栏、**表格表头**、Dialog 描述、空状态文案 |
| `text-[11px]` | 11 | 紧凑信息：InfoPanel key-value 行 |
| `text-[10px]` | 10 | 时间戳、badge 计数 |

### 3.2 字重

| 类 | 用途 |
|----|------|
| `font-bold` | 页面 h1 |
| `font-semibold` | Dialog/Card 标题、表头、tab 激活态 |
| `font-medium` | 按钮默认、nav 激活态、表单 label |

### 3.3 `font-mono` 使用场景

- 十六进制地址：`0x08000000`
- UID / ID 类值：Core ID、Device ID、Revision ID
- 日志内容：`font-mono text-xs leading-relaxed`
- 表格地址列、Hex 输入框
- 等宽数字：`tabular-nums`（进度百分比、字节数）

---

## 4. 间距

### 4.1 常用 padding

| 类 | 用途 |
|----|------|
| `p-6` | 页面外层 |
| `p-5` | Dialog 内容区（`DialogContent` 基础内边距） |
| `p-4` | Card 内容区 |
| `p-3` | 侧边栏 nav、通知项 |
| `p-2` | 侧边栏顶区、错误提示框 |
| `px-3 py-2` | 顶部工具栏 |
| `px-3 py-1.5` | LogConsole 头部 |
| `px-2 py-0.5` | 状态栏子项 |
| `px-3 py-1` | 下拉菜单项 |

### 4.2 常用 gap

| 类 | 用途 |
|----|------|
| `gap-0.5` | 紧凑工具栏按钮组、状态栏子项 |
| `gap-1` | 工具栏图标按钮 |
| `gap-1.5` | 工具栏按钮内图标+文字 |
| `gap-2` | 卡片头部、表单组、InfoPanel 行 |
| `gap-3` | 通知项图标+内容 |
| `gap-4` | Dialog 垂直间距、两列布局 |

---

## 5. 图标规范

### 5.1 图标库

`lucide-react`（`^0.468.0`）

### 5.2 尺寸（统一用 `size-*` 简写）

| 类 | 用途 |
|----|------|
| `size-3` | 最小图标：折叠箭头、tab close、dropdown 小图标 |
| `size-3.5` | 工具栏图标：FlashPage 工具栏、LogConsole 头部 |
| `size-4` | 默认图标：NavLink 导航、Button 内图标、Dialog 关闭 |
| `size-5` | 卡片标题图标 |
| `size-8` | 空状态大图标（`opacity-40`） |

**规则**：业务代码统一用 `size-*`，不使用 `h-* w-*`。

### 5.3 图标颜色

- 默认继承 `currentColor`
- 辅助说明：`text-muted-foreground`
- 主色强调：`text-primary`
- 状态色：`text-green-600`（已连接）、`text-red-500`（错误）

### 5.4 旋转动画

`<Loader2 className="size-4 animate-spin" />` 用于加载状态。

---

## 6. 布局模式

### 6.1 顶层布局（VS Code 式工作台）

```
TitleBar：[导航栏开关] [应用 ▾] … … … [页面视图栏] [底部面板] [AI 侧栏] │ [—][□][×]
正文：
┌──────────┬────────────────────┬────────────────────────────┬──────────┐
│ 全局导航  │ 页面左侧视图栏      │ 主内容区                    │ AI 侧栏  │
│ 窄图标栏  │ （默认展开，可拖宽） │                            │（默认隐藏）│
│ 默认折叠  │ 分组原位折叠        ├────────────────────────────┤          │
│          │                    │ 底部多 tab 面板（输出 + 页面 tab）│          │
└──────────┴────────────────────┴────────────────────────────┴──────────┘
StatusBar
```

```tsx
<div className="flex h-screen w-full flex-col bg-gutter p-1">
  <TitleBar ... />
  <div className="mt-1 flex flex-1 min-h-0 [--background:var(--card)]">
    <SidebarProvider>...</SidebarProvider>          {/* 默认 56px 窄图标栏 */}
    <main className="relative flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden">...</main>
    <AiSidebar />                                  {/* 默认隐藏 */}
  </div>
  <StatusBar />
  <NotificationContainer />
</div>
```

- 全局导航沿用现有 `Sidebar`（Logo/DeviceSwitcher/页面导航/工具/设置），默认折叠为 56px 图标栏；由 `[应用]` 左侧按钮或 `Ctrl+B` 显式控制，不再随设备连接状态自动折叠；Logo/DeviceSwitcher 头部与导航列表之间不使用分隔线。
- 根容器使用 `bg-gutter p-1`，工作区行 `mt-1` 且内部 `--background` 跟随 `--card` 变成白色面板色；工作区级面板使用 `rounded-md bg-card`，四周通过 4px 根内边距/行间距和面板间隙（`ResizeHandle` / 导航 `mr-1`）露出浅灰画布；标题栏、底部状态栏使用 `bg-chrome`（比画布略浅）+ `rounded-md`（底部 `mt-1`）且无分隔线。
- 标题栏的导航栏、页面视图栏、底部面板、AI 侧栏开关按钮：**按钮自身始终无独立底色**（`bg-transparent`，包含 hover 状态，与顶部栏 `bg-chrome` 一致），不使用白色或灰色方块底；图标描边与激活时的填充统一使用 `text-muted-foreground`（与顶部栏菜单文字、窗口图标同色），hover 时才转为 `text-foreground`；激活状态仅由填充/空心表达。
- 页面内容统一由 `WorkbenchPage` 组织：页面左侧视图栏（`WorkbenchSidebar`）+ 主内容列 + 底部多 tab 面板（`WorkbenchBottomPanel`）。右侧只保留独立的 AI 侧栏。
- 标题栏右上三个开关分别控制页面视图栏、当前页面底部面板、AI 侧栏；默认状态、快捷键（`Ctrl+J` 底部面板、`Ctrl+Alt+B` AI 侧栏）与各页映射以 `docs/plans/vscode-workbench-layout/README.md` 为准。
- Tools / Settings 没有页面视图栏，标题栏 `[页面视图栏]` 按钮置灰禁用；所有页面都有底部 `输出` tab。

### 6.2 关键 flexbox 模式

- 顶部固定 + 中间滚动：`flex flex-col` + `flex-1 min-h-0 overflow-y-auto`（**`min-h-0` 是关键**）
- 侧边栏固定底栏：`shrink-0 max-h-[45%] overflow-y-auto`
- 左右推挤：`ml-auto`（工具栏右侧、状态栏右侧）
- 主区铺满：`flex-1 overflow-hidden`

### 6.3 工具栏分组

```tsx
<Button variant="ghost" size="sm" className="h-8 gap-1.5">...</Button>
<Separator orientation="vertical" className="mx-1 h-5" />
<DropdownMenu>...</DropdownMenu>
```

### 6.4 页面左侧视图栏与底部多 tab 面板

**强制规则**：页面的配置、列表、检查器等面板统一放在左侧视图栏（`WorkbenchPage` + `WorkbenchSidebar`），底部面板统一为 `WorkbenchBottomPanel`（内置 `输出` tab + 页面 tabs）。不再新增页面级右侧配置栏、`InspectorDock` 或本地左右 dock 宽度/拖拽状态。

#### 页面左侧视图栏

- 通过 `WorkbenchPage` 的 `sidebar` 传入 `sections` 或自定义 `content`；宽度/展开状态由 `layout.store` 按 `pageId` 持久化，默认展开；右侧 `ResizeHandle` 只负责拖拽调宽，**不支持双击折叠/恢复**；折叠/恢复由标题栏 `[主侧栏]` 按钮控制。
- 分组统一使用 `WorkbenchSection`：标题行包含图标、标题、折叠箭头；**原位折叠**，多个分组可同时展开，折叠时内容保持挂载（`hidden`，不卸载）。分组固定顺序与默认展开项见 `src/lib/workbench-pages.ts` 和计划 §5。
- 页面视图栏的 Section 标题使用 `WorkbenchSection` 的统一 `text-xs font-medium text-muted-foreground` 样式；Section 之间用 `border-b border-border last:border-b-0`，**禁止用 `<Separator />` 分隔 Section**，禁止用 `<Label>` 当分区标题。
- 面板内较长的列表/检查器可在 Section 内独立滚动；需要占满剩余高度的最后一个分组给 `WorkbenchSection` 传 `fill`，内部使用 `min-h-0 flex-1` 保证滚动。
- 页面视图栏默认展开但可折叠；没有页面视图的页面（Tools/Settings）不传 `sidebar`，标题栏页面视图按钮置灰禁用。

#### 底部多 tab 面板

- 所有页面都通过 `WorkbenchPage` 接入 `WorkbenchBottomPanel`；`输出` 是内置 tab（原全局日志），页面额外 tabs 以 `{ id, label, icon, content }[]` 传入。
- `WorkbenchBottomTab` 支持可选 `toolbar`：当前 tab 激活时渲染在底部 tab 栏最右侧；`输出` 的标题只保留在左侧 tab 上，右侧 `OutputToolbar` 只包含来源筛选、显示调试日志复选框、保存与清除按钮；日志内容区不再有内部标题/工具行，全应用共用同一套。
- 底部 tab 按钮使用 `whitespace-nowrap shrink-0`，tab 列表用 `flex-1 min-w-[6rem] overflow-x-auto`；当 AI 侧栏挤压面板时 tab 保持单行、不换行（横向滚动），右侧工具条用 `min-w-0 shrink overflow-x-auto` 避免撑开或溢出。
- 底部面板的 `open / height / activeTab` 按 `pageId` 独立持久化，高度最大为视口一半；各 tab 内容切换时保持挂载（`hidden`），`输出` 仅在当前活跃页面渲染。
- 底部面板、页面左侧视图栏、AI 侧栏的拖拽条都只用于尺寸调整，不响应双击隐藏/展开；显隐由各自的标题栏按钮或快捷键控制。
- 现有默认：Flash/Commander/RTT/Tools/Settings 底部折叠；Monitor 默认打开 `Watch`（约 180px）；Zone / ESP Zone 默认打开 `Console`（约 220px），并包含输出、Console、Call Stack、Watch、Memory、BreakPoints。
- 页面内的 `onShowMemory` 等跨面板跳转使用 `setBottomPanelTab(pageId, tabId)`，不要在页面内另建底部 dock。

#### 禁止事项

- 禁止恢复或新增“右侧配置栏/右侧边栏/InspectorDock”模式；页面配置统一进左侧视图栏，日志/控制台统一进底部面板。
- 禁止在页面内再保留一份本地 `sidebarWidth/dockWidth/sourceWidth` 与对应拖拽条。
- 禁止在折叠分组时用条件渲染卸载内容组件（会丢终端、展开态、滚动位置与订阅）。

### 6.5 AI 侧栏与工具确认（独立右栏）

- **位置与默认值**：AI 侧栏是 `MainLayout` 最外层右列（`<main>` 之后的兄弟列），**默认隐藏**，通过标题栏 AI 侧栏按钮或 `Ctrl+Alt+B` 切换；关闭时保持挂载、不占宽度。它是页面右侧唯一的栏；页面配置/检查器统一在左侧视图栏，底部由多 tab 面板承载，AI 侧栏的开关与宽度不影响页面视图栏和底部面板状态。
- **头部**：无底部 `border`（与内容区连续），标题 `text-xs font-medium text-muted-foreground`，操作按钮为 `size-7` 图标按钮；历史会话列表位于头部下方，项 `rounded-md px-2 py-1 text-xs`，选中 `bg-accent text-foreground`。
- **消息区**：`min-h-0 flex-1 overflow-y-auto`；用户消息靠右 `bg-primary/10 rounded-md px-3 py-2 text-sm`；助手消息靠左使用 `size-3.5` 图标 + 轻量 Markdown（仅文本/行内代码/围栏代码块，禁止 `dangerouslySetInnerHTML`）；空状态居中 `opacity-40` 图标 + `text-xs` 引导。
- **输入区**：外层无顶部 `border`（与内容区连续）仅 `p-2`，外框 `rounded-md border border-input bg-background`，聚焦 `focus-within:border-primary`；发送/停止按钮 `h-7 px-2 text-xs`；模型选择为紧凑控件（`text-[11px]`）。Enter 发送、Shift+Enter 换行，输入法组合态不发送。
- **工具调用卡片**：`rounded-md border border-border bg-muted/20 px-2 py-1.5`，工具名 `text-xs font-medium`，状态 `text-[11px]`；失败/拒绝用 `text-destructive` + 图标；结果 `pre` 为等宽 `text-[11px]` 可滚动。
- **破坏性工具确认**：应用级 `Dialog`（挂在 `MainLayout` 根，不在 AI 侧栏内），展示工具名、参数摘要、目标与风险；拒绝/关闭/超时/无确认 UI 一律不执行；确认按钮用 `variant="destructive"`，不得用普通提示或 toast 代替。
- **边界**：颜色/圆角/图标/通知沿用本文件第 1–5 节与 `useNotificationStore`；交互参考 VS Code 右侧聊天，但不使用 VS Code 色板、组件或 WebView。

---

## 7. 组件规范

### 7.1 实际使用的 shadcn/ui 组件

| 组件 | 路径 |
|------|------|
| Button | `src/components/ui/button.tsx` |
| Input | `src/components/ui/input.tsx` |
| Label | `src/components/ui/label.tsx` |
| Select | `src/components/ui/select.tsx` |
| Dialog | `src/components/ui/dialog.tsx` |
| DropdownMenu | `src/components/ui/dropdown-menu.tsx` |
| Card | `src/components/ui/card.tsx` |
| Badge | `src/components/ui/badge.tsx` |
| Progress | `src/components/ui/progress.tsx` |
| Separator | `src/components/ui/separator.tsx` |
| ScrollArea | `src/components/ui/scroll-area.tsx` |

> 注：Textarea、Checkbox、RadioGroup、Tabs、Table、Tooltip 等未封装为 ui 组件，需要时用原生 HTML + Tailwind 实现。

### 7.2 Button 变体

```tsx
// variant
default:     'bg-primary text-primary-foreground hover:bg-primary/90'
destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
outline:     'border border-input bg-background hover:bg-accent'
secondary:   'bg-secondary text-secondary-foreground hover:bg-secondary/80'
ghost:       'hover:bg-accent hover:text-accent-foreground'
link:        'text-primary underline-offset-4 hover:underline'

// size
default: 'h-10 px-4 py-2'
sm:      'h-9 rounded-md px-3'
lg:      'h-11 rounded-md px-8'
icon:    'h-10 w-10'
```

**项目常用自定义尺寸**：
- 工具栏按钮：`variant="ghost" size="sm" className="h-8 gap-1.5"`
- 紧凑图标按钮：`variant="ghost" size="sm" className="h-6 w-6 p-0"`
- 小文字按钮：`className="h-6 gap-1 px-1.5 text-xs"`

> **注意**：Button 基础类未内置 `gap`，图标+文字组合需显式写 `gap-1`/`gap-1.5`/`gap-2`。

### 7.3 Dialog 模式

```tsx
<Dialog open={open} onOpenChange={setOpen}>
  <DialogContent className="max-w-md">
    <DialogHeader>
      <DialogTitle>标题</DialogTitle>
      <DialogDescription>描述（可选）</DialogDescription>
    </DialogHeader>
    {/* 表单内容：space-y-2 / space-y-3 */}
    <DialogFooter>
      <Button variant="outline">取消</Button>
      <Button>确认</Button>
    </DialogFooter>
  </DialogContent>
</Dialog>
```

**固定规格**（由 `src/components/ui/dialog.tsx` 统一提供，业务弹窗不要再逐项覆盖）：

| 区域 | 规格 |
|------|------|
| `DialogContent` | `p-5` + `gap-4` + 12px 圆角（`sm:rounded-xl`），宽度只按下方梯度选 `max-w-*` |
| `DialogTitle` | `text-lg font-semibold` |
| `DialogDescription` | `text-xs text-muted-foreground` |
| `DialogFooter` | 右对齐；直属按钮统一 `h-[30px] px-3 py-0 text-[13px]` |
| 表头 | 弹窗内表格表头统一 `text-xs`（12px），表体保持 `text-sm` |

**宽度梯度**：
| max-w | 用途 |
|-------|------|
| `max-w-xs` | 极简确认 |
| `max-w-sm` | 单输入弹窗 |
| `max-w-md` | 表单弹窗（默认） |
| `max-w-2xl` | 复杂表格 |
| `max-w-4xl` | 大表格选择 |

### 7.4 可折叠 Section（WorkbenchSection）

```tsx
<WorkbenchSection
  id="sampling-control"
  title="采样控制"
  icon={Gauge}
  expanded={expanded}
  onToggle={toggle}
>
  {children}
</WorkbenchSection>
```

页面左侧视图栏统一使用 `WorkbenchSection`；折叠态用 `hidden` 保持内容挂载。面板内部的小型分组折叠也应保持挂载（除非明确需要重置状态），不要用条件渲染直接卸载。

### 7.5 key-value 行模式

```tsx
<div className="flex justify-between gap-2 py-0.5 text-[11px] leading-tight">
  <span className="text-muted-foreground">{label}</span>
  <span className="font-mono text-right truncate">{value}</span>
</div>
```

### 7.6 空状态

分两种场景，禁止各写一套：

**整块面板空状态**（日志、通知历史、Pack 列表、图表区等有独立空间的面板）：

```tsx
<div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
  <Icon className="size-8 opacity-40" />
  <span className="text-xs">暂无数据</span>
</div>
```

**表格 / 列表内联空状态**（设备表、监视变量表、符号列表等行内占位）：只保留 `text-xs` 居中灰字，不放大图标：

```tsx
<div className="px-2 py-4 text-center text-xs text-muted-foreground">暂无数据</div>
```

### 7.7 选中态视觉

- 行选中：`bg-primary/10` 或 `bg-primary/20`
- 卡片选中：`border-primary bg-primary/5`
- tab 选中：`bg-primary/10 text-primary border-primary font-medium`

---

## 8. 通知系统

**强制规则**：所有全局性通知（成功、失败、警告、信息提示）必须使用项目自研的 `useNotificationStore` + `NotificationContainer`，**禁止使用 `sonner` toast 或其他第三方通知库**。

### 8.1 为什么不用 sonner

项目自研通知系统统一管理通知的显示、历史记录、进度更新。使用 sonner toast 会导致：
- 通知不进入历史记录（铃铛无法查看）
- 样式与全局通知卡片不一致
- 无法更新进度（如烧录进度通知）

### 8.2 使用方式

```tsx
import { useNotificationStore } from '@/stores/notification.store'

// 在组件内获取 push 方法
const notify = useNotificationStore((s) => s.push)

// 成功通知
notify({ type: 'success', title: '操作成功', message: '详细描述（可选）' })

// 错误通知
notify({ type: 'error', title: '操作失败', message: e instanceof Error ? e.message : String(e) })

// 警告通知
notify({ type: 'warning', title: '请注意' })

// 信息通知
notify({ type: 'info', title: '提示信息' })

// 进度通知（不会自动关闭）
const id = notify({ type: 'progress', title: '正在烧录...', progress: 0 })
// 更新进度
useNotificationStore.getState().update(id, { progress: 50, message: '擦除中...' })
// 完成
useNotificationStore.getState().update(id, { type: 'success', title: '烧录完成', progress: 100 })
```

### 8.3 通知 API

| 方法 | 用途 |
|------|------|
| `push(n)` | 新增通知，返回 id |
| `update(id, patch)` | 更新通知（类型/进度/消息） |
| `dismiss(id)` | 关闭通知（移入历史） |
| `clear()` | 清空所有活跃通知 |

### 8.4 通知类型与颜色

| 类型 | 左侧条 | 图标 | 自动关闭 |
|------|--------|------|----------|
| info | `border-l-primary` | `Info`（blue-400） | 是 |
| success | `border-l-green-500` | `CheckCircle2`（green-400） | 是 |
| warning | `border-l-yellow-500` | `AlertTriangle`（yellow-400） | 是 |
| error | `border-l-red-500` | `XCircle`（red-400） | 是 |
| progress | `border-l-primary` | `Loader2`（blue-400，animate-spin） | 否 |

### 8.5 通知卡片样式

```tsx
<div className="w-80 rounded-md border border-border border-l-4 bg-popover p-3 shadow-lg
  animate-in slide-in-from-right-5 fade-in duration-300">
  {/* border-l-primary / border-l-green-500 / border-l-yellow-500 / border-l-red-500 */}
</div>
```

---

## 9. 动画与过渡

| 类 | 用途 |
|----|------|
| `transition-colors` | 所有 hover 态颜色过渡（最常用） |
| `transition-transform` | 折叠箭头旋转 |
| `transition-opacity` | 显隐过渡 |
| `animate-spin` | 加载图标 |
| `animate-pulse` | loading 点 |
| `animate-in slide-in-from-*` | 通知入场动画 |

---

## 10. 工具函数

### 10.1 `cn()` 

路径：`src/lib/utils.ts`，标准 `twMerge(clsx(inputs))`。

**规则**：所有条件 className 必须用 `cn()` 合并，不允许模板字符串拼接。

```tsx
// ✅ 正确
<div className={cn('base classes', isActive && 'active classes', className)} />

// ❌ 错误
<div className={`base classes ${isActive ? 'active' : ''}`} />
```

### 10.2 十六进制格式化

```tsx
formatHex(0x08000000)  // "0x08000000"
formatSize(1024 * 1024)  // "1.00 MB"
formatSize(1024)  // "1.0 KB"
```

---

## 11. 信息表达

**避免不必要的次要标签和说明文字，让布局本身来传达信息。**

- 能用分区、对齐、留白、图标表达的关系，不再额外加小标题或解释性副文本
- 不要为每个字段补一行灰色说明；只有含义不明确时才加必要提示
- 重复的单位、前缀、状态说明放到表头或分组层级，不在每行重复
- 工具栏按钮优先「图标 + 关键文字」，避免长句描述

---

## 12. 检查清单

新增 UI 组件时，对照以下清单：

- [ ] 语义色使用 token（`bg-primary`、`text-muted-foreground`），状态色允许硬编码
- [ ] 圆角与同层级面板统一（面板用直角，交互元素用 `rounded-md`）
- [ ] 边框用 `border-border`，分区用单方向 border
- [ ] 图标用 `size-*` 简写
- [ ] 条件 className 用 `cn()` 合并
- [ ] flex 布局需要滚动区域时加 `min-h-0`
- [ ] 字号：正文 `text-sm`，辅助 `text-xs`，标题 `text-lg font-semibold`
- [ ] Button 图标+文字组合显式写 `gap-1.5`
- [ ] hover 态加 `transition-colors`
- [ ] 空状态用 `text-muted-foreground` + `opacity-40` 图标
- [ ] 页面面板进入左侧 `WorkbenchSection` 或底部多 tab 面板，禁止新增右侧配置栏/本地 dock；折叠保持挂载（见 6.4）
- [ ] 无多余的次要标签和说明文字，信息由布局传达（见 11）
