# 数据库变更流程

建表、改字段或回填数据前，用户在开工评审中确认改库清单。Backend 随后登记范围、检查冲突，轮到本任务时向用户展示完整 SQL。用户单独确认脚本后，Backend 通过 MCP 将获批的 SQL 原文发送到 PostgreSQL 开发库。生产变更在迭代结束时交给运维平台执行。

## 1. 首次接入

- **团队共用一个开发库**时，负责人选定一个 GitHub 仓库用于登记。共用该库的各业务仓填写相同的仓库地址和开发库别名。每个改库任务使用一条 `db-change` Issue，同一任务涉及多张表也集中在这一单。
- **使用 Backend** 时，在前后端共同父目录的 `.matt/private/database.json` 配置 `developmentWriteConnectionString`，指向已确认的开发库。按安装指南同步 `matt_db_schema` 绑定并新开后端会话。需要调查现有表结构时，配置只读 `connectionString`，用 `list_tables` 和 `describe_table` 查表。登记和审批可在数据库离线时完成。[PostgreSQL 配置与权限](../ORCA_SETUP.md#postgresql-查表和开发库变更)
- **只使用 GitHub 登记的同事**可以单独安装 `github-db-changes`，通过已授权的 GitHub 连接器或已登录的 `gh` 分页读取、创建、修订和关闭任务 Issue。轮到自己的任务后，沿用所在项目的审批和执行方式。[独立 skill 安装入口](../README.md) · [登记格式与示例](../skills/github-db-changes/SKILL.md)

### 团队 GitHub 登记开关与仓库地址

**Matt 和 Orca** 只用共同父目录 `.matt/workflow.json` 的 [issueTracker](../WORKFLOW_CONFIG.md#自动同步业务摘要和同仓改库登记)。新启用工单跟踪时默认同仓登记，`issueTracker.dbChanges.enabled: false` 可只关改库登记，关闭总开关则都关闭。本机登记、用户确认和 MCP 执行流程保留。

**不用 Matt 的独立 Skill** 才读取后端仓根目录 `.github/db-changes.json`，缺失时关闭。将下面的地址替换成实际登记仓库主页地址。[配置样例](../examples/backend/.github/db-changes.json)

```json
{
  "enabled": true,
  "repositoryUrl": "https://github.com/OWNER/REPO"
}
```

`database` 为可选的库别名，默认 `development`。例如两个独立开发库都在该仓登记，可分别使用 `orders-dev`、`payments-dev`。同一个共享开发库的所有成员要使用同一别名。首次登记会创建 `db-change` 标签，成员需要给 Issue 加标签的权限。团队在 GitHub 用 `is:issue is:open label:db-change` 查看进行中的任务，切换为 `is:closed` 查看结果。

Orca 从绑定的后端仓定位，独立 Skill 从指定的 Git 仓定位。配置无效时先按报错路径修正。Matt 用相对 specs 的完整任务路径登记，本机与同库登记匹配后，进度同步在主需求列出改库单，并在本人登记的改库单评论中回链。根 `delivery.md` 仅保留工单入口，执行证据留在本地私有回执，脚本仍按任务包保存在 `delivery-sql/`。

#### 升级旧工作区

1. 先预览父层 `matt update`。从 2.4.0 起，安装器按旧优先级（已废弃的 `.matt/private/db-changes.json`、后端仓内配置、顶层 `dbChanges`）迁移原开关和库别名。旧项目只跟踪需求时，明确保留改库关闭。不同仓或只有登记仓时先核对历史，不自动换仓或启用需求同步。
2. 确认预览后应用，再升级 Backend 的 Orca Skill。运行时不再读取旧登记文件；升级不删除旧文件和 `.matt/private/db-changes/` 本机任务记录。切换仓库、库别名或关闭前，先核对活动登记。
3. 运行 `node "<skill>/scripts/check.mjs" config "<业务后端仓路径>"` 离线核对 `path`、`enabled`、`repositoryUrl` 和 `database`。Matt 的路径应指向 `.matt/workflow.json`。Orca 的 `plan --json` 和完整 `doctor --json` 在 `database.githubRegistry` 显示同一结果。

旧版启用的 `issueUrl` 会提示迁移。先清点原 Issue 的活动评论，办结或迁入新任务单，并补录需要参与查重的已交付表。保留原 Issue 链接供追溯，全员切换后再恢复写库。[旧登记迁移步骤](../skills/github-db-changes/SKILL.md#从单-issue-登记迁移)

## 2. 写 SQL 前，登记任务和改动范围

需求分析时 Backend 只读核对模型、迁移或实际表并提出设计。任何改库或迁移，包括单字段调整，都在需求根共用一份 [data-model.md](../templates/spec/data-model.md)。架构师在 `shared.md` 登记 `Database: change` 及设计修订，开工评审先讲业务问题和方案，再逐表展示字段前后定义、索引约束和历史数据影响。Quality 据此设计用例。无改库时标明 `Database: none` 和理由，仅按需补业务关系图。

**多表场景示例。** 一次服务可多次交接。列表要显示当前负责人，详情要追溯每次交接。只保留当前值会丢历史，只存流水则列表需要推导最新值。选择当前表加流水表，代价是两表必须在同一事务中写入，失败一起回滚。

| 同一次服务的操作 | 当前表 | 流水表 | 页面读回 |
|---|---|---|---|
| 尚未分配 | 无记录 | 无记录 | 未分配 |
| 分配给甲 | 新增，负责人甲 | 追加第 1 条：分配给甲 | 甲负责 |
| 交接给乙 | 更新原行，负责人乙 | 追加第 2 条：交接给乙 | 乙负责，可追溯甲 |
| 同一交接请求重试 | 不变，仍为 1 行 | 不追加，仍为 2 行 | 负责人和轨迹不变 |

正文说明一行代表什么、关联键和缺行语义，按实际场景补充例外。变更概览只写一次；每张表的业务字段、公共字段、索引约束可分别使用相同的「明细 ID」表头，编号跨组唯一。旧的合并明细表仍可用，无需重排已批准规格。

开发或冲突协调中发现设计变化时，暂停受影响的任务，更新清单，向用户展示差异并重新批准相关包。设计评审与后续具体 SQL 的执行确认分开。详见[数据影响与图](../templates/matt-full-stack/references/tasks.md#数据影响与图)。

**简单变更示例。** 单包需求 `PAY-42` 要给订单增加支付完成时间。状态只能说明是否已支付，无法还原支付时刻，因此新增一个可空字段即可。无需重复编写关系图、长案例或方案对比。

| 变更 ID | 任务包 | 操作 | 表名 | 用途与原因 | 历史数据与上线影响 |
|---|---|---|---|---|---|
| D1 | root | 修改 | public.orders | 每行一个订单，现有状态无法还原实际支付时间 | 历史订单留空，先加可空列再发布服务 |

| 明细 ID | 变更 ID | 字段或对象 | 操作 | 变更前 | 变更后 | 说明 |
|---|---|---|---|---|---|---|
| F1 | D1 | paid_at | 新增 | — | timestamptz，可空，默认 NULL | 支付完成时间，未支付时为空 |

`tasks check` 在草案和正式检查中核对清单与责任包。首次派单按包记录获批的概览和明细。对使用 `Database:` 声明的新规格，开发库脚本在申请确认和执行前都会核对本包当前开工范围。若清单已变，先复审，再重新确认 SQL。旧规格未声明时沿用原审批流程。Backend 仍须逐项核对脚本与清单的实际内容。

设计获批后，Backend 对照本单范围、已有迁移和交付记录办理登记。

1. **本机登记。** Backend 调用 `plan_dev_change`，传入 `requirement`（`PAY-42`）、`objects`（`["public.orders.paid_at"]`）和 `impact`（字段定义、用途及历史订单如何处理）。同一父工作区的会话和 worktree 共用 `.matt/private/db-changes/`。提示重叠时，用 `list_dev_changes` 查看责任任务。这些文件由 Git 忽略。
2. **团队登记。** 启用 GitHub 后，Backend 或独立成员预查同库开放的任务 Issue。建表时还要读取同库历史表级登记。可以对 skill 说「帮 PAY-42 检查并登记 `public.orders.paid_at`，用来保存支付完成时间」。用原账号创建或找回本单，保存 **Issue 编号和链接**。GitHub 只写任务、对象、业务实体、变更摘要和结果，SQL 原文、连接串、批准编号和业务数据保留在本机。
3. **登记后重新读取。** 两人同时预查时可能都看到空队列。各自建单后重读完整分页，按同库重叠任务的 Issue 编号排队。`waiting` 等前序单完成并核对交付，`first` 同时看后序提案。重叠单用 `#编号` 互相关联。若出现同一任务的重复单，选定一单、撤回其余后重新检查。范围变化时修订原 Issue 并重新协商、确认 SQL。

| 遇到的情况 | 如何决定谁来改 |
|---|---|
| 两人都要建 `public.orders` | 两人都登记整张表。核对用途、主键、字段、约束和已交付的迁移后，指定一个任务建一次。另一任务按交付结果复用或补差异。 |
| 表名不同，可能是同一种业务记录 | 建表登记同时填写团队共用的 `entity`，并说明一行代表什么、业务键是什么、数据何时更新。`order_addresses` 和 `shipping_destinations` 如果都存“每个订单一条的收货地址快照”，会因相同 `entity` 进入同一队列。连业务叫法也不同时，查看 `reviewCandidates` 和历史迁移，由双方确认是否复用。 |
| 同一字段分别想改成 `varchar(64)` 和 `varchar(128)` | 双方在摘要中写出原定义、目标和理由。确认 64 是最低容量还是业务上限，在关联的任务 Issue 记下最终定义与执行人，再按定稿确认对应 SQL。 |
| 同表不同字段 | `public.orders.paid_at` 和 `public.orders.remark` 互无依赖时可并行。整表登记 `public.orders` 覆盖二者。改名要列出新旧对象，涉及外键要列出两端。 |

## 3. 一份开发 SQL 怎样通过 MCP 执行

下面沿用 `PAY-42`。GitHub Issue 编号用于复查队列，本机登记 ID 用于管理任务状态，**只有人工批准返回的 `approvalId` 能用于执行这份脚本**。

| 步骤 | 谁来做 | 操作与交接 |
|---|---|---|
| 准备脚本 | Backend | Backend 在当前任务包建立或复用 `delivery.md`。Backend 将本次 SQL 写入同级 `delivery-sql/01-add-paid-at.sql`，把任务包路径、文件名、对象、影响及团队任务 Issue 链接记入本单。后续追加改动另建脚本，保留已经执行的版本。 |
| 发起确认 | Backend | 启用团队登记时，先按本单编号复查同库任务、前序交付和已协商的目标。仍需执行时，在面向用户的主会话调用 `confirm_dev_sql`。`requirement` 取相对 specs 的需求或子包路径，`file` 只填 SQL 文件名，`objects`、`impact` 和建表时的 `entity` 与登记一致。 |
| 核对并批准 | 用户 | 确认表单展示目标开发库、脚本路径、SHA-256、改动范围、预计影响和完整 SQL。用户明确同意后工具返回单次 `approvalId`，由本端私下保管。拒绝或取消时登记保留，可继续修改或撤回。 |
| 执行一次 | Backend | 写库前再次复查 GitHub 登记，核对当前 Issue 的任务、范围、目标与获批脚本，确认仍轮到本任务，再调用 `apply_dev_sql({"approvalId":"<本次批准编号>"})`。MCP 校验本机登记、获批脚本的内容与位置、目标连接，然后连接开发库执行脚本原文。结果写入父目录 `.matt/private/development-sql/`，Backend 记录结果并答复用户。 |

例如，Backend 调用 `confirm_dev_sql` 时传入的参数如下。`impact` 应与 Backend 为这次改动登记的说明一致。

```json
{
  "requirement": "PAY-42",
  "file": "01-add-paid-at.sql",
  "objects": ["public.orders.paid_at"],
  "impact": "新增可空的支付完成时间字段，已有订单保留空值"
}
```

冲突检查使用本机登记和 GitHub 任务 Issue，覆盖成员实际申报的对象与业务实体。MCP 的数据库写入权限由获批业务 SQL 决定。脚本内容、文件位置、目标连接或登记变化后，由 Backend 按当前版本重新发起确认。[Orca 团队执行协议](../templates/orca/protocol.md#开发库-sql)

## 4. 执行中断、复用或撤回

| 看到的情况 | 下一步 |
|---|---|
| GitHub 暂时不可用、Issue 分页没读全，或看不到自己的登记 | 暂停本次写库，恢复访问后读取所有登记分页，用本单 Issue 编号复查。 |
| 审批被拒、取消或确认表单不可用 | 本次改库记为待处理。需要继续时在支持确认的 Backend 会话重新申请。决定放弃时，结束本机和团队登记。 |
| 批准后断线，或执行结果未知 | Backend 用**原 `approvalId`** 再调用 `apply_dev_sql` 读取本机回执。已执行的脚本不会因此重复发送。若仍显示执行中或待核实，保留登记，由责任人核实实际结果。 |
| 需要人工结束本机登记 | 用 `list_dev_changes` 找到任务和本机登记 ID，通过 `finish_dev_change(task, id, result, evidence)` 提交结论与依据。已核实执行填 `applied`，直接复用填 `reused`，放弃填 `withdrawn`。正常执行成功时，工具会自动结束本机登记。 |

复用另一项任务建成的表时，把本单范围修订为实际使用的表，在摘要或评论引用执行单。本单全部脚本的结果明确后，原登记账号将 `applied`、`reused` 或 `withdrawn` 写入本单正文并关闭 Issue。以两人新增支付完成时间为例，先登记者执行获批的 SQL 后以 `applied` 关单，后登记者复查同一字段的类型、可空性和用途，满足需求就以 `reused` 关闭自己的 Issue。历史 Issue 保留 `db-change` 标签，供后续任务找到已建的表和已改的字段。[Skill 命令与冲突处理](../skills/github-db-changes/SKILL.md#登记与复查)

## 5. 验收与生产上线

Backend 在任务包的 `delivery.md` 用相对链接引用每份脚本，记录用途、影响、实际执行的 SHA-256、执行结果和待处理项。SQL 和交付单随需求规格保留，是否提交由用户决定。Quality 按业务用例验收，例如验证新支付订单会显示支付完成时间，历史订单的空值也能正确展示。[交付单模板](../templates/spec/delivery.md#开发库变更有改库时填写)

迭代结束时，团队根据各任务的交付记录和 `delivery-sql/` 编制完整上线脚本，交由运维平台执行。开发库的单次批准仅对应当时确认的开发库、脚本和任务登记。
