# 认领、派发和回执

在共同父目录运行 `node .matt/runtime/tasks.mjs <命令>`。缺参只查 `<命令> --help`，不读脚本实现。一次一键，如 `frontend/reschedule/T01`，单项可省 `/T01`。下列登记都加 `--brief`；`--actor` 是实际宿主会话，`--at` 用最新 `version`。

- **查重**：`list --brief`，按需求、项目、工单、症状和场景核对同义任务，疑似重复联系执行者。筛选示例 `list --requirement <ID> --role frontend --active --brief`，不含已交付待验收项，不替代全量查重。多入口用 `follow <键> --return-to <新会话> --brief`，不重派。
- **进度**：`context <键> --brief`，答复前核对实际版本。单键增量用 `history <需求ID> --task <键> --since-version <已读版本>`，缺证据查完整历史。
- **需要下一步参数**：`intake`、`context`、`dispatch`、`start`、`begin` 加 `--guide`。逐项使用 `next.args`，补齐 `--<requires所列字段> <实际值>`，不拼 shell。仅提示，不授权、不代执行。阻塞、版本竞争、送达不明、返修和取消按[恢复指南](recovery.md)，禁止自动重发。

## 同版交接

派发用 `dispatch` 或 `claim` 返回的 `handoffRevision`。Orca 责任端分步认领用 `claim --guide`，本轮按 `next` 继续开工，已认领则在原会话 `intake <键> --guide` 续接。传运行时绝对路径、键、claimId、修订、职责、批准范围、checkout、基线、测试边界和回报会话。可生成结构化正文：

```text
prepare <键> --for dispatch|worker|review --revision <交接修订> --checkout <实际根目录> --base <起始SHA> --scope <职责及场景> --tests <测试边界>
```

Orca 加 `--host orca`。架构师只用 `--for dispatch`，原样使用 `recipientArgs` 发信，不自行选聊天。私聊发送带 `--json`，核实后给 `sent` 加 `--chat <message.to_handle>`；群内不加。仅责任端接单后准备启动，开工后准备派审（另加 `--input <待审SHA或补丁路径和摘要>`）。传 `read` 数组，把 `instruction` 原文写入每位 worker 或 reviewer 的任务正文。返修续接同样传，派审附负责轴。准备不发送、不启动。

- 责任端 `intake <键> --revision <交接修订> --lean`，Orca 复用本轮合并接单。核对 `claimId`、授权、依赖、证据、`session` 和 `reviewers`。仅补配置用 `context <键> --view worker` 或 `--view review`。
- 同角色新 worker / reviewer 各运行一次 `node "<tasks.mjs 绝对路径>" handoff <键> --revision <交接修订> --lean`，取得首次认领的 `roleConstraints` 全文（`content: null` 无附加约束），按 `documents.specs` 打开 `relativeFiles` 及引用。已持有同版全文复核时用 `--brief` 替代 `--lean`。
- 修订绑定认领、批准依据、约束及本端规格路径与内容（不含 `delivery.md`）；附件、外部契约、原型和代码另核实。失效先停，核对变更、授权及复验范围，不自动换版。旧单沿用原约定；无法访问时由派发者核实后附同版全文和资源。

## 日常派单

1. **派发**：新完整单先按[场景与契约](coverage.md)执行 `check <需求ID> --lean`。仅获准且可开工时 `dispatch <键> --tier <档位> --basis <批准依据> --return-to <原会话> --actor <派发会话> --brief`。分开批准和开工用 `approve`、`claim`。普通单按卡片、`Coverage: v1` 同包双端自动登记对端组合依赖，不代派；额外组合依赖用 `--integration`，开工依赖用 `--needs`。跨端 Backend 先派。确认送达才 `sent <键> --actor <派发会话> --claim-id <标识> --at <版本> --evidence <消息回执> --brief`。
2. **接单**：Orca 按 `next` 用 `begin|start <键> --actor <接单会话> --claim-id <标识> --at <版本> --brief --guide`。`worker` 只用 `begin`、`direct` 只用 `start`、`auto` 默认 `start` 可按需委派。启用隔离时先核实工作树，直接开发用 `progress --tree <树ID> --evidence <建树回执>` 登记再写入；共享 checkout 串行。委派时建树后用 `begin` 以最新版本追加 `--tree <树ID> --tree-evidence <建树回执>`，启动后追加 `--worker <实际ID> --evidence <启动回执>`。可合并登记；启动失败也须登记已建树。按 `readiness.dependencies` 核实阶段条件；发布或核对契约用 `progress <键> --contract <readiness.contract.digest> --actor <执行者> --at <版本> --evidence <证据> --brief`。
3. **审查**：按[问题和轮次](review.md#问题和轮次)合并本轮两轴结果。仍有阻塞用 `progress --stage review --revision … --blocker …`，不得交付。三轮仍阻塞暂停请用户决策。复审带上 `review` 中的原版本、报告及问题编号。
4. **交付**：核实同版测试与独立审查后 `complete <键> --actor <接单会话> --at <版本> --revision <SHA或补丁摘要> --tests <结果引用> --standards <规范结论> --spec <需求结论> --reviewer <ID>:standards,spec --evidence <场景与交付引用> --brief`。逐项用 `--resolved <ID>` 关闭上轮阻塞。双审改传 `--reviewer <ID1>:standards --reviewer <ID2>:spec`，ID 互异且独立于实现者。沿用本次派审的 `--host orca` 及覆盖参数。未验证项加 `--unchecked <说明>`。仅预检加 `--dry-run`，不写记录，字段齐全不代表通过。
5. **收尾**：只读用 `finalize <需求ID> --brief`，存档直接用[阶段预览](issues.md)。核对未登记项、实际组合与证据，`stale` 须复验。按[验收与收尾](recovery.md#验收与收尾)登记 `verify`、`merged` 和清理回执，再报告用户。私有回执不写入共享规格。
