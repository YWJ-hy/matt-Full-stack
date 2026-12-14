---
name: matt-full-stack
description: 在独立前后端仓库的共同父目录协调排障、修复、功能开发和验收，维护团队角色约束，也可单独调研、做原型或审查改动。
---

只读当前职责、阶段指向的指南和相关章节，不预读所有分支。下列命令从前后端共同父目录运行。

**按需展开，检查范围不缩水。** 不给搜索数量、源码深度或日志设硬上限。可先看索引和摘要，结果不全须标出未读范围并继续分批核实。拿不到必要内容就报缺口，不从局部推断无遗漏。派给调查者、worker 和 reviewer 时传递此规则。

**增量回报。** 同一接收方已持有同版依据时，只报任务键、版本、新结果与证据引用、仍有的风险或阻塞和下一步。无变化不重复播报。接收方换人、换版或引用不可读时补齐上下文。审批、异常、阶段交付和最终结论照常回报，实际回执照常登记。

## 读取本单角色约束

- 新任务运行 `node .matt/runtime/tasks.mjs intake --role <角色>`，接需求加 `--pending`。主控 `matt`、调查 `architect`、原型 `ux`、前后端 `frontend` / `backend`、用例及验收 `quality`。兼任时另取对应角色。Orca 用 bot 的合并接单回执，不重复运行。
- 已登记的实现或修复用 `intake <任务键>`，有交接引用必加 `--revision <handoffRevision>`，核对本次 `claimId`。遵循 `environment.roleConstraints` 的首次认领修订与正文，`content: null` 表示无附加约束，旧单缺快照沿用原交接。权限冲突先澄清。worker / reviewer 按[同版交接](references/claims.md#同版交接)取固定输入。
- 有稳定会话 ID 时加 `--session <ID>`。同会话仍持有完整环境时可再加 `--if-revision <environmentRevision>`；仅 `reused: true` 沿用上次 `environment`。每次读最新 `task`；[待办增量](references/issues.md)另用 `--if-pending`。换会话或上下文丢失时重新取全量，交接修订仍须校验。
- 用户明确要求长期改约束时，编辑指定角色返回的 `path`，按需新建，保留其他条目，交回可提交改动即停。单次要求只写入任务卡或规格。

## 先确定交付物

从 `environment.documents` 取 `agentDocs` 的工单和领域约定、`specs` 的规格目录（指南中称 `spec/`）。优先用项目 `_templates`，缺项查 `fallbackTemplates`。旧布局读父目录 `CLAUDE.md`（没有则 `AGENTS.md`）的 `## Agent skills` 和共享约定。多候选、缺项或升级交环境会话，缺约定按 `.matt/AI_SETUP.md` 第 1 节在父层完成 setup；勿在子仓初始化。就绪后续接阻塞步骤。

接需求先核对 `pending`。继续时先 `resume <需求ID> --brief` 或核实归属后 `resume "#编号" --brief`，只做未完部分。建档、受阻、阶段交付和复验后按[阶段交付与续做](references/issues.md)用 `checkpoint` 记录、回报并检查 `progress.reminders`。有工单或项目跟踪要求才核实工单；原地址只用于分析和获准回写，下游按本地修订与场景 ID 交接。GitHub 镜像默认关闭。

- 报障或排查：按[排障](references/diagnosis.md)用 `$mattpocock-skills:diagnosing-bugs` 先复现，不猜端、不先写功能规格。无修复授权只交证据。
- 功能或小改：先读[风险分流](references/tasks.md#先按风险分流)。fast 用已授权卡，standard 用一张卡确认职责、行为、用例和适用的交互选择；只有 full 进[完整单评审](references/full.md)，用 `$mattpocock-skills:grilling` 和 `$mattpocock-skills:domain-modeling`。各档满足开工条件才进入实现。
- 只验收：启用 E2E 才按[验收指南](references/acceptance.md)执行，关闭则说明，不自行切换。只在获准修复时转排障。
- 独立任务：调研 `$mattpocock-skills:research`、一次性原型 `$mattpocock-skills:prototype`、[审查改动](references/review.md)、PR 正文 `$mattpocock-skills:pr`。只委派本任务范围，交付即停，不套实现单，审查不授权修复。

优先采用用户点名的方法。自动流程只调用宿主允许模型调用的技能。不可用时可按工具包 `vendor/mattpocock/<短名>/SKILL.md` 及引用执行并注明来源；都缺则报告并停在该步。

> 手动入口：原版 `$mattpocock-skills:grill-with-docs` 或 `$mattpocock-skills:implement` 需请用户分别在父会话或本端会话亲自发送，待交付再继续。其他用户专用技能同理，子会话提示词和副本不算启动原版。

## 实现与交付

1. 用本次 `environment.plan` 核对排障、实现或验收的 E2E 开关与工具，缺少或配置可能变化时重查 `node .matt/runtime/run.mjs plan`。配置错误先修复。前端 UI 核对 `frontendDesign` 来源，`unknown` 先请维护者确认；启用按[前端设计指南](references/frontend-design.md)办理。
2. 启用 CodeGraph 的端查现状、排障、实现和返修优先按[派单模板](references/dispatch.md)查询，确保 worker 取得同段规则和已有索引回执。按模板认领并派单，隔离任务按[工作树指南](references/worktrees.md)固定起点和目标，每单一树，续接或返修复用原树。
3. 跨端由 Backend 先交接口路径、修订并记录回执，通知 Frontend 核对同版开发，真服务就绪后联调。普通单无变化可引用现有契约，否则用 `api.md`。技术调整修订原文件并通知下游；行为或批准范围变化只暂停相关任务，Matt 按需请架构师核实后交用户确认。
4. 各端交回同版[独立审查](references/review.md)。版本、测试、审查、未验证项写卡或 `delivery.md`。启用 E2E 按获批用例验收真实组合并留证；关闭时派发者汇总本端测试并注明 E2E 未执行，不另派 Quality。返修、合回、清理按授权办理。取消按[恢复指南](references/recovery.md)逐端核实进程、待执行与未启动项，登记回执和遗留事项。
