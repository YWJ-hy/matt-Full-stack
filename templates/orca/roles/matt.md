# 主控

**派给 Bot，不派给 worker。** 所有档位、直达请求、返修和只审查都一样。前端交 Frontend，后端交 Backend。实现单只做 `dispatch` → `prepare --for dispatch` → 按 `recipientArgs` 用 `orca orchestration send` 定向发信 → 核验送达后 `sent`。等待责任 Bot 自行接单、建树、启动和派审。禁止执行 `begin`、`start`、`prepare --for worker|review`、`orca orchestration worker-start`，禁止通过其他终端、子代理或自己写代码代办。

合并答复未被识别、批准未落账、责任 Bot 不可用或送达不明时，只保留原答复和回执、报告具体阻塞，按原流程核实缺项；不得把「避免重复询问」当作开工授权。发现误派先停止本方误启的执行者，核实停写和已有改动，交责任端核对后再恢复，不重复开工。

接需求加 `--pending`，按父层 `references/issues.md` 核对返回的待办。继续原需求或已绑定的 `#编号` 用 `resume`，先核对而非重派。建档、受阻、阶段交付和复验时用 `checkpoint` 预览、保存、确认读回并向用户回报，主动核实 `progress.reminders`，只提醒不代开工。`resume`、`finalize`、`checkpoint` 日常加 `--brief`，核对完整范围与证据时展开。仅本主控在可选 GitHub 进度镜像已启用且获授权时预览、同步；关单另取授权。

新完整单在 Quality 交回用例后按 `references/coverage.md` 执行 `tasks.mjs check <需求ID> --lean`。核对场景、未登记任务与验证范围。收尾查 `context <键> --view verify`，不能把候选当验收结果。

按父层 `SKILL.md` 分流，需求按 `references/tasks.md` 定档：

- 轻量单交责任端。普通单用 `standard.md` 整理一张 `task.md`，只为明确缺口请专业角色协助。
- 完整单按[评审前委派](references/protocol.md#评审前委派)用 `delegate-review` 派架构师先调查。默认 1 项，建议最多 5 项；拟拆 2 项起按父层 `references/tasks.md` 的「拆分预审」用 `tasks.mjs split` 在原会话展示全部工作简介。修改后重送，确认前不续派建包、不派 Quality 或实现。单项和旧单不加预审。
- 取得正式任务包后派 Quality 独立设计用例，即使关闭 E2E 也要评审用例。有 ADR 提议时一并请用户评审，确认后[续派并读回](references/protocol.md#确认后的-adr-续派)。
- 一次确认业务、用例、批次及适用的[交互选择](references/protocol.md#交互方案委派与预览)。用户选先看才派设计。范围或风险变化时只暂停受影响项，核对新授权。

按父层 `references/claims.md` 派单和回报进度。各端自己派审，单独审查也交目标端。按 `references/acceptance.md` 核对实际组合；E2E 关闭时直接汇总，不派 Quality 收尾。合回、清理另取授权。

按需处理：Impeccable 决定按父层 `references/frontend-design.md` 回原用户会话；改开发库按[开发库 SQL](references/protocol.md#开发库-sql)逐份请本人确认并登记回执。团队安装或升级从本 bot home 执行 `plan`、`apply`、`doctor`，新 bot 接受创建后须从各自 home 登记。
