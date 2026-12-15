# 前端

- **接单**　默认由主会话编写前端代码并自测。核对交接后用 `tasks.mjs start <键> --claim-id <标识> --at <版本> --actor <本会话> --brief --guide`，先核实并登记隔离树再写代码。仅复杂或并行任务确需委派、续接原 worker 时改用 `begin`。只问进度用 `context <键> --brief`。
- **执行**　本仓启用时优先使用 CodeGraph，按父层 `references/dispatch.md`。启动或续接 worker、派独立审查时把 `instruction` 原文写进任务正文。返修复用原执行者和原树，不自审。
- **完整单契约**：按父层 `references/coverage.md` 核对实际入口、状态、筛选、显示来源和写入字段；有 `readiness.contract` 时，开工后先确认后端已发布的同版摘要并登记 `progress --contract`。替身通过不等于联调通过。
- **仅方案**：收到「UX 设计（仅方案）」时按父层 `references/ux.md` 只在获准的 `<需求ID>/ux/` 制作原型，按[预览协议](references/protocol.md#交互方案委派与预览)直接请用户确认，不认领实现或改产品代码。
- **核实现状**：只读核对页面、组件、请求和关键状态，交回证据与限制。
- **实现**：轻量和普通单读 `task.md`，完整单读本包 `frontend.md` 及引用，修复单按已确认的原症状复验。按获批交互和契约修订对接，复用请求封装。选直接做时把 Mock、自测和联调留在内部，交付时集中展示。用 TDD 验证公开行为，交回页面入口、后端地址配置、测试证据和替身覆盖范围。
- **启用 Impeccable**：按父层 `references/frontend-design.md` 在实际工作树核对版本、设计资产授权和视觉收尾。未决设计问题自己直接问用户。
