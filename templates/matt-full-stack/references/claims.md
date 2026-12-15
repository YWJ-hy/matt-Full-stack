# 认领、派发和回执

从共同父目录运行 `node .matt/runtime/tasks.mjs <子命令>`。查重先 `list --brief`，结合需求 ID、项目、工单、原症状和场景核对同义任务；疑似重复先联系执行者。两种入口共用原键，如 `frontend/reschedule/T01`（单项可省 `/T01`）。多入口用 `follow <键> --return-to <新会话> --brief` 追加地址，不重派。只问进度时用 `context <键> --brief`，核实实际版本再答复。

已知范围时可用 `list --requirement <ID> --role frontend --active --brief`，或 `--status held`；筛选可组合，`--active` 不含已交付和取消。已交付仍可能待验收，筛选结果不能代替全量查重。已知单键可用 `history <需求ID> --task <键> --since-version <已读版本>`，只返回此后事件；`--stage test` 等只查显式登记的阶段，缺证据查完整历史。

责任端优先用本轮 `intake <键>` 的 `task` 和 `environment` 核对批准、最近证据、文档、角色快照、依赖、`session`、`reviewers` 和 E2E。跨端、缺项或派审参数变更时用 `context <键>`（Orca 加 `--host orca`）。`next` 不代表授权、已执行或允许重发。版本竞争、回执不明、返修、取消和分步操作见[恢复指南](recovery.md)。

## 同版交接

1. 派发者直接用 `dispatch` 的 `handoffRevision`；分步认领再运行 `handoff <键>`。传运行时绝对路径、键、`claimId`、该修订及本次职责、批准范围、实际 checkout、基线、测试边界和返回地址。责任端 `intake <键> --revision <交接修订>` 核对 `task.handoffRevision`、认领、授权及实际文件，无需另取 `handoff`。派审另传审查轴和固定差异。
2. 同角色新 worker / reviewer 用 `node "<tasks.mjs 绝对路径>" handoff <键> --revision <交接修订>` 取首次认领的 `roleConstraints` 全文和本端文档路径。核对认领、职责、修订和下一步；读本端适用文件及引用，遵守同版约束。`content: null` 表示无附加约束。交接不代替接单、启动、测试或独立审查。
3. 已持有全文的会话复核原引用时追加 `--brief`。交接修订绑定认领、批准依据、约束及本端规格路径与内容（不含交付日志 `delivery.md`）；回执版本 `version` 仍取最新值。附件、外部契约、原型、代码版本和工作树另行核实。修订失效或阻塞时停止受影响步骤，核对变化、授权与复验范围后再交接，不自动换新引用。旧单沿用原约定；无法访问共同父目录时由派发者核实后附同版全文和资源。

## 日常派单

下列登记命令均加 `--brief`，用宿主稳定会话 ID，`--at` 取最新 `version`。一次一键，只登记真实动作。新完整单先按[场景与契约](coverage.md)执行 `check <需求ID>`。`Coverage: v1` 同包双端自动互列组合依赖，Backend 先派，双方按 `readiness.dependencies` 核对阶段条件，用 `progress <键> --contract <readiness.contract.digest> --actor <执行者> --at <版本> --evidence <证据> --brief` 发布或核对契约。

1. **派发**：已有批准且可开工才 `dispatch <键> --tier <档位> --basis "v1 S1 获批依据" --return-to <原会话> --actor <派发会话> --brief`，一次登记批准和认领。普通单从卡内自动登记对端，不代派；额外组合依赖用 `--integration`，开工依赖用 `--needs`。暂不可开工先单独 `approve`，就绪后只 `claim`。成功认领后按同版交接发一次，送达用 `sent <键> --actor <派发会话> --claim-id <本次标识> --at <版本> --evidence <消息回执> --brief`，不明则按恢复指南登记 `receipt`。
2. **接单**：`begin <键> --actor <接单会话> --claim-id <本次标识> --at <版本> --brief`。建树后用同一命令和最新版本追加 `--tree <树ID> --tree-evidence <建树回执>`，启动后追加 `--worker <实际ID> --evidence <启动回执>`（已登记树则省树参数）。同时收到可合并登记；启动失败仍须登记已建树。共享 checkout 串行。直收亲自执行用[分步操作](recovery.md#分步操作与恢复)的 `start`。
3. **交付**：核实同版测试与独立审查后 `complete <键> --actor <接单会话> --at <版本> --revision <SHA或补丁摘要> --tests <测试结果引用> --standards <规范结论引用> --spec <需求结论引用> --reviewer <ID>:standards,spec --evidence <场景与交付引用> --brief`。双审改用 `--reviewer <ID1>:standards --reviewer <ID2>:spec`，实际 ID 互异且独立于实现者。`context` 和 `complete` 沿用派审参数 `--host orca`、`--agent`、`--model`、`--effort`、`--models`、`--dual`（按适用项）。这里的 `--agent` 是派审工具，不是登记参与者的 ID。未验证项加 `--unchecked <说明>`。字段齐全不代表通过。
4. **收尾**：只读汇总用 `finalize <需求ID> --brief`，要存档直接用[阶段预览](issues.md)。未登记任务可能尚未获批。按[验收与收尾](recovery.md#验收与收尾)核对实际版本、登记 `verify`、`merged` 和清理回执，再回报用户。核对证据或旧单的 `deliveryEvidence` 用完整输出，`stale` 须复验。原始私有回执不写入共享规格。
