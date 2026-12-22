# 认领、派发和回执

在共同父目录运行 `node .matt/runtime/tasks.mjs <命令>`。缺参只查 `<命令> --help`，不读脚本实现。一次一键，如 `frontend/reschedule/T01`，单项可省 `/T01`。`--actor` 是实际宿主会话，`--at` 用最新 `version`。已有完整交接、不需要参数提示时，`start|begin|progress|complete|verify` 用 `--ack` 替代示例的 `--brief` 和 `--guide`；预检不用。核对状态、阻塞、同步异常和下一步，登记成功不等于审查或验收通过。

- **查重**：`list --brief`，按需求、项目、工单、症状和场景核对同义任务，疑似重复联系执行者。筛选示例 `list --requirement <ID> --role frontend --active --brief`，不含已交付待验收项，不替代全量查重。多入口用 `follow <键> --return-to <新会话> --brief`，不重派。
- **进度**：`context <键> --brief`，答复前核对实际版本。单键增量用 `history <需求ID> --task <键> --since-version <已读版本>`，缺证据查完整历史。
- **需要下一步参数**：`intake`、`context`、`dispatch`、`start`、`begin` 加 `--guide`。逐项使用 `next.args`，补齐 `--<requires所列字段> <实际值>`，不拼 shell。仅提示，不授权、不代执行。阻塞、版本竞争、送达不明、返修和取消按[恢复指南](recovery.md)，禁止自动重发。

## 同版交接

结构化派单只传本端 `job` 和共用 `task`（含 `claimId`、`checkout`、`base`、`scope`、`tests`、`read`，审查另含 `input` 和适用的 `reviewScope`）。`scope` 写清获批场景与排除项，`tests` 写允许方式、必须可观察的结果和未验证边界，不用“按文档完成”代替。主会话直接开发同样按[实施规则](dispatch.md)核对 `task.briefing`。换人、换模型、上下文丢失时给原 `intake` 或 `handoff` 加 `--refresh`，不去掉 `--revision`。每轮新 reviewer 全量读取。

派发用 `dispatch` 或 `claim` 返回的 `handoffRevision`。责任端分步认领用 `claim --guide`，本轮按 `next` 继续开工，已认领则在原会话 `intake <键> --guide` 续接。传运行时绝对路径、键、claimId、修订、职责、批准范围、checkout、基线、测试边界和回报会话。可生成结构化正文：

```text
prepare <键> --for dispatch|worker|review --revision <交接修订> --checkout <实际根目录> --base <起始SHA> --scope <职责及场景> --tests <测试边界>
```

责任端接单后准备启动，开工后准备派审（另加 `--input <待审SHA或补丁路径和摘要>`，T3 补丁优先用 `review.mjs prepare` 的 `revision`）。传 `read` 数组，把 `instruction` 原文写入每位 worker 或 reviewer 的任务正文。返修续接同样传，派审附负责轴。准备不发送、不启动。

- 责任端 `intake <键> --revision <交接修订> --lean`。核对 `claimId`、授权、依赖、证据、`session` 和 `reviewers`。仅补配置用 `context <键> --view worker` 或 `--view review`。
- 同角色新 worker / reviewer 各运行一次 `node "<tasks.mjs 绝对路径>" handoff <键> --revision <交接修订> --lean`，取得首次认领的 `roleConstraints` 全文（`content: null` 无附加约束），按 `documents.specs` 打开 `relativeFiles` 及引用。已持有同版全文复核时用 `--brief` 替代 `--lean`。
- 同一持单人或 worker 多次核实时，首次在带 `--revision` 的 `intake` 或 `handoff` 加 `--session <ID>`；仍持有该命令同版完整结果才加 `--if-task <taskRevision>`（`intake` 同时加 `--if-revision <environmentRevision>`）。仅 `reused:true` 复用环境，仅 `taskReused:true` 复用任务，否则各自整份替换。换人、换角色、换模型或强度、换审查轮次、压缩或恢复后从全量开始。新 reviewer 不继承此缓存。
- `intake --lean --delta` 首次和续查都用同一格式。`environment.documents` 四个目录相对 `relativeTo`，`relativeFiles` 仍相对解析后的 `specs`。命中任务复用时更新键、版本、状态、认领、交接修订、`next`、`lastReceipt`（含 null），有 `readiness.contract` 则只整体替换该契约，保留来源、场景、用例及依赖。不能确认持有原文就去掉条件参数重新接单。
- 修订绑定认领、批准依据、约束及本端规格路径与内容（不含 `delivery.md`）。有 `readiness.sources` 时按[基线指南](sources.md)直接读本端固定原文；实施和 Spec 派审共用该修订，`complete` 和 `progress --blocker` 须加 `--handoff <本轮派审使用的交接修订>`。失效先停，核对变更、授权及复验范围，不自动换版。旧单沿用原约定。

## 日常派单

1. **派发**：新完整单先按[场景与契约](coverage.md)执行 `check <需求ID> --lean`。仅获准且可开工时 `dispatch <键> --tier <档位> --basis <批准依据> --return-to <原会话> --actor <派发会话> --brief`。分开批准和开工用 `approve`、`claim`。普通单按卡片、有场景映射的同包双端自动登记对端组合依赖，不代派；额外组合依赖用 `--integration`，开工依赖用 `--needs`。跨端 Backend 先派。确认送达才 `sent <键> --actor <派发会话> --claim-id <标识> --at <版本> --evidence <消息回执> --brief`。
2. **接单**：按 `next` 用 `begin|start <键> --actor <接单会话> --claim-id <标识> --at <版本> --brief --guide`。委派实现用 `begin`，主会话直接开发用 `start`。启用隔离时先核实工作树，直接开发用 `progress --tree <树ID> --evidence <建树回执>` 登记再写入；共享 checkout 串行。委派时建树后用 `begin` 以最新版本追加 `--tree <树ID> --tree-evidence <建树回执>`，启动后追加 `--worker <实际ID> --evidence <启动回执>`。可合并登记；启动失败也须登记已建树。按 `readiness.dependencies` 核实阶段条件；发布或核对契约用 `progress <键> --contract <readiness.contract.digest> --actor <执行者> --at <版本> --evidence <证据> --brief`，前端按[契约交接](coverage.md#4-跨端契约交接)逐场景举证。
3. **审查**：按[问题和轮次](review.md#问题和轮次)合并本轮两轴结果。依据问题用 `hold --reason blocked` 升级；实现阻塞用 `progress --stage review --revision … --blocker …`，不得交付。三轮仍阻塞暂停请用户决策。复审带上 `review` 中的原版本、报告及问题编号。
4. **交付**：核实同版测试与独立审查后 `complete <键> --actor <接单会话> --at <版本> --revision <SHA或补丁摘要> --tests <结果引用> --standards <规范结论> --spec <需求结论> --reviewer <ID>:standards,spec --evidence <场景与交付引用> --brief`。逐项用 `--resolved <ID>` 关闭上轮阻塞。双审改传 `--reviewer <ID1>:standards --reviewer <ID2>:spec`，ID 互异且独立于实现者。沿用本次派审的模型映射和双审选项。未验证项加 `--unchecked <说明>`。仅预检加 `--dry-run`，不写记录，字段齐全不代表通过。
5. **收尾**：只读用 `finalize <需求ID> --brief`，存档直接用[阶段预览](issues.md)。核对未登记项、实际组合与证据，`stale` 须复验。按[验收与收尾](recovery.md#验收与收尾)登记 `verify`、`merged` 和清理回执，再报告用户。私有回执不写入共享规格。
