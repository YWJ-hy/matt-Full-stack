# 认领、派发和回执

已有键在消费父目录运行 `node .matt/runtime/tasks.mjs context <键>`（Orca 加 `--host orca`），未知键才用 `list` 查重。`context` 只读返回批准、版本、认领与回报会话、工作树、最近证据、依赖、首次认领的角色约束、`documents.files` 路径、`session` 实现配置、`reviewers` 审查计划和 E2E 设置。核对文件与获批修订一致。`next.action` 和 `next.hint` 提示下一步，不代表已授权、已执行或可重发。

责任端后的第一段是需求 ID。分包编号 `T1`、`T01` 和 `T001` 指同一任务；新单用 `T01`，旧单沿用原键。若旧账本已存在多个同编号记录，先用 `list` 和 `history <需求ID>` 核对，保留索引与历史备份，勿自动合并。

按需求 ID、项目与工单编号、原症状、场景和仓库查找原记录。两个入口使用同一键，如 `frontend/reschedule/T01`。单项可用 `frontend/reschedule`；无工单的修复用双方可辨认的模块和原症状命名，无需建单。先核对同义描述，遇到疑似同一修复时先与已有执行者核实。重复来单沿用原键，`follow <键> --return-to <新会话>` 追加返回地址。用户只询问时直接从记录及实际版本答复。

下列子命令均接在 `node .matt/runtime/tasks.mjs` 后。会话用宿主的稳定标识，`--at` 填最近读取的该任务 `version`。发生版本竞争时重新读取状态；仅成功取得认领及开工回执的会话执行对应动作。

## 日常派单

新完整功能单先按[场景检查与交接](coverage.md)执行 `check <需求ID>`。`Coverage: v1` 同包双端自动互列组合依赖，只为额外依赖传 `--integration`。Backend 先派，双方分别用 `progress --contract <readiness.contract.digest>` 发布或核对同版契约，保留 `--actor`、`--at`、`--evidence`。非派单条件按端、阶段查看 `readiness.dependencies`；`finalize` 的 `coverage.unregistered` 也可能是尚未获批的后续批次，不能据此自行派发。

优先用下列命令。每次只操作一个任务键，复用原状态机和版本锁，成功后用返回的 `version` 续接。命令只登记实际动作，不发送消息、建树、启动 worker 或代替用户审批。

1. **派发者**：`dispatch <键> --tier standard --basis "v1 S1 获批依据" --return-to <原会话> --actor <派发会话>`。档位按[分流规则](tasks.md)选 `fast`、`standard` 或 `full`。已有批准且可开工时一次登记 `approve` 和 `claim`；任一步不通过都不写入。普通单从卡内分端职责自动登记对端，不代为派单；完整单或额外组合依赖用 `--integration <键>`。必须等待的交付用 `--needs`；暂不可开工先单独 `approve --tier <档位>`，就绪后只 `claim`。按下文第 2 步发消息并登记真实 `sent` 或 `receipt`。
2. **接单方**：`begin <键> --actor <接单会话> --claim-id <本次标识> --at <版本>` 登记接单。建树后用同一命令和最新版本追加 `--tree <树ID> --tree-evidence <建树回执>`，启动后再追加 `--worker <实际ID> --evidence <启动回执>`（已登记树则省掉树参数）。宿主一次返回两份回执时可合并登记；启动失败仍须单独登记已建树。直收亲自执行用下文 `start`。
3. **接单方**：`complete <键> --actor <接单会话> --at <版本> --revision <SHA或补丁摘要> --tests <测试结果引用> --standards <规范结论引用> --spec <需求结论引用> --reviewer <ID>:standards,spec --evidence <场景与交付引用>`。双审改用 `--reviewer <ID1>:standards --reviewer <ID2>:spec`，实际 ID 互不相同且独立于实现者。`context` 和 `complete` 沿用派审参数：Orca 加 `--host orca`，指定审查模型或映射加 `--model`、`--models`，强制双审加 `--dual`。有未验证项加 `--unchecked <说明>`。先核实报告和测试对应同版；字段齐全不代表通过。
4. **派发者**：`finalize <需求ID>` 只读汇总各端的交付、阻塞、验收、合回、目录占用和清理。核对实际版本，按下文登记 `verify`、`merged` 和清理回执，再汇总给用户。旧单缺结构化报告时查 `deliveryEvidence`；`stale` 须复验。不要把原始私有回执复制进共享规格。

**可选统计。** 在已有 `progress` 回执上附 `--stage test`、`--stage review` 或 `--stage implementation` 表示进入该阶段。返修暂停用 `hold --reason rework`，普通阻塞用 `--reason blocked`。`dispatch`、`approve`、`progress`、`verify` 可重复附 `--agent <实际ID>` 补记调查、设计和验收等参与者。`finalize` 的 `stageMs` 仅累加两次阶段切换之间的墙钟毫秒，含等待，未结束区间不计；`metrics.recordedAgents` 按 worker、reviewer 和补记 ID 去重，`reworks` 只计明确标注的返修。未登记的数据不推算，零不代表没有成本。

## 分步操作与恢复

需求级进度、`pending`、`checkpoint`、`resume` 和可选 GitHub 同步见[阶段交付与续做](issues.md)。这些操作不代替批准、认领、验收或合回。`finalize` 只读，结果中的 `progress` 不会自动落盘。

1. **登记批准。** `approve <键> --tier <档位> --basis "<获批修订、场景和用户确认引用>" --return-to <原会话>`。只登记本批获批的端和任务。局部修复的 basis 可以是原症状、预期和用户明确修复的消息引用。重复 `--needs <责任端/任务键>` 表示开工需要相应交付，重复 `--integration <责任端/任务键>` 表示组合验收才需要它。可引用尚未登记的任务；确认批次缺少硬依赖时报告给用户。契约、阶段证据和测试环境等非派单条件由派发者核实并记录。
2. **认领后派发。** 核对 `list [<键>]` 的批准来源与证据。派发者执行 `claim <键> --actor <派发会话> --at <版本>`；成功后才发送一次，附键、返回地址和结果中的 `claimId`。成功送达后用 `sent <键> --actor <派发会话> --claim-id <本次标识> --at <版本> --evidence <消息回执>` 标为已派发。结果不明时用 `receipt <键> --actor <派发会话> --claim-id <本次标识> --at <版本> --evidence "<消息 ID 或发送结果不明>"` 登记结果。遇到超时、发送后进程退出或只有认领记录时，先对照原消息和 Orca 状态；确认未送达才可重新安排。直收且亲自执行的任务可在同一会话认领、开工。
3. **接单再建树。** 接单方核对标识、批准依据和执行上下文，使用 worker 时先执行 `accept <键> --actor <接单会话> --claim-id <随单标识> --at <版本>`。独立工作树创建或续接成功就执行 `progress <键> --actor <接单会话> --at <版本> --tree <宿主工作树标识> --evidence "<建树回执>"`。此时状态仍为 `accepted`，若启动失败或任务取消，可以据此核对、保留或按授权清理工作树。看到 worker 的实际启动回执后，以同一 actor、claimId 和最新版本执行 `start` 并附 `--evidence <实际启动回执>`。直收任务在本会话实际开工时可从已认领或已派发状态直接 start。接单会话管理唯一写入 worker，把 worker ID、checkout、分支、起点、目标及初始化回执记入交接记录。后续阶段沿用原执行者及原树。共享 checkout 时串行，有未隔离的修改须先完成安全交接。
4. **交付与解锁。** 分档任务一律用 `complete`；仅无档位旧单可用 `deliver <键> --actor <接单会话> --at <版本> --evidence "<固定版本、场景、测试和同版审查报告引用>"`。按 `developmentBlockedBy` 和 `integrationBlockedBy` 分别安排开工和验收。若 `integrationIssue` 提示旧卡缺职责或漏登对端，核对后用原键暂停、重新批准。前序换版时也需重新安排受影响的下游。同仓代码依赖还须核实实际提交。向 `returns` 中的会话分别报告实现、联调、验收和合回。
5. **暂停与返修。** `hold <键> --at <版本> --evidence "<阻塞、返修或待确认的差异>"`，同时通知执行者停止受影响工作，核对依赖方。按原授权返修或取得新批准后，用原键和最新 `--at` 再执行 `approve`，重列当前依赖，续接原执行者及原树。旧派单标识失效。若原会话确实无法续接，确认原 worker 停止后在 held 状态执行 `transfer <键> --at <版本> --actor <接替会话> --evidence "<停写及交接证据>"`。已合回且已清理后的新缺陷，引用旧交付登记新的修复。 未决的 Impeccable 设计问题使用 [design-hold 与核实答复](frontend-design.md)，在初次派单时登记用户会话作为 `--return-to`。

6. **取消。** Matt 核对每个已批准的责任端任务，包括已派发、已开工、暂停及未启动的项。先停止相应 worker 并核对回执，再逐项执行 `cancel <键> --at <最新版本> --evidence <退出或未启动的依据、待执行操作的实际状态>`。迟到的回执只作记录。将遗留事项和待处理操作写入交付记录，向原会话汇报。

**读进度。** `summary [<键>]` 显示实现进度、负责派审的接单会话 `reviewRequester`、阻塞依赖、组合验收与合回结果。审查是否完成以同版报告为据。旧单缺验收或合回回执显示 `unrecorded`。`tasks.md` 只维护计划和依赖。查单个任务的回执用 `list <键>`。按时间查整个需求的派单、进展和交接用 `history <需求 ID>`，如 `history reschedule`。

**登记收尾。** 验收前先按[工作树指南](worktrees.md)核对并抓取适用的上游，再从 `summary <键>` 固定 `candidate`，连同 `targets` 和实际候选 SHA、部署版本传给验收方。本单派发会话收到同版回执后执行 `verify <键> --at <版本> --actor <派发会话> --candidate <受验时的标识> --result passed|failed|unverified|not-run --evidence "<交付单或任务卡的结果引用、实际候选版本对>"`。跨端核对各端 `integration`，按端登记同一份组合证据。E2E 关闭填 `not-run`，环境缺失填 `unverified`。实际按授权合回后执行 `merged <键> --at <版本> --actor <派发会话> --evidence "<合入回执与实际 SHA>"`。这两项登记都只记录已发生的动作。

`summary` 和 `verify` 默认沿用上次记录的合并目标，首次使用各端映射仓库的当前分支。实际目标不同时，两条命令都传相同的 `--target-branch backend=<分支名>` 或 `--target-branch frontend=<分支名>`（可分别指定两端）。`candidate` 绑定本地目标和已抓取的上游提交；命令不会自动 `fetch`。任一端目标或上游提交变化时，旧回执保留，当前验收显示 `stale`，须按新版本复验。升级前未绑定目标的通过记录也显示 `stale`。实际候选或部署版本变化时仍须按实际 SHA 复验，不以 `candidate` 代替版本核对。

旧工作区可运行 `migrate` 立即拆分历史，也可等下次登记任务时自动迁移。备份或恢复时一起保留索引和 `task-history/`。写入使用短时互斥锁和原子替换。若持续提示锁占用，核实 `.matt/private/tasks.lock` 中的本机 PID 和进程；只在确认写入进程已经退出后解除残留锁。读取原记录再恢复，避免重发或重建工作树。

完整需求的任务键使用同一需求目录 ID。`approve`、`claim`、`sent`、`accept` 和 `start` 核对[本任务适用的交互选择和方案回执](ux.md)，核对规格中的待决业务任务。逐页反馈或 `design-answer` 不替代开工选择或方案确认。
