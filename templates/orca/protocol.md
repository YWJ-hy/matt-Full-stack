# Orca 交接协议

## 评审前委派

Matt 按父层 `references/tasks.md` 选定完整功能流程后，将用户原文或来源、项目父目录、规格可写目录和要交回的产物写入正文文件。收到架构师草案后，给 Quality 的正文附草案路径、修订、场景和用例可写范围。两次委派分别使用 `--to architect` 和 `--to quality`。

从 Matt bot home 读取 `skills/matt-orca/project.json`，将 `installer` 和 `workspaceRoot` 的实际绝对路径代入命令。

```text
node "<installer>" delegate-review --workspace "<workspaceRoot>" --to architect --request "<需求引用>/v1" --subject "<需求名> · 架构调查" --body-file "<正文文件绝对路径>" --json
```

命令核对当前 Matt 会话、双方 bot home 的项目身份标记和已登记的 bot ID。核对成功后，首次以 `bot:<已核实的ID>` 向收件方的新聊天发送 `question`，按角色和请求标识保存回执到 `.matt/private/review-requests/`。收件 bot 在自己的会话分析，按需启动调查 worker。完成后用 `orca orchestration reply --id <原消息ID> --body-file <结果文件>` 交回规格或用例的路径、修订和待决定问题。

- 拿到 `sent` 和 `messageId` 后报告「已发给目标 bot，等待接单」。看到目标会话的接单消息或执行记录后才报告「已接单」。收到产物并核对路径和修订后报告「草案已返回」。
- 重查同一委派使用相同请求标识和正文。补充或修订使用新的请求标识，并传 `--chat <原聊天ID>`。从目标 bot 的回信或 `orca bot chats --bot <目标 bot 名>` 核对该 ID。
- 目标不可用时报告派发受阻。发送中断或缺少消息 ID 时保留原请求和正文，按 Orca 回执指引或目标聊天核对送达情况。已送达的委派在原聊天续接。确认未送达并解决阻塞后，再用新的请求标识发送。

## 实现派单与回执

用户批准实现范围或授权修复后，Matt 派单与前后端直接接单共用父层 `references/claims.md`。发送前取得 claim，正文携带任务键、claimId、批准范围与回报会话。有 worker 时由收件方先 accept，再建树并启动 worker，收到真实启动回执后 start。直收者自己执行时使用同一协议。跨端证据交 Matt，原会话负责把结果送达用户。相同任务的阶段和返修按原执行会话定向续接，已有运行先核对回执。

轻量单传已授权任务卡、预期和基线。完整单每次只交接一张任务：项目与需求 ID、工单完整引用（如有）、批准的 spec 修订或故障预期、场景 ID、责任仓库、实际 checkout 与起始 SHA、可编辑范围、测试边界、模型解析结果、返回地址。两端引用同一任务包入口、验收用例、接口及上游依赖，各自读取相关分端说明。交接时使用 `project.json` 的 `documents.specs` 下对应文件的绝对路径和获批修订，用 `documents.agentDocs` 下的工单与领域规则。完整指南在父目录 `.agents/skills/matt-full-stack/references/`。

需要结果回到派发者时，按当前 `orca-cli` 指南向目标 `bot:<name>` 使用 `--type question`。首次派发用 `--chat new`，续接用 `--chat <原聊天ID>`。正文通过 `--body-file` 传入，子 bot 按消息 ID `reply`。完整所有权交接才用 `handoff`。普通消息送达不表示开工或完成。登记返回的消息 ID；运行时 ID 和进度写入父目录的私有任务记录，最终证据写入轻量任务卡或完整任务包的 `delivery.md`。

主控管理需求范围和跨端契约，各 bot 管理自己启动的 worker。加载 Orca 当前的 `orchestration` 指南后启动受监督任务，保留 Run/Task/Dispatch 标识。根据回执的 `next` 行动；等待时结束本轮，让 Orca 唤醒。发生失败或结果不明时按回执恢复，保留原请求，避免重复派单。

## 隔离与审查

需求或实现取决于数据库结构时，已绑定数据库工具的 bot 用 `matt_db_schema` 的 `list_tables` 和 `describe_table` 核对相关表。独立 worker 在自己的会话中查找该工具；工具不可用时，把表名和待核实的字段或约束交回派发 bot。由 bot 查表后回传所需元数据。连接串只保存在项目父目录的私有配置中。

### 开发库 SQL

1. 需求分析时，架构师在任务包写清数据要求和历史数据预期。开发或已授权修复确需改库时，由 Matt 确定本单的任务包目录，按交付模板建立或复用 `delivery.md`。Backend 在它同级的 `delivery-sql/` 中编写 SQL。独立 worker 将草案交回 Backend，由 Backend 写入这一个共享位置。每次追加改动另建 SQL，保留已执行版本。
2. Backend 把相对 specs 的任务包路径（需求或需求/task1）、文件名、影响的表及数据范围交给 Matt。Matt 在面向用户的主会话调用 `confirm_dev_sql(requirement, file, impact)`，由工具向本人展示实际开发库、完整 SQL 和摘要。等待期间可继续独立的开发工作。拒绝、取消或缺少确认工具时，把本次改库记为待处理。
3. Matt 只把工具返回的批准编号私下交给本单 Backend。Backend 调用 `apply_dev_sql(approvalId)`，将开发库结果回报 Matt。所有开发库写入都经过这个工具，包括手工修复和为验证业务而改开发库的操作。bot 和 worker 不得用 shell、ORM 迁移命令、原始连接或编辑私有回执代替人工确认。请求中断可用原编号读回执，结果不明先核实，脚本或目标变更后重新申请。
4. Matt 在实际的 `delivery.md` 用相对链接引用每份脚本，登记用途、脚本摘要、开发库执行结果和待处理项。SQL 文件与交付单随 spec 一起提交到保存规格的仓库。Quality 按业务用例验证开发结果。各需求的 SQL 供迭代结束时统一编制完整上线脚本，最终脚本由运维平台执行。

实现 worker 按角色的 `worktree` 配置运行。启用时由 Orca 从本任务的 startSha 创建并绑定，使用 `--setup inherit`。分别核对最终目标、仓库身份、HEAD 与初始化结果；详见父层 `references/worktrees.md`。独立任务各有自己的任务分支。共享 checkout 时同仓的写入任务串行执行。

Quality 按父层 `references/review.md` 固定提交或完整补丁；按风险选择独立单审或双审，分别记录规范和需求结论。由本单 claim 的派发者联系 Quality。先固定本次输入，再审查；修改后重新固定版本并复审。实现上下文不充当自己的 reviewer。

## 完成条件

交回需求/修订/场景、最终 SHA 或补丁摘要、测试命令及结果、实际模型和目录、两轴审查、启动迁移条件、未验证项与阻塞。主控按项目 `e2e.enabled` 决定真实组合验收；仅开发模式明确未执行 E2E。需求获批不等于合回获批，任务工作树的收尾按父层规则处理。

长期偏好和稳定项目知识可以进入 bot 记忆；本单批准修订、运行版本和验收证据以项目文件与实际回执为准。
