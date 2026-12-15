---
name: matt-orca
description: 在 Orca bot 团队中处理 Matt 项目的需求、分端开发、独立审查、验收、团队角色约束或就绪检查。
---

从本 skill 的 `project.json` 取 `role`、`workspaceRoot`（共同父目录）和 `installer`。先检查安装，再按[本角色步骤](role.md)工作。父层指南在 `<workspaceRoot>/.agents/skills/matt-full-stack/`。跨工作树沿用检查返回的 `documents.agentDocs` 和 `specs` 绝对路径；旧布局读父目录 `CLAUDE.md`（没有则 `AGENTS.md`）的 Agent skills 约定。

按父层 `SKILL.md` 的「读取本单角色约束」使用合并回执。`environment` 提供 `roleConstraints`、`documents`、`plan` 和适用的 `session`、`reviewers`。已有实现单核对最新 `task` 的 `claimId`、版本和 `next`。同角色 worker 和 reviewer 按父层 `references/claims.md` 的「同版交接」用 `handoff` 取固定输入。

## 先检查安装

日常接单从自己的 bot home 执行 `node "<installer>" doctor --quick --intake --workspace "<workspaceRoot>" --json`，路径取自 `project.json`。新需求加 `--pending`，前后端接手或恢复本端实现加 `--task <键>`，收到交接引用必加 `--revision <handoffRevision>`。有稳定会话标识时加 `--session <ID>`；同会话持有完整环境或待办时分别按父层规则用 `--if-revision` 或 `--if-pending`。仅 `reused: true` 复用环境，身份、责任仓和任务仍看本轮。无需重复执行父层接单命令。

安装、升级、配置变化、检查失败或团队就绪要求运行完整 `doctor --workspace "<workspaceRoot>" --json`，不带快速接单参数。缺本 bot 登记时按安装流程办理。冲突或映射错误交回具体缺项。派单仍须核对目标可用和真实回执。

用户要求就绪检查时，报告本 bot 的角色、实际 home、父目录、责任仓库、可读规格入口和模型策略。就绪检查的完成依据是配置和资料可读；业务开发需要具体需求及其相应授权。

## 按需交接

只精简展示，不限制检索、测试或审查范围。输出不全须说明并继续展开，无法核实就标未验证。同版同接收方的中途回复只报变化、证据位置、未决风险和下一步。新接收方须取得完整依据；消息送达、启动、审批和最终交付仍按协议逐项回执。

- 评审前调查、原型或用例委派读[评审前委派](references/protocol.md#评审前委派)；跨 bot 派实现、启动 worker 或恢复回执读[实现派单与回执](references/protocol.md#实现派单与回执)。其他情况只读角色指向的相关段落。
- 前后端直收或派修读父层 `references/dispatch.md` 公共正文和本端段。按 `references/ux.md` 核对适用的交互和业务限制。只排查交付定位证据即停；涉及跨端范围变更、风险升档或未决业务交 Matt。实现交付、返修、试合并和只审查按 `references/review.md` 在本端派独立只读审查。

- 每次新派 worker 或 reviewer 都从共同父目录取当前配置。有任务键用 `node .matt/runtime/tasks.mjs context <键> --host orca` 的 `session` 或 `reviewers`；刚取得的同参数 `intake` 也可用。无任务键或临时指定实现工具时用 `node .matt/runtime/sessions.mjs <matt|architect|ux|frontend|backend|quality> --host orca`，按需加 `--agent`、`--model`、`--effort`。`context` 上的这三项只覆盖派审。
- 新建时按[派单与回执](references/protocol.md#实现派单与回执)展开 `workerArgs`，不重复加 `workerModelArgs`。有 `resumeWorker` 则核实并续接原 worker，不新建或换工具、模型、推理强度。配置不会授权新任务或改变角色职责。
