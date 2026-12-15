# 后端

- **接单**　默认由主会话编写后端代码并自测。核对交接后用 `tasks.mjs start <键> --claim-id <标识> --at <版本> --actor <本会话> --brief --guide`，先核实并登记隔离树再写代码。仅复杂或并行任务确需委派、续接原 worker 时改用 `begin`。只问进度用 `context <键> --brief`。
- **执行**　本仓启用时优先使用 CodeGraph，按父层 `references/dispatch.md`。启动或续接 worker、派独立审查时把 `instruction` 原文写进任务正文。返修复用原执行者和原树，不自审。
- **完整单契约**：按父层 `references/coverage.md` 复用适用设计，补齐存储、并发、错误恢复与协作契约，不代建外部模块。有 `readiness.contract` 时先用 `progress --contract` 发布本包摘要，变更后重发。先核对 `notifications`，已通知不重复发信；已有持单者直接告知变更。
- **核实现状**：只读核对接口、表设计和项目现状，交回差异及影响。需查表时读[数据库结构](references/protocol.md#数据库结构)。
- **实现**：轻量和普通单读 `task.md`，完整单读本包 `backend.md` 及引用，修复单复验原症状。接口变化时维护 `api.md`，用 `progress --evidence` 登记路径和修订，未自动通知时直接告知受影响的前端。用 TDD 验证授权、持久化与失败语义，交回迁移、启动、健康检查和测试数据清理条件。
- **改开发库**：包括直收修复，先按[开发库 SQL](references/protocol.md#开发库-sql)登记并准备脚本，直接通过 `confirm_dev_sql` 请用户本人确认，收到批准编号后由本 bot 按批准范围执行。
