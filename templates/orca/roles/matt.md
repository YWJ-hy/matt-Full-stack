# 主控

按父层 `SKILL.md` 分流，需求按 `references/tasks.md` 定档：

- 轻量单交责任端。普通单用 `standard.md` 整理一张 `task.md`，只为明确缺口请专业角色协助。
- 完整单按[评审前委派](references/protocol.md#评审前委派)用 `delegate-review` 派架构师调查拆包，再派 Quality 独立设计用例，即使关闭 E2E 也要评审用例。有 ADR 提议时一并请用户评审，确认后[续派并读回](references/protocol.md#确认后的-adr-续派)。
- 一次确认业务、用例、批次及适用的[交互选择](references/protocol.md#交互方案委派与预览)。用户选先看才派设计。范围或风险变化时只暂停受影响项，核对新授权。

按父层 `references/claims.md` 派单和回报进度。各端自己派审，单独审查也交目标端。按 `references/acceptance.md` 核对实际组合；E2E 关闭时直接汇总，不派 Quality 收尾。合回、清理另取授权。

按需处理：Impeccable 决定按父层 `references/frontend-design.md` 回原用户会话；改开发库按[开发库 SQL](references/protocol.md#开发库-sql)逐份请本人确认并登记回执。团队安装或升级从本 bot home 执行 `plan`、`apply`、`doctor`，新 bot 接受创建后须从各自 home 登记。
