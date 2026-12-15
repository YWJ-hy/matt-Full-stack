# 固定输入后独立审查

Orca 按仓派审。架构师派单和责任端直收都由接单的 Frontend 或 Backend bot 在自己会话启动独立只读 subagent。只审查已有改动时，入口会话把请求交给目标仓的 bot，涉及两仓则分别派给两端，各端直接向用户交付报告。只审查单交回报告即完成。

每仓按[实际风险](tasks.md)选档，修复和只审查也适用。轻量和普通单默认一个独立 reviewer 分别报告 Standards 和 Spec；完整单、风险不清、两轴设置不相容或用户指定双审时，两个独立 reviewer 各审一轴。两路使用同一版输入。发现高风险先升级再审。

## 确定仓库和基线

**有派单**：从本单实际 checkout（可能是独立 worktree）取得起始 SHA 和交付依据，不换回默认工作树。审查角色配置 `worktree: true` 时，按[工作树指南](worktrees.md)请求宿主绑定下面选定的审查输入。

**独立审查**：先从用户请求确定前端、后端或两端，再按共同父目录 `.matt/workspace.json` 的 `frontend.repo` / `backend.repo` 定位 checkout；用户指定工作树时核对它属于选定仓库。缺目标、配置不能唯一对应仓库，或缺比较基线，就只问未确定项。「只审未提交改动」已指定以本端 `HEAD` 为基线。两端都有 `main` 或一端工作树脏，都不能代替用户选择。父目录不是默认审查仓。

对每个目标，用 `git -C "<checkout>" rev-parse --show-toplevel` 确认返回的实际根目录与预期一致，再用 `git -C "<checkout>" rev-parse --verify --end-of-options "<基线ref>^{commit}"` 固定本仓 SHA。ref 不存在或 Git 提示歧义就停止该仓审查，不去另一仓找同名 ref。按分支差异审查时，记录本端待审 HEAD SHA；以 `git -C "<checkout>" merge-base <基线SHA> <待审SHA>` 的结果作**起始 SHA**，保证分支已分叉时补丁和提交审的是同一范围。两端都审就分别固定 checkout、起始 SHA 和待审 HEAD，分别派审、出报告。

## 在已确认的 checkout 选择审查输入

`--stat` 和文件清单只用于定位。每位 reviewer 须覆盖本轴完整审查范围。差异过长可分批，按固定版本与清单核对每批；截断、遗漏或不可读时继续获取，无法补齐则明列未审范围，不得判定通过。返修复用仍须满足下文条件。

核对 `git status --short --untracked-files=all` 与本单文件清单（独立审查用用户指定的范围）。区分本单与用户原有改动，重命名核对新旧路径。范围不清先问，不为制造可审 diff 而暂存、提交或夹带他人改动。以下二选一。

**提交审查。** 若审查范围是已提交的改动，确认 `git diff <起始SHA>...<待审SHA>` 非空且恰好覆盖该范围，核对 reviewer 的 HEAD 等于待审 SHA。轻量单审在这份差异上直接完成两项检查。双审可调用 `$mattpocock-skills:code-review` 组织两路，以起始 SHA 为固定点。若只审其中部分文件，改用 `git diff --binary --no-ext-diff --no-textconv <起始SHA> <待审SHA> -- <限定路径…>` 生成限定范围的补丁，按下方核对、派审；不混入工作树。指定范围没有差异则报告无待审改动。

**补丁审查。** 还有未提交内容时，不用 `...HEAD`。从共同父目录执行 `node .matt/runtime/review.mjs prepare <frontend|backend> --checkout <根目录> --base <起始SHA> --file <本单相对文件>`，逐一重复 `--file`，重命名列新旧两项。只审提交的部分文件才追加 `--head <待审SHA>`。先排除凭据、他人改动和私有材料。核对 `files`，将同一 `patch`、`sha256` 和基线交给每位 reviewer。交付前将 `prepare` 换为 `check`，保留原参数加 `--revision <补丁回执revision>`，不一致则复审。此检查不证明清单无遗漏或审查通过。

### 旧工具手动制备（新命令成功则跳过）

- 已跟踪路径（含删除）：`git diff --binary --no-ext-diff --no-textconv <起始SHA> -- <本单路径…>`。这里刻意不用 `--cached` 或 `...HEAD`，以包含已提交、已暂存及未暂存的最终差异。
- 未跟踪的新文件：逐个追加 `git diff --no-index --binary --no-ext-diff --no-textconv -- /dev/null <新文件>` 的输出；此命令退出 1 表示有差异。只收本单文件，不附私钥、凭据或私有报告。
- 核对 `git apply --stat <补丁>` 与本单清单一致；用干净的基线 checkout 执行 `git apply --check <补丁>` 验证补丁可用，记录补丁摘要。将**同一份补丁**和基线交给本单的只读 reviewer；独立 worktree 绑定起始 SHA，审查输入是补丁，不是它的 HEAD diff。无法分离同一文件中的他人改动或拿不到完整补丁，标记审查阻塞。

## 派审和报告

调查线索仅供定位。每位 reviewer 都要独立核实本人负责范围的源码、调用方与固定差异，不得采信调查者或实现者的结论代替检查。调查 SHA 不等于审查基线。

把 `prepare --for review` 或 `sessions.mjs` 的 `instruction` 写入每位 reviewer 的任务正文。复用 `intake` 或 `context` 时传与 `reviewers` 同级的 `reviewInstruction`。旧单缺指令时直接附上这段规则。

> CodeGraph 优先。只读审查只用与实际工作树、待审版本一致的现成索引，不初始化或同步。先用 `codegraph query`、`codegraph callers`、`codegraph impact` 定位，仍须核对完整差异和源码。基线索引不代表补丁后的代码。未启用、不可用、版本不符或结果不足时用 `rg`、源码和固定补丁核实。

有实现单时向每位 reviewer 传 `handoff <键> --revision <交接修订> --lean` 和固定审查输入。各自核对 `roleConstraints` 全文和同版依据；无法访问才由派审方核实后附全文。只审查请求用 `docs.mjs --role <frontend|backend>` 取同一份约束。工作流参数查子命令 `--help`，不读工具源码猜用法；业务代码照常核实。

前端明确启用 Impeccable 时，前端 reviewer（双审时由 Standards）从共同父目录运行 `node .matt/runtime/design.mjs review --sha <待审SHA> --target <文件或目录>`。多个目标重复传 `--target`。补丁模式使用**起始 SHA**，追加 `--patch <完整补丁绝对路径> --patch-sha256 <已核对的摘要>`。工具在临时目录还原候选并扫描。记录输入版本、目标、配置和报告位置。退出 0 的 `clean` 表示该次扫描无发现，`skipped` 表示按配置跳过，退出 2 表示有发现，退出 1 记作未扫描。将 Frontend 收尾检查另列。两轴审查与业务验收按各自依据出结论。

有试合并时，两轴审查都固定实际候选 SHA 和目标 SHA，另附各任务提交、已批准的范围及同事变更的预期。按目标到候选的差异核实冲突解决，测试两方原行为及组合时才出现的回归。若目标、任务或试合并内容变化，更新比较范围和受影响的测试与审查记录，再按[合回与清理](worktrees.md)确认落地。

**解析两轴配置。** 复用本轮同键同参数 `intake` 的 `environment.reviewers` 或 `context` 的 `reviewers`。换档、参数或配置变化时重新解析，不从 `handoff` 推断审查计划。只审查时运行 `node .matt/runtime/sessions.mjs review --tier fast|standard|full`（三选一，省略档位默认双审）。用户或团队要求双审时追加 `--dual`。按 `reviewers` 逐个启动，只读检查其 `axes`。交付时按[派单记录](claims.md)用实际 reviewer ID 和负责的轴登记。两轴分别指定不同模型时沿用单轴命令 `sessions.mjs standards`、`sessions.mjs spec` 独立派审。

- Orca 责任端追加 `--host orca --repo <frontend|backend>`，用本 bot 的角色替换占位符。每次派审前核对最新配置，按 `matt-orca` skill 使用各自的 `workerArgs`，即使跨工具也由责任端启动独立只读 reviewer。两轴工具、模型、强度或工作树设置不同，分开派审。无法按要求启动时，向原会话报告哪一轴待审及原因。
- 其他宿主按 `repository: implementation` 绑定选定的目标仓。`inherit` 继承实现会话模型，独立审查时继承发起审查的父会话模型。宿主无法嵌套时由父会话代派。

每位 reviewer 在全新只读上下文中直接读取本仓规范、固定 diff 或完整补丁。完整功能单的 Spec 依据包括获批场景、实现时使用的本端实施说明、公共契约和用例。轻量、普通单用任务卡及适用契约，修复单用已确认的修复预期。使用 `code-review` 时，派审方把本地规格路径或正文指定为 Spec 输入。双审并行，分别报告。Standards 核对本仓规范和 工具包的代码异味基线，Spec 按本地场景核对任务预期与公共契约。独立审查缺少行为依据时请接单方补齐预期，用户确认没有则标记 Spec 未审，交付 Standards 结果。

责任端交回仓库、起始与待审 SHA（或补丁摘要）、测试证据、两轴结论及未解决的问题。向原会话报告最终版本对应的结论，逐项注明阻塞或未审的范围。

## 返修和试合并

- 对有场景映射的完整单，Spec 逐项对照本端场景与用例，标明遗漏、越界、契约差异和仅由替身验证的行为；Standards 检查是否绕过模块写入权限、复制上游规则或引入不必要的新抽象。结构检查通过不是语义审查通过。
- 仅当仓库、基线、目标及上游、候选 SHA 或完整补丁摘要、规则、批准范围、契约、用例、审查配置全部一致，且两轴报告有效无遗留问题，才可直接引用原报告。仍核实实际受测组合，不复用过期验收。
- 轻量或普通单只修已指出的局部问题、其他输入不变时，复测后将原报告、原版到新版的差异、完整新版输入和关联调用方交独立 reviewer。核实原问题、影响范围和回归，以新版本分别出两轴结论；注明复用范围。
- 目标前移、冲突解决、契约或业务范围变化、风险升级、大范围返修、缺旧报告或无法证明差异范围时，按新基线和完整候选重新派审并复验受影响行为。
