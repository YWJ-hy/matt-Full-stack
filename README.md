<img src="assets/icon.svg" width="64" height="64" alt="">

# matt-Full-stack

按同一份需求和接口契约向两个独立项目派单，按项目选择是否做浏览器验收。工具装在**共同父目录**，不接管子仓。

**T3 Code 接入**：在业务双仓的共同父目录，请 T3 安装会话按 [T3_CODE_SETUP.md](T3_CODE_SETUP.md) 安装或升级。通过 `--t3-sync` 和宿主工具核对三个项目、补注册 MCP、回读并保存映射，统一预览确认。单独运行 `init|update --host t3 --apply` 只同步文件。按需授权[独立工程与 Quality 会话](templates/matt-full-stack/references/t3-team.md)：先设计用例，再由实际涉及端开发、发起独立审查；全部就绪后通知 Quality 验收、诊断派修和回归，架构师负责决策和最终交付。默认不开 E2E。见 [精简派单](templates/matt-full-stack/references/t3.md)。

**可选 [T3 Worktree 创建钩子](T3_CODE_SETUP.md#可选新建-worktree-时准备依赖与-codegraph)**：父目录维护统一入口，前后端子项目分别授权注册。新树先按锁文件安装 Node 依赖或检查 Java/Maven，再准备本树 CodeGraph 索引。不改变默认共享 checkout。

**T3 Code 和普通模式默认直接处理**：仅当用户调用 `$matt-full-stack` 或明确要求使用 matt-full-stack 工作流时才为本任务启用，同一任务的后续回答无需重复调用，新任务不继承。启用后 T3 新功能先[预判风险](templates/matt-full-stack/references/tasks.md#先按风险分流)，轻量最小确认，普通只问未决选项，完整、风险不明、用户要求完整流程或非 T3 宿主做[完整访谈](templates/matt-full-stack/references/full.md#调查并澄清)。摘要确认不代替开工授权。

打开[工作流配置与文件位置](WORKFLOW_CONFIG.md)，可按要修改的事项查找配置文件、默认值、生效时机和 Git 归属。项目初始化或升级后，也可以直接打开父目录的 `.matt/WORKFLOW_CONFIG.md`。

**2.7 多模型交接**：接单和派审共用固定版本的本端必读清单，完整单写代码前用 `preflight` 比对实读的场景、用例、来源、决定、改库编号及契约摘要。源码 `CodeRef` 只辅助定位。上下文不足用 `--refresh` 重取，不裁剪独立审查依据，不按模型名称降低要求。见[开工核对](WORKFLOW_CONFIG.md#多模型交接与开工核对)。

**阶段交付和续做**。同事无需使用本工具。直接说「体检登记做好了，哪些需求能继续？」或「检查所有外部依赖」。`discover` 只读查候选，核实实际版本并经你同意后才续做。按批准范围分阶段交付，`park` 和 `checkpoint` 存档后可释放 任务会话，不常驻等待。新会话用 `takeover` 分批接入，已交付只缺联调的不重做开发；替身通过不算验收。[检查点与续做规则](templates/matt-full-stack/references/issues.md#外部依赖与会话交接)

**可选 GitHub Issues**。默认本地跟踪。按[工单仓指南](docs/github-issues-setup.md)准备私有仓库，获准外发业务摘要和改库登记后用 `--github-issues OWNER/REPO` 开启。需求主单与独立改库单共用 `issueTracker.repository`，匹配后自动关联。新配置默认同开，可[单独关闭改库登记](WORKFLOW_CONFIG.md#自动同步业务摘要和同仓改库登记)。升级保留原开关，安装不联网同步。

**首次接入**：在前后端的共同父目录单开环境会话：「请按 [AI_SETUP.md](AI_SETUP.md) 初始化，仅开发。」`matt init` 安装派单工具；随后在**同一父目录**按提示显式运行一次 `$mattpocock-skills:setup-matt-pocock-skills`，确认两端共用的工单和领域文档约定。已有父层配置直接复用，不在子仓重复初始化。

**可选 E2E**。启用后用 Midscene 执行 YAML 用例，或在 T3 Code 中按用户授权使用原生浏览器。选择保存在 `.matt/workflow.json`，可用 `update --e2e on|off --apply` 切换。


前端实现会话直接使用前端仓库自己的指令、Skills、Hooks 和工具。Matt 安装器不管理这些项目级能力；业务行为与实现范围以获批的固定原文、明确决定及本端工程约束为准。

**可选 CodeGraph 代码索引**。按安装指南配置时，AI 会先问是否启用 CodeGraph。你可以选择前端、后端或两端。AI 会按需安装本机 CLI，并为选定的仓库准备索引。实现和返修 worker 的任务正文直接包含优先用 CodeGraph 定位实现、查调用链、影响范围和回归测试的指令。架构师和独立 reviewer 只查与目标版本一致的现成索引。未启用、索引不可用或结果不足时，改用 `rg` 和源码核实。见[按仓启用 CodeGraph](AI_SETUP.md#按仓启用-codegraph)。

**日常开发**：环境就绪后，在同一父目录新开需求会话，例如：`$matt-full-stack 让客服能在工单列表领取待处理工单，刷新后仍能看到处理人。`

**最小完整实现**。启用 Matt 后，架构师优先复用现有业务能力，前后端按[实施规则](templates/matt-full-stack/references/dispatch.md)只补齐获批需求的缺口，不为减少代码行数牺牲契约、安全或测试。[Standards 审查](templates/matt-full-stack/references/review.md)检查重复实现和过度设计，可选简化不阻塞交付。无需额外插件或开关。

**工程约定优先，验证方式自适应**。前后端各自遵循本仓的测试框架、编写顺序和权限，Matt 不统一强制 TDD。例如前端要求先实现后补测，后端禁止编写测试代码，就分别按前端规范补测、在后端用获准的已有测试或接口请求与读回验证。缺少证据的行为标为未验证。业务验收用例仍按档位设计，E2E 执行和脚本编写分别核对授权。

**数据库变更**从个人和团队登记开始，由 Backend 直接请用户确认，再通过 MCP 执行，到异常恢复和上线交接，详见[数据库变更流程](docs/database-workflow.md)。

**单独安装 GitHub 改库登记 skill。** 不用 Matt 的同事可将 `skills/github-db-changes/` 复制到 `~/.codex/skills/`（自定义 `CODEX_HOME` 时用其 `skills/` 目录），在后端仓 `.github/db-changes.json` 配置登记仓，用 GitHub 连接器或已登录的 `gh` 操作。示例：「`$github-db-changes`，任务 ORD-118 要给 `public.orders.status` 增加 cancelled，帮我查冲突并登记本任务」。Matt 工作区只用 `.matt/workflow.json`。本机任务记录仍存于 `.matt/private/db-changes/`，由 Git 忽略。[开关与迁移说明](docs/database-workflow.md#团队-github-登记开关与仓库地址) · [独立 skill](skills/github-db-changes/SKILL.md)

**团队角色约束**。在 `.matt-docs.json` 的 `agentDocs` 目录下，按需创建 `roles/architect.md`、`roles/frontend.md`、`roles/backend.md` 或 `roles/quality.md`，随工程约定一起提交 Git。例如把「新增表单复用 FormField」写入默认位置 `docs/agents/roles/frontend.md`。同事拉取后，新任务会读取新约定，已有实现单及其审查沿用首次认领时的版本。在项目共同父目录运行 `node .matt/runtime/docs.mjs --role frontend` 可查看实际路径、修订和正文。

已有工作区升级时，可以直接把下面的提示词发给 AI：

```text
请读取 https://github.com/YWJ-hy/matt-Full-stack/blob/master/AI_SETUP.md，
按照“升级、切换模式与冲突”章节，帮我把本机 Matt 工作流升级到当前工具包版本。
目标父目录是：xxx
```

**按风险派单**。你只需描述目标，架构师按[分流规则](templates/matt-full-stack/references/tasks.md)说明选择理由。跨端不自动走完整流程。

**前置架构、双端直连**。架构师在开工前确定系统边界、接口契约、数据/权限约束、验收条件和任务分工；派单后前后端按同一契约并行开发并直接沟通，不再由架构师转发普通接口问题。业务规则、优先级、交互取舍和验收标准在当前会话直接问用户；只有契约、数据模型、权限、安全、兼容迁移或跨模块设计变化才升级架构师。接口按 `L0/L1/L2/L3` 分级，前端只复核受影响场景，不因后端内部实现变化做全量复核。

**规格目录只放团队交付物**。`delivery.md` 更新当前结果和风险，通信、日志与逐轮报告留在本机。`node .matt/runtime/tasks.mjs audit <需求ID>` 只读提示模板外文件、疑似过期草案、重复内容、过程记录和错误引用，不修改旧规格。见[规格目录规则](templates/matt-full-stack/references/tasks.md#规格目录规则)。

**按输入补设计**。可以只给业务目标、产品稿，也可给现成技术设计。新完整单会区分本次职责与外部依赖，按需补方案，不代建上游功能。`node .matt/runtime/tasks.mjs check <需求ID>` 只读检查场景、任务和用例的对应关系；`context` 显示外部能力和契约交接状态。见[完整单的覆盖与契约检查](templates/matt-full-stack/references/coverage.md)。轻量单、普通单和未启用检查的旧规格不需要补表。

| 档位 | 例子 | 开工与审查 |
|---|---|---|
| 轻量 `fast` | 指定按钮文案 | 责任端凭已授权任务卡实施，每仓一位独立 reviewer |
| 普通 `standard` | 复用现有字段和权限，增加可选筛选条件 | 架构师用[一张卡](templates/spec/standard.md)确认分端职责和用例，接口有变化再附契约，每仓一位独立 reviewer |
| 完整 `full` | 权限、迁移、关键状态流转、并发或业务规则未定 | 架构师调查，多任务先确认再拆包，Quality 前置设计用例，每仓两位独立 reviewer |

单审仍分别报告规范和需求结论。两轴模型或工作树不兼容、用户要求双审时分开派。风险上升就暂停受影响的任务，补齐批准和验证。E2E 关闭时由各端登记 `not-run`，不额外派 Quality 收尾；开启时轻量单由接单方执行，普通和完整单由 Quality 执行。

**多任务先看预案。** 新完整需求默认 1 项，按可独立验收的业务结果计数，不按前后端或测试拆分。拟拆 2 项起，架构师在原会话列出每项工作简介、涉及端和依赖。建议最多 5 项，超过须说明理由，达到 10 项再给分期建议。直接回复「就这么拆」即可，不需要确认码或弹窗。也可以说「把 T02 合到 T01，T04 下期再做」，架构师会更新后重新展示。确认拆分不等于批准开工。单项、轻量单、普通单及旧需求续做不加这轮确认。见[拆分预审](templates/matt-full-stack/references/tasks.md#拆分预审)。

完整功能单由架构师直接接收和分析。需求包已有接口或数据设计时，按[已有设计的接收规则](templates/matt-full-stack/references/tasks.md#接收已有设计)沿用定稿，集中确认缺项和业务冲突。架构师核对现行代码与旧规则，在 `spec/<需求>/` 按确认范围准备任务包。每个包给实际接单端各写一份实施说明，双端接单时从同一 `task.md` 进入 `frontend.md` 或 `backend.md`。Quality 在评审前编写每包的 `acceptance.md`，E2E 关闭时也能评审用例。架构师集中确认业务预期和任务范围，随后前后端直接按 `api.md` 契约并行开发；技术小问题由双方协商，业务问题问用户，架构问题才回架构师。契约有效时，后端暂停或返修不阻塞前端独立开发、复审和交付；真实联调和组合验收仍等双端交付。拆分时从根目录 `tasks.md` 查看各包入口和依赖，运行 `node .matt/runtime/tasks.mjs summary` 查看本端交付、组合验收和实际合回。

开工时可以只批准其中几项。也可以直接在前端或后端会话 提问、排查、授权局部修复，进展回到发起的会话。两个入口共用派单记录。用 `node .matt/runtime/tasks.mjs list` 查找已有任务，或用 `node .matt/runtime/tasks.mjs context frontend/filters` 查看单个任务的文档、依赖、审查计划和下一步。

要回顾某个需求，在同一目录运行 `node .matt/runtime/tasks.mjs history <需求 ID>`。例如 `history ticket-claim` 会按时间列出该需求前后端在各次会话登记的事件。升级后的首次任务写入会自动把旧记录按需求拆分，也可运行 `node .matt/runtime/tasks.mjs migrate` 提前迁移。

接单可一次取回角色约束、文档路径、执行计划和待办：`node .matt/runtime/tasks.mjs intake --role architect --pending`。也可按已知需求、责任端或版本[筛选任务和历史](WORKFLOW_CONFIG.md#合并接单与精准查询)。同一会话只复用未变化的环境信息，任务状态和待办仍实时查询。

日常查重、查状态和[登记回执](templates/matt-full-stack/references/claims.md#日常派单)用 `--brief`，例如 `node .matt/runtime/tasks.mjs context frontend/filters --brief`。不加参数仍返回原有详情。同角色 worker 和 reviewer 用[交接修订](templates/matt-full-stack/references/claims.md#同版交接)核对固定输入，不必在消息里重复粘贴全文。指南按当前阶段读取，无需配置新开关。

**直接调用工作流工具**：例如 `node .matt/runtime/tasks.mjs dispatch --help` 只查本步参数，不读脚本实现。接单与交接用 `--lean`，派审或验收只查 `context <键> --view review` 或 `--view verify`，需要下一步参数才加 `--guide`。`prepare` 可生成同版交接，`review.mjs` 可制备并复核补丁、检查工作树和合并冲突。详见[命令与兼容说明](WORKFLOW_CONFIG.md#精简回执与同版交接)。

在消费父目录运行 `node .matt/runtime/tasks.mjs finalize ticket-claim --brief` 查看阶段摘要。`resume`、`checkpoint` 也支持 `--brief`，去掉它可看详情。保存自动进度不再使轻量单和普通单的交接引用失效。工具结果可以分批展开，不能从截断内容推断检查通过；同版进度只报变化和未决事项，最终交付仍须提供完整依据。

**代码审查**：自测后，有本地提交授权的独立任务分支先提交，否则固定补丁。首审完整检查，局部返修默认增量复审。只返修阻塞项，按固定编号跟踪；首审和复审合计三轮仍阻塞就暂停，请用户决定。见[问题和轮次](templates/matt-full-stack/references/review.md#问题和轮次)。

`node .matt/runtime/tasks.mjs finalize ticket-claim` 只读汇总交付、验收、合回与已记录的阶段耗时、Agent 数和返修次数。不会自动合并或清理。

**可选工作树隔离**。按[会话配置](AI_SETUP.md#跨工具会话配置)启用后，每个独立任务在每个责任仓各用一个任务分支，阶段和返修续用原树。存在代码依赖时，从已核实包含交付的提交开工。各端审查试合并候选，Quality 按配置验收实际版本组合。你可以一起或分别授权合回和清理。

**已有功能异常**：仍用同一入口，例如 `$matt-full-stack 只排查：领取工单后刷新又变回未领取。` 只排查会在给出复现和定位结果后停止；改成「排查并修复」才会派修，最后重跑「领取 → 刷新」。两种 E2E 模式都可以排障。

**只审改动**：`$matt-full-stack 只审前端相对 main 的改动。` 从父目录发起即可。没说审哪端或相对哪个版本时，只确认缺的部分；两端都审则分开出报告。

**按已有工单开发**时，可提供工单 URL 或父目录下的工单路径。只有 `#123` 时，按父层约定确认项目。接单方在授权范围内固定正文和影响业务的评论。项目未要求工单时，仍可直接描述需求。

**原始资料与增量规格**：新需求用 [sources](templates/matt-full-stack/references/sources.md) 逐文件固定版本。可原样还原的 Git 文件只记仓库、相对路径和完整提交，其他资料保留原样快照。Spec 写采用范围、差异、决定和工程设计，不重写 PRD。Quality 先独立读原文再核对覆盖；每端与本端 Spec Reviewer 使用相同的正式实施依据。来源更新只提示，不覆盖已批准版本。见[可运行示例](examples/README.md#3-可选的客服工单场景)。

**第一次体验**：在工具包根目录执行 `node examples/create-workspace.mjs ../matt-ticket-demo`。按[体验指南](examples/README.md)使用 [AI_SETUP.md](AI_SETUP.md) 在新父目录完成初始化，再按需加入客服工单场景。

| 入口 | 作用 |
|---|---|
| `node <工具包>/bin/matt.mjs discover` | 只读识别候选项目、启动命令与健康地址 |
| `node <工具包>/bin/matt.mjs init` / `update` | 默认预览；加 `--apply` 才写入。`--e2e off` 仅开发，`--e2e on` 启用 E2E |
| `node .matt/runtime/run.mjs plan` | 显示验收开关和执行工具；启用时按所选工具执行[预先写好的用例](templates/matt-full-stack/references/acceptance.md) |
| `node .matt/runtime/run.mjs model-config` | 离线列出缺少的模型必填项，不显示已有值 |
| `node .matt/runtime/run.mjs setup <前端端口> <后端端口>` | 初始化或升级：验证模型，再运行隔离夹具的浏览器自测；仅诊断链路可单独运行 `selftest` |
| `node .matt/runtime/run.mjs doctor` / `test` | 业务验收：检查配置的服务地址或运行项目的 Midscene Test YAML |
| [父会话工作流](templates/matt-full-stack/SKILL.md) | 按交付物选择工作流。只要调研、审查或 PR 正文就交付后停止 |
| [实现与修复派单模板](templates/matt-full-stack/references/dispatch.md) | 只向责任端派单，按本仓测试策略验证；审已提交版本或包含未提交文件的完整补丁，不强制提交 |
| [会话配置](AI_SETUP.md#跨工具会话配置) | 按角色配置模型和 worktree，从父目录执行 `node .matt/runtime/sessions.mjs` 输出跨工具派单设置 |
| [验证记录](VALIDATION.md) | 自动化演练、实际浏览器结果与未验证范围 |

开发：Node 22.12+。`npm test` 验证安装与升级，成功用例自动清理自己新建的 `.work/` 目录，失败保留现场；设置 `MATT_KEEP_WORK=1` 可全部保留。`npm run test:selftest` 验证隔离链路和接错后端的失败路径；`npm run test:browser` 回归业务验收运行器。两项浏览器测试仍保留 `.work/` 证据，首次安装依赖与 Chromium 需要网络。

`npm run benchmark` 在临时双仓对照拆分与合并命令；`npm run benchmark:t3` 另测 T3 调度、增量交接、复审及失败验收。加 `-- --same-flow` 只比较相同流程的输出。基准不启动实际 Agent；[宿主用量](VALIDATION.md#第一阶段--同流程输出与宿主用量)可按角色、模型及强度导入实测 Token，`--usage-only` 只汇总不建仓。

初始化只在消费父目录注册 `matt-full-stack`。父会话可调用宿主提供的其他 mattpocock skill，例如 `research`、`pr`。插件入口不可用时，只有[随包收录的 8 个 skill](src/matt-skills.mjs) 可从 `vendor/mattpocock/` 读取；其他需宿主提供。[随包参考的上游修订](https://github.com/mattpocock/skills/tree/abeeaf95660ba9e8b7c753eb38f441ca707a8823)
