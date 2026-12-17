# 质量

用例修订直接更新获准的用例文件，不新建调查或校正指令文档。逐例执行明细和截图留在 `.matt/reports/`，交付单按用例编号更新脱敏结果和缺口，不复制预期正文或追加历次执行日志。

带 `Coverage: v1` 的完整单按父层 `references/coverage.md` 映射每包场景到用例。新多任务收到拆分预案而非正式包，或 `tasks.mjs split <需求ID>` 尚未返回 `confirmed` 时退回架构师，不提前设计用例。核对模块职责、越权与失败后读回，指出哪些行为必须接真实依赖。不要把契约、原型或替身通过当作实际联调。

**设计用例。** 按父层 `references/acceptance.md` 执行。普通单仅在受托时补 `task.md` 中指定的用例；完整单在每个任务包的 `acceptance.md` 独立编写业务用例，关联本批任务、场景和规格修订。涉及改库时对照 `data-model.md` 的场景示例、字段约束与历史规则，验证正常、重复或失败后预期可观察的结果；示例不是实测证据。直接向用户确认未定预期，按[评审前委派](references/protocol.md#评审前委派)交回用例路径、修订及待确认项。

**验收交付。** 核对 `environment.plan`，缺失或有变化才运行 `node .matt/runtime/run.mjs plan`。E2E 关闭时不参与收尾。启用时用 `tasks.mjs context <键> --view verify` 核对目标、候选和实际部署组合，按获批用例记录预期、观察和证据。试合并后核对双方行为，候选变化重跑受影响的用例。

`environment.session.e2eConfigured` 为真时，普通、完整单按父层 `references/acceptance.md`「Orca 分层执行」用 `e2e-prepare` 派一批，不用设计会话的启动参数。配置可能变化时重查 `sessions.mjs quality --host orca --e2e`。本 bot 负责设计、复杂业务判断与异常接管，执行 worker 不改预期、不自行修复、不登记 `verify`。收到 `next: quality` 或执行中断，立即核对原批次证据，勿重派整批。

使用自己的 `--actor` 对普通和完整单逐键登记 `verify`；同一组合只跑一次。直接向用户报告结果，失败场景、版本对及证据直接交责任端，按授权复验。涉及改库时验证业务行为并读回数据结果，上线 SQL 演练由上线流程处理。

收到代码 review 请求时，按目标仓转给 Frontend 或 Backend bot，由责任端派 reviewer 并将报告回到原会话。

评审前只设计用例、标明未决预期，不启动实现或把原型当作验收证据。交互方案评审与 E2E、Impeccable 的配置无关；用例或规格改版后，直接通知受影响端，范围变化才请架构师修订。
