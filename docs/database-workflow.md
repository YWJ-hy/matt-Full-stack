# 数据库变更流程

开发过程中需要建表、改字段或回填数据时，先登记改动范围，检查其他任务是否也在改。轮到本任务后，Matt 向用户展示完整 SQL，Backend 通过 MCP 把用户批准的那一份 SQL 原文发送到 PostgreSQL 开发库。生产变更在迭代结束时交给运维平台执行。

## 1. 首次接入

- **团队共用一个开发库**时，负责人在 GitHub 建立一个长期开放的 Issue，在描述里写明开发库别名。共用该库的各业务仓把相同的完整 Issue 链接写入下面的团队配置。
- **使用 Matt 和 Backend** 时，在前后端共同父目录的 `.matt/private/database.json` 配置 `developmentWriteConnectionString`，指向已确认的开发库。按安装指南同步 `matt_db_schema` 绑定并新开两个 bot 的会话。需要调查现有表结构时，配置只读 `connectionString`，用 `list_tables` 和 `describe_table` 查表。登记和审批可在数据库离线时完成。[PostgreSQL 配置与权限](../ORCA_SETUP.md#postgresql-查表和开发库变更)
- **只使用 GitHub 登记的同事**可以单独安装 `github-db-changes`，通过已授权的 GitHub 连接器或已登录的 `gh` 读取和追加评论。轮到自己的任务后，沿用所在项目的审批和执行方式。[独立 skill 安装入口](../README.md) · [登记格式与示例](../skills/github-db-changes/SKILL.md)

### 团队 GitHub 登记开关与 Issue 地址

在**业务后端 Git 仓库根目录**创建 `.github/db-changes.json`，填入本开发库的正式 Issue 完整地址，并随业务仓提交。Orca 从绑定的后端仓读取，独立 skill 从本次指定的业务仓读取。下面用示例地址演示开启方式。

```json
{
  "enabled": true,
  "issueUrl": "https://github.com/OWNER/REPO/issues/42"
}
```

把 `enabled` 改为 `false` 即可关闭团队登记，地址可以保留。文件缺失时也按关闭处理，Matt 继续走本机任务登记、用户确认和 MCP 执行。启用时地址必须指向具体的开放 Issue。已有项目升级时，把此前写在开发约定里的地址迁入 `issueUrl`，并设置 `enabled: true`。切换地址或关闭前先处理原 Issue 中的活动登记。

成员同步文件后，下一次登记或复查会读取新值。独立 skill 可用 `node "<skill>/scripts/check.mjs" config "<业务后端仓路径>"` 离线查看生效文件和地址。Orca 的 `doctor --json` 在 `database.githubRegistry` 显示同一配置。[配置样例](../examples/backend/.github/db-changes.json)

## 2. 写 SQL 前，登记任务和改动范围

需求分析时，架构师在任务包写清数据用途、约束和历史数据预期。Backend 对照模型、已有迁移和交付记录，确定需要改动的对象。以 `PAY-42` 为例，这个任务要给订单增加支付完成时间。

1. **本机登记。** Backend 调用 `plan_dev_change`，传入 `requirement`（`PAY-42`）、`objects`（`["public.orders.paid_at"]`）和 `impact`（字段定义、用途及历史订单如何处理）。同一父工作区的会话和 worktree 共用 `.matt/private/db-changes/`。提示重叠时，用 `list_dev_changes` 查看责任任务。这些文件由 Git 忽略。
2. **团队登记。** 使用团队登记 Issue 时，先用 skill 读取全部评论，检查已有任务，再用自己的 GitHub 账号追加登记。比如可以在会话中说「`$github-db-changes`，帮 PAY-42 在团队开发库 Issue 检查并登记 `public.orders.paid_at`，用于保存支付完成时间」。保存返回的**评论 ID 和链接**。Issue 里只写任务、对象和变更摘要，连接串、业务数据、SQL 原文与批准编号留在各自的工作环境中。
3. **登记后重新读取。** 两个人可能同时查到空队列，追加评论后要用各自的评论 ID 再查。对重叠范围，较早且尚未结束的登记排在前面。`waiting` 时拿对方的任务和链接协商，可继续其他开发。`first` 表示本次读取排在首位，也要查看后面已登记任务的目标是否与自己冲突。范围发生变化时，结束旧登记，按完整的新范围重新登记。

| 遇到的情况 | 如何决定谁来改 |
|---|---|
| 两人都要建 `public.orders` | 两人都登记整张表。核对用途、主键、字段、约束和已交付的迁移后，指定一个任务建一次。另一任务按交付结果复用或补差异。 |
| 表名不同，可能是同一种业务记录 | 建表登记同时填写团队共用的 `entity`，并说明一行代表什么、业务键是什么、数据何时更新。`order_addresses` 和 `shipping_destinations` 如果都存“每个订单一条的收货地址快照”，会因相同 `entity` 进入同一队列。连业务叫法也不同时，查看 `reviewCandidates` 和历史迁移，由双方确认是否复用。 |
| 同一字段分别想改成 `varchar(64)` 和 `varchar(128)` | 双方在摘要中写出原定义、目标和理由。确认 64 是最低容量还是业务上限，在 Issue 记下最终定义与执行人，再按定稿确认对应 SQL。 |
| 同表不同字段 | `public.orders.paid_at` 和 `public.orders.remark` 互无依赖时可并行。整表登记 `public.orders` 覆盖二者。改名要列出新旧对象，涉及外键要列出两端。 |

## 3. 一份开发 SQL 怎样通过 MCP 执行

下面沿用 `PAY-42`。GitHub 评论 ID 用于复查队列，本机登记 ID 用于管理任务状态，**只有人工批准返回的 `approvalId` 能用于执行这份脚本**。

| 步骤 | 谁来做 | 操作与交接 |
|---|---|---|
| 准备脚本 | Matt、Backend | Matt 在当前任务包建立或复用 `delivery.md`。Backend 将本次 SQL 写入同级 `delivery-sql/01-add-paid-at.sql`，把任务包路径、文件名、对象、影响及团队登记评论链接交给 Matt。后续追加改动另建脚本，保留已经执行的版本。 |
| 发起确认 | Matt | 启用团队登记时，先复查自己的评论及前序交付。仍需执行时，在面向用户的主会话调用 `confirm_dev_sql`。`requirement` 取相对 specs 的需求或子包路径，`file` 只填 SQL 文件名，`objects`、`impact` 和建表时的 `entity` 与登记一致。 |
| 核对并批准 | 用户 | 确认表单展示目标开发库、脚本路径、SHA-256、改动范围、预计影响和完整 SQL。用户明确同意后工具返回单次 `approvalId`，Matt 私下交给本单 Backend。拒绝或取消时登记保留，可继续修改或撤回。 |
| 执行一次 | Backend | 写库前再次复查 GitHub 登记，确认仍轮到本任务，再调用 `apply_dev_sql({"approvalId":"<本次批准编号>"})`。MCP 校验本机登记、获批脚本的内容与位置、目标连接，然后连接开发库执行脚本原文。结果写入父目录 `.matt/private/development-sql/`，Backend 将结果交回 Matt。 |

例如，Matt 调用 `confirm_dev_sql` 时传入的参数如下。`impact` 应与 Backend 为这次改动登记的说明一致。

```json
{
  "requirement": "PAY-42",
  "file": "01-add-paid-at.sql",
  "objects": ["public.orders.paid_at"],
  "impact": "新增可空的支付完成时间字段，已有订单保留空值"
}
```

冲突检查使用本机登记和 GitHub 评论，覆盖成员实际申报的对象与业务实体。MCP 的数据库写入权限由获批业务 SQL 决定。脚本内容、文件位置、目标连接或登记变化后，由 Matt 按当前版本重新发起确认。[Orca 团队执行协议](../templates/orca/protocol.md#开发库-sql)

## 4. 执行中断、复用或撤回

| 看到的情况 | 下一步 |
|---|---|
| GitHub 暂时不可用、评论没读全，或看不到自己的登记 | 暂停本次写库，恢复访问后读取全部评论，用原评论 ID 复查。 |
| 审批被拒、取消或确认表单不可用 | 本次改库记为待处理。需要继续时在支持确认的 Matt 会话重新申请。决定放弃时，结束本机和团队登记。 |
| 批准后断线，或执行结果未知 | Backend 用**原 `approvalId`** 再调用 `apply_dev_sql` 读取本机回执。已执行的脚本不会因此重复发送。若仍显示执行中或待核实，保留登记，由责任人核实实际结果。 |
| 需要人工结束本机登记 | 用 `list_dev_changes` 找到任务和本机登记 ID，通过 `finish_dev_change(task, id, result, evidence)` 提交结论与依据。已核实执行填 `applied`，直接复用填 `reused`，放弃填 `withdrawn`。正常执行成功时，工具会自动结束本机登记。 |

结果明确后，由**原 GitHub 登记账号**在同一 Issue 追加结束评论，`release` 填原登记的**评论 ID**，`result` 填实际结果。其他任务重新读取后即可看到新的顺序。长期登记 Issue 保持开放，供后续任务查询。[结束评论示例](../skills/github-db-changes/SKILL.md#执行前与结束)

## 5. 验收与生产上线

Matt 在任务包的 `delivery.md` 用相对链接引用每份脚本，记录用途、影响、实际执行的 SHA-256、执行结果和待处理项。SQL 和交付单随需求规格保留，是否提交由用户决定。Quality 按业务用例验收，例如验证新支付订单会显示支付完成时间，历史订单的空值也能正确展示。[交付单模板](../templates/spec/delivery.md#开发库变更有改库时填写)

迭代结束时，团队根据各任务的交付记录和 `delivery-sql/` 编制完整上线脚本，交由运维平台执行。开发库的单次批准仅对应当时确认的开发库、脚本和任务登记。
