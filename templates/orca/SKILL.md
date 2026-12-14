---
name: matt-orca
description: 在 Orca bot 团队中处理 Matt 项目的需求、分端开发、独立审查、验收、团队角色约束或就绪检查。
---

从本 skill 的 `project.json` 取 `role`、`workspaceRoot`（共同父目录）和 `installer`。先检查安装，再按[本角色步骤](role.md)工作。父层指南在 `<workspaceRoot>/.agents/skills/matt-full-stack/`。跨工作树沿用检查返回的 `documents.agentDocs` 和 `specs` 绝对路径；旧布局读父目录 `CLAUDE.md`（没有则 `AGENTS.md`）的 Agent skills 约定。

新单按父层 `SKILL.md` 的「读取本单角色约束」执行。首次接手或恢复实现单从父目录运行 `node .matt/runtime/tasks.mjs context <键> --host orca`，核对 `claimId`、版本和 `next`。只查状态加 `--brief`。同角色 worker 和 reviewer 按父层 `references/claims.md` 的「同版交接」用 `handoff` 取得固定约束和本端规格。

## 先检查安装

日常接单从自己的 bot home 执行 `node "<installer>" doctor --quick --workspace "<workspaceRoot>" --json`，路径取自 `project.json`。只验证当前身份、必要配置与责任仓。安装、升级、配置变化、检查失败或用户要求团队就绪时去掉 `--quick`。缺本 bot 登记时按安装流程办理。冲突或映射错误交回具体缺项。派单仍须核对目标可用和真实回执。

用户要求就绪检查时，报告本 bot 的角色、实际 home、父目录、责任仓库、可读规格入口和模型策略。就绪检查的完成依据是配置和资料可读；业务开发需要具体需求及其相应授权。

## 按需交接

只精简展示，不限制检索、测试或审查范围。输出不全须说明并继续展开，无法核实就标未验证。同版同接收方的中途回复只报变化、证据位置、未决风险和下一步。新接收方须取得完整依据；消息送达、启动、审批和最终交付仍按协议逐项回执。

- 评审前调查、原型或用例委派读[评审前委派](references/protocol.md#评审前委派)；跨 bot 派实现、启动 worker 或恢复回执读[实现派单与回执](references/protocol.md#实现派单与回执)。其他情况只读角色指向的相关段落。
- 前后端直收或派修读父层 `references/dispatch.md` 公共正文和本端段。按 `references/ux.md` 核对适用的交互和业务限制。只排查交付定位证据即停；涉及跨端范围变更、风险升档或未决业务交 Matt。实现交付、返修、试合并和只审查按 `references/review.md` 在本端派独立只读审查。

- 启动 worker 用 `context` 的 `session` 或 `reviewers`。无实现单或实现模型另指定时运行 `node .matt/runtime/sessions.mjs <architect|ux|frontend|backend> --host orca`，指定模型加 `--model <模型或别名>`。展开 `workerModelArgs`；空数组沿用本 bot 默认模型。
