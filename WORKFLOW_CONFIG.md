# Matt 工作流配置与文件位置

想给团队加一条长期规则、换派单模型，或找出当前项目的验收用例，可以从下表直接定位。本文中的**父目录**指前端、后端两个 Git 仓库的共同父目录。以 `.matt/`、`.agents/`、`e2e/` 开头的路径均从这里算起；业务仓和 bot home 的路径另行标明。

| 我想查或修改什么 | 从哪里开始 |
|---|---|
| 待办、阶段交付、原需求续做、独立 GitHub 工单仓 | [需求进度与可选 GitHub Issues](#需求进度与可选-github-issues) · `.matt/workflow.json` 的 `issueTracker` |
| GitHub 改库登记、开发库别名 | [同仓改库登记](#自动同步业务摘要和同仓改库登记) · `.matt/workflow.json` 的 `issueTracker.dbChanges` |
| 共享文档放在哪个仓、给某个角色加长期规则 | [共享文档与角色约束](#共享文档与角色约束) · `.matt-docs.json`、`<agentDocs>/roles/` |
| 工单、术语、架构决策、某次需求及其模板 | [工程约定与需求规格](#工程约定与需求规格) · `<agentDocs>/`、`<specs>/` |
| 前后端仓、启动命令、业务地址、E2E 开关 | [项目映射与工作流开关](#项目映射与工作流开关) · `.matt/workspace.json`、`.matt/workflow.json` |
| 各角色推荐的模型、常驻 Bot 与新会话如何分别配置 | [模型选型与配置](#模型选型与配置) · `.matt/orca.json`、`.matt/sessions.json`、`.matt/private/models.json` |
| Worker、Reviewer 的派单优先级、审查计划、独立工作树 | [会话与工作树](#会话与工作树) · `.matt/sessions.json` |
| Orca 团队名称、仓库绑定、数据库权限 | [Orca 团队与数据库](#orca-团队与数据库) · `.matt/orca.json`、`.matt/private/database.json` |
| 前端设计约定、扫描、代码索引 | [Impeccable 与 CodeGraph](#impeccable-与-codegraph) · 前端设计资产、各业务仓的索引配置 |
| 浏览器用例、视觉模型、测试登录 | [浏览器验收](#浏览器验收) · `<任务包>/task.md`、`acceptance.md` 或父目录 `e2e/` |
| 内置工作流说明、任务历史、报告、安装清单 | [工作流说明与运行记录](#工作流说明与运行记录) · 父目录、工具包及本机 bot home |

**查看本机实际设置。** 在已初始化的共同父目录运行以下只读命令。安装前可从工具包运行 `node bin/matt.mjs docs --workspace "<父目录>"` 查找文档配置。

```powershell
node .matt/runtime/docs.mjs                  # 约定、规格、后备模板的绝对路径
node .matt/runtime/docs.mjs --role frontend  # 团队当前前端约束的路径、修订和正文
node .matt/runtime/sessions.mjs              # 通用宿主的角色、模型和工作树设置
node .matt/runtime/sessions.mjs --host orca  # Orca 派单设置，含架构师
node .matt/runtime/run.mjs plan              # E2E 开关、执行工具及已探测的设计能力
```

**Git 归属。** 团队把 `.matt-docs.json` 和共享 Markdown 提交到各文件实际所在的仓。父目录本身也有 Git 时，可一起管理父层的项目配置、工作流文件和业务用例。只有两个子仓有 Git 时，克隆子仓只能取得仓内文件，父目录的配置需要另行分发或初始化。`.matt/private/` 和 `.matt/reports/` 由父层 `.gitignore` 忽略，留在本机。

## 需求进度与可选 GitHub Issues

还没有工单仓？请先看[创建只用于记录任务的 GitHub 仓库](https://github.com/YWJ-hy/matt-Full-stack/blob/master/docs/github-issues-setup.md)（工具包内 `docs/github-issues-setup.md`）。只使用本地跟踪可跳过建仓。

**不用 GitHub 也能续做。** 在消费父目录运行 `node .matt/runtime/tasks.mjs pending` 查看本机待办索引，`resume <需求ID>` 只读汇总原交付、剩余事项和下一步。`finalize <需求ID>` 输出 `progress`，不改记录。`checkpoint <需求ID>` 预览，另加 `--apply` 保存根 `delivery.md` 或轻量/普通卡内的阶段报告与历史。业务说明、实际联调证据和 `Pending:`、`Provides:` 在受管块外维护。`progress.reminders` 依赖已有检查点；它只是候选，不自动派单或验收。

`.matt/private/requirements.json` 存本地索引、随机标识和可选工单绑定。与 `tasks.json`、`task-history/` 一起私下备份恢复，不能提交。新聊天可用同一本机记录，不要把私有历史贴入共享规格。换机先恢复并核对账本，缺记录时以原文档查证，不重新创建或凭工单恢复写入权。`requirements.lock` 是阶段写入锁，确认进程已退出才处理残留锁。

**可选跟踪只使用 GitHub.com 私有仓库。** 需求与改库登记共用工单仓，业务代码仍可留在原平台。新启用时默认包含改库登记。确认有权发送业务摘要、标签、进度评论和改库范围后，在工具包根目录运行以下命令。仅授权需求同步时，先在 `issueTracker` 中明确设置 `"dbChanges": { "enabled": false }`。通用宿主省略 `--host orca`，首次安装可把参数加到原 `init` 命令。

```powershell
node bin/matt.mjs update --workspace "<共同父目录>" --host orca --github-issues OWNER/REPO
node bin/matt.mjs update --workspace "<共同父目录>" --host orca --github-issues OWNER/REPO --apply
```

省略开关保留原值，无配置表示关闭；用 `--github-issues off` 预览并加 `--apply` 停用，不删除历史或远端单。配置保存在父目录 `.matt/workflow.json`，不要将个人仓名随项目分发。`run.mjs plan` 和 Orca 完整 `doctor` 仅检查本地配置，不代表 GitHub 已登录。启用示例：

```json
{
  "issueTracker": {
    "enabled": true,
    "provider": "github",
    "repository": "owner/repo",
    "autoSync": true,
    "progressComments": true,
    "checkDependenciesOnDelivery": true,
    "autoClose": false
  }
}
```

从 2.2.0 起只同步业务摘要。旧匿名配置（含旧版省略模式）升级时须确认外发后重新指定仓库或明确停用。旧摘要配置移除 `syncMode`，保留原有自动同步和评论选择，原来省略的开关仍关闭。安装不补传历史。原有工单按绑定更新，不另建单。

`checkDependenciesOnDelivery: false` 跳过远端下游查询，保留本地提醒。使用已登录 `github.com` 的 `gh`，需支持 `api --paginate --slurp` 并有目标仓 Issues、标签及评论权限。配置中不保存令牌。首次按随机标识分页查重，后续核对仓库、作者、编号和受管正文。由同一 GitHub 账号维护，人工说明放评论。仅在显式设置 `autoSync: false` 后使用以下手动流程：

```powershell
node .matt/runtime/tasks.mjs checkpoint orders                 # 在消费父目录先预览
node .matt/runtime/tasks.mjs checkpoint orders --apply         # 仅保存本地
node .matt/runtime/tasks.mjs issue orders                      # 联网只读，核对 payload 和依赖
node .matt/runtime/tasks.mjs issue orders --repo OWNER/REPO --apply
node .matt/runtime/tasks.mjs resume "#42"                      # 只读本地已绑定的原需求
```

保留 `autoClose: false`。关单需单独授权和当前验收通过，先 `issue orders --close` 预览，再加 `--repo OWNER/REPO --apply`。

### 自动同步业务摘要和同仓改库登记

确认仓库成员可以查看业务摘要和数据库登记、账号具备标签和评论权限后，合并以下字段到共同父目录 `.matt/workflow.json`，保留原有 `e2e` 等配置。`autoSync` 和 `progressComments` 控制需求同步和评论。`dbChanges` 可省略，默认跟随 `issueTracker.enabled`，只接受 `enabled` 和 `database`。关闭总开关同时停用两者；将 `dbChanges.enabled` 设为 `false` 则只同步需求，不同步本机改库进度。两种关闭方式均保留本机登记、人工审批和执行回执。

```json
{
  "issueTracker": {
    "enabled": true,
    "provider": "github",
    "repository": "owner/peis-tasks",
    "autoSync": true,
    "progressComments": true,
    "autoClose": false,
    "dbChanges": { "enabled": true, "database": "development" }
  }
}
```

- 先在根 `shared.md`（普通或轻量单用 `task.md`）填好可外发字段。`Issue-Title` 必填，`Issue-Type` 默认 `requirement`，可选 `bug`、`improvement`。每个 `Issue-Feature` 关联一个场景，关联任务均验收通过才勾选。进度命令用 `--issue-summary` 写一句完成范围、阻塞原因或下一步。私有证据用 `--evidence`。禁止把日志、患者资料、SQL 和密钥写进可外发字段。

```text
Issue-Title: VIP 管理
Issue-Type: requirement
Issue-Summary: 支持检索会员并维护会员档案
Issue-Feature: S1 | 查询会员
Issue-Feature: S2 | 编辑会员
```

- 任务获批、开工、进展、暂停、交付、验收、取消、应用检查点和开发库审批等事件自动触发同步。正文变化时按 `progressComments` 追加摘要。用 `is:issue is:open label:status:approval` 查待审批项，`label:db-change` 查改库登记。`issueSync.action` 为 `pending` 时核对原因，下一次事件会重试，也可执行 `checkpoint orders --apply`。预览、查询和安装不触发自动写入。
- 新单绑定成功后，根 `delivery.md` 只放链接。私有结构化进度、绑定和待同步任务随 `.matt/private/` 备份。`checkpoint orders --notes-file orders.txt` 使用 `.matt/private/orders.txt` 的完整 `Pending:`、`Integration:`、`Provides:` 列表，核对后追加 `--apply --if-revision <previewRevision>`。切勿把工单上的勾选当作验收证据。
- 旧单保留原文。按已有材料补齐可外发摘要和需要保留的业务历史，先核对已有工单，运行 `issue orders --compact` 预览，再用 `issue orders --compact --repo OWNER/REPO --apply --if-revision <previewRevision>`。同步成功才在 `.matt/private/delivery-archive/` 备份旧文并精简入口，历史私有原文不上传。轻量卡保留任务正文。
- Backend 用相对规格根的需求或任务包路径登记独立 `db-change` Issue。进度同步匹配同仓、同库、同任务和对象范围后，在需求主单列出改库单并向本人登记的改库单回链。不要给需求主单添加 `db-change` 标签。
- 升级到 2.4.0 时，安装器仅迁移一次旧配置，按原优先级保留有效开关和库别名。旧项目只启用了需求跟踪时，明确写入 `dbChanges.enabled: false`，需要时再开启。原登记仓不匹配或未启用工单仓时先核对在途登记和已交付表历史，不自动换仓、搬单或删除文件。预览后再应用，同步升级 Backend 的 Skill。

## 共享文档与角色约束

`.matt-docs.json` 可以放在父目录、前端仓或后端仓的**根目录**。`version` 当前为 `1`。`agentDocs` 和 `specs` 都相对这份文件所在目录解析，使用 `/` 分隔的相对路径。默认内容如下。

```json
{ "version": 1, "agentDocs": "docs/agents", "specs": "spec" }
```

例如项目把这份配置提交到 `backend/.matt-docs.json`，团队前端约束就放在 `backend/docs/agents/roles/frontend.md`，需求放在 `backend/spec/`。即使由前端 bot 接单，也从同一份共享文档读取。

| 查找结果 | 如何处理 |
|---|---|
| `configured` | `source` 给出采用的配置文件，`agentDocs`、`specs`、`fallbackTemplates` 给出实际目录，`defaultAdr` 给出默认架构决策目录。 |
| `ambiguous` | 多份配置指向不同目录。从工具包运行 `node bin/matt.mjs docs --workspace "<父目录>" --owner backend --apply` 选定已有的后端配置。`--owner` 也接受 `parent`、`frontend`。 |
| `unconfigured` | 输出父目录默认路径及候选线索。首次选择文档仓时用同一条 `docs --owner` 命令，先省略 `--apply` 预览，再加上它保存。自定义目录用 `--agent-docs <目录> --specs <目录>`。 |

`.matt/private/docs-location.json` 保存本机对共享配置的选择。仅在本机记录既有布局时，可在首次选择时加 `--local`。父层本地配置也能引用两个已映射子仓里的不同目录。团队要让新成员随克隆发现相同布局，应在选定的 Git 仓提交共享配置。

| 要约束的角色 | 在 `<agentDocs>/` 下编辑 | 适用工作 |
|---|---|---|
| 需求架构师 | `roles/architect.md` | 接收需求、调研、规格、拆分、首次派单与架构决定 |
| UX | `roles/ux.md` | 整个需求的页面与交互原型，不写产品实现 |
| 前端 | `roles/frontend.md` | 前端实现、返修及相应独立审查 |
| 后端 | `roles/backend.md` | 契约、后端实现、返修及相应独立审查 |
| Quality | `roles/quality.md` | 验收用例、执行与证据 |

**怎么改、生效在哪一单。** 用 `docs.mjs --role frontend` 找到 `path`，在该 Markdown 增删长期条目并随所属仓提交。比如「新增表单统一复用 FormField」放入 `roles/frontend.md`；「这次把按钮改为保存」写入本单任务卡。五份角色文件按需创建，缺失时 `revision` 和 `content` 为 `null`，角色可以照常接单。

成员拉取后，新单读取当前正文。前后端实现单在**首次认领**时把 `roleConstraints` 存入本机任务历史。用 `node .matt/runtime/tasks.mjs list <任务键>` 可查该单实际采用的修订和全文，返修和独立审查沿用这一版。升级前已经认领的旧单沿用原交接约定。其他角色把修订和正文保留在接单记录或原会话，派给 worker 时一同传递。独立发起的只审查请求读取目标仓当前角色约束。

### 合并接单与精准查询

在已初始化的共同父目录执行。原 `docs.mjs`、`run.mjs plan`、`tasks.mjs context` 等命令仍可单独使用。

```sh
node .matt/runtime/tasks.mjs intake --role architect --pending --session chat-1
node .matt/runtime/tasks.mjs intake frontend/orders --session chat-2
node .matt/runtime/tasks.mjs list --requirement orders --role frontend --active --brief
node .matt/runtime/tasks.mjs list --status held --brief
node .matt/runtime/tasks.mjs history orders --task frontend/orders --since-version 12
node .matt/runtime/tasks.mjs history orders --stage review
```

- 新单指定 `--role`，已有实现单传本端任务键，使用首次认领的固定约束。旧单缺快照时 `roleConstraints` 为 `null`，按原交接核对。`environment` 含文档位置、角色约束、与 `run.mjs plan` 一致的项目计划和适用的执行与审查配置；`task` 是本轮任务状态及文件入口。`--pending` 另取实时待办。Orca 用 `doctor --quick --intake`，不能用普通 `intake` 代替身份检查。
- 只有同一会话仍持有上轮完整 `environment` 时，才在相同命令上带 `--session <同一会话ID> --if-revision <environmentRevision>`。使用宿主的非敏感会话标识。每次重新解析并核对环境，匹配时返回 `reused: true` 并省略环境正文，不在磁盘另存缓存。任务、授权、证据、文档正文和实际代码仍按本轮核实。身份、角色、配置或版本变化后按新回执处理。无稳定会话 ID、换会话或丢失上下文时不带旧修订。
- `list` 的筛选条件取交集。`--active` 指实现未交付且未取消，包含暂停项，不代表需求是否已验收。`--status` 可选 `approved`、`claimed`、`sent`、`accepted`、`working`、`held`、`delivered`、`canceled`。新单查重仍覆盖全部记录；依赖校验不受筛选影响。
- `history` 按原顺序返回事件。`--since-version N` 只返回每个任务键版本大于 N 的事件，不是全局游标。多端进度不同应分键传 `--task` 和已读版本。`--stage implementation|test|review` 只筛显式标记的事件，不能据此断言某阶段未执行。
- `intake --role architect --pending --session <ID>` 读取全量 `pending` 和 `pendingRevision`。只在仍持有本会话完整列表时追加 `--if-pending <pendingRevision>`；按 ID 合并 `pendingDelta.added`、`updated`、`removed` 后用全表查重。若返回 `pending` 则整表替换。运行器每次查本机索引与任务版本；仅在指定会话时为每个角色保留一份 ID 与摘要（`.matt/private/pending-<角色>.json`），不保存会话 ID 或正文。环境、会话、基线不匹配或文件不可用时返回全量。丢失上下文时去掉条件参数；单独 `pending` 始终只读全量。
- `dispatch`、`claim` 成功直接给出 `handoffRevision`，责任端用 `intake <键> --revision <handoffRevision>`，Orca 在 `doctor --quick --intake` 加 `--task <键> --revision <handoffRevision>`。无论环境是否复用，都校验当前交接，核对 `task.claimId` 和 `task.handoffRevision`，无需重复运行 `handoff`。独立 worker 和 reviewer 仍分别读取同版输入。
- `handoff` 只读取交接所需状态与固定输入，不解析模型配置。实际接单、派审和 `complete` 仍要核实执行与审查计划。可在本端说明中附调查 SHA、符号和证据，作为定位线索；实现者和独立审查者仍须核对当前源码。

### 精简回执与同版交接

1.40 起无需新增配置，旧命令、默认输出、交接修订和已有账本继续有效。工具参数从对应子命令 `--help` 获取，日常不读 `.matt/runtime/` 的实现。以下简写从共同父目录运行，以 `node .matt/runtime/tasks.mjs` 开头。

- `intake`、`handoff`、`check`、`context`、`summary` 可加 `--lean`。保留固定角色正文与业务依据；`relativeFiles` 相对 `specs`，`roleScenes` 按端列场景，`sceneCases` 按场景列用例，空依赖列表可能省略。精简和完整环境的复用修订分开。需要原字段时去掉开关，不与 `--brief` 混用。
- Orca 前后端按[执行模式](#前后端执行模式)和本单 `next` 开工。`environment.session.mode: direct` 用 `start`，不返回实现 worker 启动参数；`mode: worker` 用 `begin`。返修已有 `resumeWorker` 时只续接原 worker。主会话和 worker 都按角色的 `worktree` 设置隔离，均须独立派审。
- `context <键> --view worker|review|verify` 只查本步启动、派审或验收组合，Orca 派发加 `--host orca`。不代替接单或首次交接。`intake`、`context`、`dispatch`、`claim`、`start`、`begin` 可加 `--guide` 取 `next.args` 与 `next.requires`，用真实值补齐参数，版本冲突先重查，不自动执行或重试。
- `prepare <键> --for dispatch|worker|review` 按父层 `references/claims.md` 准备同版材料，不派发。`begin --receipt` 校验已有 Orca 启动回执再登记；`complete --dry-run` 复用交付检查但不更新版本。检查不代表验收、批准或测试。
- 分档实现单按 `references/review.md` 合并同一候选的两轴报告。仍阻塞时用 `progress --stage review --revision <SHA或补丁摘要>`，重复 `--blocker <ID>` 列全阻塞，逐项 `--resolved <ID>` 关闭上轮问题。通过时直接 `complete` 并逐项 `--resolved`。`context <键> --view review` 可查上轮 `review` 的版本、证据、问题和轮次。三轮仍阻塞自动 `held`，用户明确同意后重新批准时加 `--review-extension <证据>` 仅续一轮。
- 升级无需改配置。只登记 `--stage review` 不计轮，运行器不从旧的阶段或返修记录推算轮次。在途任务先人工核对已有报告和累计轮次，已到上限就暂停，不因升级重新获得三轮。
- `node .matt/runtime/review.mjs <prepare|check|worktree|merge> --help` 分别给出补丁制备、同版复核、隔离树与合并预检入参。仅处理明确指定的文件，路径用仓内相对路径和 `/`，补丁留在 `.matt/private/reviews/`。合并检查依赖 Git 的 `merge-tree --write-tree`，不支持时使用隔离试合并。不合回、不清理用户工作树。

在共同父目录用 `node .matt/runtime/tasks.mjs` 执行以下子命令。旧索引可继续使用，原命令默认输出不变。

- `finalize <需求ID> --brief` 和 `resume <需求ID> --brief` 查看各端状态、未验证项、阻塞、联调结果和提醒，续做另列 `steps`。`progress.unpassedScenes` 只列未通过的映射场景。摘要标记 `brief: true`，需要完整场景、候选 SHA、审查或验收证据时去掉 `--brief`；摘要本身不是交付凭据。
- `checkpoint <需求ID> --brief` 同时预览各端汇总和将写入的阶段正文，无需另跑 `finalize`。确认后加 `--apply --if-revision <previewRevision>`，在锁内复核，变化则重新预览；成功读回交付文档和本地索引后返回 `readBack: true`，不重复打印正文。旧 `--apply` 仍兼容，但不比较前次预览。写入轻量或普通卡时，私有进度索引另存 `cardRevision`。只有卡片与该需求已保存快照及跟踪标识一致，交接才复用自动写入前的摘要。手改业务、授权、联调说明或进度块仍需核对，不按标题忽略整节。

- `list --brief` 查重；`context <键> --brief` 看版本、负责人、阻塞与下一步。首次接单、恢复和派审配置用完整 `context`（Orca 加 `--host orca`）。`dispatch`、`begin`、`sent`、`progress`、`complete` 等写入可附 `--brief`，仅缩短回执，不跳过校验。审计仍用 `list <键>` 或 `history <需求ID>`。
- 已认领、待派或执行中的实现单用 `handoff <键>` 取 `handoffRevision`。同角色接收方用 `handoff <键> --revision <交接修订>` 校验并取得首次认领的角色约束、批准依据和本端文档路径；已持有全文的会话复核可再加 `--brief`。只读计算，不另存规格副本。新认领或本端规格变化后旧引用失效，核对变化与批准范围后再交接。`version` 仍用于并发控制，交接修订不替代版本锁、代码或外部附件的修订。

## 工程约定与需求规格

| 实际位置 | 内容与维护人 |
|---|---|
| `<agentDocs>/issue-tracker.md` | 团队约定工单系统、项目归属、本地或远程位置及回写方式。本地 Markdown 工单可约定放在父目录 `.scratch/`。 |
| `<agentDocs>/domain.md`、`<agentDocs>/triage-labels.md` | 前者指向术语表及架构决策记录（ADR），后者供使用 triage 的项目定义标签。`domain.md` 未明确指定 ADR 目录时，使用 `defaultAdr`，即规格目录旁的 `docs/adr/`。例如规格在共同父目录的 `spec/`，前后端的 ADR 都放在共同父目录的 `docs/adr/`。 |
| 父目录 `CLAUDE.md` 或 `AGENTS.md` 的 `## Agent skills` | 旧布局的工单与领域约定入口。优先读 `CLAUDE.md`，没有再读 `AGENTS.md`。父层公共工作流说明位于 `AGENTS.md` 的 `matt-full-stack` 标记段。 |
| `<specs>/_templates/` | 团队自定义的规格模板。按文件优先使用；缺少哪份，就从 `docs.mjs` 输出的 `fallbackTemplates` 补哪份。后备位置通常是父目录 `.matt/spec-templates/`，传统布局使用父目录 `spec/_templates/`。 |

**找一项需求。** 单项需求直接用 `<specs>/<需求>/` 作任务包。拆成可独立交付的结果时，在这个目录下建 `task1/`、`task2/` 等子目录，每包从 `task.md` 进入。

| 文件 | 记录什么 |
|---|---|
| 需求根的 `shared.md`、`tasks.md` | `shared.md` 记录共用规则、场景和批准范围；多任务或分阶段时，`tasks.md` 列包入口、依赖和获批批次。 |
| 需求根的 `architecture.md`（按需） | 模块职责、协作、外部能力的版本和证据。`task.md` 按端和阶段引用；不是运行日志。 |
| 需求根的 `data-model.md`、`design/` | 多包共用一份数据设计。先讲业务目的、表的职责与关系，多表协作或状态流转用实例解释变化和取舍。改库或迁移保留一张变更概览，明细可按表和对象类别分组，明细 ID 全需求唯一；旧单表格式仍有效。简单变更只需说明原因、差异与影响。架构师在 `shared.md` 登记修订，随开工评审确认。无改库时仅按需补实体关系或引用 `design/` 中同版 ER 图。 |
| 包内 `task.md`、`frontend.md`、`backend.md` | 轻量卡记录原行为、目标和验收预期。普通单用 `standard.md` 模板写一张 `task.md`，含分端职责、业务用例、UX 判定和交付记录。完整单从 `task.md` 链接到每个接单端的实施说明。 |
| 包内 `api.md`、`acceptance.md`、`delivery.md` | 后端维护接口契约。完整单由 Quality 在评审前维护验收预期，交付时只更新当前版本、测试与审查结论、未解风险和恢复条件。普通单可按需另用 `delivery.md`。 |
| `<任务包>/delivery-sql/*.sql` | 需求根或拆出的任务包中，`delivery-sql/` 与 `delivery.md` 同级。后者记录脚本摘要和执行结果，执行回执留在本机。 |

**只读规格检查。** 用 `node .matt/runtime/tasks.mjs audit <需求ID>` 检查任意档位。正式 `check` 和 `checkpoint` 预览也会在发现问题时返回 `warnings`，不阻塞已有派单或删除文件；`check --draft` 不检查尚未完成的文档。检查覆盖内置模板名、正式分包、需求根 `ux/` 与 `design/` 附件目录、本包 `delivery-sql/*.sql`。只检查正式文档的本地文件引用、重复记录与相同长段落、已登记任务的疑似过期草案、交付单过程标题；附件内容、语义冲突和审批证据须人工核实。项目定制文件逐项确认，不自动清理。

**升级和历史。** `update` 仅更新可识别的原版模板，不重写历史需求或定制模板。交付单自动区更新当前汇总，只为交付数量变化、阶段交付和验收等重要结果记里程碑，保留已有历史。逐轮返修、审批与证据引用查 `tasks.mjs history <需求ID>`，详细报告存 `.matt/reports/`，消息临时文件存 `.matt/private/messages/`。不要在交付单粘贴私有路径、原始报告或再建 `stage-handoff.md`。

新完整功能单在 `shared.md` 用 `Coverage: v1` 和 `Split: v1` 两行启用结构检查和拆分预审。多任务先写 `tasks.md` 的 `## 拆分预案`，用 `node .matt/runtime/tasks.mjs split <需求ID>` 查看状态和简介，按父层 `.agents/skills/matt-full-stack/references/tasks.md` 确认后再建包。回执在 `.matt/private/task-splits/`，不代替业务批准。无需新增项目配置。

升级不改已有需求和定制模板。使用自定义模板的新单也须加上述两行并按父层 `.agents/skills/matt-full-stack/references/coverage.md` 填三张表；旧单不补标记或重审。`node .matt/runtime/tasks.mjs check <需求ID>` 检查分配和用例，`context <任务键>` 查看当前摘要与未就绪能力，`finalize <需求ID>` 查看实际覆盖与未登记键。校验不替代业务确认或真实联调。

新完整单正式建包后，架构师用 `node .matt/runtime/tasks.mjs check <需求ID> --draft --lean` 核对场景总数 `totalScenes`、各端去重计数 `roleCounts`、分包映射 `roleScenes` 和依赖。草案检查跳过验收用例，不生成正式回执。遇到 `mappingIncomplete` 先处理未能解析的任务包，再核对数量。拆分预审阶段不用此命令。

架构师收齐 Quality 用例后用 `check <需求ID> --lean` 正式检查。用例缺失时仍会报告已分配的场景，检查失败会阻止生成覆盖回执。加 `--session <ID>` 首次返回完整映射。仍持有已核对结果时加 `--if-revision <coverageRevision>`，每次重做结构检查，仅同会话同版且无结构错误时返回 `brief: true`、场景计数及全部未就绪依赖 `blocked`。修订覆盖本端与公共规格正文、`api.md` 及显式 `API-File`，不含交付日志，其他附件另核。变化、缺依据或 `reuseIssue` 时展开完整结果，结构错误仍以非零状态退出。需要完整结果直接去掉条件参数。

## 项目映射与工作流开关

**`.matt/workspace.json`** 由 `init` 根据 `discover` 的候选生成，随后由项目维护。`frontend`、`backend` 各有以下四个字段。工具无法唯一判定时会留 `null`，按项目实际值补齐。

| 每端字段 | 用途 |
|---|---|
| `repo` | 父目录直接下属的 Git 仓目录名，例如前端 `web`、后端 `api`。决定文档发现、派单和工作树所用的仓。 |
| `start` | 业务服务的启动命令，供环境会话核实和使用。 |
| `baseUrl` | 业务测试服务的基础地址。Midscene 用 `frontend.baseUrl` 打开前端页面。 |
| `healthUrl` | 该端的业务健康检查地址。Midscene 的 `doctor` 分别检查前端和后端。 |

**`.matt/workflow.json`** 保存项目选择。切换 E2E 或设计能力时，从工具包运行 `node bin/matt.mjs update --workspace "<父目录>"` 并带上对应参数，先预览，再加 `--apply` 同步所需文件。Orca 工作区沿用 `--host orca`。

| 字段 | 值、默认与生效范围 |
|---|---|
| `e2e.enabled` | 布尔值，开关参数 `--e2e on` 或 `--e2e off`。通用首次交互安装会询问，非交互和首次 Orca 安装默认关闭。关闭时完整功能单仍编写业务验收用例。 |
| `e2e.provider` | `orca` 使用 Orca 原生浏览器，`midscene` 使用 YAML。参数 `--e2e-provider` 可在 E2E 关闭时预选。首次 Orca 预设 `orca`。普通工作区启用 E2E 时默认 `midscene`；关闭且未选择时可无值。升级保留已保存的选择，旧版只有 `enabled: true` 时沿用 Midscene。 |
| `frontendDesign.provider`、`frontendDesign.choiceSource` | `provider` 为 `none`（默认）或 `impeccable`，通过 `--impeccable on` / `off` 设置。`choiceSource` 为 `explicit`、`default` 或 `unknown`。旧项目为 `unknown` 时用同一参数明确一次。 |
| `frontendDesign.detect`、`frontendDesign.skillDigest`、`frontendDesign.hooks` | `detect` 为 `review`（默认）或 `off`，控制前端 reviewer 的候选版本扫描。可选 `skillDigest` 用 SHA-256 摘要（64 个小写十六进制字符）锁定项目 skill 内容。`hooks` 当前仅支持 `false`。 |

## 模型选型与配置

想降低日常成本，可以先让轻量模型批量执行步骤和预期都明确的验收用例，把用例设计、失败分析和跨仓决策留给推理能力强的模型。下表是选型建议，安装器不会按任务难度自动切换模型。

| 角色与配置键 | 推荐模型类型 | 适用场景与调整时机 |
|---|---|---|
| 需求架构师 `architect` | 支持长上下文的强推理模型 | 对照两端代码和业务约束，拆分任务、设计数据模型、权衡架构方案。 |
| UX `ux` | 擅长交互设计的多模态模型 | 对照截图和设计稿制作原型。只整理文字流程时可用通用模型。 |
| 前端 `frontend` | 擅长 UI 实现的编程模型 | 对照原型还原页面时优先支持图像输入。简单文案和样式调整可用轻量编程模型。 |
| 后端 `backend` | 擅长跨文件分析的编程模型 | 常规接口开发用编程模型。涉及事务、并发或数据迁移时，优先选强推理编程模型。 |
| Quality `quality` | 强推理模型 | 设计边界用例、分析失败原因、判断联调证据是否充分。 |
| Quality 执行 worker `quality.e2e` | 工具调用稳定的轻量模型 | 按既定步骤操作浏览器、记录观察结果。遇到预期不清或结果异常时交回 Quality 判断。 |
| 规范审查 `standards` | 擅长代码审查的编程模型 | 核对团队约束、实现质量和测试。仅核对明确的规范条目时可用轻量编程模型。 |
| 需求审查 `spec` | 长上下文、强推理模型 | 对照批准范围、业务场景和实际改动，检查遗漏和行为偏差。 |

**先选配置位置。** Orca 常驻 Bot 的默认模型写在 `.matt/orca.json` 的 `botSettings.<角色>.model`。新派发的 Worker 和 Reviewer 用 `.matt/sessions.json` 的 `roles.<角色>.model`。例如 `botSettings.frontend.model` 管前端 Bot，`roles.frontend.model` 管它新建的实现会话。通用宿主只配置后者中的 `frontend`、`backend`、`standards`、`spec` 四个角色。

**Windows 快捷入口。** 保持 Orca 运行，双击 `.matt/sync-orca-models.cmd`，每次都按项目配置重新下发常驻 Bot 的模型和推理强度并显示核验结果。即使上次回执相同，也会覆盖 Orca 中手动修改的受管默认值。从共同父目录运行 `node .matt/orca/sync-models.mjs` 可先只读预览。只改 Worker 或 Reviewer 配置时，新派单自动生效。[同步范围与说明](ORCA_SETUP.md#4-模型规则)

### 前后端执行模式

仅 Orca 使用。新装 Orca 的 `.matt/sessions.json` 为两端写入 `worker`。升级不会覆盖已有配置，缺省为 `auto`。可分别设置 `roles.frontend.implementationMode` 和 `roles.backend.implementationMode`：

| 值 | 本端如何开发 |
|---|---|
| `worker` | 所有档位都用 `begin`。Bot 负责方案、协调与验收，Worker 写代码、自测和返修。启动失败先核实回执并报告，不改用 `start`。 |
| `direct` | 主会话 `start` 并自测，禁止 `begin`、`accept` 和新实现 Worker。独立审查不变。 |
| `auto` | 默认主会话 `start`，复杂或并行任务可在开工前改选 `begin`。 |

**强模型决策、经济模型编码**：在 `.matt/private/models.json` 把 `lead`、`coder` 映射为各自工具可用的模型 ID。在 `.matt/orca.json` 中将 `botSettings.frontend.model` 和 `botSettings.backend.model` 设为 `@lead` 并同步 Bot。将下列字段合并进 `.matt/sessions.json`，保留原 `worktree`、`agent` 和审查设置：

```json
{
  "roles": {
    "frontend": { "implementationMode": "worker", "model": "@coder" },
    "backend": { "implementationMode": "worker", "model": "@coder" }
  }
}
```

只开启委派不会自动降低模型成本；未指定 Worker 模型时可能继承 Bot 模型。在父目录运行 `node .matt/runtime/sessions.mjs frontend --host orca`（后端换为 `backend`）核对 `implementationMode` 和 `workerArgs`，再核对真实启动回执。`direct` 不解析闲置的实现模型。改 `sessions.json` 不需同步 Bot。

已有任务以 `intake` 的 `environment.session.implementationMode`（本单有效策略）、`mode`（本次路径）和 `task.next` 为准。接单或开工后改配置不换执行者，返修沿用原会话、原树；确实无法续接时先核实停写、暂停并 `transfer`，再按新策略接单。运行器约束工作流命令，不是文件系统写入沙箱。

### 示例：Quality 设计用例，轻量模型执行

以下示例适用于 Orca。把字段合并到已有文件，保留其他角色、仓库和工作树设置。假设 Quality 和执行 worker 使用同一工具。

1. 在本机 `.matt/private/models.json` 中定义两个别名。把尖括号内的占位符连同尖括号换成该工具可用的模型 ID。别名键不带 `@`，引用时加 `@`。

   ```json
   { "reasoning": "<强推理模型ID>", "light": "<轻量模型ID>" }
   ```

2. 在 `.matt/orca.json` 中设置常驻 Quality Bot 的默认模型。从工具包根目录运行 `node bin/matt-orca.mjs plan --workspace "<父目录>"` 预览，核对后将 `plan` 换成 `apply` 同步，再用 `doctor` 检查。

   ```json
   { "botSettings": { "quality": { "model": "@reasoning" } } }
   ```

3. 在 `.matt/sessions.json` 中给新建的 Quality worker 选强推理模型，单独给批量执行用的 `e2e` worker 选轻量模型。新派单时读取这些设置。

   ```json
   {
     "roles": {
       "quality": {
         "model": "@reasoning",
         "e2e": { "model": "@light" }
       }
     }
   }
   ```

在共同父目录运行 `node .matt/runtime/sessions.mjs quality --host orca --e2e` 预览执行计划。`mode` 为 `worker` 时核对 `workerArgs` 中的模型 ID。`not-run` 表示 E2E 已关闭，`direct` 表示未单独配置执行 worker，由原负责人验收。分层执行只适用于普通单和完整单，轻量单仍由接单方验收。Midscene 的视觉模型在[浏览器验收](#浏览器验收)中单独配置。

## 会话与工作树

`.matt/sessions.json` 由首次安装生成，`version` 为 `1`。在 `roles.<角色>` 下设置 `model` 和 `worktree`，新派单时读取。通用宿主支持 `frontend`、`backend`、`standards`（规范审查）、`spec`（需求审查）；Orca 还支持 `architect`、`ux` 和 `quality` 的会话设置，架构师不提供 worker 启动参数。两审查轴均使用被审端的团队约束。Orca 可在 `roles.frontend.reviewers` 或 `roles.backend.reviewers` 下按 `standards`、`spec` 覆盖共用设置，见[跨工具派单示例](ORCA_SETUP.md#4-模型规则)。

| 设置 | 通用宿主 | Orca |
|---|---|---|
| `agent`、`effort` | 不传给通用宿主。 | 工具 ID 和推理强度。本次 `--agent`、`--effort` 优先；换工具不带入其他工具的模型和强度。Worker 强度需要可解析的模型。 |
| `model` | 缺省为 `inherit`，也可填本工具的模型 ID 或 `@别名`。 | 本次 `--model` 优先于角色设置。缺省、`inherit` 或 `bot-default` 使用同工具接单 bot 上次同步的默认模型；无托管模型时省略模型参数。 |
| `worktree` | 布尔值。首次模板四个角色均为 `false`。 | 首次 Orca 模板前后端为 `true`，审查为 `false`。已有会话文件由项目维护；省略字段时为 `false`。 |
| 别名映射 | 两种宿主都从本机 `.matt/private/models.json` 查找，例如 `@review` 对应 JSON 中的 `review` 键，值填实际模型 ID。 | 可用 `--models <映射文件>` 临时改用另一份；相对路径从父目录解析。 |

从父目录运行 `node .matt/runtime/sessions.mjs review --tier standard --host orca --repo backend` 查看后端两轴审查计划。`fast` 和 `standard` 在两轴配置兼容时合并为一位独立 reviewer；`full`、未指定档位、`--dual` 强制双审。通用宿主去掉 `--host orca --repo backend`。启用独立工作树时，用 `node .matt/runtime/sessions.mjs frontend --worktree-base` 查起点和合回目标。本次可指定 `--target-branch`、`--start-sha` 或可重复的 `--requires-sha`。工作树由宿主创建，任务阶段和返修续用原树。

## Orca 团队与数据库

| 位置 | 配置与使用方式 |
|---|---|
| 父目录 `.matt/orca.json` | 首次 Orca `apply` 生成。`version: 1`，`projectId` 默认从父目录名和路径摘要生成。`bots` 将架构师、前端、后端和 Quality 映射到不同 bot 名；`bots.ux` 可选。自定义名字宜在创建前完成；项目 ID 最长 24、bot 名最长 40 字符，使用小写字母、数字和连字符。 |
| 同文件 `botSettings.<角色>` | 可选 `agent`、`model`、`effort`。工具仅用于创建，已有工具不匹配时安装器提示并跳过该 bot 的模型同步；团队安装器在受管值变化时一起下发已配置的模型和强度，双击脚本每次重新下发。移除配置后停止管理，不重置 Orca。 |
| 同文件 `repos.frontend`、`repos.backend` | 默认为 `null`，按 `workspace.json` 的仓路径发现。本机若有多个 Orca 项目指向同一仓，用 `orca repo list --json` 核实后填 `id:<项目ID>`。 |
| 本机环境 `ORCA_CLI_COMMAND` | 指定 Orca 原生可执行文件。未指定时，如设置了 `ORCA_DEV_REPO_ROOT` 则用 `orca-dev`，其余环境中 Linux 用 `orca-ide`，其他平台用 `orca`。 |
| 本机 `~/.orca/bots/<实际目录>/` | 实际 home 由登记或 `doctor --json` 给出。`.matt-orca.json` 记录身份；`skills/matt-orca/project.json` 记录本 bot 的角色、父目录、协作者、仓库和文档路径。未托管的默认值、个人记忆与连接由 Orca 管理。 |
| Architect home 的 `.codex/hooks.json` 或 `.claude/settings.local.json` | 对应工具的 `PreToolUse` 调用 `skills/matt-orca/matt-guard.mjs`，阻止架构师直接启动 worker。只配置 Architect，升级后核对宿主信任，见[派单权限与命令拦截](ORCA_SETUP.md#派单权限与命令拦截)。 |

**GitHub 改库登记。** 只用[同仓配置](#自动同步业务摘要和同仓改库登记)，共用开发库的成员保持 `database` 别名一致（默认 `development`）。每次操作重新读取；`plan --json` 和完整 `doctor --json` 在 `database.githubRegistry` 显示生效路径和设置。报错时先修正，不回退到旧配置。

**可选 PostgreSQL。** 首次 Orca `apply` 在父目录创建 `.matt/private/database.json`，`version` 为 `1`，以下三项初始都是空字符串。连接 URL 仅在本机填写。

| 字段 | 使用者与用途 |
|---|---|
| `connectionString` | Backend 查询表与字段，使用只读账号。 |
| `qualityTestConnectionString` | Quality 查询测试库结构，使用单独的测试库只读连接。 |
| `developmentWriteConnectionString` | Backend 通过 `confirm_dev_sql` 发起人工确认，Backend 通过 `apply_dev_sql` 执行获准的开发 SQL。URL 需明确账号、主机、库名，可带端口和 `sslmode`。 |

新增或清空连接后，在工具包运行 `node bin/matt-orca.mjs apply --workspace "<父目录>"` 同步 `matt_db_schema` 绑定，再用 `node bin/matt-orca.mjs doctor --workspace "<父目录>" --json` 查 `database` 和角色状态。单纯更换密码，下次工具调用读取新值。

## Impeccable 与 CodeGraph

| 位置 | 作用与维护方式 |
|---|---|
| 前端仓 `.agents/skills/impeccable/` | 明确启用时复用已有 skill，缺少则用固定版本的安装 CLI 补装。`run.mjs plan` 可查看实际路径、版本和目录摘要；worker 在本任务工作树读取上下文。 |
| 前端仓 `PRODUCT.md`、`DESIGN.md`、`.impeccable/design.json` | 产品和视觉规范由前端项目维护。静态探测依次检查仓根、`.agents/context/`、`docs/`，采用首个包含产品或设计文档的目录；实际任务按目标页面解析。 |
| 前端仓 `.impeccable/config.json`、`.impeccable/config.local.json`、`.codex/hooks.json` | 前者存项目设计偏好，例如明确要求保存的 `comp-first` / `code-first`。本地配置和已有 hook 由前端项目及宿主管理。Matt 记录候选版本的设计配置摘要，安装时使用 `--no-hooks`。 |
| 前端仓或后端仓 `codegraph.json`、`.codegraph/` | CodeGraph 按仓启用。各仓分别执行 `codegraph status --json .` 查看状态，选中的新仓在仓根用 `codegraph init --yes .` 建索引。在独立工作树内按 `sessions.mjs` 输出的 `worktreeSetup.argv` 初始化或同步本树索引。 |
| 本机环境 `CODEGRAPH_DIR` | 覆盖默认索引目录名 `.codegraph`，工作树脚本要求本地单层目录名。脚本也向 CLI 传递已设置的 `CODEGRAPH_TELEMETRY`、`DO_NOT_TRACK`、`CODEGRAPH_NO_DAEMON`。团队可共享仓内配置，索引在各 checkout 本地生成。 |

`tasks.mjs prepare --for worker|review` 和指定角色的 `sessions.mjs` 在 `instruction` 中直接给出 CodeGraph 指令。复用接单或 `context` 时，执行方取 `session.instruction`，每位 reviewer 取 `reviewInstruction`。派发者把原文放进启动或续接消息，只传一次。架构调查和审查只查与目标版本一致的现成索引，不初始化或同步。未启用、索引不可用或结果不足时用 `rg` 和源码核实。

已初始化的项目沿用原配置。更新父层运行器和 Orca 角色技能后，新派及返修消息会带上指令。升级不会自动启用 CodeGraph、修改已有索引或重启 worker。

## 浏览器验收

**Orca 可选分层**：[配置 Quality 执行模型](ORCA_SETUP.md#可选quality-分层验收)后，Quality 负责设计、异常分析与复杂判断，新 worker 按包批量执行。未配置保持原流程。父目录 `node .matt/runtime/tasks.mjs e2e-prepare|e2e-record|e2e-summary --help` 分别查询用例提取、单例记录、报告汇总的入参。脚本只准备和核验记录，不启动浏览器、派发会话或替代业务判断；`--real` 是执行者对真实验证的确认，不是脚本自动验证了页面语义。执行细则见父层 `references/acceptance.md`。

**Orca 原生浏览器**按档位取用例。轻量单由接单方按 `task.md` 执行，普通和完整单由 Quality 分别按 `task.md` 和 `acceptance.md` 执行。用例随 `<specs>` 所在仓提交，脱敏结论写入 `delivery.md` 或任务卡。

**Midscene** 从共同父目录读取下表文件。任务包中用任务卡或 `acceptance.md` 的用例 ID 关联 YAML 和 case 名。即使 `specs` 设在后端仓，业务 YAML 的位置仍是父目录 `e2e/cases/`。

| 位置 | 说明 |
|---|---|
| `e2e/matt.config.mjs` | 项目测试入口，连接 `session` 和 `prepare`。默认项目工厂 `.matt/runtime/project.mjs` 提供 Chromium、业务节点与 YAML 发现规则，默认串行运行文件；项目可通过 `nodes` 追加节点。 |
| `e2e/login.mjs`、`.matt/private/state.json` | 项目在前者导出浏览器上下文选项 `session` 和每个 YAML 执行一次的 `prepare({ page, context, workspace })`。本机登录态可通过 `session.storageState` 指向后者，真实凭据只存本机。 |
| `e2e/cases/**/*.{yaml,yml}` | 业务用例，用 `cases` 和 `steps` 编写。父目录在 Git 中时可提交 YAML 与无凭据的登录适配。用 `node .matt/runtime/run.mjs test` 执行全部，或在 `test` 后指定其中一份。 |
| `.matt/model.env.example` → `.matt/private/model.env` | 前者是模板，后者是本机视觉模型配置。必填 `MIDSCENE_MODEL_BASE_URL`、`MIDSCENE_MODEL_NAME`、`MIDSCENE_MODEL_FAMILY`、`MIDSCENE_MODEL_API_KEY`。也接受 `MIDSCENE_{PLANNING,INSIGHT,LOCATE}_MODEL_*` 等模型专用设置。`node .matt/runtime/run.mjs model-config` 离线检查必填项，只报告缺项。 |
| `.matt/runtime/selftest/`、两端的测试夹具 | 隔离自测配置和用例随工具安装。`setup <前端端口> <后端端口>` 接收本次夹具端口；业务服务地址仍从 `workspace.json` 读取。 |
| `.matt/reports/` | 本机保存业务运行的 `<运行ID>/receipt.json`、HTML 及 `selftest-*/`。回执记录本地 checkout 状态，交付时另核实实际运行的前后端版本。 |

## 工作流说明与运行记录

| 想查看什么 | 安装后的位置 | 工具包中的来源或查询方式 |
|---|---|---|
| 配置手册、安装与升级步骤 | `.matt/WORKFLOW_CONFIG.md`、`.matt/AI_SETUP.md`、`.matt/ORCA_SETUP.md` | 工具包根目录的同名文件。参见[通用安装指南](AI_SETUP.md)和 [Orca 安装指南](ORCA_SETUP.md)。 |
| 父会话职责与派单说明 | `.agents/skills/matt-full-stack/SKILL.md` 及同目录 `references/` | `templates/matt-full-stack/`。按阶段读 `tasks.md` 分流、`full.md` 完整评审、`adr.md` 架构决策、`diagnosis.md` 排障、`issues.md` 工单、`dispatch.md` 派发、`claims.md` 认领与交接、`recovery.md` 恢复与收尾、`review.md` 审查、`worktrees.md` 合回、`acceptance.md` 验收、`ux.md` 交互选择、`frontend-design.md` 前端设计工具。 |
| Orca 内置角色、协作协议及随包技能 | bot home 的 `SOUL.md` 中 `matt-orca` 标记段、`skills/matt-orca/{SKILL.md,role.md,references/protocol.md}`、`skills/<技能名>/` | `templates/orca/team.json` 的 `title` 用于创建卡片和简短定位，`purpose` 写入受管职责。旧模板迁移见[升级与恢复](ORCA_SETUP.md#5-升级与恢复)。`templates/orca/roles/` 定义职责，`templates/orca/protocol.md` 定义交接，随包技能来自 `vendor/mattpocock/`。团队长期附加规则写在 `<agentDocs>/roles/`。 |
| 派单、返修、设计答复及需求时间线 | `.matt/private/tasks.json` 为索引，`.matt/private/task-history/` 为按需求分开的历史 | `node .matt/runtime/tasks.mjs context <键>` 查本单和下一步（Orca 加 `--host orca`）。`list` 查重，`summary` 看进度，`history <需求ID>` 查时间线，`finalize <需求ID>` 只读汇总交付、验收、合回与已记录的阶段用时、Agent 和返修次数，统计口径见 `references/recovery.md`。团队通过 Git 共享规格和脱敏结论。 |
| 个人多任务改库登记 | `.matt/private/db-changes/<任务ID>.json` | 同一父工作区跨会话共享，保留在本机。子包或特殊任务名使用文件名摘要。`list_dev_changes` 可按原任务名查看。跨工作区在同一 GitHub 仓库按库别名跨任务 Issue 核对顺序和交付结果。 |
| 委派记录、数据库确认、设计扫描证据 | `.matt/private/review-requests/`、`.matt/private/development-sql/`、`.matt/reports/design-*/` | 依次存储 Orca 评审前委派回执、开发 SQL 确认与执行回执、前端审查扫描证据。 |
| 安装版本、升级冲突及本机绑定 | `.matt/manifest.json`、`.matt/private/orca-install.json` | 前者记录工具版本和受管文件摘要；后者记录本机 bot ID、实际 home、受管文件与卡片状态。通用 `update` 和 Orca `plan` 可预览差异。 |
| 受管文件、忽略规则与锁 | `.matt/runtime/`、父层 `AGENTS.md` 和 `.gitignore` 的标记段；`.matt/install.lock`、`.matt/private/orca-install.lock`、`.matt/private/tasks.lock` | 工具包 `src/release.mjs` 定义安装清单，`templates/runtime/`、`templates/instructions.md`、`templates/ignores.txt` 提供对应内容。锁由运行时维护。父层忽略规则另覆盖运行依赖、`midscene_run/` 及生成的节点清单。 |
