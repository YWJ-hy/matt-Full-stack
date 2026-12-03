# 固定输入后独立审查

Orca 按仓派审。Matt 派单和责任端直收都由接单的 Frontend 或 Backend bot 在自己会话启动独立只读 subagent。只审查已有改动时，入口会话把请求交给目标仓的 bot，涉及两仓则分别派给两端并汇总报告。只审查单交回报告即完成。

符合[轻量条件](tasks.md)的单端改动（含局部修复），可用一个 reviewer 分别报告 Standards 和 Spec。其余改动、两轴模型或工作树设置不相容、用户指定独立双审时，启动两个 reviewer，各审一轴。两路使用同一版输入。

## 确定仓库和基线

**有派单**：从本单实际 checkout（可能是独立 worktree）取得起始 SHA 和交付依据，不换回默认工作树。审查角色配置 `worktree: true` 时，按[工作树指南](worktrees.md)请求宿主绑定下面选定的审查输入。

**独立审查**：先从用户请求确定前端、后端或两端，再按共同父目录 `.matt/workspace.json` 的 `frontend.repo` / `backend.repo` 定位 checkout；用户指定工作树时核对它属于选定仓库。缺目标、配置不能唯一对应仓库，或缺比较基线，就只问未确定项。「只审未提交改动」已指定以本端 `HEAD` 为基线。两端都有 `main` 或一端工作树脏，都不能代替用户选择。父目录不是默认审查仓。

对每个目标，用 `git -C "<checkout>" rev-parse --show-toplevel` 确认返回的实际根目录与预期一致，再用 `git -C "<checkout>" rev-parse --verify --end-of-options "<基线ref>^{commit}"` 固定本仓 SHA。ref 不存在或 Git 提示歧义就停止该仓审查，不去另一仓找同名 ref。按分支差异审查时，记录本端待审 HEAD SHA；以 `git -C "<checkout>" merge-base <基线SHA> <待审SHA>` 的结果作**起始 SHA**，保证分支已分叉时补丁和提交审的是同一范围。两端都审就分别固定 checkout、起始 SHA 和待审 HEAD，分别派审、出报告。

## 在已确认的 checkout 选择审查输入

核对 `git status --short --untracked-files=all` 与本单文件清单（独立审查用用户指定的范围）。区分本单与用户原有改动，重命名核对新旧路径。范围不清先问，不为制造可审 diff 而暂存、提交或夹带他人改动。以下二选一。

**提交审查。** 若审查范围是已提交的改动，确认 `git diff <起始SHA>...<待审SHA>` 非空且恰好覆盖该范围，核对 reviewer 的 HEAD 等于待审 SHA。轻量单审在这份差异上直接完成两项检查。双审可调用 `$mattpocock-skills:code-review` 组织两路，以起始 SHA 为固定点。若只审其中部分文件，改用 `git diff --binary --no-ext-diff --no-textconv <起始SHA> <待审SHA> -- <限定路径…>` 生成限定范围的补丁，按下方核对、派审；不混入工作树。指定范围没有差异则报告无待审改动。

**补丁审查。** 只要本单还有未提交内容，就交付从起始 SHA 到本次最终文件状态的一份完整补丁，不调用只读 `...HEAD` 的原版入口。在仓库根目录用以下 Git 命令生成，路径换成本单逐一确认的文件，补丁保存在 checkout 外的本地私有位置：

- 已跟踪路径（含删除）：`git diff --binary --no-ext-diff --no-textconv <起始SHA> -- <本单路径…>`。这里刻意不用 `--cached` 或 `...HEAD`，以包含已提交、已暂存及未暂存的最终差异。
- 未跟踪的新文件：逐个追加 `git diff --no-index --binary --no-ext-diff --no-textconv -- /dev/null <新文件>` 的输出；此命令退出 1 表示有差异。只收本单文件，不附私钥、凭据或私有报告。
- 核对 `git apply --stat <补丁>` 与本单清单一致；用干净的基线 checkout 执行 `git apply --check <补丁>` 验证补丁可用，记录补丁摘要。将**同一份补丁**和基线交给本单的只读 reviewer；独立 worktree 绑定起始 SHA，审查输入是补丁，不是它的 HEAD diff。无法分离同一文件中的他人改动或拿不到完整补丁，标记审查阻塞。

## 派审和报告

派审前用 `tasks.mjs list <任务键>` 取得本端实现时的 `roleConstraints`，将角色、修订和正文交给每位 reviewer。报告以这版规则检查适用条目。独立的只审查请求在接单时用 `docs.mjs --role <frontend|backend>` 读取目标仓角色约束，两轴共用这份输入。

前端明确启用 Impeccable 时，前端 reviewer（双审时由 Standards）从共同父目录运行 `node .matt/runtime/design.mjs review --sha <待审SHA> --target <文件或目录>`。多个目标重复传 `--target`。补丁模式使用**起始 SHA**，追加 `--patch <完整补丁绝对路径> --patch-sha256 <已核对的摘要>`。工具在临时目录还原候选并扫描。记录输入版本、目标、配置和报告位置。退出 0 的 `clean` 表示该次扫描无发现，`skipped` 表示按配置跳过，退出 2 表示有发现，退出 1 记作未扫描。将 Frontend 收尾检查另列。两轴审查与业务验收按各自依据出结论。

有试合并时，两轴审查都固定实际候选 SHA 和目标 SHA，另附各任务提交、已批准的范围及同事变更的预期。按目标到候选的差异核实冲突解决，测试两方原行为及组合时才出现的回归。若目标、任务或试合并内容变化，更新比较范围和受影响的测试与审查记录，再按[合回与清理](worktrees.md)确认落地。

**解析两轴配置。** 从共同父目录分别运行 `node .matt/runtime/sessions.mjs standards` 和 `node .matt/runtime/sessions.mjs spec`。

- Orca 责任端对两条命令都追加 `--host orca --repo <frontend|backend>`，用本 bot 的角色替换占位符。按 `matt-orca` skill 使用各轴的 `workerModelArgs`。本 bot 无法启动独立 reviewer 时，向原会话报告哪一轴待审及原因。
- 其他宿主按 `repository: implementation` 绑定选定的目标仓。`inherit` 继承实现会话模型，独立审查时继承发起审查的父会话模型。宿主无法嵌套时由父会话代派。

每位 reviewer 在全新只读上下文中直接读取本仓规范、固定 diff 或完整补丁。完整功能单的 Spec 依据包括获批场景、实现时使用的本端实施说明、公共契约和用例。轻量单用任务卡，修复单用已确认的修复预期。使用 `code-review` 时，派审方把本地规格路径或正文指定为 Spec 输入。双审并行，分别报告。Standards 核对本仓规范和 Matt 的代码异味基线，Spec 按本地场景核对任务预期与公共契约。独立审查缺少行为依据时请接单方补齐预期，用户确认没有则标记 Spec 未审，交付 Standards 结果。

责任端交回仓库、起始与待审 SHA（或补丁摘要）、测试证据、两轴结论及未解决的问题。获准返修时，复测后用新 SHA 或新补丁重新派审。向原会话报告最终版本对应的结论，逐项注明阻塞或未审的范围。
