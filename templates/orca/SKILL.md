---
name: matt-orca
description: 在 Orca bot 团队中处理 Matt 项目的需求、分端开发、独立审查、验收、团队角色约束或就绪检查。
---

从本 skill 的 `project.json` 取 `role`、`installer`、共同父目录 `workspaceRoot`，执行接单后只读[角色卡](role.md)和本阶段相关段落。父层指 `<workspaceRoot>/.agents/skills/matt-full-stack/`。

**不得兼任。** Architect 规划、确认范围和首次派单后退出，不启动 worker、不汇总进度。Frontend / Backend 仅负责本端实现、返修和派审，Quality 负责用例与验收，UX 只做原型。确认、身份或交接核验失败时停下报告，不代办。

**直接沟通。** 专业问题按[点对点协作](references/protocol.md#点对点协作)用 `ask` 直达责任 Bot，谁需要用户决定谁直接问。只查进度用 `context <键> --brief` 或 `finalize <需求ID> --brief`，不经架构师、不广播、不轮询。

**任务跟踪。** 启用 GitHub 时按[GitHub 任务跟踪](references/protocol.md#github-任务跟踪)填写可外发的需求标题和 `--issue-summary`，核对 `issueSync`。审批凭据、测试日志、原始数据只留本地。

**文件边界。** 全角色遵循父层 `references/tasks.md` 的规格目录规则。通信文件用 `<workspaceRoot>/.matt/private/messages/`，详细报告用 `.matt/reports/`。交付只更新当前结果，禁止在规格目录新增过程或恢复文件。交接时核对 `audit` 或预览中的 `warnings`。

**直接调用**：Matt 脚本是命令工具，不读脚本源码猜参数或返回值。缺参只查 `node .matt/runtime/tasks.mjs <子命令> --help` 或对应工具帮助；失败先按错误恢复。仅工具维护或常规诊断无解时针对性读实现。传给 worker、reviewer 和调查者，不限制业务代码检索、测试、审查；截断继续核实，缺证据标未验证。

## 接单

首次登记按创建卡片从自己的 bot home 执行一次 `apply`。已登记后直接按下文接单。仅在获准安装、升级或修复时再执行 `apply`，身份或配置异常先报告。

本 bot home 运行 `node "<installer>" doctor --quick --intake --workspace "<workspaceRoot>" --json --lean`。新需求加 `--pending`，已有实现加 `--task <键>`，有交接必加 `--revision <handoffRevision>`。有稳定会话加 `--session <ID>`；仍持有同版环境或待办才加 `--if-revision` 或 `--if-pending` 和对应修订。仅 `reused: true` 复用环境；身份、责任仓和 `task` 每次核对。勿重复 intake。

私聊任务 `--actor` 用接单回执 `actor`，不代填其他会话。群聊接单先看回执 `room`，按[项目群话题](references/protocol.md#项目群话题)核对需求与接单者。群内不传 `--chat`，不群发。群消息缺 `room` 时停下核对宿主。

按父层 `SKILL.md`「读取本单角色约束」遵循 `environment.roleConstraints`。从 `environment.documents` 取 `agentDocs`、`specs`，`task.documents.relativeFiles` 相对 `specs`；跨树传绝对路径。旧布局核对父目录 `CLAUDE.md` 或 `AGENTS.md`。核实 `plan`、`claimId`、版本与授权。需要参数时加 `--guide`，`next.args` 是待补 `requires` 的参数数组，不是批准或已执行回执。

安装、升级、配置变化、失败或就绪检查用完整 `doctor --workspace "<workspaceRoot>" --json`。报告角色、实际 home、父目录、责任仓、规格入口、模型策略及缺项；就绪不代表开工。缺登记走安装流程。

## 按阶段交接

- **外部等待**：按[阶段交接](references/protocol.md#外部依赖与新会话)和父层 `references/issues.md` 执行。用户告知同事完成或要求盘点先 `discover` 查候选。阶段交付后 `park`、`checkpoint` 并核实停写与存档，安全释放专属聊天。已交接的用新会话 `takeover`，不按旧 worker 返修。
- 调查、设计和用例只读[评审前委派](references/protocol.md#评审前委派)相应段。派实现或启动读[派单协议](references/protocol.md#实现派单与回执)和父层 `references/claims.md` 本步；直收按 `references/dispatch.md`。排查无修复授权交证据即停，跨模块架构冲突、范围变化或需重拆时才找架构师。
- **依赖就绪**：责任端在本需求专属聊天或绑定群话题核实批准和依赖，`claim --guide` 后本轮继续按 `next` 开工。已认领则核对原 `claimId` 续接。认领和接单都不是开工回执，不得就此结束；受阻或送达不明时报告原因，不重复启动。
- **前后端执行方式**：先看 `environment.session.implementationMode` 和本单 `next`。`worker` 必须 `begin` 委派实现、自测与返修，主会话不写代码，启动失败不得切回主会话。`direct` 仅主会话 `start`。`auto` 默认 `start`，复杂或并行任务可在开工前选 `begin`。返修沿用原执行者、原树；有 `resumeWorker` 只续接原 worker。
- **仅委派和独立派审**：用 `prepare --for worker|review --host orca` 核对启动资格，补查配置用 `context <键> --host orca --view worker` 或 `--view review`。临时覆盖实现 worker 用 `sessions.mjs <角色> --host orca` 加 `--agent`、`--model`、`--effort`；任务命令上这三项覆盖派审。新建只传 `workerArgs`，不重复加 `workerModelArgs`。
- 实现、返修和每位 reviewer 的启动或续接正文都要写入 CodeGraph 指令。优先原样传 `prepare` 或 `sessions.mjs` 的 `instruction`。复用接单或 `context` 时取 `session.instruction`，派审取与 `reviewers` 同级的 `reviewInstruction`。每人只传一次，不只传路径，不加进 `workerArgs`。
- 实现、返修、试合并及只审查均由本端按 `references/review.md` 派独立只读审查。首审全量，局部返修增量复审，只返修阻塞项，三轮仍阻塞暂停请用户决策。遵循 `references/ux.md` 适用限制。同版同接收人只报变化、证据、风险及下一步；换人或换版补齐依据，审批和实际回执不可省。
