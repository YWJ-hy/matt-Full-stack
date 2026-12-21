---
name: matt-full-stack
description: 仅在用户主动调用 $matt-full-stack 时使用，协调前后端需求、开发、排障和验收。普通编码请求不自动触发。
disable-model-invocation: true
---

T3 Code 和普通模式仅在用户为本任务明确调用 `$matt-full-stack` 或要求使用 matt-full-stack 工作流时启动。讨论、引用、配置或要求停用工作流不算调用。未启用时按普通请求处理，不执行下文。已启用任务的追问、续做和已派子任务无需重复调用；新任务不继承。

T3 Code 工作区（父层指令或 `environment.session.host` 为 `t3`）按 [T3 精简派单](references/t3.md) 协调，复用本轮接单结果，不走 Orca Bot 通信。普通或完整单优先提议[独立工程与 Quality 会话](references/t3-team.md)，按本单授权分阶段设计用例、开发、派审和验收。已收到同版任务的工程会话和子 Agent 只执行交接职责。

只读本角色当前阶段，不预读其他分支。从共同父目录直接调用 `.matt/runtime/`，不读工作流脚本源码猜参数或返回值。缺参只查 `node .matt/runtime/tasks.mjs <子命令> --help` 或相应工具帮助；失败先按错误恢复，仅工具维护或诊断仍无法定位时读相关实现。传给所有子会话。

**按需展开，检查范围不缩水。** 检索、源码及日志不设硬上限。截断须标出未读范围并继续分批核实，缺证据标未验证。调查者、worker 和 reviewer 同样遵守。

**增量回报。** 同人同版只报键、版本、变化、证据、风险和下一步；换人、换版或不可读补齐依据。审批、异常、阶段交付和最终结论照常回报，登记实际回执。

**规格边界。** 遵循[规格目录规则](references/tasks.md#规格目录规则)。只写本档模板和获准附件。通信正文放 `.matt/private/messages/`，过程报告放 `.matt/reports/`，不另建交接文档。交付只更新当前结果和未解风险。交接前查看 `tasks.mjs audit <需求ID>` 或 `check`、`checkpoint` 预览的 `warnings`，不自动清理已有文件。

## 读取本单角色约束

- 新任务运行 `node .matt/runtime/tasks.mjs intake --role <角色> --lean`，接需求加 `--pending`。需求与派单 `architect`、前后端 `frontend` / `backend`、用例及验收 `quality`。兼任时另取对应角色的约束。
- 实现或修复用 `intake <任务键> --lean`，有交接必加 `--revision <handoffRevision>` 并核对 `claimId`。遵循 `environment.roleConstraints` 固定正文，`content: null` 表示无附加约束，旧单缺快照沿用原交接。`relativeFiles` 相对 `specs`。权限冲突先澄清。worker / reviewer 按[同版交接](references/claims.md#同版交接)取固定输入。
- 有稳定会话加 `--session <ID>`，仍持有完整环境才加 `--if-revision <environmentRevision>`。仅 `reused: true` 复用 `environment`，总是核对最新 `task` 和交接修订。[待办增量](references/issues.md)另用 `--if-pending`。
- 用户明确要求长期改约束时，编辑指定角色返回的 `path`，按需新建，保留其他条目，交回可提交改动即停。单次要求只写入任务卡或规格。

## 先确定交付物

用 `environment.documents` 的 `agentDocs` 查工单与领域约定、`specs` 查规格。模板优先项目 `_templates`，缺项查 `fallbackTemplates`。旧布局读父目录 `CLAUDE.md` 或 `AGENTS.md` 的共享约定。缺项、歧义或升级交环境会话按 `.matt/AI_SETUP.md` 在父层解决，勿在子仓初始化。

先核对 `pending`；续做用 `resume <需求ID> --brief` 或核实归属后用 `resume "#编号" --brief`。建档、受阻、阶段交付及复验后按[续做指南](references/issues.md)用 `checkpoint` 存档、回报并查提醒。GitHub 镜像默认关闭。

新需求先按[原始资料基线](references/sources.md)固定输入，原文与明确决定共同生效，不用摘要代替。Quality 先独立读原文再核覆盖。实现与本端 Spec Reviewer 只使用同版 `readiness.sources` 和同组工程约束；依据冲突升级，不自行扩大范围。旧单沿原批准，不自动迁移。

**外部依赖**：同事无需使用本工具。用户说「登记模块做好了」或要求盘点时，先只读 `discover --query 登记` 或 `discover`，核实真实版本再建议续做。按[阶段交接](references/issues.md#外部依赖与会话交接)批准延期范围，阶段交付后 `park`、存档、释放会话，不轮询。新会话按原键 `takeover`，只做已核实且获批的事项，不当作旧阶段返修。

- 报障或排查：按[排障](references/diagnosis.md)用 `$mattpocock-skills:diagnosing-bugs` 先复现，不猜端、不先写功能规格。无修复授权只交证据。
- 新功能需求（含单端小功能、旧模块新增行为）一律先按[完整访谈](references/full.md#调查并澄清)自动使用 `$mattpocock-skills:grilling` 和 `$mattpocock-skills:domain-modeling`，执行 `grill-with-docs` 的全部步骤。用户确认需求摘要后按[风险分流](references/tasks.md#先按风险分流)准备任务卡或完整包，再按原流程确认业务实施授权。
- 修复、纯维护、独立调研、审查和已批准需求的续做不自动升级为新功能访谈；其中修复仍按[排障](references/diagnosis.md)，其他任务按对应独立流程办理。历史任务沿用其原审批门槛，不回溯重问。
- 只验收：启用 E2E 才按[验收指南](references/acceptance.md)执行，关闭则说明，不自行切换。T3 完整单或启用 E2E 的普通单按[多会话协作](references/t3-team.md)先经用户授权创建 Quality，再确认需求、用例和执行授权；Quality 记录失败但不猜责任端，先用只读 Diagnosis 核实再派修。只在获准修复时转排障。
- 独立任务：调研 `$mattpocock-skills:research`、[审查改动](references/review.md)、PR 正文 `$mattpocock-skills:pr`。只委派本任务范围，交付即停，不套实现单，审查不授权修复。

优先采用用户点名的方法。自动流程只调用宿主允许模型调用的技能。不可用时可按工具包 `vendor/mattpocock/<短名>/SKILL.md` 及引用执行并注明来源；都缺则报告并停在该步。

> 手动入口：原版 `$mattpocock-skills:grill-with-docs` 和 `$mattpocock-skills:implement` 仅用户可启动。新功能已自动使用前者指定的两个技能，无需再发包装命令；用户已启动时复用本次访谈，不重复提问。

## 实现与交付

直接开发、委派和返修都按[实施规则](references/dispatch.md)执行**工程约定优先、验证方式自适应**。前后端分别核对本仓测试策略，不强制 TDD。派单传本端约束、验证目标和允许方式；技能和示例不授予额外权限。验证方式可以不同，获批预期和通过门槛不变。

1. 用本次 `environment.plan` 核对排障、实现或验收的 E2E 开关与工具，缺少或配置可能变化时重查 `node .matt/runtime/run.mjs plan`。配置错误先修复。前端 UI 遵循前端会话实际读取的仓库约束和用户要求。
2. 有委派需求时按任务回执安排独立执行会话。启用 CodeGraph 的端优先按[派单模板](references/dispatch.md)查询，委派时将同段规则和索引回执交给 worker。隔离任务按[工作树指南](references/worktrees.md)固定起点和目标，每单一树，续接或返修复用原执行者和原树。
3. 跨端由 Backend 先交接口路径、修订并记录回执，通知 Frontend 核对同版契约。契约有效时双端独立开发、审查、返修和交付，不因对端暂停而停审；双端交付、真服务就绪后再联调验收。普通单无变化可引用现有契约，否则用 `api.md`。技术调整修订原文件并通知下游；行为或批准范围变化只暂停相关任务，发现方直接请用户确认，涉及范围或架构再请架构师修订。
4. 各端自测后，有授权的独立任务分支先本地提交，否则固定补丁，再按[独立审查](references/review.md)首审全量、局部返修增量复审。只返修阻塞项，三轮仍阻塞暂停请用户决策。版本、测试、审查、未验证项写卡或 `delivery.md`。启用 E2E 按获批用例验收真实组合并留证；关闭时各端核实本端测试并注明 E2E 未执行，不另派 Quality。返修、合回、清理按授权办理。取消按[恢复指南](references/recovery.md)逐端核实进程、待执行与未启动项，登记回执和遗留事项。
