# T3 独立工程会话与 Quality

同一机器、同一 T3 环境、三个项目。Architect 和 Quality 是父项目内不同顶层会话，工程会话在各自子仓项目根目录。工作区同时只绑定一个需求包，按实际职责绑定一端或两端。`fast`、隔离工作树、`direct`、未获准创建会话的任务走[普通调度](t3.md)。团队模式不绕过契约、依赖、宿主权限、改库或提交审批。

## 通用规则

- 安装会话先按父目录 `.matt/T3_CODE_SETUP.md` 将三个项目同步到 `ready`。安装不授权派单。下列命令在父目录运行，尖括号用实际值替换。`--package` 是需求 ID 或 `需求ID/T1`。`attach-quality`、`bind`、`revoke` 均先预览，核对后原参数加 `--apply`。
- **每阶段只问一次，用户自然回复即可。** 架构师先说清本次需求包、版本、涉及端、操作和边界，再结合上下文判断。例如明确提案后的「可以」即可；「仅后端」「先别开工」是限制，不视为全部同意。只追问有歧义或变更的部分。已有同阶段、同版、同范围的明确许可且未撤回时直接沿用。不要让用户照抄授权文案、提供编号、操作弹窗或回复「已完成」。拆分、用例设计、工程开工不互相授权；具体 SQL 仍由 Backend 发起独立人工审批。
- **架构师自行核验和登记。** 用 `t3_thread_read` 回看原提案、用户答复和后续限制，必要时向前翻页。只把该阶段完整用户消息的原始 item 保存到指定私有文件，含 sourceThreadId、messageId、runId、createdBy、type、status、textTruncated、text。内部参数和证据由架构师填写。脚本自动扩大历史查询范围，核对原会话、用户角色、runId 和原文；已绑定的同版重试复用核验结果。核验失败先暂停并恢复原消息或 CLI，不把技术故障转成重复审批。各会话独立核对授权上下文，不用代理转述、孤立的「可以」或本地标记代替真实批准。
- 顶层线程首轮只读：核对原始授权、本项目路径、指令、Skill、Hook、MCP 可见性，报告后结束。工程会话另核实 HEAD，用 node 执行首条消息的 `task.read` 数组。未绑定不调用协作 MCP；未收到开工通知不写入。启动参数取返回的 `launch`，按 `session` 或 job 核实 agent/model/effort 并映射到 `modelSelection`，继承项省略。不可用就暂停，不用 `cd`、`create_threads` 或子 Agent 代替顶层会话。
- 首次、开工、上下文压缩或重启后先 `matt_collaboration.get_context({view:"full"})`，按 `read` 用 node 核对同版交接、团队、权限和本角色指南。收到通知加 `{requestId,from}` 核对本次 `incoming`，不复用上次消息。已有上下文包含验收状态，不重复查询。首次执行 worker 的 `handoff` 可追加 `--session <线程ID>`，同版续查见[同版交接](claims.md#同版交接)。
- 同会话持有完整结果时，两种读取工具可各自用 `{view:"delta",ifRevision:"上次 contextRevision"}`。`view:full` 整体替换；`view:delta` 顶层字段逐项覆盖（数组和对象整体替换，null 删除），保留未返回的组和原 `read`，每次仍须核对实时状态、权限和交接。只看概况用 `get_acceptance_status({view:"brief"})`，不可作为交接或通过证据。上下文不全、异常或证据不足取全量。
- 变更默认显式传 `view:"brief"` 和本角色稳定唯一的 `requestId`；保留诊断任务、开验批次和异常，需详情查全量。仅发送脱敏的契约变更、就绪、阻塞、决策、验收和返修等有效事件，不发收到、处理中等回执，不轮询，不转发完整历史。

## 阶段一：独立设计

完整单（即使 E2E 关闭）和开启 E2E 的普通单先询问：「可以在父项目新建独立 Quality 会话，为 filters 设计用例并把结果发回来吗？这一步不开发、不执行 E2E。」关闭 E2E 的普通单仅需专业用例时才做此步。

```sh
node .matt/runtime/t3-team.mjs quality --package filters --tier standard --proof .matt/private/design.json
node .matt/runtime/t3-team.mjs attach-quality --package filters --tier standard --thread <Quality线程ID> --proof .matt/private/design.json --approval <设计授权消息ID>
```

架构师按 `quality` 输出核对设计 `session` 和验收 `acceptance` 的模型设置；不能在同一会话满足两阶段配置时先暂停确认。调用 `t3_thread_launch`，核实真实启动回执再 `attach-quality`。绑定后用 `send_to_quality` 通知设计。Quality 按[验收](acceptance.md)独立编写 `task.md` 的普通单用例或完整单 `acceptance.md`，不改产品代码；用 `report_cases_ready({requestId,evidence})` 提交，程序读取实际表格并固定摘要。架构师核对覆盖、处理歧义并将本版用例和需求一起交用户评审。修改后重新提交用例，不复用旧审批。

## 阶段二：派单与放手

展示规格和用例后另取开工授权，按实际配置列明拟启用的权限。例如「按 filters R2 和这版用例，前后端各开独立会话，允许直接通信和唤醒、独立审查，可以开工吗？」需要管理测试服务、指定环境 E2E、只读诊断或自动返修和回归时，同轮说明环境、范围和次数；未列出或未获准的能力不启用。设计授权不得复用。前端依赖后端发布契约时先按原流程完成前置交接，不用空契约占位。

按[认领](claims.md)对每个实际涉及端分别执行，保留真实档位、依赖和测试边界：

```sh
node .matt/runtime/tasks.mjs dispatch <键> --actor <架构师线程ID> --basis "<批准依据> t3-team:<开发授权消息ID>" --return-to <原会话> --tier standard --brief --guide
node .matt/runtime/tasks.mjs begin <键> --actor <架构师线程ID> --claim-id <claimId> --at <version> --brief
node .matt/runtime/tasks.mjs prepare <键> --for thread --approval <开发授权消息ID> --revision <handoffRevision> --checkout <本仓根> --base <起点SHA> --scope <批准范围> --tests <测试边界>
```

按 `jobs[0].route` 调用 `t3_thread_launch` 或向原执行者 `t3_thread_send`，保留 projectId、root、首条消息和幂等键。只等首轮只读核验，拿到真实回执才分别登记。随后一次绑定：

```sh
node .matt/runtime/tasks.mjs begin <键> --actor <架构师线程ID> --claim-id <claimId> --at <version> --worker <工程线程ID> --evidence <启动回执> --brief
node .matt/runtime/t3-team.mjs bind --frontend <前端键> --frontend-revision <前端交接修订> --backend <后端键> --backend-revision <后端交接修订> --proof .matt/private/approval.json --reviews --environment staging --repairs --max-repairs 2
```

单端省略未涉及端的键及修订。`--reviews` 允许工程会话发起本端独立审查。开启 E2E 必须配合本次授权的 `--environment` 和 `--reviews`；`--repairs` 另授独立诊断及范围内返修，默认上限为每个缺陷两次（1–10）。关闭 E2E 时省略环境及返修参数。无独立派审授权且关闭 E2E 时仍由架构师按普通流程派审、登记 `complete`，不允许开发端代行。

绑定完成后用 `t3_thread_send` 通知各工程端「绑定 <id>，按 get_context 核实后开工」。返回所有会话链接后架构师结束本轮，不轮询、不转发。未核实启动或绑定不重复创建。用户可在任一会话提改动；前后端通过 `send_to_peer` 直接协商接口调用、字段补充、错误处理和小范围兼容，并将关键结论回写任务；测试说明走 `send_to_quality`。业务规则、优先级、交互取舍或验收标准不明确时，在当前会话直接问用户并提供选项与影响。只有新范围、重要契约、权限、成本、数据模型、安全、兼容迁移、跨模块设计或无法继续时才用 `send_to_architect`；代理消息不是用户决策。

## 工程端：自测、审查与服务

获批规格包括选用的[固定原文及明确决定](sources.md)。Quality 先独立读原文再核对场景。每端与本端 Spec Reviewer 共用绑定交接修订，不扩大业务范围。出现依据冲突或不可读时 `send_to_architect` 升级，不用 `review_blocked` 计入返修。绑定修订失效先停下核对，不以最新文件代替。

收到开工通知后重新取 `get_context({view:"full"})`，执行当前 `read`，不要沿用启动时的旧版本。按[实施规则](dispatch.md)核对 `briefing`，完整映射先做只读 `preflight`。换模型或上下文不完整时重新取 full 并给 `read` 加 `--refresh`，不因核对成功取得额外权限。

前端按[契约交接](coverage.md#4-跨端契约交接)在编码前核对本端操作所需契约；需 `confirm-contract` 时交回本端持单会话登记 `progress --contract`。技术缺口先用 `send_to_peer` 直接与后端协商，换版后由后端更新 `api.md` 并通知前端；只有系统级技术风险才升级架构师，不用旧绑定派审。接口变更按 L0/L1/L2/L3 定向回归，不能把每次后端实现变化都升级成全场景复核。

仅 `working` 时按[实施](dispatch.md)修改本仓。自测后按[独立审查](review.md)固定候选，`tasks.mjs prepare <键> --for review` 沿用开工参数并加 `--input <完整SHA或补丁revision>`。工程端按[宿主工具](t3.md#宿主工具)为每个 job 发起新的只读 Reviewer，不能自审。阻塞用 `review_blocked` 带当前任务 version、候选 revision、blockers、[阻塞报告](review.md#返修和试合并)路径 evidence 及已解决的 resolved；保持原审查轮次限制。通过后将宿主真实回执整理为 `.matt/reports/<本轮>/reviews.json`，例如：

```json
{"key":"frontend/filters","revision":"<候选>","tests":"<自测证据>","testResult":"passed","patch":{"base":"<起点SHA>","files":["src/filters.ts"]},"reviews":[{"reviewer":"<真实ID>:standards,spec","revision":"<候选>","result":"passed","receipt":"<原始审查回执引用>"}]}
```

`tests` 引用同版实际验证证据，包括按本端约定执行的替代验证。只有本端必验项确已通过才能填 `testResult: "passed"`；禁写测试不等于免验，必验项未验证时先补证或向架构师升级，不用 `unchecked` 绕过就绪条件。

未提交时 `revision` 用 `review.mjs prepare` 的 revision，patch 填真实 base 和清单；获准提交且工作树干净时省略 patch，填完整 HEAD。双审分别填两条单轴回执。用 `complete_review({requestId,version,revision,tests,reviewers,standards,spec,evidence})`，reviewers 是上述 reviewer 字符串数组，evidence 是 JSON 相对路径；必要时附 resolved、unchecked。程序验证台账、声明的审查身份、覆盖轴、文件与候选一致性；真实审查执行和结论仍需核实宿主回执。收到 delivered 后停止写代码。

各端只启动、重启或维护获准的本端服务，不接管用户进程或生产环境。已有部署则核实真实标识。`report_ready({requestId,version,revision,service,serviceVersion})` 使用交付后的任务版本、已审候选、服务地址和可核实的同版标识。关闭 E2E 可省略最后两项，全员就绪后直接向架构师报 `not-run`。服务失效用 `withdraw_ready` 带 reason 作废原轮次，恢复同版再上报；代码变化必须先重新获得实施或返修许可。

## Quality：验收与返修

1. 收到组合就绪后先核实第二阶段原文、E2E 配置及执行器、服务、实际版本对、前端指向、测试数据及清理权限。服务不可达用 `service_blocked({requestId,round,serviceRole,reason})` 通知绑定端恢复，不判 Bug。无法验证则 `report_acceptance` 报 `unverified`。不擅自管理服务。
2. 预检通过用 `begin_acceptance({requestId,round,environment,deployment,evidence})`，round 是当前 `round.id`。使用返回的 `round.batches`，不要再建批次。按[验收](acceptance.md)读取 `e2e-summary` 并 `e2e-record`。同一真实业务操作不重复写；同版同用例的各端批次分别关联真实观察与证据。配置的模型或工具不可用就暂停。
3. 已记录真实失败后 `report_defect({requestId,round,run,defectId,caseId,steps,expected,evidence})`，同一失败沿用原编号。按返回的 `diagnosis` 和[排障](diagnosis.md)派临时只读 Diagnosis，核对脱敏证据、日志、契约及双仓实现。它不改代码、不派修。Quality 核实回执后 `assign_fix({requestId,defectId,diagnostician,diagnosis,evidence,target})`，target 选 frontend、backend、both、quality（仅测试数据或脚本）或 escalate。根因未证实、预期变化或越权一律升级。未授权或达上限时停止自动派修。
4. 责任端核实通知和版本，`accept_fix({requestId,defectId,version,evidence})` 成功才在原单修复。重新自测、派审、`complete_review`，恢复服务后 `report_fix_ready` 带 report_ready 同组参数及 defectId。其他端的有效就绪保留。Quality 认领新轮次，按 `round.regression.priority` 先重跑原失败及关联用例，全部具名用例均有本轮证据才可通过。
5. `report_acceptance({requestId,round,result,evidence})`，result 为 passed、failed 或 unverified。普通可修复失败先走第 3 步；终局结果才通知架构师。架构师读 `acceptance.reports` 逐端核实 `key/candidate/run/report` 后用 `tasks.mjs verify`、`finalize` 收尾，未授权不合入。

## 中断与撤销

事件和待投递记录随团队保存在 `.matt/private/t3-team.json`。`notificationStatus` 为 recorded 表示仅登记，submitted 只表示已提交，pending 待目标恢复后用相同参数和 requestId 重试，unknown 先核实真实收件，不换键重发。无常驻进程。`node .matt/runtime/t3-team.mjs status` 仅查存档，不证明实时许可。架构师逐端复核并登记全部验收结果后，`tasks.mjs verify` 自动确认所有成员会话停写并撤销绑定、归档团队。其他结束路径由架构师核实停写后执行 `node .matt/runtime/t3-team.mjs revoke --id <绑定ID>`，确认再加 `--apply`。撤销会归档记录但不收回已发消息；新任务不得继承授权。
