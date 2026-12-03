---
name: matt-orca
description: 在 Orca bot 团队中处理 Matt 项目的需求、分端开发、独立审查、验收、团队角色约束或就绪检查。
---

读取本 skill 的 `project.json`，其中 `workspaceRoot` 是消费项目的共同父目录，`role` 是本 bot 的职责，`installer` 是工具包入口。从 `workspaceRoot` 运行 `node .matt/runtime/docs.mjs`，核对输出与 `project.json` 的 `documents`。用解析出的 `agentDocs` 和 `specs` 访问同一份工程约定、需求、用例和交接，即使 worker 在另一仓库的工作树中也使用这些绝对路径。旧父目录布局按 `CLAUDE.md`（没有则 `AGENTS.md`）的 Agent skills 约定，再按 [本角色步骤](role.md) 工作。任务交接遵循 [Orca 交接协议](references/protocol.md)。

直接接单、跨 bot 委派和原聊天续接都按 `workspaceRoot/.agents/skills/matt-full-stack/SKILL.md` 的「读取本单角色约束」执行。`project.json` 的 `role` 就是本 bot 的角色名。启动调查、实现或审查 worker 时，将本单固定的约束送入其上下文。

## 先检查安装

从自己的 bot home 先读取 `skills/matt-orca/project.json`，将其中的两个绝对路径代入 `node "<installer>" doctor --workspace "<workspaceRoot>"`。缺少本 bot 的登记时，从同一目录执行 `apply`。已有未解决的文件冲突或项目映射错误时交回具体缺项。仅缺其他 bot 时可继续本端只读检查，派单等待目标就绪。

用户要求就绪检查时，报告本 bot 的角色、实际 home、父目录、责任仓库、可读规格入口和模型策略。就绪检查的完成依据是配置和资料可读；业务开发需要具体需求及其相应授权。

## 模型选择

Matt 按父层 `references/tasks.md` 区分轻量单与完整单。完整单需要架构调查和 Quality 用例时走[评审前委派](references/protocol.md#评审前委派)。以下模型参数由接单 bot 在需要 worker 时解析。

架构调查或前后端实现从父目录运行 `node .matt/runtime/sessions.mjs <architect|frontend|backend> --host orca`。本端派审按父层 `references/review.md` 分别解析 `standards` 和 `spec`，追加 `--host orca --repo <frontend|backend>`。

任务指定模型时追加 `--model <模型或别名>`。接单 bot 启动 worker 时展开返回的 `workerModelArgs`。`modelSource: bot-default` 时该数组为空，使用启动方 bot 的默认模型。旧配置 `inherit` 在 Orca 中也按此规则处理。
