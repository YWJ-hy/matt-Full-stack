# Matt 工作流配置与文件位置

想给团队加一条长期规则、换派单模型，或找出当前项目的验收用例，可以从下表直接定位。本文中的**父目录**指前端、后端两个 Git 仓库的共同父目录。以 `.matt/`、`.agents/`、`e2e/` 开头的路径均从这里算起；业务仓路径另行标明。

| 我想查或修改什么 | 从哪里开始 |
|---|---|
| 待办、阶段交付、原需求续做、独立 GitHub 工单仓 | [需求进度与可选 GitHub Issues](#需求进度与可选-github-issues) · `.matt/workflow.json` 的 `issueTracker` |
| GitHub 改库登记、开发库别名 | [同仓改库登记](#自动同步业务摘要和同仓改库登记) · `.matt/workflow.json` 的 `issueTracker.dbChanges` |
| 共享文档放在哪个仓、给某个角色加长期规则 | [共享文档与角色约束](#共享文档与角色约束) · `.matt-docs.json`、`<agentDocs>/roles/` |
| 工单、术语、架构决策、某次需求及其模板 | [工程约定与需求规格](#工程约定与需求规格) · `<agentDocs>/`、`<specs>/` |
| 前后端仓、启动命令、业务地址、E2E 开关 | [项目映射与工作流开关](#项目映射与工作流开关) · `.matt/workspace.json`、`.matt/workflow.json` |
| 各角色推荐的模型和新会话配置 | [模型选型与配置](#模型选型与配置) · `.matt/sessions.json`、`.matt/private/models.json` |
| Worker、Reviewer 的派单优先级、审查计划、独立工作树 | [会话与工作树](#会话与工作树) · `.matt/sessions.json` |
| 代码索引 | [CodeGraph](#codegraph) · 各业务仓的索引配置 |
| 浏览器用例、视觉模型、测试登录 | [浏览器验收](#浏览器验收) · `<任务包>/task.md`、`acceptance.md` 或父目录 `e2e/` |
| 内置工作流说明、任务历史、报告、安装清单 | [工作流说明与运行记录](#工作流说明与运行记录) · 父目录与工具包 |

**查看本机实际设置。** 在已初始化的共同父目录运行以下只读命令。安装前可从工具包运行 `node bin/matt.mjs docs --workspace "<父目录>"` 查找文档配置。

```powershell
node .matt/runtime/docs.mjs                  # 约定、规格、后备模板的绝对路径
node .matt/runtime/docs.mjs --role frontend  # 团队当前前端约束的路径、修订和正文
node .matt/runtime/sessions.mjs              # 通用宿主的角色、模型和工作树设置
node .matt/runtime/run.mjs plan              # E2E 开关、执行工具及已探测的设计能力
```

**Git 归属。** 团队把 `.matt-docs.json` 和共享 Markdown 提交到各文件实际所在的仓。父目录本身也有 Git 时，可一起管理父层的项目配置、工作流文件和业务用例。只有两个子仓有 Git 时，克隆子仓只能取得仓内文件，父目录的配置需要另行分发或初始化。`.matt/private/` 和 `.matt/reports/` 由父层 `.gitignore` 忽略，留在本机。

## 需求进度与可选 GitHub Issues

还没有工单仓？请先看[创建只用于记录任务的 GitHub 仓库](https://github.com/YWJ-hy/matt-Full-stack/blob/master/docs/github-issues-setup.md)（工具包内 `docs/github-issues-setup.md`）。只使用本地跟踪可跳过建仓。

**不用 GitHub 也能续做。** 在消费父目录运行 `node .matt/runtime/tasks.mjs pending` 查看本机待办索引，`resume <需求ID>` 只读汇总原交付、剩余事项和下一步。`finalize <需求ID>` 输出 `progress`，不改记录。`checkpoint <需求ID>` 预览，另加 `--apply` 保存根 `delivery.md` 或轻量/普通卡内的阶段报告与历史。业务说明、实际联调证据和 `Pending:`、`Provides:` 在受管块外维护。`progress.reminders` 依赖已有检查点；它只是候选，不自动派单或验收。

`.matt/private/requirements.json` 存本地索引、随机标识和可选工单绑定。与 `tasks.json`、`task-history/` 一起私下备份恢复，不能提交。新聊天可用同一本机记录，不要把私有历史贴入共享规格。换机先恢复并核对账本，缺记录时以原文档查证，不重新创建或凭工单恢复写入权。`requirements.lock` 是阶段写入锁，确认进程已退出才处理残留锁。

**可选跟踪只使用 GitHub.com 私有仓库。** 需求与改库登记共用工单仓，业务代码仍可留在原平台。新启用时默认包含改库登记。确认有权发送业务摘要、标签、进度评论和改库范围后，在工具包根目录运行以下命令。仅授权需求同步时，先在 `issueTracker` 中明确设置 `"dbChanges": { "enabled": false }`。首次安装可把参数加到原 `init` 命令。

```powershell
node bin/matt.mjs update --workspace "<共同父目录>" --github-issues OWNER/REPO
node bin/matt.mjs update --workspace "<共同父目录>" --github-issues OWNER/REPO --apply
```

省略开关保留原值，无配置表示关闭；用 `--github-issues off` 预览并加 `--apply` 停用，不删除历史或远端单。配置保存在父目录 `.matt/workflow.json`，不要将个人仓名随项目分发。`run.mjs plan` 仅检查本地配置，不代表 GitHub 已登录。启用示例：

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
| 前端 | `roles/frontend.md` | 前端实现、返修及相应独立审查 |
| 后端 | `roles/backend.md` | 契约、后端实现、返修及相应独立审查 |
| Quality | `roles/quality.md` | 验收用例、执行与证据 |

**怎么改、生效在哪一单。** 用 `docs.mjs --role frontend` 找到 `path`，在该 Markdown 增删长期条目并随所属仓提交。比如「新增表单统一复用 FormField」放入 `roles/frontend.md`；「这次把按钮改为保存」写入本单任务卡。四份角色文件按需创建，缺失时 `revision` 和 `content` 为 `null`，角色可以照常接单。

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

- 新单指定 `--role`，已有实现单传本端任务键，使用首次认领的固定约束。旧单缺快照时 `roleConstraints` 为 `null`，按原交接核对。`environment` 含文档位置、角色约束、与 `run.mjs plan` 一致的项目计划和适用的执行与审查配置；`task` 是本轮任务状态及文件入口。`--pending` 另取实时待办。
- 只有同一会话仍持有上轮完整 `environment` 时，才在相同命令上带 `--session <同一会话ID> --if-revision <environmentRevision>`。使用宿主的非敏感会话标识。每次重新解析并核对环境，匹配时返回 `reused: true` 并省略环境正文，不在磁盘另存缓存。任务、授权、证据、文档正文和实际代码仍按本轮核实。身份、角色、配置或版本变化后按新回执处理。无稳定会话 ID、换会话或丢失上下文时不带旧修订。
- `list` 的筛选条件取交集。`--active` 指实现未交付且未取消，包含暂停项，不代表需求是否已验收。`--status` 可选 `approved`、`claimed`、`sent`、`accepted`、`working`、`held`、`delivered`、`canceled`。新单查重仍覆盖全部记录；依赖校验不受筛选影响。
- `history` 按原顺序返回事件。`--since-version N` 只返回每个任务键版本大于 N 的事件，不是全局游标。多端进度不同应分键传 `--task` 和已读版本。`--stage implementation|test|review` 只筛显式标记的事件，不能据此断言某阶段未执行。
- `intake --role architect --pending --session <ID>` 读取全量 `pending` 和 `pendingRevision`。只在仍持有本会话完整列表时追加 `--if-pending <pendingRevision>`；按 ID 合并 `pendingDelta.added`、`updated`、`removed` 后用全表查重。若返回 `pending` 则整表替换。运行器每次查本机索引与任务版本；仅在指定会话时为每个角色保留一份 ID 与摘要（`.matt/private/pending-<角色>.json`），不保存会话 ID 或正文。环境、会话、基线不匹配或文件不可用时返回全量。丢失上下文时去掉条件参数；单独 `pending` 始终只读全量。
- `dispatch`、`claim` 成功直接给出 `handoffRevision`，责任端用 `intake <键> --revision <handoffRevision>`。无论环境是否复用，都校验当前交接，核对 `task.claimId` 和 `task.handoffRevision`，无需重复运行 `handoff`。独立 worker 和 reviewer 仍分别读取同版输入。
- `handoff` 只读取交接所需状态与固定输入，不解析模型配置。实际接单、派审和 `complete` 仍要核实执行与审查计划。可在本端说明中附调查 SHA、符号和证据，作为定位线索；实现者和独立审查者仍须核对当前源码。

### 精简回执与同版交接

2.6 起，`intake <键>`、`handoff <键>` 在带 `--revision` 和 `--session` 时返回 `taskRevision`。同会话保有完整结果，再查同一命令可带 `--if-task <taskRevision>`（`intake` 还需 `--if-revision <environmentRevision>`）。`taskReused:true` 只更新任务键、版本、状态、认领、交接修订和下一步；否则替换任务内容。交接过期仍报错。丢失上下文、换执行者、换审查轮次都重新取全文，不在磁盘缓存正文。

可选的精简格式（旧命令保持原样，不需要修改模型或配置）：

```sh
node .matt/runtime/tasks.mjs intake frontend/orders --revision <handoffRevision> --lean --delta --session <ID>
node .matt/runtime/tasks.mjs intake frontend/orders --revision <handoffRevision> --lean --delta --session <ID> --if-revision <environmentRevision> --if-task <taskRevision>
node .matt/runtime/tasks.mjs rules frontend
node .matt/runtime/tasks.mjs checkpoint orders --apply --if-revision <previewRevision> --ack
```

- `intake --lean --delta --session <ID>` 首次不传条件修订。`environment.documents` 中 `specs`、`agentDocs`、`defaultAdr`、`fallbackTemplates` 相对同对象的绝对目录 `relativeTo`，不要按当前子仓解析；`relativeFiles` 相对解析后的 `specs`。`roleConstraints.path` 仍为绝对路径。角色接单也可用此格式，带键必须有 `--revision`。
- 分别按 `reused`、`taskReused` 复用环境和任务，未命中就整份替换。此格式命中任务时，除通常的实时字段外，**还要替换** `lastReceipt`（含 null）；返回 `readiness.contract` 时整体替换这一项，不覆盖其余 `readiness`。每次仍检查交接、授权、依赖、来源、契约和实际计划。只有回执和契约确认状态可独立刷新，契约内容变化不能凭旧回执继续。
- 仅限同一执行者、角色、模型、强度和会话持续持有完整原文。运行器核对解析到的执行与审查配置、认领、执行者、审查轮次和交接修订；`inherit` 背后的实际模型、宿主上下文是否压缩不能由 CLI 判断。宿主变更、重启或无法确认时去掉所有 `--if-*` 重新读。同版固定原文、角色约束、契约和用例仍必读；新 worker 和每轮独立 reviewer 各自全量交接，不复用父会话或前一人结果。
- `start|begin|progress|complete|verify` 的 `--ack` 替代 `--brief`，仅在已核对完整材料且不需参数提示时使用。保留任务键、版本、状态、现有认领、树、下一步、阻塞、审查、同步和撤销结果；`verify` 明示登记的结果。`checkpoint` 只有确认同版预览（`--apply --if-revision`）时可用，复用已核对的预览正文和明细，仍须核对 `readBack`、`current`、阶段、提醒和异常。不与 `--brief`、`--guide`、`--dry-run` 混用。不得为切换格式重放写命令，存疑用只读查询核对。
- `rules intake` 取规格目录、风险分流和普通单原文，已有设计、数据影响、风险不明或完整单另读 `references/tasks.md` 全文。`rules frontend|backend` 取派单公共、本端及修复段落；双端读 `dispatch.md` 全文。`rules design|team` 分别取 T3 团队设计或执行阶段，均含通用规则和中断撤销。指南按原文输出，链接相对 `.agents/skills/matt-full-stack/references/`；章节不匹配退回全文，缺文件则停止。不能代替业务依据、独立审查或审批。
- T3 独立 Quality 设计和工程开工分阶段确认。用户在原会话自然回复，架构师结合提案核实语义并登记原消息。首次绑定自动回查较早消息，重复绑定仅复用同一活动团队已核验的对应授权，仍检查会话、项目映射、任务修订和权限。无法核实则暂停排查，不用固定口令或弹窗兜底。开发库执行 SQL 的一次性人工审批不变。

T3 MCP 不传 `view` 保留原格式。`get_context` / `get_acceptance_status` 首次用 `view:full`，之后同一调用方、同一工具、持有完整结果时用 `view:delta` 和 `ifRevision`（上次 `contextRevision`）。全量整份替换；增量按顶层字段覆盖，null 删除，`incoming` 只看本次，保留未返回的组，审批、身份或绑定不匹配不复用。每次检查实时授权和交接。`brief` 只看概况，不作为增量基线。变更工具显式用 `view:brief` 缩短回执；异常保留详情，切换返回格式不改变幂等键或原始事件。

1.40 起无需新增配置，旧命令、默认输出、交接修订和已有账本继续有效。工具参数从对应子命令 `--help` 获取，日常不读 `.matt/runtime/` 的实现。以下简写从共同父目录运行，以 `node .matt/runtime/tasks.mjs` 开头。

- `intake`、`handoff`、`check`、`context`、`summary` 可加 `--lean`。保留固定角色正文与业务依据；`relativeFiles` 相对 `specs`，`roleScenes` 按端列场景，`sceneCases` 按场景列用例，空依赖列表可能省略。精简和完整环境的复用修订分开。需要原字段时去掉开关，不与 `--brief` 混用。
- `context <键> --view worker|review|verify` 只查本步启动、派审或验收组合。不代替接单或首次交接。`intake`、`context`、`dispatch`、`claim`、`start`、`begin` 可加 `--guide` 取 `next.args` 与 `next.requires`，用真实值补齐参数，版本冲突先重查，不自动执行或重试。
- `prepare <键> --for dispatch|worker|review` 按父层 `references/claims.md` 准备同版材料，不派发。`complete --dry-run` 复用交付检查但不更新版本。检查不代表验收、批准或测试。
- 分档实现单按 `references/review.md` 合并同一候选的两轴报告。仍阻塞时用 `progress --stage review --revision <SHA或补丁摘要>`，重复 `--blocker <ID>` 列全阻塞，逐项 `--resolved <ID>` 关闭上轮问题。通过时直接 `complete` 并逐项 `--resolved`。`context <键> --view review` 可查上轮 `review` 的版本、证据、问题和轮次。三轮仍阻塞自动 `held`，用户明确同意后重新批准时加 `--review-extension <证据>` 仅续一轮。
- 升级无需改配置。只登记 `--stage review` 不计轮，运行器不从旧的阶段或返修记录推算轮次。在途任务先人工核对已有报告和累计轮次，已到上限就暂停，不因升级重新获得三轮。
- `node .matt/runtime/review.mjs <prepare|check|diff|worktree|merge> --help` 分别给出补丁制备、同版复核、版本差异、隔离树与合并预检入参。补丁和回执留在 `.matt/private/reviews/`。T3 `prepare --for review --input <完整SHA或补丁revision>` 给出 `task.reviewScope`。上轮阻塞报告按 `references/review.md` 保留 `key`、`revision`、`basis` 和 `blockers`。变更基线、目标或配置、旧单缺资料和不可比较的差异均提示全审，不重置轮次。合并检查依赖 Git 的 `merge-tree --write-tree`，不支持时使用隔离试合并。不合回、不清理用户工作树。

在共同父目录用 `node .matt/runtime/tasks.mjs` 执行以下子命令。旧索引可继续使用，原命令默认输出不变。

- `finalize <需求ID> --brief` 和 `resume <需求ID> --brief` 查看各端状态、未验证项、阻塞、联调结果和提醒，续做另列 `steps`。`progress.unpassedScenes` 只列未通过的映射场景。摘要标记 `brief: true`，需要完整场景、候选 SHA、审查或验收证据时去掉 `--brief`；摘要本身不是交付凭据。
- `checkpoint <需求ID> --brief` 同时预览各端汇总和将写入的阶段正文，无需另跑 `finalize`。确认后加 `--apply --if-revision <previewRevision>`，在锁内复核，变化则重新预览；成功读回交付文档和本地索引后返回 `readBack: true`，不重复打印正文。旧 `--apply` 仍兼容，但不比较前次预览。写入轻量或普通卡时，私有进度索引另存 `cardRevision`。只有卡片与该需求已保存快照及跟踪标识一致，交接才复用自动写入前的摘要。手改业务、授权、联调说明或进度块仍需核对，不按标题忽略整节。

- `list --brief` 查重；`context <键> --brief` 看版本、负责人、阻塞与下一步。首次接单、恢复和派审配置用完整 `context`。`dispatch`、`begin`、`sent`、`progress`、`complete` 等写入可附 `--brief`，仅缩短回执，不跳过校验。审计仍用 `list <键>` 或 `history <需求ID>`。
- 已认领、待派或执行中的实现单用 `handoff <键>` 取 `handoffRevision`。同角色接收方用 `handoff <键> --revision <交接修订>` 校验并取得首次认领的角色约束、批准依据和本端文档路径；已持有全文的会话复核可再加 `--brief`。只读计算，不另存规格副本。新认领或本端规格变化后旧引用失效，核对变化与批准范围后再交接。`version` 仍用于并发控制，交接修订不替代版本锁、代码或外部附件的修订。

### 多模型交接与开工核对

2.7 不按模型名推断能力，不切换原有模型、强度、工作树、授权或审查配置。派单传实际 `scope`（获批场景和范围外事项）、`tests`（允许方式和可观察结果）、固定输入和本端 job；不是复制父会话。直接开发看同版 `intake` 的 `task.briefing`；工程端和审查端执行 `read`，看 `handoff` 的 `briefing`。`role` 指责任仓，不是 reviewer 的轴。普通轻量文案卡不额外返回清单，仍读任务卡、固定约束和本仓指令。

- `mustRead` 是本端入口索引，不是原文或权限清单。文件键在 `documents.files` 或 `relativeFiles`；角色约束在交接的 `roleConstraints` 或接单的 `environment.roleConstraints`。按 `readiness.sources.read` 独立读固定原文、关联资源和决定。交接修订、场景和用例以已有检查为准，不从摘要生成事实。Standards 核实工程规范与测试，Spec 按同版范围独立核实全部行为，Quality 从全包原始资料独立设计用例。没有任何一方可用另一人的结论代替核对。
- 完整映射首轮及依据换版后，由实际实施者在写代码前只读核对。先从实读的获批原文和用例自行确定本端编号、权限、异常、数据一致性和验证方式，再执行下例。只传适用参数，传全本端编号，列表逗号分隔且不重复。`--source` 含关联资源，口述没有文件时不传。`--decision` 是业务决定，`--change` 是改库 ID，两者独立。`--contract` 是本次契约摘要，不是版本名。未决问题用 `--unresolved <疑点>` 并升级。普通单能明确匹配本端表行和具名用例时可按风险核对 `--scene`；不猜测旧卡、自然语言或缺失编号，`manual` 按原交接人工复核。

```sh
node .matt/runtime/tasks.mjs preflight backend/orders --revision <handoffRevision> --claim-id <claimId> --at <version> --scene S1,S2 --case C1,C2 --source R1,R2 --decision D1 --change D1 --contract <digest>
```

- 命令不写台账。编号遗漏、重复、越界、契约摘要不符或疑点会非零退出并带回 `issues` 与同版完整交接；过期认领、任务版本、交接修订、损坏的来源仍直接拒绝。失败先查漏读或输入冲突，不能机械照抄。成功只说明集合及摘要一致，不证明逐条映射、语义理解、启动权限或测试通过，不替代 `progress --contract`、前端逐场景证据、SQL 人工审批、独立审查和真实验收。无需新增用户确认轮次。
- 可选定位格式：批准前在 `task.md` 或本端实施说明中单独一行 `CodeRef: frontend | S1 | <完整调查 SHA> | src/list.ts | loadList`。普通卡请放在「分端职责」之外的单独章节。`briefing.codeRefs` 仅给本端匹配的定位信息，使用已映射子仓或 `--checkout <实际工作树根>`；调查 SHA 须匹配干净 HEAD，路径须本仓受跟踪、非链接且通过审查文件路径检查。缺线索、`relocate:true`、工作区或候选变化时重新定位。运行器不执行符号、不验证业务结论；实施者和 reviewer 各自核对实际源码及调用方。不得为添加线索修改已批文件。
- 原 `intake`、`handoff` 加 `--refresh` 忽略所有条件复用参数，保留交接修订校验，不与 `--brief` 混用。`intake --delta` 提供 `--if-task` 未命中时同时返回完整环境及请求的待办。`handoff --for review` 始终返回完整同版输入，不跨审查者或轮次复用。宿主实际切换模型、压缩、缺历史或上下文不明时主动刷新；团队另取 `get_context({view:"full"})`，核对绑定和开工通知。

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
| 需求根的 `sources/vN/` | 固定原始资料，共用清单 `manifest.json` 和非 Git 或未提交内容的原样 `snapshots/`。不手改，不为每包复制。 |
| 需求根的 `shared.md`、`tasks.md` | `shared.md` 记录共用规则、场景和批准范围；多任务或分阶段时，`tasks.md` 列包入口、依赖和获批批次。 |
| 需求根的 `architecture.md`（按需） | 模块职责、协作、外部能力的版本和证据。`task.md` 按端和阶段引用；不是运行日志。 |
| 需求根的 `data-model.md`、`design/` | 多包共用一份数据设计。先讲业务目的、表的职责与关系，多表协作或状态流转用实例解释变化和取舍。改库或迁移保留一张变更概览，明细可按表和对象类别分组，明细 ID 全需求唯一；旧单表格式仍有效。简单变更只需说明原因、差异与影响。架构师在 `shared.md` 登记修订，随开工评审确认。无改库时仅按需补实体关系或引用 `design/` 中同版 ER 图。 |
| 包内 `task.md`、`frontend.md`、`backend.md` | 轻量卡记录原行为、目标和验收预期。普通单用 `standard.md` 模板写一张 `task.md`，含分端职责、业务用例和交付记录。完整单从 `task.md` 链接到每个接单端的实施说明。 |
| 包内 `api.md`、`acceptance.md`、`delivery.md` | 架构师前置确定边界和验收条件，Backend 维护接口契约并在 `api.md` 标记 `API-Change: L0/L1/L2/L3`、兼容性和受影响场景；Frontend 与 Backend 直接协商技术问题，业务问题问用户，系统级契约/数据/权限/安全/兼容问题再升级架构师。完整单由 Quality 在评审前维护验收预期，交付时只更新当前版本、测试与审查结论、未解风险和恢复条件。普通单可按需另用 `delivery.md`。 |
| `<任务包>/delivery-sql/*.sql` | 需求根或拆出的任务包中，`delivery-sql/` 与 `delivery.md` 同级。后者记录脚本摘要和执行结果，执行回执留在本机。 |

**只读规格检查。** 用 `node .matt/runtime/tasks.mjs audit <需求ID>` 检查任意档位。正式 `check` 和 `checkpoint` 预览也会在发现问题时返回 `warnings`，不阻塞已有派单或删除文件；`check --draft` 不检查尚未完成的文档。检查覆盖内置模板名、正式分包、需求根 `design/` 附件目录、本包 `delivery-sql/*.sql`。只检查正式文档的本地文件引用、重复记录与相同长段落、已登记任务的疑似过期草案、交付单过程标题；附件内容、语义冲突和审批证据须人工核实。项目定制文件逐项确认，不自动清理。

**升级和历史。** `update` 仅更新可识别的原版模板，不重写历史需求或定制模板。交付单自动区更新当前汇总，只为交付数量变化、阶段交付和验收等重要结果记里程碑，保留已有历史。逐轮返修、审批与证据引用查 `tasks.mjs history <需求ID>`，详细报告存 `.matt/reports/`，消息临时文件存 `.matt/private/messages/`。不要在交付单粘贴私有路径、原始报告或再建 `stage-handoff.md`。

### 原始需求基线与同源实施

共同父目录运行 `node .matt/runtime/tasks.mjs sources <需求ID> --input <文件或目录>`，可重复输入。确认预览、跳过项、敏感性和授权后，原参数加 `--apply --if-revision <previewRevision>` 保存候选。完整 `marker` 写入需求根规格才采用；仅口述写 `Sources: oral <确认原话和依据>`。命令不下载外部资料、不提交文件、不自动换版。完整格式、权限及外部仓库映射见安装后的 `.agents/skills/matt-full-stack/references/sources.md`。

`sources <需求ID>` 看基线，`--read R1` 读文本，`--materialize R2` 还原指定文件及其关联资源（可重复指定），`--check` 校验固定文件，`--diff` 比较本机原始输入。指定候选或历史版加 `--baseline vN`。`sourceNotice` 提醒核实变化，不代表原批准失效。来源不可访问和固定基线损坏须分开处理，后者阻塞相关交接。跨机恢复时共享 `sources/` 并保证固定提交可用，私有输入路径不会写进清单。

新完整单在 `shared.md` 用 `Sources:`、`Coverage: v2` 和 `Split: v1`。每份采用的原文写 `Source: R1 <用途和限制>`，每项补充决定写 `### D1：标题` 和确认依据。场景表末两列填原始依据和决定，任务表第三列填本端资料，验收表第三列填需求依据。轻量、普通卡在 `task.md` 写来源行及 `Read: backend R1 §2 D1` 等本端范围。`handoff` 和 `intake` 的 `readiness.sources` 给出本端正式依据。每端与对应 Spec Reviewer 用同一交接修订，`complete` 和 `progress --blocker` 追加 `--handoff <本轮派审修订>`；绑定团队沿用绑定修订。依据冲突用 `hold --reason blocked` 升级，不进入代码返修。

多任务先写 `tasks.md` 的 `## 拆分预案`，用 `node .matt/runtime/tasks.mjs split <需求ID>` 查看状态和简介。按父层 `.agents/skills/matt-full-stack/references/tasks.md` 在原会话展示，架构师依据用户自然回复登记同版确认后再建包。脚本不扫描聊天记录、不弹窗，`.matt/private/task-splits/` 保存的是架构师登记的依据，不是宿主独立认证，也不代替开工、派单或改库批准。

升级不改已有需求和定制模板。自定义模板的新完整单按新版填写三张表；旧 `Coverage: v1` 和无标记旧卡不补标记或重审。`node .matt/runtime/tasks.mjs check <需求ID>` 检查分配和用例，`context <任务键>` 查看当前摘要与未就绪能力，`finalize <需求ID>` 查看实际覆盖与未登记键。校验不替代业务确认或真实联调。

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

**`.matt/workflow.json`** 保存项目选择。切换 E2E 时，从工具包运行 `node bin/matt.mjs update --workspace "<父目录>" --e2e on|off`，先预览，再加 `--apply` 同步所需文件。

| 字段 | 值、默认与生效范围 |
|---|---|
| `e2e.enabled` | 布尔值，开关参数 `--e2e on` 或 `--e2e off`。首次交互安装会询问；非交互安装请显式指定。关闭时完整功能单仍编写业务验收用例。 |
| `e2e.provider` | `t3` 使用 T3 Code 浏览器，`midscene` 使用 YAML。`--e2e-provider` 可在 E2E 关闭时预选。首次 T3 默认关闭并预选宿主浏览器；已有 Midscene 保留。通用工作区启用时默认 `midscene`。 |

## 模型选型与配置

**T3 Code** 独立使用 `.matt/t3-sessions.json`，由 `init|update --host t3` 启用。详见 `T3_CODE_SETUP.md`。主会话按需委派，默认 `auto`、继承模型、共享子仓 checkout，同仓写入串行。通用模式的 `.matt/sessions.json` 不参与 T3 调度。

独立工程会话使用 `auto` 或 `worker`、`worktree: false`。父项目和两个子仓共三处 MCP，父项目按线程区分 Architect 与 Quality。项目映射 `.matt/private/t3-projects.json`、当前绑定及事件 `.matt/private/t3-team.json`、归档 `.matt/private/teams/` 和消息 `.matt/private/messages/` 只在本机保存。安装映射不代表授权。按 [团队派单](templates/matt-full-stack/references/t3-team.md) 分阶段授权；绑定参数 `--reviews`、`--environment`、`--repairs` 和 `--max-repairs`（默认 2）只适用于本单，不代替全局 E2E 开关。

想降低日常成本，可以先让轻量模型批量执行步骤和预期都明确的验收用例，把用例设计、失败分析和跨仓决策留给推理能力强的模型。下表是选型建议，安装器不会按任务难度自动切换模型。

| 角色与配置键 | 推荐模型类型 | 适用场景与调整时机 |
|---|---|---|
| 需求架构师 `architect` | 支持长上下文的强推理模型 | 核实关键源码与业务约束，主导数据模型和后端详细设计。派单前确认执行端无需补做重大技术决策。 |
| 前端 `frontend` | 擅长 UI 实现的编程模型 | 编码前从页面操作反推接口需求，按[契约交接](templates/matt-full-stack/references/coverage.md#4-跨端契约交接)逐场景举证。需要图像输入时优先选多模态模型，简单文案和样式调整可用轻量编程模型。 |
| 后端 `backend` | 编程模型 | 调查现状并提供证据，按确定的设计补契约和实现。权限、事务边界、并发语义等需调整时交架构师决定。 |
| Quality `quality` | 强推理模型 | 设计边界用例、分析失败原因、判断联调证据是否充分。 |
| 规范审查 `standards` | 擅长代码审查的编程模型 | 核对团队约束、实现质量和测试。仅核对明确的规范条目时可用轻量编程模型。 |
| 需求审查 `spec` | 常规审查用编程模型，完整单用强推理模型 | 独立核对业务行为、设计约束和异常路径。 |

通用宿主使用 `.matt/sessions.json`，T3 使用 `.matt/t3-sessions.json`。架构师模型在主会话选择。要只升级完整单的 Spec 审查，在 `roles.spec` 内加 `"full": { "model": "@reasoning" }`，把别名映射为实际模型。未配置保持原行为，不按模型名称猜能力。`inherit` 继承发起审查的会话，未必是架构师。

`review --tier full`（含省略档位）才使用 `full`；`fast`、`standard` 即使加 `--dual` 也不使用。通用宿主的 `full` 只接受 `model`；[T3](T3_CODE_SETUP.md) 还支持 `agent`、`effort` 及按端配置。只调整审查模型，不改变执行端、工作树或审批流程。

## 会话与工作树

`.matt/sessions.json` 由首次安装生成，`version` 为 `1`。在 `roles.frontend`、`roles.backend`、`roles.standards`、`roles.spec` 配置 `model` 和 `worktree`。任务和团队的角色约束仍从共享文档读取。

| 设置 | 用法 |
|---|---|
| `model` | 默认 `inherit`，也可填宿主支持的模型 ID 或 `@别名`。 |
| `worktree` | 布尔值，默认 `false`。 |
| 别名映射 | `.matt/private/models.json` 中用不带 `@` 的键保存真实模型 ID；可用 `--models <映射文件>` 临时读取另一份。 |

从父目录运行 `node .matt/runtime/sessions.mjs review --tier standard` 核对审查计划。`fast` 和 `standard` 在两轴配置兼容时合并为一位独立 reviewer；`full`、未指定档位或 `--dual` 使用双审。用 `node .matt/runtime/sessions.mjs frontend --worktree-base` 核对起点和目标，支持 `--target-branch`、`--start-sha` 和可重复的 `--requires-sha`。任务阶段和返修续用原树。

## CodeGraph

T3 子项目可选用[工作树创建钩子](T3_CODE_SETUP.md#可选新建-worktree-时准备依赖与-codegraph)。仅对可信的新树使用。`worktree-setup.mjs` 按新树根目录识别技术栈，先准备环境再运行与 `worktreeSetup.argv` 相同的索引检查。输出 `checkout`、`role`、`dependencies` 和 `codegraph`。

- 有 `pom.xml` 时检查 `java -version`、`mvn --version`，不编译、不下载 Maven 依赖。否则有 `package.json` 时按锁文件使用 npm ci、pnpm 或 Yarn 冻结安装，禁用安装生命周期脚本。npm ci 会清理本树原有 `node_modules`。项目如需构建脚本或私有源授权，按仓库约定另行处理。
- 无锁返回 `skipped-no-lock`，未支持的技术栈返回 `skipped-unsupported`，继续检查索引。锁文件冲突、包管理器声明不匹配或依赖命令失败则停止。钩子不会复制原仓依赖或数据库配置。

| 位置 | 作用与维护方式 |
|---|---|
| 前端仓或后端仓 `codegraph.json`、`.codegraph/` | CodeGraph 按仓启用。各仓分别执行 `codegraph status --json .` 查看状态，选中的新仓在仓根用 `codegraph init --yes .` 建索引。在独立工作树内按 `sessions.mjs` 输出的 `worktreeSetup.argv` 初始化或同步本树索引。 |
| 本机环境 `CODEGRAPH_DIR` | 覆盖默认索引目录名 `.codegraph`，工作树脚本要求本地单层目录名。脚本也向 CLI 传递已设置的 `CODEGRAPH_TELEMETRY`、`DO_NOT_TRACK`、`CODEGRAPH_NO_DAEMON`。团队可共享仓内配置，索引在各 checkout 本地生成。 |

`tasks.mjs prepare --for worker|review` 和指定角色的 `sessions.mjs` 在 `instruction` 中直接给出 CodeGraph 指令。复用接单或 `context` 时，执行方取 `session.instruction`，每位 reviewer 取 `reviewInstruction`。派发者把原文放进启动或续接消息，只传一次。架构调查和审查只查与目标版本一致的现成索引，不初始化或同步。未启用、索引不可用或结果不足时用 `rg` 和源码核实。

已初始化的项目沿用原配置。更新父层运行器后，新派及返修的交接正文会带上指令。升级不会自动启用 CodeGraph、修改已有索引或重启 worker。

## 浏览器验收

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
| 配置手册、安装与升级步骤 | `.matt/WORKFLOW_CONFIG.md`、`.matt/AI_SETUP.md` | 工具包根目录的同名文件。参见[通用安装指南](AI_SETUP.md)。 |
| 父会话职责与派单说明 | `.agents/skills/matt-full-stack/SKILL.md` 及同目录 `references/` | `templates/matt-full-stack/`。按阶段读 `tasks.md` 分流、`full.md` 完整评审、`adr.md` 架构决策、`diagnosis.md` 排障、`issues.md` 工单、`dispatch.md` 派发、`claims.md` 认领与交接、`recovery.md` 恢复与收尾、`review.md` 审查、`worktrees.md` 合回、`acceptance.md` 验收。 |
| 派单、返修及需求时间线 | `.matt/private/tasks.json` 为索引，`.matt/private/task-history/` 为按需求分开的历史 | `node .matt/runtime/tasks.mjs context <键>` 查本单和下一步。`list` 查重，`summary` 看进度，`history <需求ID>` 查时间线，`finalize <需求ID>` 只读汇总交付、验收、合回与已记录的阶段用时、Agent 和返修次数，统计口径见 `references/recovery.md`。团队通过 Git 共享规格和脱敏结论。 |
| 个人多任务改库登记 | `.matt/private/db-changes/<任务ID>.json` | 同一父工作区跨会话共享，保留在本机。子包或特殊任务名使用文件名摘要。`list_dev_changes` 可按原任务名查看。跨工作区在同一 GitHub 仓库按库别名跨任务 Issue 核对顺序和交付结果。 |
| 数据库确认和执行证据 | `.matt/private/development-sql/` | 保存开发 SQL 确认与执行回执。 |
| 安装版本与升级冲突 | `.matt/manifest.json` | 记录工具版本和受管文件摘要；`update` 预览差异。 |
| 受管文件、忽略规则与锁 | `.matt/runtime/`、父层 `AGENTS.md` 和 `.gitignore` 的标记段；`.matt/install.lock`、`.matt/private/tasks.lock` | 工具包 `src/release.mjs` 定义安装清单，`templates/runtime/`、`templates/instructions.md`、`templates/ignores.txt` 提供对应内容。锁由运行时维护。父层忽略规则另覆盖运行依赖、`midscene_run/` 及生成的节点清单。 |
