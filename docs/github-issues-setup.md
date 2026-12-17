# 创建一个只用来记录任务的 GitHub 仓库

在 GitHub.com 上新建一个普通的**私有仓库**，用它的 **Issues** 页面记录任务即可。GitHub 没有单独的“仅任务”仓库类型。业务代码可以留在原来的平台，不需要把代码传到 GitHub，也不需要克隆这个任务仓库。

只想手动记录任务？完成前两步即可。需要交付端在 Orca 中同步进度，再看第三步。

> 如果任务涉及公司项目，请先确认允许使用这个 GitHub 账号和仓库记录相关信息。私有仓库仍属于外部存储。未获允许时，使用 Matt 默认的本地跟踪即可。

## 1. 在网页上创建私有仓库

登录 GitHub，打开[新建仓库页面（预填 `matt-tasks` 和私有可见性）](https://github.com/new?name=matt-tasks&visibility=private)，也可以点击右上角 **+ → New repository**。按下表填写，提交前再核对一次所有者和可见性。

| 页面选项 | 建议填写或选择 |
|---|---|
| Owner（所有者） | 选择获准使用的个人账号或组织。只供自己使用时，确认选中的是自己的用户名。 |
| Repository name（仓库名） | `matt-tasks`，也可以换成其他不含敏感信息的名字。 |
| Description（描述） | 可选，例如「仅用于记录任务进度和依赖，不存放业务代码」。 |
| Visibility（可见性） | 选 **Private**。Matt 不接受 Public 或 Internal。 |
| Add README | 建议开启，方便在仓库首页说明用途。 |
| `.gitignore`、License | 均选 **None**。无需使用项目模板或导入现有仓库。 |

点击 **Create repository**。创建后记下浏览器地址中的 `所有者/仓库名`。例如地址是 `https://github.com/octocat/matt-tasks`，交给 Matt 的值就是 `octocat/matt-tasks`，不带网址前缀、`.git` 或 `/issues`。

## 2. 确认可以记录任务

1. 在仓库首页确认名称旁显示 **Private**。如果可见性不对，先不要填写任何任务内容。
2. 打开仓库顶部的 **Issues**。如果找不到，进入该仓库的 **Settings → General → Features**，勾选 **Issues**。没有设置权限时，请仓库管理员操作。
3. 看到 **New issue** 按钮，就可以开始使用了。首次列表为空是正常的，不用创建占位任务，也不必开启 Projects。

**手动记任务**：点击 **New issue**，填写标题和待办内容，点击 **Create** 或 **Submit new issue**。例如标题写「整理使用指南」，正文可以这样写：

```markdown
- [ ] 补充安装步骤
- [ ] 验证示例命令
- [ ] 核对文档链接
```

**准备交给 Matt 管理**时，同一个需求无需手动建单。首次同步按隐藏标识查重。人工备注写在评论区，保留受管标题和正文。新启用后默认自动同步业务标题、状态标签和进展评论，并在同仓登记独立数据库变更单。仅同步需求时，按[同仓配置指南](../WORKFLOW_CONFIG.md#自动同步业务摘要和同仓改库登记)设置 `issueTracker.dbChanges.enabled: false`。

## 3. 可选：接入 Matt 和 Orca

### 确认 Matt 使用的 GitHub 账号

网页已登录不代表 Matt 所在的终端已登录。请在运行 Matt 的同一台电脑、同一用户环境中打开终端。没有 `gh` 命令时，先安装 [GitHub CLI](https://cli.github.com/)，再重新打开终端。

```powershell
gh auth status --hostname github.com
```

若尚未登录，运行 `gh auth login --hostname github.com --web`，按提示在浏览器中完成授权。不要把密码、验证码或访问令牌发给 Matt。之后将下例的 `octocat/matt-tasks` 换成自己的仓库，执行只读检查：

```powershell
gh repo view octocat/matt-tasks --json nameWithOwner,visibility,hasIssuesEnabled,isArchived
```

确认 `nameWithOwner` 是刚建的仓库、`visibility` 为 `PRIVATE`、`hasIssuesEnabled` 为 `true`、`isArchived` 为 `false`。这一步只能确认可读取；创建和更新工单还需要 Issues 写入权限。后续请用同一账号维护 Matt 创建的工单。

### 让 Matt 接入任务仓库

如果工作区已安装支持 GitHub Issues 的 Matt，可直接把下面这段话发给 Orca 中负责交付的 Bot，替换仓库名即可：

> 请将当前工作区的 GitHub 任务仓库设为 `octocat/matt-tasks`。允许后续自动同步业务摘要、标签、进度评论及同仓改库登记。先预览并核对配置再应用。不要修改前后端仓库的远程地址，安装期间不要创建或更新任何 Issue。

如需手动配置，见[工作流配置：需求进度与可选 GitHub Issues](../WORKFLOW_CONFIG.md#需求进度与可选-github-issues)。如果旧版不识别 `--github-issues`，请先按 [Orca 升级指南](../ORCA_SETUP.md#5-升级与恢复)升级。

### 验证第一张进度单

评审前在需求根 `shared.md` 或 `task.md` 填好可外发的 `Issue-Title` 和业务摘要。任务获批后检查 `issueSync` 的编号和链接；`pending` 时核实原因后用 `checkpoint <需求ID> --apply` 补传，不重复派单。若需逐次授权，先设 `autoSync: false`，选择已有本地检查点的需求让交付端 **只预览**：

> 请预览把需求 `orders` 同步到 GitHub 的内容，告诉我目标仓库、将创建还是更新、要发送的字段和依赖关系。先不要写入 GitHub。

把 `orders` 换成实际需求 ID。核对业务标题、摘要、标签、进展评论和依赖关系。确认无误后，再告诉交付端「同意将刚才预览的进度同步到 `octocat/matt-tasks`」。

回到 **Issues** 页面，应能看到类似 `【功能需求】订单查询` 的标题和 GitHub 分配的编号，例如 `#42`。以后在同一工作区可以说「继续 #42」。完整需求、代码和验收证据仍在本地；启用配置本身不会上传历史任务，也不会自动关单。

参考：[GitHub 官方说明：创建只用于管理 Issues 的仓库](https://docs.github.com/zh/repositories/creating-and-managing-repositories/creating-an-issues-only-repository)。
