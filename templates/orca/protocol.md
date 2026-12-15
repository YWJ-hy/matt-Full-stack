# Orca 交接协议

## 项目群话题

仅在 Orca 项目群使用本节。`tasks` 指在共同父目录运行 `node .matt/runtime/tasks.mjs`。脚本缺参查该命令的 `--help`。

- 普通消息由 Matt 接单。明确点名单个角色时，该角色按直收规则办理。多人讨论只回答被问的部分，交 Matt 汇总。只讨论、同步状态或接收其他 bot 的回复时不领新单。`room.defaultMatt` 为假时建议用户把 Replies 设为项目的 Matt，勿要求所有人响应。
- 新需求定下 ID 后，接单者执行 `tasks room <需求ID> --apply`，只绑定当前话题。已有 `room.requirement` 直接续接，另一需求请用户新开话题。`--return-to` 用 `room.returnTo`，`--actor` 用各自 `room.actor`。私聊旧单回原会话，不迁移。只有 `room.reporter` 统一派单、提问和回报。跨端或业务未决的直接请求先交 Matt 统筹，再由 Matt 绑定。
- 本节覆盖下文私聊的 `--chat` 示例。群内 `delegate-review` 的 `--request` 以 `<需求ID>/` 开头，首次及续派均省略 `--chat`。实现用 `prepare --for dispatch` 的 `recipientArgs` 定向发送，回信用原消息 ID。群内问答对成员可见，只交必要摘要、范围、同版引用和阻塞。工作进程和审查会话由责任端单独启动，不拉入群、不向全员转发或重复派单。
- 拆分、交互和开发中选择都在原话题展示完整问题及回复格式，原提问者用 `--via orca` 核对用户答复。用户可以在答复前加 `@实际接单者名 `。收不到或无法核验时保持待确认。其他成员回复、转述、自动通知、另一话题都不算授权。原业务评审、改库和合回授权条件不变。
- 需要同步时由接单者执行 `tasks room <需求ID> --report`，已汇报过加 `--if-revision <同话题上次已发送的 revision>`。在本话题用正常回复说明变化、风险与下一步。`changed: false` 时不重复播报，用户直接询问仍须答复。新阻塞及时定向交回。不转发整个回执、本机路径、私有证据或会话标识。

## 评审前委派

新完整功能单遵循父层 `references/coverage.md`。Matt 交给架构师业务目标、项目绑定、获准资料和排除项。未获用户明确授权时，架构师及调查者不得为查找旧系统而探测外部目录或列举其他项目。正式建包后架构师只运行 `node .matt/runtime/tasks.mjs check <需求ID> --draft --lean` 自检。Matt 将本版场景、各端职责与协作约束交给 Quality，收齐用例后在共同父目录运行 `node .matt/runtime/tasks.mjs check <需求ID> --lean` 再提交业务评审。

普通单由 Matt 直接整理 `task.md`。仅需补专业意见时按下方命令委派对应角色，限定卡内可写范围或只读取证，复用同一张卡。完整单按以下顺序委派。

Matt 按父层分流选定完整功能流程后，将核实的需求正文、影响预期的讨论、项目父目录、规格可写目录和要交回的产物写入委派正文。需求包带设计时，把收件人可读的附件或正文、用户对用途和版本的原话一并交给架构师。要求架构师随草案交回符合条件的 ADR 提议，即使本轮只授权写 spec。

1. **初查**用 `--to architect --request <需求ID>/v1`。正文明确：原本单项直接交正式草案；拟拆多项只交调查结论和 `tasks.md` 预案，等待续派。此时及修改预案时不传 `--requirement`。
2. **多任务预审**按父层 `references/tasks.md` 的「拆分预审」用 `tasks.mjs split` 在原用户会话展示每项工作简介和建议，等用户确认。修改、合并、删减、调序在原架构师聊天续改，重发整版。仅 `confirmed` 后使用 `--to architect --request <需求ID>/packages-<问题ID> --requirement <需求ID> --chat <原架构师聊天ID>` 续派正式建包，正文附同版 `revision` 和编号。预审不授权开工。
3. **正式草案返回后**，Matt 从 `shared.md` 打开本版采用的数据设计，核对修订和覆盖的场景。用 `--to quality --request <需求ID>/cases-v1 --requirement <需求ID>`，正文附需求 ID、本地草案及适用模型的路径、修订、场景 ID 和用例可写范围。Quality 从同版规则独立设计用例，交回场景对应的用例 ID、路径、修订和未决预期。Matt 将影响业务的选择连同用例交用户确认。旧单按原修订续接，不补预审。

架构师在本版 spec 标出交互选择的范围和未决业务任务。Matt 按父层 `references/ux.md` 在开工确认里给选项，不分析页面；用户选择先看方案之后才发设计单。

从 Matt bot home 读取 `skills/matt-orca/project.json`，将 `installer` 和 `workspaceRoot` 的实际绝对路径代入命令。

```text
node "<installer>" delegate-review --workspace "<workspaceRoot>" --to architect --request "<需求ID>/v1" --subject "<需求名> · 架构调查" --body-file "<正文文件绝对路径>" --json
```

命令核对当前 Matt 会话、双方 bot home 的项目身份标记和已登记的 bot ID。核对成功后，首次以 `bot:<已核实的ID>` 向收件方的新聊天发送 `question`，按角色和请求标识保存回执到 `.matt/private/review-requests/`。收件 bot 在自己的会话分析。架构师启动调查 worker 时将 `environment.session.instruction` 原文放进只读任务正文，缺项用 `node .matt/runtime/sessions.mjs architect --host orca` 取 `instruction`。完成后用 `orca orchestration reply --id <原消息ID> --body-file <结果文件>` 交回规格或用例的路径、修订和待决定问题。

- 拿到 `sent` 和 `messageId` 后报告「已发给目标 bot，等待接单」。看到目标会话的接单消息或执行记录后才报告「已接单」。收到产物并核对路径和修订后报告「草案已返回」。
- 重查同一委派使用相同请求标识和正文。补充或修订使用新的请求标识，并传 `--chat <原聊天ID>`。从目标 bot 的回信或 `orca bot chats --bot <目标 bot 名>` 核对该 ID。
- 目标不可用时报告派发受阻。发送中断或缺少消息 ID 时保留原请求和正文，按 Orca 回执指引或目标聊天核对送达情况。已送达的委派在原聊天续接。确认未送达并解决阻塞后，再用新的请求标识发送。

### 交互方案委派与预览

用户选先看方案后，用 `delegate-review --to design --requirement <需求ID>`（另传 `--workspace`、`--subject`、`--body-file`）。正文列出选择回执对应的任务、同版规格、采用的设计、待展示场景及唯一可写的 `<documents.specs>/<需求ID>/ux/`。安装器优先发给可用的 UX Bot，否则发给前端 Bot，标题标为「UX 设计（仅方案）」。同一需求使用同一负责人，原聊天续改；暂停、恢复和送达不明不触发自动重派。

负责人返回方案后，按父层 `references/ux.md` 运行 `prepare`。Matt 在**用户原来的 Matt 会话**从自己的 bot home 运行（不是新聊天、UX worker 或操作系统的浏览器）：

```text
node "<installer>" preview-ux --workspace "<workspaceRoot>" --request "<需求ID>" --json
```

`--request` 是需求目录的 ID，不是派单去重标识 `<需求ID>/v1`。入口由共享 `prototypeEntry` 解析，不接受任意路径或 URL。只有 `opened`、`browserPageId` 和本地入口导航回执一致才可报告已打开。失败时在原会话说明错误、实际入口（如已解析）及需核对的客户端或绑定，保留本版待审；不自动重试、启用系统浏览器或发布外链。

预览成功后在原会话收取本版方案答复并运行 `confirm`。用户要求修改时由原负责人在原聊天续改；未确认时只阻塞受影响任务。打开页面、bot 回执或测试都不算批准。

### 确认后的 ADR 续派

用户确认某项 ADR 后，Matt 用 `delegate-review --to architect --request "<需求ID>/adr-<编号>-<修订>" --chat "<原架构师聊天ID>"` 续派，附上 `--workspace`、`--subject` 和新的 `--body-file`。正文列明已确认的决定与理由、**单独授权新增的 ADR 文件绝对路径**，以及允许补链接的 `shared.md`。这份续派为原先只写 spec 的调查增加这一个 ADR 文件的写入授权。架构师按父层 skill 的「提议和记录 ADR」写入，回复实际文件和规格链接。Matt 按同一节读回核对后，把所需 ADR 随单交给后续实现和审查。

## 实现派单与回执

同人同版只报「键与版本｜变化及证据位置｜未验证项与阻塞｜下一步」。无变化不重复发送；原消息仍须答复。换版或换人补齐依据。增量消息不能代替实际回执、独立报告和完成条件。

阶段交付和续做按 `references/issues.md`。各端交回范围、实际版本、替身限制、未完场景和恢复条件，Matt 写入根交付记录并向用户说明。仅 Matt 按显式配置同步需求 Issue；工单仓不作业务工作树来源，不替代改库登记。Orca Tasks、聊天和远端状态不代替本地证据。

业务批准和适用交互手续齐备后，按父层 `references/claims.md` 分角色操作，登记加 `--brief`。确认未识别、接单者不可用或回执异常时停在原步骤，保留依据并报告，不换人代做。

1. **Matt 到此为止**：`dispatch` → `prepare --for dispatch` → 用返回的 `recipientArgs` 向本端 Bot 定向 `orca orchestration send`，私聊另加 `--chat new` 或续接原聊天，群内省略 → 核实送达后 `sent`。送达不明用 `receipt`，不重发。Matt 不创建工作树、不启用 `worker-start` 或内置子代理，不代接单、续派或派审。
2. **仅对应 Frontend / Backend**：合并接单校验 `--revision` → `begin` 接单 → 本端建树、准备并启动或续接实现、登记真实回执 → 本端独立派审 → `complete`。下文实现和审查的启动说明仅供责任端使用。直收亲自执行或中断按 `references/recovery.md`。返修续原会话，先核实已有运行。

生成交接正文用父层 `references/claims.md` 的 `prepare --for dispatch|worker|review`，带 `--host orca`。补上相关场景、契约及附件引用。worker 与 reviewer 各执行一次 `read` 参数数组，`relativeFiles` 相对 `specs`，无需层层复制。新会话无法读取才附同版正文。只传当前职责的约束和证据，不转发项目私有配置。

将 `prepare --for worker|review` 的 `instruction` 原文放进每位执行者的启动或续接消息，双审各传一次。实现和返修附本树 CodeGraph 回执。只读调查和审查禁止建索引或同步，补丁审查不得把基线索引当作补丁后的代码。旧运行器缺少指令时，按父层 `references/dispatch.md` 或 `references/review.md` 把对应规则直接写入正文。

已取得可核验的 Orca 启动回执文件时，在接单后的 `begin` 用 `--receipt .matt/private/<回执>.json` 替代 `--worker` 和 `--evidence`。文件需含本次 `key`、`claimId`、实际 `worker`、`agent`、启动证据引用 `evidence`，隔离时加 `tree`，配置了模型或强度时加实际 `model`、`effort`。核对宿主原始记录，不从计划填造回执。无此格式或临时指定实现参数时，核对后用原手工登记方式。

需要结果回到派发者时，按当前 `orca-cli` 指南向目标 `bot:<name>` 使用 `--type question`。私聊首次派发用 `--chat new`，续接用 `--chat <原聊天ID>`。群内两者均省略。正文通过 `--body-file` 传入，子 bot 按消息 ID `reply`。完整所有权交接才用 `handoff`。普通消息送达不表示开工或完成。登记返回的消息 ID。运行时 ID 和进度写入父目录的私有任务记录，最终证据写入任务卡或 `delivery.md`。

主控管理需求范围和跨端契约，各 bot 管理自己启动的 worker。加载 Orca 当前的 `orchestration` 指南后启动受监督任务，保留 Run/Task/Dispatch 标识。根据回执的 `next` 行动；等待时结束本轮，让 Orca 唤醒。发生失败或结果不明时按回执恢复，保留原请求，避免重复派单。

每次新建执行或只读审查会话时，在 `orca orchestration worker-start` 的任务、工作树等参数之外，逐项传入对应 `workerArgs`（参数数组，不拼成 shell 字符串）。若没有 `--agent`，从 `orca bot list` 核实接单 bot 的实际工具并补一次 `--agent`。未给出的模型或强度不要自行补齐。不同工具的 reviewer 也在本 bot 管理下独立启动，不用当前工具的内置 subagent 代替。核对启动回执中的实际工具、模型与强度；不支持或不符时报告阻塞，不能静默替换。临时覆盖随本单交接，不调用 `bot set`。

有 `resumeWorker` 或实际运行回执时，先核对原 Task、Dispatch 和工作树；返修向原会话续发，不向复用的终端追加启动参数。原 worker 无法续接时按恢复指南确认停写并 `transfer` 后再新派。复审新建的 reviewer 仍读最新派审配置。

## 数据库结构

需求或实现取决于数据库结构时，已绑定数据库工具的 bot 用 `matt_db_schema` 的 `list_tables` 和 `describe_table` 核对相关表。独立 worker 在自己的会话中查找该工具；工具不可用时，把表名和待核实的字段或约束交回派发 bot。由 bot 查表后回传所需元数据。连接串只保存在项目父目录的私有配置中。

## 开发库 SQL

每次开始改库、发起审批、执行或结束登记前，Matt 和 Backend 从 `project.json` 取 `repos.backend.checkout`，在 bot home 运行 `node skills/github-db-changes/scripts/check.mjs config "<后端仓路径>"`。以返回的 `path` 和 `enabled` 为准。共同父目录的 `.matt/private/db-changes.json` 优先，仅缺失时读取后端仓 `.github/db-changes.json`。两处都缺失或生效配置明确关闭时跳过 GitHub 步骤，继续本机登记、人工确认与 MCP 执行。配置报错时暂停并核实，禁止自行换仓。

`enabled: true` 时，Matt、Backend 与独立成员在 `repositoryUrl` 指向的仓库每个改库任务创建或续接一条 `db-change` Issue，按 `database` 别名（默认 `development`）跨 Issue 复查。启用后的地址或队列无法核实时，暂停本次写库。具体命令和冲突判定见该 skill 的 `SKILL.md`。

Backend 在本机 `impact` 和 GitHub `summary` 中写明目标定义与业务理由。重复建同一张表时，先对照已交付的设计或迁移记录，由一个任务建表，其余任务复用或补差异。复查同一字段时，既看前序任务也看后面排队的任务。若长度、类型或约束要求不同，两位负责人在 Issue 说明最终定义和执行人，Matt 按议定版本发起确认。

新建表时，Backend 先按业务用途查看 `list_dev_changes`、迁移或模型定义及同库开放与已关闭的表级 Issue。核对一行代表什么、业务键和数据生命周期，复用团队已有的业务实体名称。即使拟用的 SQL 表名不同，本机 `plan_dev_change`、GitHub 登记和 Matt 的 `confirm_dev_sql` 也传同一 `entity`，并在影响说明里写清每行含义。碰到别名或旧登记时，双方核实是否应共用一张表，记录定稿表名和责任任务。

1. 需求分析时，架构师在任务包写清数据要求和历史数据预期。开发或已授权修复确需改库时，由 Matt 确定本单的任务包目录，按交付模板建立或复用 `delivery.md`。Backend 在它同级的 `delivery-sql/` 中编写 SQL。独立 worker 将草案交回 Backend，由 Backend 写入这一个共享位置。每次追加改动另建 SQL，保留已执行版本。
2. Backend 在写脚本前调用 `plan_dev_change(requirement, objects, impact)` 登记本机范围，任务 ID 取相对 specs 的需求或子包路径。建表、删表和跨字段回填登记整张表，改名登记新旧对象，依赖外键时登记两端。具体字段用 `public.orders.status`，范围不确定用 `public.*` 或 `*`。本机有重叠时用 `list_dev_changes` 找责任任务。启用团队登记时，再用 skill 预查、登记同一范围并重新分页读取同库任务。交给 Matt 的材料包含本任务 Issue 编号和链接。若有排在前面的重叠登记，列出对方任务和链接，待其结束后核实交付结果，决定复用或准备剩余变更。
3. Matt 在发起确认前按本单编号复查同库前后排队的任务，并核对本单范围、目标与当前脚本，轮到本任务且仍需写库时，在主会话调用 `confirm_dev_sql(requirement, file, impact, objects)`。审批表展示目标开发库、脚本原文、摘要、申报范围和影响。拒绝或取消后，本机登记可供原任务续做。放弃或复用时，凭登记 ID 和依据调用 `finish_dev_change`。同一改库任务的后续脚本重新登记本机范围，按需修订原开放 Issue 并重新复查和审批。
4. Backend 私下接收批准编号，执行前按原单编号再次复查同库任务，核对申报范围和目标与获批 SQL 一致，确认仍轮到本任务后调用 `apply_dev_sql(approvalId)`。工具核对本机登记、脚本和连接后，只向开发库发送获批 SQL 原文。由原登记账号在本任务全部改动结果核实后写入 `applied`、`reused` 或 `withdrawn` 并关闭本单。请求中断时用原编号读取本机回执。结果未知时保留本机和 GitHub 登记，由责任人核实后凭据调用 `finish_dev_change` 并更新团队记录。
5. Matt 在实际的 `delivery.md` 用相对链接引用每份脚本，登记用途、脚本摘要、开发库执行结果和待处理项。SQL 文件与交付单保存在实际规格目录；是否提交由用户决定。Quality 按业务用例验证开发结果。各需求的 SQL 供迭代结束时统一编制完整上线脚本，最终脚本由运维平台执行。

## 隔离与审查

实现 worker 按角色的 `worktree` 配置运行。启用时由 Orca 从本任务的 startSha 创建并绑定，使用 `--setup inherit`。分别核对最终目标、仓库身份、HEAD 与初始化结果；详见父层 `references/worktrees.md`。独立任务各有自己的任务分支。共享 checkout 时同仓的写入任务串行执行。

前后端 bot 在本端派独立 reviewer。实现交付、只审查、返修或试合并时按父层 `references/review.md` 选择审查输入、解析本端两轴配置并交回同版报告。跨端任务各端分别派审。按 `references/acceptance.md` 分工，E2E 关闭时派发者直接汇总。

## 完成条件

只审查单交回固定版本的审查报告即完成。实现单交回需求/修订/场景、最终 SHA 或补丁摘要、测试命令及结果、实际模型和目录、两轴结论、启动迁移条件、未验证项与阻塞。主控按项目 `e2e.enabled` 安排组合验收，关闭时报告 E2E 未执行。合回与工作树收尾按父层规则取得授权。

长期偏好和稳定项目知识可以进入 bot 记忆；本单批准修订、运行版本和验收证据以项目文件与实际回执为准。
