---
name: github-db-changes
description: 用 GitHub 任务 Issue 协调共享开发库的建表、字段变更和回填。在计划登记、执行前查冲突、交付或撤回改动时使用。
---

# GitHub 开发库变更登记

每个改库任务在同一开发库使用一条带 `db-change` 标签的 Issue。表和字段列在正文，讨论和关联任务留在评论，结束时把结果写入正文并关单。只向选定仓库披露团队允许保存的任务、对象和摘要。SQL 原文、连接串、批准编号留在原工作环境。

## 选仓和开关

独立成员传业务后端 Git 仓路径。Orca 的 Backend 从 `skills/matt-orca/project.json` 取 `repos.backend.checkout`，即使任务另开了 worktree 也传这个路径。先用 `config` 离线核对 `path`、`enabled`、`repositoryUrl` 和 `database`。

```sh
node "<skill>/scripts/check.mjs" config "<业务仓路径>"
```

`config`、`github`、`snapshot` 每次重新读取配置。Matt 工作区只查后端 Git 根目录的直接父目录下 `.matt/workflow.json` 的 `issueTracker`。复用 `repository`，`dbChanges` 默认跟随总开关，可用 `dbChanges.enabled: false` 单独关闭。`enabled: false` 时跳过 GitHub 登记。读取或校验报错时停止，不能另选仓库。使用连接器时同样核对目标为启用 Issues 的可用私有仓库。同仓只查 `db-change`，不要给普通需求加该标签。

只有非 Matt 独立使用时，才在后端仓 `.github/db-changes.json` 填写 `{"enabled":true,"repositoryUrl":"https://github.com/OWNER/REPO"}`，缺失时关闭。库别名 `database`（Matt 为 `issueTracker.dbChanges.database`）默认 `development`。共用一个库的成员使用相同仓库和别名。一个登记仓管理多个库时为不同的库显式分配不同别名。启用中碰到旧 `issueUrl`，先完成下方迁移步骤。

## 登记与复查

以下操作接在 `node "<skill>/scripts/check.mjs" github "<业务仓路径>"` 后，需要已登录的 `gh`。仅使用连接器时按同一规则读写。[连接器操作与正文格式](references/connector.md)

1. **预查。** 用 `scan public.orders.nickname` 查活动任务及已交付的同范围记录。建表用 `scan-create '订单收货地址快照' public.order_addresses`，逐一核对 `reviewCandidates` 中同库开放和已完成的表级记录。即使表名、业务叫法都不同，也比较用途、每行含义、业务键和生命周期。多张新表分别预查。用户只要求查询时，返回候选链接和判断即可。
2. **登记。** 获得登记授权或项目已约定自动登记时，把下方 JSON 写入临时文件，运行 `register <文件>`。任务 ID 在同一开发库内唯一，跨项目可用 `项目/任务号`。列齐全部对象，字段用 `schema.table.column`，整表或跨字段回填用 `schema.table`，改名和外键列两端，不确定时用 `schema.*` 或 `*`。新表在 `entity` 填团队共用的业务实体，多张新表用 `entities` 数组，并在摘要逐表说明。helper 创建或找回本任务 Issue，加上 `db-change`，重新分页读取登记，并以 `#编号` 评论关联已发现的冲突。保存返回的 Issue 链接。
3. **核对顺序与意图。** `status <本单Issue编号>` 返回同库重叠且编号较小的 `conflicts` 和较大的 `queuedBehind`，包含双方摘要和链接。`waiting` 等前序交付。`first` 时也要核对后序提案和 `history`，建表还要看 `reviewCandidates`。例如两人将同一字段分别改为 `varchar(64)` 和 `varchar(128)`，先在有关 Issue 记下 64 是业务上限还是最低容量、最终定义和唯一执行人。已交付的定义满足需求就复用。对疑似同义表，由责任人先核实是否共用。`duplicate` 表示同一任务出现多条开放 Issue，由登记人选定一条，把其余按编号撤回后复查。
4. **审批与执行。** 目标或范围调整时，先暂停相关执行，在原单运行 `revise <编号> <完整登记JSON文件>`，协商已在办理的任务，按最新脚本重新审批。Backend 收到本单链接后在 `confirm_dev_sql` 前复查，Backend 在调用 `apply_dev_sql(approvalId)` 前再次复查。每次核对库、任务、范围、摘要和当前 SQL；有未解决的分歧、读不全分页或看不到本单时暂停写库。独立成员按自己项目的授权和执行路径办理。
5. **结束。** 先核对本单中全部脚本的结果。复用了其他名称的表时，先将本单范围修订为实际使用的表，并引用执行单。原登记账号运行 `finish <编号> applied`（核实完成）、`reused`（复用）或 `withdrawn`（放弃），一次请求写回结果并关闭本单。结果不明先保持开放并核实执行回执。登记或关单请求中断，先查原任务/编号和标签，包括未加上标签的 Issue，再续办。保留关闭的单及其标签供后续查询历史。

```json
{"task":"PAY-42","objects":["public.orders.external_ref"],"summary":"外部订单号 varchar(32) → varchar(128)，支付渠道最长 128 字符"}
```

## 从单 Issue 登记迁移

团队约定切换时点，暂停旧入口并清点全部评论。办结活动任务，或由原登记者在新仓按完整范围建任务单、互链后撤回旧登记。已交付的表若要纳入新系统查重，按原任务补录表级范围、业务实体、旧评论链接和实际结果，随后关闭。迁移齐全前建表同时核对旧 Issue 和项目迁移记录。所有写库成员同步 skill 与配置后恢复。切换仓库、库别名或关闭开关也先处理活动登记。
