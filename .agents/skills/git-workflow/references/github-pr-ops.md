# 多仓 PR 创建实操（2026-12-31 复盘）

> 何时读：在 omni-link / omni-embedded / omni-cli / omni-backend 等仓提 PR 时，遇到工作区混有无关改动、`gh pr create` 网络失败、PR 描述太长或 CI 红灯需要判断归属。

## 1. 先分清工作区里的脏改动

- 主工作区有别人的未提交修改时，不要在主工作区切分支或提交。用独立 worktree 从最新 `origin/main` 建分支：
  ```console
  git fetch origin --prune
  git worktree add -b <type>/<short-topic> ../<repo>-<topic> origin/main
  ```
- 同一个文件混杂他人改动和本次改动（常见于 `records.md`、`M23-*.md`）时，不要在 worktree 里整文件覆盖。只从当前工作区切出自己新增的段落，再拼到 `git show origin/main:<path>` 的完整内容上，确保 PR diff 只有自己的 hunk。
- 不要为了图快在主工作区 `git switch -c` 后保留未提交改动；一律从 `origin/main` 建独立 worktree，把需要的内容移进去再提交。主工作区 `main` 只做同步和查看。
- 只 `git add <具体文件>`；CRLF 文件可用 `git -c core.whitespace=cr-at-eol diff --cached --check` 避免把行尾 CR 误报为尾随空格。

### 1.1 合入后 `main` 仍显示大量未提交

- **先怀疑本地 `main` 落后**：`git branch -vv` 里 `main...origin/main [behind N]` 时，`git status` 是拿工作区和旧本地 HEAD 比，所有已合入的改动都会显示为 `M`/`??`。先 `git fetch origin --prune`。
- **按内容核对是否真的未合入**：`git diff --stat origin/main` 只覆盖 tracked/已存在路径，未跟踪文件要逐个与 `git show origin/main:<path>` 比对（注意 CRLF 归一化）。如果所有改动都与 `origin/main` 一致，直接同步；若只剩旧稿/旧副本，先备份（例如存到忽略的 `tmp/`）再决定丢弃。
- 确认为旧副本且无独有内容后，在主工作区执行 `git reset --hard origin/main`（会丢弃未提交旧副本，执行前必须已备份并确认）；随后 `git status --short --branch` 应为 `## main...origin/main` 且无其他输出。
- 合并后同步/清理自己的 feature worktree：
  ```console
  git -C ../<repo>-<topic> status --short --branch
  git worktree remove ../<repo>-<topic>
  git worktree prune
  git branch -d <type>/<short-topic>   # squash/rebase 合入时确认后用 -D
  ```
  其它已合并 PR 留下的旧 worktree 不属于本次任务时不擅自删除，报告用户。

## 2. 推送与创建 PR

正常路径：

```console
git push -u origin <type>/<short-topic>
gh pr create --base main --head <type>/<short-topic> --title "<type>(<scope>): <summary>" --body-file <pr-body.md>
```

若 `gh pr create` 走 GraphQL 报 socket/`wsasend ... forbidden`，但 `gh api repos/<owner>/<repo>` 的 REST 查询可用，改用 REST 创建：

```powershell
python -B -c "import json; json.dump({'title':'...','head':'<branch>','base':'main','body':open('<pr-body.md>',encoding='utf-8').read()}, open('<payload.json>','w',encoding='utf-8'), ensure_ascii=False)"
gh api --method POST repos/<owner>/<repo>/pulls --input <payload.json> --jq '.html_url'
```

若带完整 body 的 POST/PATCH 仍因大包发送失败（2026-12-31 实测约 2.7 KB 的中文 body 会失败），拆两步：

1. 用最小字段创建（body 留空）：
   ```console
   gh api --method POST repos/<owner>/<repo>/pulls -f title='...' -f head='<branch>' -f base='main' --jq '.html_url'
   ```
2. 再把精简到约 1.5 KB 以内的 body 用 `--input` 文件 PATCH 上去：
   ```console
   gh api --method PATCH repos/<owner>/<repo>/pulls/<n> --input <body-payload.json> --jq '.html_url'
   ```

不要在命令、日志或文件里打印 `gh auth token`；优先用 `gh api` 自己管理认证。

创建后用 GET 核对（不要只看创建命令退出码）：

```console
gh api repos/<owner>/<repo>/pulls/<n> --jq '.html_url, .state, .head.ref, .base.ref'
```

## 3. 检查 CI 时先对照 `main` 基线

- 取 PR 的 head sha：`gh api repos/<owner>/<repo>/pulls/<n> --jq '.head.sha'`。
- 查本 PR 的检查：`gh api repos/<owner>/<repo>/commits/<sha>/check-runs`；再查 `origin/main` 最后提交的同名检查。
- 如果 `main` 基线也是同一批 job 失败，报告时说明是既有问题，不要把它算到 PR 头上；若失败 job 没有 runner 步骤、没有日志（例如 8 s 内 `completed` 且 log 404），多为 runner/billing 等基础设施问题。
- 日志可用 `gh api --allow-escape-sequences repos/<owner>/<repo>/actions/jobs/<job_id>/logs` 读取；`gh run view --log-failed` 在日志 blob 缺失时会报 `log not found`。

## 4. 收尾

- 只删自己创建的临时 PR body/payload 文件；feature 分支与 worktree 保留到用户确认合并后，再按主 skill §5/§9 清理。
- 用户确认合并或用户告知已合并后：`git -C <主工作区> fetch origin --prune`、`git -C <主工作区> pull --ff-only origin main`，确认主工作区 `git status --short --branch` 干净；再删除自己的 feature worktree/分支。`git branch -d` 因 squash 合入失败时，先确认 PR 已 merged 再用 `git branch -D`。
- 创建 PR 后停在报告链接、验证与检查状态，**不自动合并**。
