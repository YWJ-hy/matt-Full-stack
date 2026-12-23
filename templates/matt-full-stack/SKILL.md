---
name: matt-full-stack
description: 仅在用户主动调用 $matt-full-stack 时使用，协调前后端需求、开发、排障和验收。普通编码请求不自动触发。
disable-model-invocation: true
---

仅用户为本任务明确调用 `$matt-full-stack` 或要求使用本工作流时启动。讨论、引用、配置或停用不算调用，按普通请求处理，不执行下文。追问、续做和已派子任务沿用；新任务不继承。

T3（父层指令或 `environment.session.host` 为 `t3`）主会话按 [T3 派单](references/t3.md) 协调，复用本轮接单。已派工程端、Quality 和子 Agent 只执行本角色交接，不重复接需求或访谈。

从共同父目录运行 `node .matt/runtime/tasks.mjs`（下文省略前缀）。只读本角色当前阶段；`rules <阶段>` 返回指南原文，链接相对 `references/`。缺参查子命令 `--help`，先按错误恢复，仅工具维护或仍无法定位时读脚本。传给所有子会话。

**按需展开，检查范围不缩水。** 检索、源码及日志不设硬上限。截断须标出未读范围并继续分批核实，缺证据标未验证。调查者、worker 和 reviewer 同样遵守。

**增量回报。** 同人同版只报键、版本、变化、证据、风险和下一步；换人、换版或不可读补齐依据。审批、异常、阶段交付和最终结论照常回报，登记实际回执。

**规格边界。** 按[目录规则](references/tasks.md#规格目录规则)只写本档模板和获准附件。通信放 `.matt/private/messages/`，报告放 `.matt/reports/`，不另建交接文档。交付只更新结果和未解风险。交接查 `audit <需求ID>` 或 `check`、`checkpoint` 预览的 `warnings`，不自动清理。

## 读取本单角色约束

- 新任务 `intake --role <角色> --lean`，接需求加 `--pending`。需求与派单 `architect`、前后端 `frontend` / `backend`、用例及验收 `quality`。兼任逐角色取约束。
- 实现或修复用 `intake <任务键> --lean`，有交接必加 `--revision <handoffRevision>` 并核对 `claimId`。遵循 `environment.roleConstraints` 固定正文，`content: null` 表示无附加约束，旧单缺快照沿用原交接。`relativeFiles` 相对 `specs`。权限冲突先澄清。worker / reviewer 按[同版交接](references/claims.md#同版交接)取固定输入。
- `intake --lean` 有稳定会话（有键须有修订）加 `--delta --session <ID>`，四个目录相对 `documents.relativeTo`。仅同人同角色同模型持有完整结果时按[同版交接](references/claims.md#同版交接)和[待办](references/issues.md)复用；换人、换模型或强度、换轮次、压缩或存疑去掉条件参数取全量。
- 用户明确要求长期改约束时，编辑指定角色返回的 `path`，按需新建，保留其他条目，交回可提交改动即停。单次要求只写入任务卡或规格。

## 先确定交付物

用 `environment.documents` 的 `agentDocs` 查工单与领域约定、`specs` 查规格。模板优先项目 `_templates`，缺项查 `fallbackTemplates`。旧布局读父目录 `CLAUDE.md` 或 `AGENTS.md` 的共享约定。缺项、歧义或升级交环境会话按 `.matt/AI_SETUP.md` 在父层解决，勿在子仓初始化。

先核对 `pending`；续做用 `resume <需求ID> --brief` 或核实归属后用 `resume "#编号" --brief`。建档、受阻、阶段交付及复验后按[续做指南](references/issues.md)用 `checkpoint` 存档、回报并查提醒。GitHub 镜像默认关闭。

新需求先按[原始资料基线](references/sources.md)固定输入，原文与明确决定共同生效，不用摘要代替。Quality 先独立读原文再核覆盖。实现与本端 Spec Reviewer 只使用同版 `readiness.sources` 和同组工程约束；依据冲突升级，不自行扩大范围。旧单沿原批准，不自动迁移。

**外部依赖**：先 `discover` 核实版本再建议续做。按[阶段交接](references/issues.md#外部依赖与会话交接)获准 `park`、存档、释放；新会话原键 `takeover`，不轮询、不算返修。

- 报障或排查：按[排障](references/diagnosis.md)用 `$mattpocock-skills:diagnosing-bugs` 先复现，不猜端、不先写功能规格。无修复授权只交证据。
- 新功能需求（含单端小功能、旧模块新增行为）先 `rules intake` 分流。完整单、风险不明、已有设计或数据影响补读 [tasks 全文](references/tasks.md)。完整单、风险不明、用户指定完整流程及非 T3 按[完整访谈](references/full.md#调查并澄清)自动使用 `$mattpocock-skills:grilling` 和 `$mattpocock-skills:domain-modeling`。各档先确认摘要，再定档、确认实施授权。
- 修复、维护、调研、审查及续做不自动访谈；修复仍按排障，历史任务沿用原审批门槛。
- 只验收：启用 E2E 才按[验收指南](references/acceptance.md)执行，关闭则说明，不自行切换。T3 完整单或启用 E2E 的普通单按[多会话协作](references/t3-team.md)先经用户授权创建 Quality，再确认需求、用例和执行授权；Quality 记录失败但不猜责任端，先用只读 Diagnosis 核实再派修。只在获准修复时转排障。
- 独立任务：调研 `$mattpocock-skills:research`、[审查改动](references/review.md)、PR 正文 `$mattpocock-skills:pr`。只委派本任务范围，交付即停，不套实现单，审查不授权修复。

优先采用用户点名的方法。自动流程只调用宿主允许模型调用的技能。不可用时可按工具包 `vendor/mattpocock/<短名>/SKILL.md` 及引用执行并注明来源；都缺则报告并停在该步。

> 手动入口：原版 `$mattpocock-skills:grill-with-docs` 和 `$mattpocock-skills:implement` 仅用户可启动。复用同版访谈，不重复提问。

## 实现与交付

直接开发、委派和返修按本端 `rules frontend` 或 `rules backend` 执行**工程约定优先、验证方式自适应**。双端都负责则读 [实施全文](references/dispatch.md)。编码前按 `briefing` 核实本端原文，完整映射做 `preflight`。逐仓核实测试策略，不强制 TDD；派单传本端约束、验证目标和允许方式，技能和示例不授予额外权限。原文、契约、用例和审查标准不因模型或输出格式而变。

1. 排障、实现、验收按 `environment.plan` 核对 E2E 和工具，缺失或可能变化时查 `node .matt/runtime/run.mjs plan`，错误先修复。UI 遵循前端实读仓规和用户要求。
2. 启用 CodeGraph 时优先按[派单模板](references/dispatch.md)查询，按回执委派独立 worker 并传规则和索引回执。隔离按[工作树指南](references/worktrees.md)固定起点和目标，每单一树，续做或返修复用原人原树。
3. 架构师先交边界、契约、验收条件和任务；Backend 负责接口实现与契约变更说明，Frontend 按同版契约并行开发。前后端默认直接沟通，调用方式、字段补充、普通错误处理和小范围兼容由双方闭环，不通过架构师中转。技术缺口先由 Backend 修订并通知 Frontend；业务规则、优先级、交互取舍或验收标准直接在当前会话问用户；只有契约、数据模型、权限、安全、兼容迁移或跨模块设计变化才升级架构师。接口按 L0/L1/L2/L3 分级，Frontend 只复核受影响场景；契约有效后各端独立交付，双端交付且真服务就绪才联调。
4. 自测后有授权的独立分支先本地提交，否则固定补丁。按[独立审查](references/review.md)首审全量、局部返修增量复审。只修阻塞，三轮仍阻塞停请用户决策。卡或 `delivery.md` 记版本、测试、审查、未验证项。E2E 开启按获批用例验收真实组合留证；关闭则核实本端测试、注明未执行，不另派验收。返修、合回、清理须授权。取消按[恢复指南](references/recovery.md)逐端核实进程、待执行与未启动项，登记回执和遗留。
