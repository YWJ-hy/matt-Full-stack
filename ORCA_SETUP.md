# 安装 Orca bot 团队

查团队角色约束、派单模型、bot 绑定及数据库配置的位置，见[工作流配置与文件位置](WORKFLOW_CONFIG.md)。

在能访问本机项目和终端的 AI 会话中输入：

> 按照文档 ORCA_SETUP.md 配置好环境

收到这句话后，AI 按下列步骤完成本机安装。新工作区直接采用团队默认值。前端和后端各用独立 worktree，固定派 Worker 开发，未单独选模型时沿用工具或 Bot 默认值，E2E 关闭，执行工具预设为 Orca 原生浏览器。首次安装时按第 1 节询问是否启用 Impeccable 和 CodeGraph。已有明确选择时直接沿用，安装结束时汇报实际设置。

如果 Orca CLI 不支持完成某项配置或初始化操作，允许使用当前工具的 Computer Use 操作本机 Orca 界面，协助用户完成该步骤。完成后回到命令行继续执行可用的 `plan`、`apply` 和 `doctor` 校验，并在最终回报中说明通过 Computer Use 完成的操作及其结果。

**体验项目：** `examples/create-workspace.mjs` 只创建 `frontend/` 和 `backend/` 两个 Git 子仓，不调用 `matt init`。创建完成后按本文在共同父目录执行 `plan`、`apply` 和 `doctor`，工作流文件由 Orca 初始化流程生成。

## AI 直接升级入口

已有 Matt 工作区时，可以把下面四行直接发给能访问目标父目录和本机终端的 AI 会话：

```text
请读取 https://github.com/YWJ-hy/matt-Full-stack/blob/master/ORCA_SETUP.md，
按照“升级与恢复”章节，帮我把本机 Matt 工作流升级到当前工具包版本。
目标父目录是：xxx
```

AI 先从文档 URL 对应的仓库和分支取得同一版本的工具包源码，或复用当前会话已经打开的该工具包 checkout。随后读取目标父目录的 `.matt/manifest.json`，运行 `matt.mjs update` 预览并应用升级，再运行 Orca 的 `plan`、`apply` 和 `doctor`。报告工具包来源提交、升级前后版本、实际更新文件、冲突、待登记项和最终状态。项目 spec、业务代码、bot 记忆和本地配置随升级保留，提交代码由用户单独决定。

AI 在发现本地改动冲突、目标父目录不明确、工具包来源无法取得或需要创建新 bot 卡片时，报告具体路径和下一步，保留预览结果。

## 1. 准备与预览

需要 Node 22.12+、Git，以及正在运行、支持 `bot create --offer` 的 Orca。安装器使用 `ORCA_CLI_COMMAND` 指定的可执行文件；开发环境使用 `orca-dev`，其他 Linux 环境使用 `orca-ide`，其余平台使用 `orca`。调用固定到本机，不跟随环境中的远程服务器选择。

先从当前会话的项目路径和已有 `.matt/workspace.json` 定位两个业务 Git 仓的共同父目录。找不到或有多个候选时，只问共同父目录或两个仓的路径。从工具包根目录运行以下 PowerShell 命令，将示例路径换成本机实际路径。AI 核对每次预览后直接继续。

```powershell
$project = 'D:\projects\ticket'
node bin/matt.mjs discover --workspace "$project"
node bin/matt.mjs docs --workspace "$project"
```

先核对前后端映射。角色不唯一时，根据用户确认的两个直接子仓补齐父目录 `.matt/workspace.json`，再运行 `docs`。此命令只读检查父目录和两个已映射仓的根目录。

**可选需求工单仓。** 默认本地交付、提醒和续做。确认允许外发业务摘要、标签、进度评论和改库登记后，父层 `bin/matt.mjs init` 或 `update` 用 `--github-issues OWNER/REPO` 开启，用 `--github-issues off` 同时停用。仅同步需求见[同仓配置](WORKFLOW_CONFIG.md#自动同步业务摘要和同仓改库登记)。旧匿名配置升级须明确选择。工单仓无需映射为实现仓，安装和 `doctor` 不写远端。

| 文档发现结果 | AI 的下一步 |
|---|---|
| `configured` | 复用输出的 `agentDocs` 和 `specs`。即使 `specs` 还没有需求，也沿用选定位置。 |
| `ambiguous` | 列出含 `.matt-docs.json` 的实际仓库和路径。用户选定后用 `docs --owner <角色> --apply` 保存本机选择。 |
| `unconfigured` | 阅读候选位置的 CLAUDE.md、AGENTS.md 和其链接。若已有明确的共享文档约定，按下文用 `--local` 记下已有路径。同名目录仅作线索，例如后端的 `spec/` 可能是测试。仍有歧义就列出候选请用户选一次。 |

全新团队若有团队管理的父目录 Git 仓，默认选择 `parent`。父目录无仓且没有明确约定时，只问「共享工程约定和需求规格放在前端仓、后端仓，还是仅在本机父目录试用？」选前端用 `frontend`，选后端用 `backend`，仅本机试用用 `--owner parent --local`。例如团队首次选后端，AI 执行以下两条：

```powershell
node bin/matt.mjs docs --workspace "$project" --owner backend
node bin/matt.mjs docs --workspace "$project" --owner backend --apply
```

这会在后端仓根目录创建可随项目提交的 `.matt-docs.json`，内容如 `{"version":1,"agentDocs":"docs/agents","specs":"spec"}`。两个目录相对配置文件位置，创建配置无需提前生成规格目录。首次接入时把待共享的配置和新增约定列给用户。新成员克隆已有配置后直接使用；本机安装状态由工具写入共同父目录。

旧项目已在项目说明中明确位置时，例如「约定在后端的 handbook/agents，规格在前端的 requirements」，用 `docs --owner parent --local --agent-docs <后端仓名>/handbook/agents --specs <前端仓名>/requirements --apply` 记录路径。两者同仓时也可选相应角色并使用仓内相对路径。已有文档直接复用，迁移文件单独处理。

在解析出的 `agentDocs` 核对 `issue-tracker.md` 与 `domain.md`。首次建立约定时，在当前会话确认工单和领域文档位置后写入。新同事接入已有配置时，若约定缺失，先指出缺失文件、核对分支或路径；避免用新文件覆盖团队约定。用户点名原版 setup skill 时按 [AI_SETUP.md](AI_SETUP.md) 的显式调用步骤执行。

可选的团队角色约束存放在同一个 `agentDocs` 下的 `roles/<角色>.md`，角色名取各 bot 的 `project.json` 中的 `role`。团队在该文档所属仓库维护，是否提交由用户决定，只创建有约束的角色文件。安装或升级工作流后，从共同父目录用 `node .matt/runtime/docs.mjs --role frontend` 核对实际来源和正文。后续修改角色文档，成员拉取后即可用于新单。

文档位置就绪后，首次安装且用户尚未表态时，主动问「要在前端仓 `<实际仓名>` 启用 Impeccable 设计能力吗？默认关闭。」同意时给下面的预览和应用命令都加上 `--impeccable on`，跳过时都加上 `--impeccable off`。升级时沿用已保存的选择，用户要求切换时才传入新值。用户选择 Midscene 验收时，在预览和应用命令中都加 `--e2e on --e2e-provider midscene`。

```powershell
$operation = if (Test-Path (Join-Path $project '.matt/manifest.json')) { 'update' } else { 'init' }
node bin/matt.mjs $operation --host orca --workspace "$project"
node bin/matt.mjs $operation --host orca --workspace "$project" --apply
```

启用 Impeccable 时，安装器在前端仓复用已有 skill 或安装缺少的 skill，列出已有 hook 配置。Frontend 在任务树核对实际上下文，按授权修改界面。Frontend 直接向用户确认未决问题。前端 reviewer 对固定候选执行配置的扫描，Quality 按业务用例验收。

安装时主动询问用户是否启用 CodeGraph，并说明缺少 CLI 时会帮忙安装。用户同意后，再请用户选择仅前端、仅后端或两端。按选定范围准备索引后继续登记 bot。用户选择跳过时直接继续登记。已给出的选择直接采用。[按仓启用 CodeGraph](AI_SETUP.md#按仓启用-codegraph)

初始化会把查找共享文档的命令写入父目录 `AGENTS.md` 的受管段。从任何 checkout 发起任务，都按这条说明从共同父目录运行 `node .matt/runtime/docs.mjs`（或调用该脚本的绝对路径），使用本次返回的 `agentDocs` 和 `specs`。具体路径在安装结果中汇报。项目自有模板可放在 `<specs>/_templates/`，没有对应模板时使用本机的 `fallbackTemplates`。第一份需求起草时才创建需求目录。

使用 Orca 原生浏览器验收时，用例保存在 `<specs>/<需求名>/acceptance.md`，可以随需求规格提交。Midscene 从共同父目录的 `e2e/cases/` 读取 YAML，这个目录独立于 `.matt-docs.json` 的 `specs` 配置。如果只有前后端子仓受 Git 管理，同事克隆子仓后还需另行取得这些 YAML。

```powershell
node bin/matt-orca.mjs plan --workspace "$project" --json
```

`plan` 只读。核对输出中 `config` 的 `projectId`、配置的 bot 名字和仓库映射。新项目采用默认值时可直接执行下方 `apply`。**自定义项目 ID 时，须在第一次 `matt-orca.mjs apply` 前确定。** 即使尚未创建 bot，首次 `apply` 也会把 `projectId` 保存到 `.matt/private/orca-install.json`，后续安装按这个 ID 校验项目身份。

需要自定义时，将 `plan --json` 返回的 `config` 对象保存为消费父目录的 `.matt/orca.json`。文件已存在就编辑对应字段。以下示例展示其结构。

```json
{
  "version": 1,
  "projectId": "ticket",
  "bots": {
    "frontend": "ticket-frontend",
    "backend": "ticket-backend",
    "quality": "ticket-quality",
    "architect": "ticket-architect"
  },
  "repos": {
    "frontend": null,
    "backend": null
  }
}
```

默认不配置专用 UX Bot。需要时在 `bots` 中增加 `"ux": "ticket-ux"`，按下节登记；已有配置和绑定会保留。自动名称带项目路径的短摘要，以区分同名目录。`projectId` 最长 24 字符，bot 名字最长 40 字符且彼此不同，两者都用小写字母或数字，可用单个连字符分隔。`repos` 的 `null` 表示按 `.matt/workspace.json` 的实际仓库路径发现。多个 Orca 项目指向同一目录时，填从本机 `orca repo list --environment local --json` 核实的 `id:<项目ID>`。编辑配置后重新运行上面的 `plan --json`，确认输出中的实际 ID、名字和仓库均符合预期。

```powershell
node bin/matt-orca.mjs apply --workspace "$project"
```

首次 `apply` 保存项目配置、注册缺失的本机 Orca 前后端项目，并在回执的 `bootstrap` 中给出 bot 登记说明。从普通终端首次安装时，退出码 2 和待创建的 bot 列表表示需要继续第 2 节。

## 2. 创建与登记

### PostgreSQL 查表和开发库变更

首次运行 Orca 安装器的 `apply` 会在共同父目录创建 `.matt/private/database.json`。无需数据库工具时，保留空配置，直接继续「登记团队」。文件初始内容如下。

```json
{
  "version": 1,
  "connectionString": "",
  "qualityTestConnectionString": "",
  "developmentWriteConnectionString": ""
}
```

填写连接串前，若共同父目录在 Git 工作树内，从工具包根目录运行 `git -C "$project" check-ignore -q -- .matt/private/database.json`，退出码须为 0。再运行 `git -C "$project" ls-files -- .matt/private`，须成功且输出为空。检查失败时先处理忽略规则或跟踪状态，再填入凭据。

在本机私密编辑器把只读账号的 PostgreSQL URL 填入 `connectionString` 即可为 后端启用查表。格式为 `postgresql://user:password@host:5432/database`，账号和密码中的特殊字符按 URL 编码。需要 Quality 核对测试库结构时，单独填写 `qualityTestConnectionString`。前端使用公共契约。

运行 `node bin/matt-orca.mjs apply --workspace "$project"`。安装器按锁文件安装 MCP 依赖，给已登记的对应 bot 绑定 `matt_db_schema`；新 bot 在登记时补绑。老工作区先执行 `node bin/matt.mjs update --host orca --workspace "$project" --apply`。清空对应连接并再次运行 Orca 安装器会撤下该角色的绑定。更换密码后，下次调用自动读取新值。

`doctor --json` 的 `database` 显示角色、绑定状态和开发库写入开关。新开 bot 聊天，调用 `list_tables(limit=1)`，再用返回的 schema 和表名调用 `describe_table`。这两项工具始终使用只读事务。独立 worker 缺少工具时，由派发 bot 查表并交回结果。

需要 Backend 执行开发 SQL 时，在私有配置填入 `developmentWriteConnectionString` 后运行上述安装步骤，并新开 Backend 聊天。旧配置可继续只读使用。写连接必须指向已确认的开发库，包含明确的账号、主机和库名，可指定端口和 `sslmode`。项目确认复用已有连接时可以填入同一 URL。保持真实密码只在本机私有配置内。

涉及改库时，Backend 在开工评审前只读核实现状并提出设计。架构师用需求根 `data-model.md` 先解释业务目的与表的职责，复杂设计用实例说明操作前后各表的变化和方案取舍，再展示逐表变更和风险。获批后，Backend 在准备 SQL 前调用 `plan_dev_change`，把需求或任务包 ID、涉及的对象和影响登记在共同父目录。同机多会话会看到彼此的登记。

GitHub 改库登记只读共同父目录 `.matt/workflow.json` 的 `issueTracker`，复用 `repository`。`dbChanges` 省略时跟随总开关，`dbChanges.enabled: false` 单独关闭登记。共用开发库的成员保持 `dbChanges.database` 别名一致（默认 `development`）。升级保留原开关；核对预览、更新 Backend Skill 后，在完整 `doctor --json` 的 `database.githubRegistry` 确认结果。

已有项目按第 5 节升级后可继续沿用旧配置。需要迁移时，将原文件内容复制到私有路径，运行 `plan --json` 或完整 `doctor --json`，核对 `database.githubRegistry` 的生效路径、开关、仓库和别名。安装器不会移动或删除旧文件。Backend 的 bot home 随安装取得 `github-db-changes`，其他成员可以单独安装该 skill。

Backend 将 SQL 存在 `<specs>/<需求名>/delivery-sql/<文件名>.sql`。Backend 用同一申报范围调用 `confirm_dev_sql`，向用户展示目标、脚本全文、摘要和影响。字段可写 `public.orders.status`，整表可写 `public.orders`。省略 `objects` 时按 `*` 与本机其他活动登记核对范围。登记、审批和回执都由本机文件处理。

团队启用 GitHub 登记时，Backend 在审批和执行前分别用 skill 按本任务 Issue 编号检查同库的 `db-change` 任务是否重叠，建表时同时检查已关单的表级记录。发现重叠时先联系前序任务负责人，确定复用、修改或等待。轮到本任务且用户批准后，Backend 用 `apply_dev_sql` 将已批准的 SQL 原文发往开发库，所需数据库权限由这份 SQL 决定。原登记人核实交付后写回结果并关闭本任务 Issue。

脚本、位置、目标连接或登记变化后重新确认。用原批准编号读取本机执行回执，`list_dev_changes` 查看登记状态。放弃、复用或人工核实中断结果后，通过 `finish_dev_change(task,id,result,evidence)` 结束本机登记，同时核实并结束对应的团队任务 Issue。旧版已完成的回执仍可读取，尚未执行的旧批准按当前登记重新确认。升级后重启项目的 Backend 会话以加载新版工具和协议。

Backend 保持真实的 `delivery.md` 与 `delivery-sql/` 同级，用相对链接记录脚本用途、SHA-256 和执行结果，随该需求 spec 一起保留，是否提交由用户决定。Quality 验证业务行为，各需求 SQL 供迭代结束时编制完整上线脚本参考，上线由运维平台执行。

### 登记团队

1. 已有对应架构师 bot 时直接进入其聊天。首次创建时，告诉用户预览输出的**准确名字**及在 Orca 中需要执行的操作。
2. 在架构师会话发送安装命令回执 `bootstrap` 中的启动说明。让它从自己的 bot home 执行说明中的绝对路径安装命令。安装器根据 `orca bot list` 的 `self` 标识登记调用者，并为其余缺失的团队 bot 提出创建卡片。
3. 接受创建卡片。首次登记时，每个 bot 在自己的会话中从自己的 home 执行一次卡片中的 `apply`。登记完成后，日常接单先读 `skills/matt-orca/SKILL.md`，按指引执行一次 `doctor --quick --intake`。仅在获准安装、升级或修复时再执行 `apply`。
4. 所有 bot 登记后，从普通终端或架构师会话运行 `doctor`。

Bot home 是 Orca 创建的 `~/.orca/bots/` 下的实际目录。安装器不会根据显示名猜目录，也不通过建文件夹冒充创建 bot。首次登记要求调用者的 `self` 身份与项目角色匹配，当前目录是实际 bot home；后续升级使用已登记的 ID、目录和身份文件。

Orca 官方 `bot create --offer` 只提出卡片，接受后才创建。创建卡片的回执不代表安装完成。已提出的卡片不会在下一次 `apply` 重复提出；结果不明时先核对 Orca 中的卡片和 bot 列表。

## 3. 校验与使用

```powershell
node bin/matt-orca.mjs doctor --workspace "$project" --json
node bin/matt-orca.mjs plan --workspace "$project" --json
```

`doctor` 校验项目映射、角色会话配置、bot 绑定和受管文件。退出码：

| 退出码 | 含义 |
|---|---|
| 0 | `plan` 无冲突；或 `apply / doctor` 已就绪 |
| 1 | 配置错误、文件冲突或 Orca 调用失败 |
| 2 | `apply / doctor` 还有待创建、待登记、待同步、已暂停或共享约定缺失等事项 |

**日常接单**：从已登记的 bot home 运行 `node "<installer>" doctor --quick --intake --workspace "<workspaceRoot>" --json --lean`。自动使用当前 bot 的角色，合并项目计划、角色约束和文档路径。接需求加 `--pending`；前后端续接加 `--task <本端任务键>`，有交接修订必加 `--revision <handoffRevision>`。同一会话按[合并接单与精准查询](WORKFLOW_CONFIG.md#合并接单与精准查询)用 `--session` 配合 `--if-revision` 和 `--if-pending` 分别复用环境和待办，仍逐次核对当前身份、项目映射和责任仓。可选 `--guide` 返回下一步参数。升级无需重建团队，旧 Matt 的停用和项目群调整见第 5 节。

只查安装时用 `doctor --quick --workspace "<workspaceRoot>" --json`，不扫描其他 bot 分发文件、数据库绑定和前端设计工具。快速检查的 `ready` 只适用于返回的 `scope`。安装、升级、配置变化、异常或团队就绪检查仍用完整 `doctor`，不带快速接单参数。

`doctor.status` 为 `ready` 且二次预览的 `changes`、`conflicts`、`pending` 均为空时，可报告「团队已就绪」。未配置 UX Bot 或已绑定的 UX Bot 暂停不算待处理。其余待处理项说明具体角色和所需操作，完成后继续校验。在**发起安装的会话**汇报父目录、前后端仓库、`documents.agentDocs` 与 `documents.specs` 的实际路径、实际 bot 名字和绑定状态，以及 `sessions` 中实际的 worktree 设置和模型来源。

从 `doctor --json` 的 `e2e` 和 `e2eProvider` 读取验收配置，单独汇报 E2E 状态。

| 实际配置 | 初始化与回报 |
|---|---|
| `e2e: false` | 报告「E2E 已关闭」及预设执行工具。 |
| `e2e: true`，`orca` | 报告「已启用 Orca 原生浏览器验收」。执行需求用例时，按父层 `.agents/skills/matt-full-stack/references/acceptance.md` 核验业务版本。 |
| `e2e: true`，`midscene` | 首次安装或升级均按 AI 手册第 2 节准备环境，在消费父目录运行 `node .matt/runtime/run.mjs setup <前端夹具端口> <后端夹具端口>`。模型验证和隔离自测 `ENV-01` 都通过，才报告「Midscene 环境就绪」和报告位置。若缺少配置或授权，或验证失败，报告「Midscene 初始化未完成」及原因。[Midscene 环境准备](AI_SETUP.md#2-准备-midscene-运行环境) |

当前安装器同步角色说明、工作流和各角色需要的随包 Matt skills。个人记忆与连接由 Orca 维护。只有显式配置 `botSettings` 时，安装器才管理相应 bot 的模型或推理强度。

### 派单权限与命令拦截

架构师只规划与首次派单，不汇总进度或中转问题。明确的本端小改或修复可直收。用户问进度时，各 Bot 直接用 `node .matt/runtime/tasks.mjs finalize <需求ID> --brief` 查询，不定时轮询。

前后端收到实现单后按 `environment.session.implementationMode` 和本单 `next` 执行。`worker` 必须 `begin` → `prepare --for worker` → 登记启动回执，启动失败不改为 Bot 实现；`direct` 仅主会话 `start` 并自测；`auto` 默认 `start`，复杂或并行任务可在开工前选择 `begin`。`worktree: true` 仍需先核实和登记本端独立树。每键一个写入者，返修沿用原会话和原树。无论哪种方式，均由本端派独立只读 Reviewer，不能自审。

跨端先登记获批的等待项。契约发布或交付后，运行器对解阻的另一端、已开启 E2E 且就绪的普通或完整单组合定向通知，回执见 `notifications`。轻量单由本端验收。问题由发现方直接问用户或用 `node "<installer>" ask --workspace "<workspaceRoot>" --to backend --request orders/status-v1 --subject "字段含义" --body-file "<workspaceRoot>/.matt/private/messages/orders-status-v1.txt" --json` 联系责任端。消息正文先写入私有临时文件，不放在共享规格中。详见[点对点协作](templates/orca/protocol.md#点对点协作)。

Architect 只把实现单发给对应 Bot：`dispatch` → `prepare --for dispatch` → 原样使用 `recipientArgs` 发送 `handoff` → 核实后 `sent`。私聊路由已含 `--chat`、`--subject` 和 `--full`，`sent` 传 `--chat <message.to_handle>`；群内沿用原话题。只有对应 Frontend 或 Backend 能接单、建树、准备实现或审查、登记开工和交付。直收只限本端。确认未识别、责任 Bot 不可用或送达不明时保留依据、报告阻塞，不能改由架构师开工。

从 2.3.0 起，前后端的咨询、开发、返修及 Quality 的用例设计、验收按需求 ID 和 Bot ID 复用专属聊天，绑定保存在 `.matt/private/bot-chats/`。新聊天标题取 `Issue-Title`、规格一级标题或需求 ID，加上职责。Home 可咨询，不作任务聊天；直收开发也请先切到本需求专属聊天。原执行会话为 Home 或失效时先核实停写，再按 `hold`、`transfer` 交接，不自动换人。

依赖就绪后由责任端 `claim --guide`，按 `next` 继续到开工或报告阻塞。若下游本端认领后仍停在 `claimed`，上游可用 `tasks.mjs notify <上游键>` 向原会话发送一次续接提醒；不重新派单、不轮询。升级前的旧认领没有本端身份记录，须先核实原会话手动续接。

已登记工作区由运行器核对当前 Orca 会话，私聊用本机 `bot list` 的唯一 `self`、项目绑定和身份标记，群聊用当前话题成员。新任务的 `--actor` 用快速接单回执中的 `actor`；旧单已用当前 Orca 会话的裸 ID 时沿用原值。无身份不能代登记，省略 `--host orca` 也不放行。普通终端仍可安装、查账和预览模型。旧单负责人不符时先确认停写，暂停后由正确责任端会话执行 `transfer`，核对原树和交接证据再续接。

**升级后检查 Architect 的 `/hooks`。** `apply` 只在 Architect 的 bot home 为 Codex 的 `.codex/hooks.json` 或 Claude Code 的 `.claude/settings.local.json` 追加 `PreToolUse`，保留其他配置，不修改全局设置。重新打开 Architect 会话，检查并按宿主要求信任 `skills/matt-orca/matt-guard.mjs`。可让 Architect 尝试运行无副作用的 `orca orchestration worker-start --help`，应看到「Architect 只负责规划与派单」而不是 CLI 帮助。若未拦截，先核对宿主加载的项目、工具和信任状态。

`doctor --json` 中 Architect 的 `guard.status` 为 `configured` 只表示配置存在，不证明宿主已加载；`unsupported` 表示该工具没有命令拦截适配。钩子拒绝常见直接启动、代建树、派往 worker 的命令和内置子代理调用，不是操作系统沙箱，不能限制未经过该钩子的脚本、外部终端或所有文件写入。需要不可绕过的隔离时，应在宿主侧限制启动工具、账号和仓库写权限。

### 可选项目群

已有项目按第 5 节升级即可继续使用私聊。无需重新初始化或重建仍在使用的 Bot。要启用群聊，从工具包运行 `node bin/matt-orca.mjs group --workspace "$project" --json`，按 `members` 核对本机角色、暂停状态和项目绑定，`groups` 仅列包含 Architect 且成员均属于本项目的本机群。`bound` 表示已在项目登记，`defaultArchitect` 表示默认由 Architect 回复。命令不改动 Orca。

1. 在 Orca 的 Bots 里选择已有的本项目群，或用 **New group** 新建一个。选择清单中的 Architect、Frontend、Backend、Quality 和已登记的 UX。保留每个 bot 的独立身份。Worker 和 Reviewer 按任务启动。要接单的 bot 需处于可用状态。
2. 在群聊 **Replies** 中选择 `replies` 给出的 Architect 名称。发需求由 Architect 处理，专项讨论用 `@` 选择实际成员。按需求使用 **New thread**，不要把多个需求混在同一话题。群内定向消息仍可能对群成员可见，敏感资料留在授权范围内。
3. 首次接单由 bot 按 `references/protocol.md`「项目群话题」执行 `node .matt/runtime/tasks.mjs room <需求ID> --apply`。省略 `--apply` 可先预览。它只在本机 `.matt/private/orca-room.json` 记录项目、群、话题和原接单会话的对应关系。已登记的需求回原话题。已有私聊任务及待确认问题沿用原会话。
4. 拆分和 UX 等选择在原话题按问题提示回复，可先 `@` 原提问者。使用 `--via orca` 核实时只匹配该话题发给该成员的用户原话。`room <需求ID> --report` 供各成员按需生成简报，不会自行发送或登记批准。

本机适配按 Orca 1.4.310 核对。该版 CLI 没有建群或读取群消息的命令，建群、选回复人和新建话题用 Orca 界面。群聊功能通过 `ORCA_AGENT_SESSION_ID` 识别当前成员，只读本机 Orca 的 `orchestration.db` 群记录。确认时仅查原话题最近 100 条用户记录，不复制聊天历史。需要 Node 22.13+ 的 `node:sqlite` 或在 Node 22.12 开启 `--experimental-sqlite`。运行环境未提供成员标识、结构不兼容或话题成员变化无法核实时，保留原记录，排查后在原话题续接。普通私聊不依赖群数据库。

### 需求评审与本机 UX 预览

Architect 按风险分流：轻量单直接交责任端，普通单用一张 `task.md` 确认行为和用例，按需补专业意见。完整单由架构师自行调查。新多任务先按[拆分预审](templates/matt-full-stack/references/tasks.md#拆分预审)在原用户会话展示简介；确认后自行建包，再用 `delegate-review --to quality` 设计同版用例。派用例时附 `--requirement <需求ID>`。只确认拆分不授权开工。旧单不补审，升级无需修改配置。

E2E 关闭时各端登记 `not-run`，不重复派 Quality 收尾。遇到新页面或未定稿交互，Architect 按[开工前的交互选择](templates/matt-full-stack/references/ux.md)主动给选项。原私聊有对应事项时用 `choose --item <编号>` 发出选项，用户点击后直接核验事项，不要求再回复问题 ID。只有用户选先看方案，才用 `delegate-review --to design --requirement <需求ID>` 派设计：优先使用可用的 UX Bot，否则派前端 Bot 只出方案。暂停和恢复只影响新单，原负责人在原聊天续接；已有派单不会自动换人。发送回执保存在父目录 `.matt/private/review-requests/`。

原型完成或改版后，设计负责人（UX 或受托的前端）**在自己的本机 Orca 会话直接向用户送审**从自己的 bot home 执行：

```text
node "<project.json 中的 installer>" preview-ux --workspace "<workspaceRoot>" --request "<需求ID>" --json
```

此处是需求目录 ID，不带派单修订后缀。入口由共享 `prototypeEntry(root, requirementId)` 校验，不接受自填 URL。预览只在本机运行：先核对设计负责人的 `self`、绑定 ID 和实际 home，通过 `agent-context` 核验本机命令参数，再由 Orca `tab create --worktree current --focus --environment local --json` 创建可见页面；取 `result.browserPageId`，用 `goto --page <ID> --url <本地 file: URL> --environment local --json` 导航。回执 URL 与入口一致，命令才退出 0 并返回 `status: opened`、`entry`、`url`、`request` 和 `browserPageId`。命令依据：Orca 源码 `df683a9f82b9` 的 `src/cli/browser/browser-tab.ts`、`browser-nav.ts` 与 `src/shared/browser/navigation/browser-url.ts`。若客户端不支持、入口无效、页面 ID 缺失或导航失败，退出 1，按具体错误在原会话核对；不调用系统浏览器、不启动对外服务、不上传，也不把失败或打开页面当审批。

用户确认本版关键交互后才派受影响的实现任务；其余独立且获批的任务可继续。选直接做时，不派设计、不安排中途演示。父目录 `node .matt/runtime/tasks.mjs list` 可查共同账本。评审无需提交，提交、合回及清理由用户单独授权。

## 4. 模型规则

两个配置文件仍用 `version: 1`。**已安装的项目不必重新初始化或重建 bot。** 先按第 5 节升级，再只合并需要的字段。不要覆盖现有 `bots`、`projectId`、仓库映射或 `worktree`。先用 `orca agent installed --environment local --json` 查本机工具 ID；模型用对应工具实际可用的 ID。下例的 `@lead`、`@review` 需要在父目录 `.matt/private/models.json` 映射成真实模型，例如 `{"lead":"opus","review":"gpt-6-astra"}`。别名只表示模型，不会自动选择工具。

### 常驻 Bot：创建时选工具，apply 同步模型

**Windows 一键同步。** 保持本机 Orca 运行，保存 `.matt/orca.json` 的 `botSettings` 或 `.matt/private/models.json` 的别名后，双击同一项目的 `.matt/sync-orca-models.cmd`。窗口列出变更和结果，按任意键关闭。已有项目用 `matt.mjs update --host orca --apply` 取得脚本，无需重建 Bot。

从共同父目录运行 `node .matt/orca/sync-models.mjs` 可只读预览，加 `--apply` 与双击相同。脚本先核对本机绑定、工具和派单配置，**每次都重新下发**已登记 Bot 显式配置的 `model` 和 `effort`，即使上次回执相同。两项都配置时一起发送，覆盖 Orca 中对这些默认值的手动修改。删除字段只停止管理。逐个核实并显示 `bot set` 回执，出错时停止，已完成项保留。脚本不恢复暂停的 Bot、不启动 Worker、不更新技能和数据库绑定。只修改 `.matt/sessions.json` 时，新派发的 Worker 和 Reviewer 自动读取新值。

把以下 `botSettings` 字段合并到消费父目录 `.matt/orca.json` 的顶层，键名对应 `bots` 中已有的角色。没有配置的角色和字段不受管理。

```json
{
  "botSettings": {
    "architect": { "agent": "claude", "model": "@lead", "effort": "high" },
    "frontend": { "agent": "claude", "model": "sonnet" },
    "backend": { "agent": "codex", "model": "@review" }
  }
}
```

- 用本工具包的 `node bin/matt-orca.mjs plan --workspace "$project" --json` 预览。首次手动创建 Architect 时按 `bootstrap` 选择工具；其他角色由 Architect 提出的创建卡片携带设置，用户确认才创建。已发出的卡片不重发。
- 核对后运行同一命令将 `plan` 换成 `apply`，再用 `doctor` 检查。仅对已核实身份并登记的本机 bot 执行 `bot set`。已有工具不同会报告 `bot-agent`，不重建、不切换，也不把另一工具的模型写进去。保留原工具时修正或移除 `agent`，并核对模型兼容性。
- `bot list` 不返回实时模型。`bots[].lastSynced` 表示本机上次核实的 `bot set` 回执，`sync` 是待同步项。团队安装器 `matt-orca.mjs apply` 只在受管值变化时下发该 Bot 的全部受管模型参数，重复执行不重复设置。删除字段只停止管理，不重置 Orca。若实际设置与回执不一致，直接用上面的双击脚本重新下发。已有聊天是否在下一轮跟随默认设置取决于宿主和该聊天是否单独选过模型，不中断当前轮次。

### Worker 和 Reviewer：新派发时读取

编辑消费父目录 `.matt/sessions.json`。`roles.frontend`、`roles.backend` 各自支持 `implementationMode: worker|direct|auto`，省略为 `auto`。只设置 `worker` 不会自动选择经济模型，需另配 `model`，见[前后端执行模式](WORKFLOW_CONFIG.md#前后端执行模式)。以下示例让前端用 Claude Code 开发、Codex 审查，后端用 Codex 开发、Claude Code 审查。修改此文件不需要 `apply`。

```json
{
  "version": 1,
  "roles": {
    "frontend": { "implementationMode": "worker", "agent": "claude", "model": "sonnet", "worktree": true },
    "backend": {
      "implementationMode": "worker", "agent": "codex", "model": "@review", "worktree": true,
      "reviewers": {
        "standards": { "agent": "claude", "model": "sonnet" },
        "spec": { "agent": "claude", "model": "@lead", "effort": "high" }
      }
    },
    "standards": { "agent": "codex", "model": "@review", "effort": "high" },
    "spec": { "agent": "codex", "model": "@review", "effort": "high" }
  }
}
```

模型配置不改变角色权限。`architect` 仅预览规划会话信息，不提供 worker 启动参数。`standards` 和 `spec` 是两端共用的审查默认值；`roles.frontend.reviewers`、`roles.backend.reviewers` 可按轴覆盖。两轴的工具、模型、推理强度或 `worktree` 不同就分开审查，完整单始终双审。

从消费父目录预览，不会启动会话：

```powershell
node .matt/runtime/sessions.mjs ux --host orca
node .matt/runtime/sessions.mjs frontend --host orca
node .matt/runtime/sessions.mjs frontend --host orca --agent codex --model '@review' --effort high
node .matt/runtime/sessions.mjs review --tier standard --host orca --repo backend
node .matt/runtime/sessions.mjs spec --host orca --repo backend --model 'bot-default'
```

优先级为：**本次参数 → 本端对应审查轴（仅审查）→ 角色设置 → 接单 bot 的默认值**。工具改变时不沿用另一工具的模型和强度。`inherit`、`bot-default` 回到所选工具的默认值；与接单 bot 使用相同工具时可继承已同步的模型和强度。旧项目未托管 bot 模型时仍省略 `--model`。也可用 `--models <文件>` 临时替换模型映射。

Orca 运行器返回 `workerArgs` 参数数组，旧字段 `workerModelArgs` 仅供兼容，不要重复传入。无角色预览时，顶层两轴的 `botRole: null` 表示尚未选仓；实际结果看 `frontend.reviewers`、`backend.reviewers`。`tasks.mjs intake <键>`、`context <键>` 和 `complete <键>` 的 `--agent`、`--model`、`--effort` 都只覆盖派审，交付时须使用与派审相同的参数。临时覆盖实现用 `sessions.mjs <角色>`。已有 `resumeWorker` 时续接原会话，不传新启动参数；确实无法续接时按恢复指南先核实停写和交接。

`worker-start` 的 `--effort` 需要模型。不同工具的模型与强度支持不同，例如 OpenCode 只在核实过的已有工作树中支持指定模型，不支持强度。`plan` 和完整 `doctor` 对显式选择的工具检查本机安装情况，不验证账号权限或保证模型可用，以实际启动回执为准。给 bot 发送消息不能切换它的工具或模型；临时参数只用于独立会话。

### 可选：Quality 分层验收

在父目录 `.matt/sessions.json` 的 `roles` 中合并以下 `quality` 示例。先在 `.matt/private/models.json` 为 `@quality`、`@e2e` 分别映射可用的设计模型和轻量执行模型。常驻 Quality bot 的模型仍由 `botSettings.quality` 或 Orca 自身设置决定。

```json
{
  "quality": {
    "agent": "codex", "model": "@quality", "effort": "high",
    "e2e": { "agent": "codex", "model": "@e2e", "effort": "low" }
  }
}
```

`node .matt/runtime/sessions.mjs quality --host orca --e2e` 预览新批次。E2E 关闭为 `not-run`，不解析执行别名、不派单；开启但没有 `quality.e2e` 或为空对象为 `direct`，仍由原负责人验收。非空配置为 `worker`：仅普通、完整单的执行阶段启用。优先级为临时参数 → `quality.e2e` → `quality` → 同工具 bot 默认；跨工具不继承模型和强度。执行配置只支持 `agent`、`model`、`effort`，不创建工作树。不修改已运行会话、轻量单分工、E2E 开关、浏览器 provider 或 Midscene 视觉模型。升级无需改配置。

## 5. 升级与恢复

更新工具包后，先更新消费工作区工具，再运行 `plan → apply → doctor`，按第 3 节核对团队和 E2E 状态。已登记团队的配置文件升级可从普通终端进行，提出新 bot 卡片仍须架构师会话。

- **2.1 分端执行模式。** 更新运行器及 Bot 角色卡后重新打开会话。升级保留原 `sessions.json`，缺省 `auto` 沿用直接开发、按需委派；要固定派单，给相应端合并 `"implementationMode": "worker"`。`accepted` 先核实原启动状态，已有 `resumeWorker` 时续接原 Worker，不切回主会话重复实现。独立会话的模型设置不会改变主会话模型。
- **2.0 移除 Matt Bot。** 升级前先核实在途派单、未决确认和旧回执，完成或暂停相关工作，备份本机配置。`plan` 预览，`apply` 移除 `bots.matt`、`botSettings.matt` 和旧安装绑定、创建回执；不复制旧模型、权限或个人记忆。缺少 `architect` 时补默认名称。旧 `sessions.json` 的 `roles.matt` 忽略，可手动移除。保留原有专业 Bot、任务账本及历史证据。
- 在 Orca 停用旧 Matt、移出项目群、撤下其旧数据库工具并关闭旧会话，Replies 改为架构师。安装器不删除宿主 Bot 或聊天。重新打开团队会话，检查架构师 `/hooks`。旧话题继续按原需求绑定，旧用户答复不会改签；无法核实的未决项保持阻塞，不冒用旧身份或重复开工。
- `.matt/private/orca-install.json` 保存 bot ID、实际 home、受管文件摘要和卡片状态；每个 bot home 的 `.matt-orca.json` 标识其项目与角色。
- `SOUL.md` 的具体职责由 `matt-orca` 标记段和角色卡维护。首次登记和升级时，`plan` 用 `migrate-soul` 标出可识别的段外旧模板。`apply` 将与该角色历史模板完全匹配的开头缩为简短角色名，移除匹配本项目安装命令的首次登记提示和配套的默认汇报段。手写内容、`Never` 规则和 `MEMORY.md` 保留。自定义过的登记提示请自行核对。
- 技能文件和 SOUL 标记段按上次安装摘要更新，本地修改冲突时整批文件同步停止。将项目偏好放在 SOUL 标记段之外。`plan --json` 的 `conflicts[].proposed` 给出新版内容，`scope: section` 表示仅替换标记段，`file` 表示完整文件。接受新版后重新预览。
- 已停止管理的旧文件保留；清单不再把它们当作当前模板。安装器不会清理工作树、自动合并或删除 bot。
- 从 1.22 升级后，前后端 bot 各自安装 `code-review`。Quality home 中旧版安装的技能文件按上述规则保留，实际派单遵循新版角色说明。
- 同名 bot 被重建或改名，目录被移走、身份标记缺失或指向其他项目时停止。先核对真实身份并恢复相符的配置/绑定，不能仅凭同名接管。
- 卡片被拒绝而你决定重新提出：先核对该 bot 确实未创建，再只移除安装清单 `offers` 中该角色的记录，从架构师会话重新 `apply`。`unknown` 表示调用结果不明，先核对原卡片；脚本不自动重发。
- 安装用 `.matt/private/orca-install.lock` 防止并发写入。进程中断后，仅在确认锁中 PID 已结束时移除该锁，再重新预览。逐文件采用原子替换，已经完成的相同内容可在重跑时复用。

安装记录仅支持本机；复制消费项目到另一台机器时重新绑定该机器的 bot，不复制私有安装状态。`plan` 和 `doctor` 都不会启动 worker、发消息或运行 E2E。
