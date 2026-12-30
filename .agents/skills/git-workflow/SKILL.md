---
name: "git-workflow"
description: "Git 分支、提交、PR、合并与冲突处理：main 只接受 PR，从更新后的 main 创建 feature 分支，用 type(scope): subject 规范提交，推送 feature 并 PR 到 main。PR 必须由用户确认后才可合并，代理不自动合并。用于要求建分支、提交、推送、开 PR、合并、解决冲突、写 commit message，或问 main 能不能直接 push 时；不用于 GitHub Actions 日志排障（用 omni-ci）或编写 skill（用 skill-authoring）。"
---

# Git 工作流：feature 分支与 PR 到 main

目标是让 `main` 始终可发布：**不直接向 `main` 推送**，每项工作从最新 `main` 建 feature 分支，
提交到 feature 分支，再通过 PR 交用户确认后合并到 `main`。完成标准是分支命名和提交格式合规、
PR 目标为 `main`、检查与评审状态已报告并等待用户确认合并；用户确认合并后再收尾。

## 1. 硬规则

- **禁止直接 push 到 `main`**，包括 `git push origin main`、`git push -f origin main` 和
  本地合并后推送。`main` 只通过 PR 更新；分支保护拒绝时不要绕过。
- 开始新工作前先 `git fetch origin --prune` 更新 `origin/main`，再从最新 `main` 建分支。
  其他 PR 可能已经合入，不要用几天前的本地分支直接开新工作。
- 一个分支只做一件事；一个提交只表达一个逻辑变化。不要把无关修改、格式化全仓或生成物混进来。
- 禁止对 `main` 使用 force push；`--force-with-lease` 只可用于自己的 feature 分支，且不得覆盖
  别人的提交。
- **代理不自动合并 PR**：创建/更新 PR 后停下，把链接、检查与评审状态报告给用户，等待用户自己
  确认合并。即使检查全绿、评审通过，或此前只说过“提交并开 PR”“启用/同步 skill”，也不得调用
  merge API、`gh pr merge` 或点击合并按钮；只有用户在当前对话明确确认要合并某个 PR 后，才可按其
  指示执行。工作区有别人的未提交改动时，不要切换、清理或 reset 覆盖它们；先停下确认或保存现场。
- 多个对话/代理并行修改同一仓库时，各自使用独立 worktree（§9）和独立 feature 分支；不要共用同一个
  working tree 来回切分支。
- 生成物、构建目录、临时文件和密钥不进提交（例如 `build/`、`out/`、`tmp/`、`__pycache__/`）。

## 2. 分支命名

格式：`<type>/<short-topic>`。`type` 用 §3 的类型；`short-topic` 用英文小写、数字和连字符，
2–5 个词，描述目的而不是手段。需要时把 issue 号放在前面。

| 场景 | 分支名 |
|---|---|
| 新功能 | `feat/user-login` |
| 修 Bug | `fix/api-timeout` |
| 纯文档 | `docs/git-workflow` |
| CI 配置 | `ci/actions-cache` |
| 重构 | `refactor/payment-service` |
| 带 issue 的修复 | `fix/123-api-timeout` |

- 不用空格、中文、下划线、大写、日期或 `test`/`tmp`/`fix` 这类泛名。
- 默认 `main` 是目标分支；不建 `feature`/`dev` 之类的二次集成分支（除非项目明确另有约定）。
- 本仓旧的 `dev` 集成分支已废弃：不再向 `dev` 推送、以 `dev` 为 base 开 PR，或再把 `dev` 合回 `main`；所有新工作都从 `main` 建 feature 分支。
- 合入后删除 feature 分支；同一 PR 需要补提交时复用原分支，不要重复开同名分支。

## 3. 提交消息格式（Conventional Commits）

```text
<type>[(<scope>)][!]: <subject>

[optional body：为什么改、行为差异、影响范围]

[optional footers，例如 BREAKING CHANGE: ...；Refs: #123]
```

- `type` 必填；`scope` 可选，用括号写模块名，如 `fix(uart): ...`、`docs(plan): ...`。
- `subject` 用英文祈使句，首字母小写，句末不加句号，建议 ≤ 72 字符；写清改了什么。
- 一个提交里不要混多个 type。空行分隔 subject、body 和 footer；body 重点解释**为什么**和影响。
- 破坏向后兼容性时，在 `type(scope)` 后加 `!`，并优先补 `BREAKING CHANGE:` footer 说明影响和
  迁移方式；`BREAKING CHANGE` 是标识，不是 type。

| 类型 (Type) | 主要用途 (When to use) | 示例 (Example) |
|---|---|---|
| **feat** | 新增一个功能或特性 | `feat: add user login` |
| **fix** | 修复一个 Bug | `fix: resolve API timeout error` |
| **docs** | 仅限文档变更，如 README、注释等 | `docs: update API documentation` |
| **style** | 代码样式调整，如空格、格式等，不影响代码含义 | `style: format code with prettier` |
| **refactor** | 代码重构，既不新增功能，也不修复 Bug | `refactor: simplify payment logic` |
| **perf** (performance) | 专注于提升性能的代码更改 | `perf: improve image loading speed` |
| **test** | 添加缺失的测试或修正现有测试 | `test: add unit tests for utils` |
| **chore** | 杂项，如修改构建流程、依赖更新、工具配置等（不涉及生产代码） | `chore: update dependencies` |
| **build** | 影响构建系统或外部依赖的更改，如 `gulp`、`npm`、`webpack` 等 | `build: add docker configuration` |
| **ci** | 持续集成（CI）的配置和脚本改动，如 GitHub Actions、Travis 等 | `ci: add GitHub Actions workflow` |
| **revert** | 撤销之前的某次提交 | `revert: revert "feat: add new banner"` |
| **BREAKING CHANGE** | **重大变更**，不是类型，而是破坏向后兼容性的标识 | `feat(api)!: change user endpoint` 或 `BREAKING CHANGE: remove support for v1 endpoint` |

带 body / breaking footer 的完整示例：

```text
feat(api)!: change user endpoint

Move the user endpoint under /v2 and reject unauthenticated calls.
Clients must update their base URL before upgrading.

BREAKING CHANGE: remove support for v1 endpoint
Refs: #123
```

## 4. 提交步骤

1. **检查现场**：`git status --short --branch`、`git diff --stat`。确认当前分支、未提交改动属于谁；
   有非本次任务的改动时不要顺手提交，也不要覆盖。
2. **更新 main**：

   ```console
   git fetch origin --prune
   git switch main
   git pull --ff-only origin main
   ```

   `pull` 失败（本地 `main` 有提交或已分叉）时停下检查，不要 `reset --hard` 或强推。
3. **创建分支**（从最新 `main`）：

   ```console
   git switch -c <type>/<short-topic> main
   ```

   如仍停在 main，也可用 `git switch -c <type>/<short-topic> origin/main` 直接基于刚拉取的远端 main。
4. **修改并验证**：完成代码/文档，按项目要求运行相关测试、lint、构建。只完成一部分时可以先提交，
   但要保证提交边界清晰、不会留下已知破坏。
5. **检查差异**：`git status --short`、`git diff --stat`、`git diff`；确认没有生成物、密钥、
   无关文件。暂存时用 `git add <具体路径>`（不用无脑 `git add -A` 混入无关改动），
   再用 `git diff --cached --check` 查空白错误。
6. **提交**：

   ```console
   git commit -m "feat(scope): concise imperative subject" -m "why / impact" -m "Refs: #123"
   ```

   破坏性变更把 `!` 放在 type 后，并在 footer 写 `BREAKING CHANGE: ...`。需要多次相关提交时
   每个提交独立、可读、可回滚；不要在提交消息里写“update”“changes”这种无信息内容。
7. **自检**：`git log -1 --stat`、`git status --short`、`git show --check --stat HEAD`；确认提交
   只含预期文件。pre-commit hook 失败时修原因，不用 `--no-verify` 绕过。
8. **推送 feature 分支**：

   ```console
   git push -u origin <type>/<short-topic>
   ```

   不要推 `main`。推送后按 §6 开 PR；后续修复继续提交并推送同一分支。
9. **提交前撤回**：仅对尚未推送、属于本次的提交用 `git commit --amend` 或交互式 rebase；
   已推送的共享分支优先追加新提交。必须改写已推送历史时，先通知用户，再用
   `git push --force-with-lease origin <feature>`，绝不用于 `main`。

## 5. 合并

**默认由用户确认并执行合并；代理在创建/更新 PR 后到此为止，不自动合并。** 只有用户在当前对话
明确确认“合并 PR #N”后，才可在满足以下条件时按其指示执行合并：

- 必需检查全部通过（失败时先看清是代码失败还是基础设施/计费失败，不能把“没跑”当通过）；
- 必需评审已通过、评审意见已解决、PR 无冲突且分支已基于最新 `main` 更新；
- PR 描述说明了验证方式、风险和回滚方式；破坏性变更单独标明。

合并方式以仓库设置为准；没有约定时推荐 **Squash and merge**（一个 PR 在 `main` 留一个提交，
PR 标题即最终提交标题，应遵守 §3 格式）。仓库要求保留多个提交时用 Merge commit 或
Rebase and merge。不要为了合并而直接在本地把 `main` 推进再 push。

合并后清理：

```console
git switch main
git pull --ff-only origin main
git branch -d <type>/<short-topic>
git fetch origin --prune
```

在 GitHub 上删除远端 feature 分支（或在合并时勾选删除）；确认 `git status` 干净。

## 6. PR

1. 创建前确认 `base` 是 `main`、`head` 是 feature 分支，分支已推送；本地为干净工作区。
2. 标题遵循 §3，例如 `docs(plan): archive completed step cards`。描述复制
   [templates/pull-request.md](templates/pull-request.md)，填清：改了什么、为什么、如何验证、
   风险/回滚、关联 issue；破坏性变更写明迁移方式。
3. 创建 PR（有已登录的 GitHub CLI 时）：

   ```console
   gh pr create --base main --head <type>/<short-topic> --title "<type>(<scope>): <summary>" --body-file <pr-body.md>
   ```

   没有 `gh` 登录时用 GitHub 网页，或按 §6.1 用 GitHub REST API 兜底；不要在命令、日志或文件里
   打印 token。`--fill` 仅在提交标题都符合规范且单一主题时使用。
4. 等待检查并处理评审：失败就回到 feature 分支修复、提交、推送，PR 自动更新；不直接改 `main`。
   评审要求修改时同样追加提交；需要回答或在网页 resolve conversation。
5. **交付到 PR 为止**：创建/更新 PR 后报告链接、标题、CI 与评审状态并等待用户确认合并；不要自动
   合并。即使用户说“提交并开 PR”“启用/同步 skill”，也不等于授权合并；只有用户在当前对话明确
   确认“合并 PR #N”后，才按 §5 在满足条件时执行。CI 因账号计费等原因无法启动时如实报告，
   不当成通过。
6. 用户确认合并或已自行合并后，再确认 PR 状态、删除 feature 分支并同步本地 `main`。

### 6.1 无 `gh` 登录或网络受限时创建 PR

`gh pr create` 只是便利封装，PR 必需的是：feature 分支已推送、GitHub API 收到有效请求。不要把
`gh` 未登录或某个 PowerShell/curl 客户端失败当成 PR 流程本身困难。

1. 先看 `gh auth status`；已登录按 §6 用 `gh pr create`。未登录可请用户执行 `gh auth login`；
   不能交互登录时按下面方式用已有 Git 凭据调 API。
2. 取凭据时只放内存或进程环境，不打印 token，也不写进 shell 历史、日志或仓库文件。优先用现有
   `GH_TOKEN` / `GITHUB_TOKEN`；没有则从 Git Credential Manager 临时取 HTTPS 凭据：

   ```powershell
   $env:GIT_TERMINAL_PROMPT = '0'; $env:GCM_INTERACTIVE = 'never'
   $cred = "protocol=https`nhost=github.com`n`n" | git credential fill 2>$null
   $token = ($cred | Where-Object { $_ -like 'password=*' }) -replace '^password=', ''
   ```

   凭据只会以 `Authorization: Bearer <token>` 请求头（或子进程环境变量）使用；若 helper 要求
   交互登录，停下请用户完成，不要绕过认证。
3. 创建 PR：`POST https://api.github.com/repos/<owner>/<repo>/pulls`，JSON 最少包含 `title`
   （按 §3）、`head`（feature 分支）、`base`（`main`）、`body`（按模板写清改了什么/验证/风险回滚）；
   可带 `maintainer_can_modify: true`。请求头用 `Accept: application/vnd.github+json`、
   `User-Agent`、`X-GitHub-Api-Version: 2022-11-28`。成功后只报告响应中的 `html_url`、`number`、
   `state`（不要打印 token 或完整请求）。
4. 客户端兜底：Windows/VPN 下 PowerShell `Invoke-RestMethod` 可能报传输/套接字错误，先分别用
   `curl.exe -sS https://api.github.com/` 和 Node `fetch` 做 GET，再选可用的客户端发请求；某客户端
   失败不等于 VPN/API 全不可用。若小 POST 正常但大 JSON 报 `curl: (55) Send failure` 或 Node
   `EACCES`，说明正文过大：把 PR 描述压缩到更短版本创建成功（记下 number/url），再尝试
   `PATCH /repos/<owner>/<repo>/pulls/<number>` 补正文或在 PR 评论中补详细验证。此现象是网络/客户端
   限制，不是 GitHub 流程问题；本仓在 VPN 下观察到约 2KB 可达、约 3.5KB 失败，仅作排障提示。
5. 有子模块改动时：**先推送子模块 commit** 到远端可达分支，再 push 主仓 feature 并创建 PR，否则
   PR/CI 检出会找不到该 commit。本仓 `vendor/omni-backend` 可用 `dev` 分支，例如
   `git -C vendor/omni-backend push origin dev`；用 `git ls-remote` 确认主仓分支与子模块 commit 都
   已在远端。
6. 创建后验证：`GET /repos/<owner>/<repo>/pulls/<number>` 核对 `state`、`base.ref`、`head.ref`、
   `commits`、`changed_files`、`mergeable`/`mergeable_state`；`GET .../commits/<head_sha>/check-runs`
   和 `.../status` 报告 CI 状态——没有 checks 就如实写“无 CI checks”，`pending` 不等于通过。
   `git ls-remote origin refs/heads/<feature>` 与 `git status` 复核远端引用/工作区；切到不含该子模块
   指针的分支时，`M vendor/...` 可能只是本地指针差异，不要误暂存。仍然只交付到 PR，不自动合并。

## 7. 冲突解决

PR 提示冲突或 `merge origin/main` 冲突时：

```console
git fetch origin --prune
git switch <type>/<short-topic>
git merge origin/main
```

- 在 feature 分支上合并最新 `main` 是首选（不重写已推送历史，可以直接 push 更新 PR）；
  团队偏好线性历史且分支只有自己在用时，可以改用 `git rebase origin/main`，此时推送用
  `git push --force-with-lease origin <type>/<short-topic>`。
- `git status --short` 查看冲突文件；打开冲突处，理解两边意图后保留正确合并结果，删除
  `<<<<<<<`、`=======`、`>>>>>>>` 标记。不要整文件无脑 `--ours`/`--theirs`；拿不准时停下确认。
- 锁文件、生成文件、格式化冲突用项目工具重新生成，不手改产物；确认生成结果已进源码。
- 每个冲突文件解决后 `git add <file>`；merge 用 `git commit` 完成合并提交，rebase 用
  `git rebase --continue`。中途想放弃：`git merge --abort` 或 `git rebase --abort`。
- 然后重新运行相关测试/构建和 `git diff --check`，确认没有残留冲突标记再推送 feature 分支。
- 推送后 PR 会自动重新计算冲突状态；若 GitHub 端仍显示冲突，重复上述步骤。

## 8. 停止条件与验收

遇到以下情况停下报告，不要绕分支保护或猜：

- 本地 `main` 与 `origin/main` 分叉、detached HEAD、目标分支不确定；
- 工作区包含未提交的非本次改动且会与切换/合并冲突；
- 必须 force push 别人的分支或 `main`，或分支保护/权限拒绝推送；
- 检查失败原因不明、评审未通过，或合并会造成未声明的破坏性变更。

完成清单：

- [ ] feature 分支基于最新 `main`，名称符合 `<type>/<short-topic>`；
- [ ] 提交符合 Conventional Commits，无无关文件/生成物/密钥；
- [ ] 相关测试、构建、静态检查已运行并记录结果；
- [ ] 已推送 feature 并创建目标为 `main` 的 PR，描述齐全；
- [ ] 多对话并行时各自使用独立 worktree（§9），未与他人共用 working tree；
- [ ] PR 已创建/更新并交用户确认合并（代理未自动合并）；用户确认合并后再同步 main、清理分支。

## 9. 多对话并行：一个对话一个 worktree

多个对话/代理在同仓同时开发时，**不要共用同一个 working tree 来回切分支**；每个对话使用独立
worktree 和独立 feature 分支。分支负责提交历史与 PR，worktree 负责隔离工作区、暂存区和未提交改动。

1. 在主工作区先更新 `main`，再从它创建 worktree 和分支：

   ```console
   git fetch origin --prune
   git worktree add -b <type>/<short-topic> ../<repo>-<topic> origin/main
   ```

   已有分支时用 `git worktree add ../<repo>-<topic> <type>/<short-topic>`。
2. 每个对话只在自己的 worktree 目录工作；`build/`、`out/`、`tmp/` 和未提交文件互不影响。
   有子模块时在新 worktree 执行 `git submodule update --init --recursive`。
3. 在主工作区查看：`git worktree list`。不要在两个 worktree 同时检出同一分支。
4. 用户确认合并或用户已自行合并后清理：

   ```console
   git switch main
   git pull --ff-only origin main
   git worktree remove ../<repo>-<topic>
   git worktree prune
   git branch -d <type>/<short-topic>
   ```

注意：

- worktree 共享同一个 `.git` 对象库和分支引用：force push/rebase 仍会影响其他工作区看到的分支，
  只操作自己的 feature 分支，不 force push `main`。
- gitignored 文件（`.env`、IDE 配置、探针/串口本机配置）和构建缓存不共享，需要按 worktree 准备。
- worktree 只隔离工作区，不能消除两个人改同一文件的合并冲突；提交前仍按 §4 检查并在 PR 前同步。
- 单对话串行小改动不需要额外 worktree；临时审查/测试用 worktree 用完即删。

## 10. 资源

- [templates/pull-request.md](templates/pull-request.md)：创建 PR 时复制的描述骨架（目标、变更、
  验证、风险/回滚、检查表）。
- `.agents/skills/omni-ci/SKILL.md`：本仓测试命令与 GitHub Actions 失败日志排障；推送/PR 的
  Git 流程以本 skill 为准。
