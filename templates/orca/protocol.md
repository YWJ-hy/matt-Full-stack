# Orca 交接协议

`tasks` 指在共同父目录执行 `node .matt/runtime/tasks.mjs`；`<installer>`、`<workspaceRoot>` 取本 Bot 的 `project.json`。只读当前步骤。

## 项目群话题

普通需求由 Architect 接收；明确点名只由被问者回答。单端修复可直收。首次接单 `tasks room <需求ID> --apply` 绑定话题；已有 `room.requirement` 回原话题。群内省略 `--chat`，只定向给已登记成员，不广播。`room.reporter` 仅标识入口，初次派单 `--return-to` 用 `room.returnTo`，各人 `--actor` 用自己的 `room.actor`。私聊沿用实际会话。

**谁提问谁核实。** 需要用户决定时直接在自己与用户的会话或原群话题展示问题、选项、建议、影响及回复格式，提示群内 `@提问者`。开工交互选择优先用 `choose --item <原私聊事项编号>`，点击后立即 `record-choice --via orca` 核验原卡本人评论，不要求再发聊天消息。其他确认只认原会话本人原话；转述、自动通知、其他话题和其他 Bot 回复不是批准。答复不可读时停下，私聊无法触达用户时请用户打开该 Bot 的会话，不找架构师转问。将决定、来源与适用修订写入相应规格或回执，变更范围再请架构师调整。

## 点对点协作

`ask`、`delegate-review`、`reply` 及派单需要正文文件时，用 `<workspaceRoot>/.matt/private/messages/` 下本次唯一临时文件，传绝对路径，不在需求目录落盘。`ask`、`delegate-review` 拒绝从共享规格发送临时正文；保留直接只读引用本需求根 `task.md` 的兼容方式，不把指令写进任务卡。先核实送达；不明时保留材料和请求标识，确认不再需要后只清理自己创建的临时文件。

先查本版规格和契约。仅缺事实或需要对方行动时，从自己的 bot home 定向联系实际责任 Bot，例如前端问后端：

```text
node "<installer>" ask --workspace "<workspaceRoot>" --to backend --request "<需求ID>/status-v1" --subject "确认 status 字段" --body-file "<问题文件>" --json
```

正文只放键、修订、问题及必要证据引用。咨询前后端或 Quality 时省略 `--chat`。私聊按需求和 Bot 复用同一专属聊天，含子任务、返修及 Quality 用例设计和验收。首次从完整回执登记，不使用 Home，不同需求不共用。按发送角色、接收角色和请求标识去重，送达不明先核实，不换标识重试。接收方用 `orca orchestration reply --id <原消息ID> --body-file <结果文件>` 一次回答，不发收到或感谢。咨询不认领、不改变权限。技术问题各端直接解决；只有跨模块冲突、需求变更或重拆才联系架构师。

进度写 `progress`，不发状态邮件、不轮询。被问时任一成员用 `context <键> --brief` 或 `finalize <需求ID> --brief` 直接答复；群内 `tasks room <需求ID> --report [--if-revision <上次修订>]` 只读生成摘要。无变化不主动重复。增量消息不能代替实际回执、独立报告和完成条件。阶段存档由实际交付端按 `references/issues.md` 执行，不唤醒架构师。

## 评审前委派

架构师自己调查、预审、建包。新完整单先 `tasks check <需求ID> --draft --lean`，再按下例委派 Quality 设计同版用例，收齐用例后 `tasks check <需求ID> --lean`，即使 E2E 关闭仍评审用例。普通单只按需补缺。除非 `domain.md` 明确指定其他目录，ADR 跟随规格使用 `documents.defaultAdr`。ADR 文件绝对路径单独获得用户授权后由架构师写入、从规格链接读回。

```text
node "<installer>" delegate-review --workspace "<workspaceRoot>" --to quality --request "<需求ID>/cases-v1" --requirement "<需求ID>" --subject "业务用例" --body-file "<正文文件>" --json
```

正文只交已授权的可写范围、本地规格、采用的设计和场景修订。用例作者直接请用户澄清缺口，按原消息 ID 回复用例位置与修订。`sent` 仅表示送达，核对产物才算完成。

### 交互方案委派与预览

按 `references/ux.md` 先登记用户选择。仅选先看方案时，由架构师或直收该选择的 Frontend 用 `delegate-review --to design --requirement <需求ID>`，另传 `--workspace`、`--subject`、`--body-file`。优先可用的 UX，否则 Frontend 仅做方案。Frontend 直收且无可用 UX 时返回 `status: local`，本地接续，不发给自己。只写指定 `<需求ID>/ux/`。原聊天续改，不因暂停、恢复或送达不明换人。

设计负责人自己用 `ux-review.mjs prepare`，`--return-to` 用自己的用户会话或 `room.actor`，在自己 home 执行 `node "<installer>" preview-ux --workspace "<workspaceRoot>" --request <需求ID> --json`。直接向用户展示走查步骤，按同版答复 `confirm` 后只交回批准引用供首次派单。打开页面、他人回复都不算批准。

## 外部依赖与新会话

按父层 `references/issues.md`「外部依赖与会话交接」办理。用户告知某模块完成时，架构师先用 `discover --query <关键词>` 查原需求，核实代码、契约和实际环境，给出可续事项及仍缺条件，不要求同事使用本工具。用户只问进度不派单。批准范围及延期用 `--scope`、`--defer` 随单下发，前后端独立交付。

阶段结束时先收齐独立可读的批准、代码、测试及审查依据；停止并核实本阶段 worker、reviewer 和测试服务，原持单端 `park`，交付端 `checkpoint` 确认保存并读回。确认同一聊天没有其他在途分包、未决审批、未回报消息或结果不明的写入后，按授权关闭或移除本次专属会话，最后关闭回报会话。宿主操作必须核实实际回执，不可用时列出需用户关闭的会话，不能把 `park` 说成已关闭。不删除 Bot、Home、群话题、任务分支、工作树或交付和私有账本。不使用 `cancel`，不常驻等待。

获准续做后，已 `parked` 的私聊任务由本端在新的本需求专属聊天 `takeover`，先核实原键及 `parked`，不向已移除的聊天发消息，不复用旧 `claimId`、worker 或旧身份。群聊保留原话题、成员与回报地址，在原话题开新执行会话，不能绕过绑定。计划内接入用 `--item` 选择已就绪项，按 `next` 继续；仅验证不重派开发。未 `park` 的在途任务仍按原会话续接或 `transfer`。

## 实现派单与回执

按父层 `references/claims.md` 先查重、核实授权。跨端先 `approve` 登记等待契约或开发依赖的键与依赖，再派上游。就绪项用 `dispatch` → `prepare --for dispatch` → 原样使用 `recipientArgs` 发 `handoff` → 核实后 `sent`。私聊参数已含 `--chat` 和 `--subject`，不重复传。使用 `--json` 取完整回执，`sent` 加 `--chat <message.to_handle>`，凭据用 `message.id`。原调查聊天已关闭时附调查结论；已有执行者不可续接时先核实停写并 `transfer`。群内沿用话题。送达不明用 `receipt`，不重发。架构师到此停止。不能把审批失败、收件人不可用当作代办理由。

只有对应 Frontend / Backend 核实同版 `claimId`、`--revision` 后开工。直收及等待依赖的已批准单由本端在专属会话 `claim --guide`，不向自己发信。核对返回的 `handoffRevision`、`implementationMode`，本轮按 `next` 继续，不得停在认领或接单。收到续接提醒时先查 `intake <键> --guide`，沿用原认领；已有启动回执先核实，禁止重复开工。旧单缺修订时核对原交接约定。无法继续须报告阻塞原因。

- **执行选择**：按接单回执 `environment.session.implementationMode` 和 `next` 办理，所有档位一致。`worker` 必须 `begin` 委派；`direct` 只许 `start`；`auto` 默认 `start`，确需独立上下文或并行时可在开工前选 `begin`。已选执行者优先于新配置。每键只允许一个写入者。
- **委派实现**：主会话负责调查、技术方案、范围和验收标准，`begin` 接单后按下文准备 worker。编写代码、测试、自测与返修都交给 worker，主会话不代写。`accepted` 先核对启动回执，失败或不明时报告阻塞，禁止改为主会话开发。`resumeWorker` 只续接原执行者。超出批准范围先暂停确认。交付核对关键变更、测试证据和审查结论，不重复整轮审查。
- **直接实现**：主会话 `start` 后按 `session.instruction` 实现、自测。隔离时先按父层 `references/worktrees.md` 建树或续用原树，用 `progress --tree` 登记实际回执后再写入。不准备实现 worker。
- **两种路径都要独立审查**：自测后，有授权的独立任务分支先本地提交，否则固定补丁，再 `prepare --for review`。按父层 `references/review.md` 首审全量、局部返修增量复审。两轴合为一轮，有阻塞用 `progress --stage review --revision … --blocker …` 登记，只将阻塞项交原执行者在原树返修，复审仍独立。三轮仍阻塞立即暂停，分析证据、请用户决策，禁止自动续派。两轴通过后按报告及测试证据 `complete`，逐项 `--resolved`。用户确认和跨端问题由本端 Bot 直接沟通。

`progress --contract`、`complete` 后看 `notifications`。运行器对已批准且解阻的另一端、启用 E2E 的普通或完整单就绪组合定向发送一次通知。`blocked` 表示登记已完成但通知受阻，核实实际消息后用 `tasks notify <上游键>` 复查，不重交付；送达不明不自动重发。复查时，下游自行认领后仍为 `claimed` 且依赖仍有效，给原认领会话一次续接提醒。不要轮询。已有接单者的契约修改、缺陷或其他依赖直接联系受影响者。E2E 关闭时各端登记 `not-run`；启用时轻量单由本端验证，普通和完整单由 Quality 核实后 `verify`，缺陷直接交责任端。合回、清理另取授权，由本端办理。

生成交接正文用父层 `references/claims.md` 的 `prepare --for dispatch|worker|review`，带 `--host orca`。补上相关场景、契约及附件引用。worker 与 reviewer 各执行一次 `read` 参数数组，`relativeFiles` 相对 `specs`，无需层层复制。新会话无法读取才附同版正文。只传当前职责的约束和证据，不转发项目私有配置。

将 `prepare --for worker|review` 的 `instruction` 原文放进每位执行者的启动或续接消息，双审各传一次。实现和返修附本树 CodeGraph 回执。只读调查和审查禁止建索引或同步，补丁审查不得把基线索引当作补丁后的代码。旧运行器缺少指令时，按父层 `references/dispatch.md` 或 `references/review.md` 把对应规则直接写入正文。

已取得可核验的 Orca 启动回执文件时，在接单后的 `begin` 用 `--receipt .matt/private/<回执>.json` 替代 `--worker` 和 `--evidence`。文件需含本次 `key`、`claimId`、实际 `worker`、`agent`、启动证据引用 `evidence`，隔离时加 `tree`，配置了模型或强度时加实际 `model`、`effort`。核对宿主原始记录，不从计划填造回执。无此格式或临时指定实现参数时，核对后用原手工登记方式。

各 bot 管理自己启动的 worker。加载 Orca 当前的 `orchestration` 指南后启动受监督任务，保留 Run/Task/Dispatch 标识。根据回执的 `next` 行动；等待时结束本轮，让 Orca 唤醒。发生失败或结果不明时按回执恢复，保留原请求，避免重复派单。

每次新建执行或只读审查会话时，在 `orca orchestration worker-start` 的任务、工作树等参数之外，逐项传入对应 `workerArgs`（参数数组，不拼成 shell 字符串）。若没有 `--agent`，从 `orca bot list` 核实接单 bot 的实际工具并补一次 `--agent`。未给出的模型或强度不要自行补齐。不同工具的 reviewer 也在本 bot 管理下独立启动，不用当前工具的内置 subagent 代替。核对启动回执中的实际工具、模型与强度；不支持或不符时报告阻塞，不能静默替换。临时覆盖随本单交接，不调用 `bot set`。

有 `resumeWorker` 或实际运行回执时，先核对原 Task、Dispatch 和工作树；返修向原会话续发，不向复用的终端追加启动参数。原 worker 无法续接时按恢复指南确认停写并 `transfer` 后再新派。复审新建的 reviewer 仍读最新派审配置。

## 数据库结构

需求或实现取决于数据库结构时，已绑定数据库工具的 bot 用 `matt_db_schema` 的 `list_tables` 和 `describe_table` 核对相关表。独立 worker 在自己的会话中查找该工具；工具不可用时，把表名和待核实的字段或约束交回派发 bot。由 bot 查表后回传所需元数据。连接串只保存在项目父目录的私有配置中。

## GitHub 任务跟踪

`issueTracker.enabled` 为 `true` 时，按父层 `references/issues.md` 在评审前填写 `Issue-Title`、`Issue-Type`、`Issue-Summary` 和 `Issue-Feature`。开发、暂停、交付或验收时在任务命令用 `--issue-summary` 说明业务进展、阻塞原因及下一步。默认自动同步，获批起核对 `issueSync` 回执，待同步时报告原因，不重复派发。需求根 `delivery.md` 由运行器维护工单入口，以下本地交付记录改存私有证据，不在各包重复撰写。SQL 仍按包保存，审批规则不变。

## 开发库 SQL

每次开始改库、发起审批、执行或结束登记前，Backend 从 `project.json` 取 `repos.backend.checkout`，在 bot home 运行 `node skills/github-db-changes/scripts/check.mjs config "<后端仓路径>"`。`path` 必须指向共同父目录 `.matt/workflow.json`。只用 `issueTracker.repository`，`dbChanges` 默认跟随总开关。返回 `enabled: false` 时跳过 GitHub 登记，继续本机登记、人工确认与 MCP 执行。配置报错或路径不符时暂停核实，禁止另建配置或自行换仓。

`enabled: true` 时，Backend 与独立成员在 `repositoryUrl` 指向的仓库每个改库任务创建或续接一条 `db-change` Issue，按 `database` 别名（默认 `development`）跨 Issue 复查。启用后的地址或队列无法核实时，暂停本次写库。具体命令和冲突判定见该 skill 的 `SKILL.md`。

Backend 在本机 `impact` 和 GitHub `summary` 中写明目标定义与业务理由。重复建同一张表时，先对照已交付的设计或迁移记录，由一个任务建表，其余任务复用或补差异。复查同一字段时，既看前序任务也看后面排队的任务。若长度、类型或约束要求不同，两位负责人在 Issue 说明最终定义和执行人，Backend 按议定版本发起确认。

新建表时，Backend 先按业务用途查看 `list_dev_changes`、迁移或模型定义及同库开放与已关闭的表级 Issue。核对一行代表什么、业务键和数据生命周期，复用团队已有的业务实体名称。即使拟用的 SQL 表名不同，本机 `plan_dev_change`、GitHub 登记和 Backend 的 `confirm_dev_sql` 也传同一 `entity`，并在影响说明里写清每行含义。碰到别名或旧登记时，双方核实是否应共用一张表，记录定稿表名和责任任务。

1. **核对设计。** 涉及改库时由 Backend 在评审前提供设计建议，架构师随开工评审展示需求根 `data-model.md`。先说明业务目的和表职责，复杂场景用实例讲清各表变化与取舍，再核对逐表明细和风险，不另开审批轮次。开发、直收修复或解决登记冲突时发现设计变化，先暂停受影响任务，更新清单并复审差异。
2. **开工即登记。** 设计获批后，Backend 在写脚本前调用 `plan_dev_change(requirement, objects, impact)` 登记本机范围，任务 ID 取相对 specs 的需求或子包路径。建表、删表和跨字段回填登记整张表，改名登记新旧对象，依赖外键时登记两端。具体字段用 `public.orders.status`，范围不确定用 `public.*` 或 `*`。本机有重叠时用 `list_dev_changes` 找责任任务。启用团队登记时，再用 skill 预查、登记同一范围并重新分页读取同库任务。人工确认前的材料包含本任务 Issue 编号和链接。若有排在前面的重叠登记，列出对方任务和链接，待其结束后核实交付结果，决定复用或准备剩余变更。
3. **准备脚本，按风险验证。** Backend 在本单任务包目录按交付模板建立或复用 `delivery.md`，在同级 `delivery-sql/` 中编写 SQL。独立 worker 将草案交回 Backend，由 Backend 写入这一个共享位置。每次追加改动另建 SQL，保留已执行版本。
   - 新增可空字段、普通索引等简单变更，核对现有结构、兼容性和锁表影响后可直接申请审批。新建独立表建议先在本地临时库验证。
   - 新增唯一约束或外键、修改字段类型、回填历史数据、删除字段或表、多表迁移等高风险变更，必须先在本地隔离临时库按现有结构和模拟数据运行待审批脚本，验证约束、迁移结果及历史数据兼容性。脚本修订后重新验证。无法验证时报告阻塞原因。
4. **主动申请审批。** 脚本稳定且必要验证通过后，Backend 立即复查本单范围、目标与当前脚本。启用团队登记时按本单编号复查同库前后排队的任务。轮到本任务且仍需写库时，主动在主会话调用 `confirm_dev_sql(requirement, file, impact, objects)`，无需等功能开发完成或用户提醒。审批表展示目标开发库、脚本原文、摘要、申报范围和影响。等待审批期间可继续不依赖本次变更的开发。拒绝或取消后，本机登记可供原任务续做。放弃或复用时，凭登记 ID 和依据调用 `finish_dev_change`。同一改库任务的后续脚本重新登记本机范围，按需修订原开放 Issue 并重新复查和审批。
5. **获批后执行。** Backend 保存人工确认返回的批准编号，执行前按原单编号再次复查同库任务，核对申报范围和目标与获批 SQL 一致，确认仍轮到本任务后调用 `apply_dev_sql(approvalId)`。工具核对本机登记、脚本和连接后，只向开发库发送获批 SQL 原文。由原登记账号在本任务全部改动结果核实后写入 `applied`、`reused` 或 `withdrawn` 并关闭本单。请求中断时用原编号读取本机回执。结果未知时保留本机和 GitHub 登记，由责任人核实后凭据调用 `finish_dev_change` 并更新团队记录。
6. **记录同步和联调结果。** Backend 在本包 `delivery.md` 用相对链接引用每份脚本，登记用途、脚本摘要、开发库执行结果和待处理项。仍需写库时，在交付单和用户回复中标明「开发库待同步」及原因。确认已执行或复用后，核对开发库实际结果，尚未联调时标明「待联调」。临时库验证不能替代开发库同步和实际联调，不得仅凭本地结果报告完整验收通过。Quality 按业务用例验证开发结果。SQL 文件与交付单保存在实际规格目录，由用户决定是否提交。各需求的 SQL 供迭代结束时统一编制完整上线脚本，最终脚本由运维平台执行。

## 隔离与审查

主会话和实现 worker 都按角色的 `worktree` 配置运行。启用时由 Orca 从本任务的 startSha 创建并绑定，使用 `--setup inherit`。分别核对最终目标、仓库身份、HEAD 与初始化结果；详见父层 `references/worktrees.md`。独立任务各有自己的任务分支。共享 checkout 时同仓的写入任务串行执行。

前后端 bot 在本端派独立 reviewer。实现交付、只审查、返修或试合并时按父层 `references/review.md` 选择审查输入、解析本端两轴配置并交回同版报告。跨端任务各端分别派审。按 `references/acceptance.md` 分工，E2E 关闭时各端登记 not-run。

## 完成条件

给用户的执行回报不等于写入规格。前后端只更新各自当前交付行，Quality 只更新验收摘要。按 `references/review.md` 私有留存逐轮证据；`delivery.md` 只包含有效版本、测试与审查结论、遗留、风险及恢复条件，不逐轮追加。`park` 后用私有账本恢复，无需新增交接文件。

只审查单交回固定版本的审查报告即完成。实现单交回需求/修订/场景、最终 SHA 或补丁摘要、测试命令及结果、实际模型和目录、两轴结论、启动迁移条件、未验证项与阻塞。由实际执行者直接答复用户，不逐级上报。合回与工作树收尾按父层规则取得授权。

长期偏好和稳定项目知识可以进入 bot 记忆；本单批准修订、运行版本和验收证据以项目文件与实际回执为准。
