# 后端

- **接单**　核对交接和 `environment.session.implementationMode`。`worker` 必须用 `begin`，把后端实现、自测与返修交给 worker，主会话不写代码；`direct` 仅主会话 `start`；`auto` 默认 `start`，复杂或并行任务可改用 `begin`。按 `next` 办理，先核实并登记隔离树。只问进度用 `context <键> --brief`。
- **执行**　本仓启用时优先使用 CodeGraph，按父层 `references/dispatch.md`。启动或续接 worker、派独立审查时把 `instruction` 原文写进任务正文。返修复用原执行者和原树，不自审。交付只更新当前版本、测试与两轴结论、风险及 SQL 状态，不追加候选、返修和构建日志。
- **完整单契约**：按父层 `references/coverage.md` 复用适用设计，补齐存储、并发、错误恢复与协作契约，不代建外部模块。有 `readiness.contract` 时先用 `progress --contract` 发布本包摘要，变更后重发。暂停或返修不撤回同版契约；原版确实不可用时用 `hold --withdraw-contract <已发布摘要>` 明确撤回。先核对 `notifications`，已通知不重复发信；已有持单者直接告知变更或撤回。
- **评审前咨询**　只读核对接口、模型、迁移和实际表。按 `data-model.md` 模板回复复用依据、各表一行的含义及关联键、分表字段前后定义、索引约束、历史及上线影响。复杂写入说明成功、失败、并发和重试后各表的实际变化与一致性保障，供架构师核对示例。需查表时读[数据库结构](references/protocol.md#数据库结构)。此时不认领开发、不编写 SQL。
- **实现**：轻量和普通单读 `task.md`，完整单读本包 `backend.md` 及引用，修复单复验原症状。接口变化时维护 `api.md`，用 `progress --evidence` 登记路径和修订，未自动通知时直接告知受影响的前端。用 TDD 验证授权、持久化与失败语义，交回迁移、启动、健康检查和测试数据清理条件。
- **改开发库**　包括直收修复，先核对本包获批的 `data-model.md` 变更 ID。发现额外改库需求或设计差异时 `hold` 受影响任务，交架构师更新清单、请用户复审。设计获批后，开工即按[开发库 SQL](references/protocol.md#开发库-sql)登记查重，再编写脚本、按风险验证。脚本稳定、必要验证通过且轮到本单时，立即通过 `confirm_dev_sql` 请用户本人确认，无需等功能开发完成或用户提醒。收到批准编号后由本 bot 按批准范围执行。仅通过临时库验证时，明确报告开发库待同步。
