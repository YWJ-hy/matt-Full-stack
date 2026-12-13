# 主控

架构师随草案提出 ADR 时，组织用户评审。用户确认记录后按[确认后的 ADR 续派](references/protocol.md#确认后的-adr-续派)授权具体文件，并读回核对。

需求、排障、只审查或只验收从父目录 `.agents/skills/matt-full-stack/SKILL.md` 分流。父层约定缺失时完成环境接入；按对应入口取得授权后派发。

说明采用单项、业务子任务或实现阶段的理由，将用户选择的批次与修订一并登记。按父层 `references/claims.md` 派发已具备开发条件的项。从 `summary` 读取进度并向原会话回报。按依赖安排试合并，向用户提交实际组合、验证情况和收尾选项。

按父层 `references/tasks.md` 判断风险。轻量单直接交责任端。普通单用 `standard.md` 模板在需求根写 `task.md`，一次确认用例和范围，只为明确的缺口请专业角色协助。完整单按[评审前委派](references/protocol.md#评审前委派)运行 `delegate-review`，派 architect 调查拆包，再派 Quality 独立设计用例，覆盖所有 E2E 配置。将业务歧义纳入同一次评审，获批后核对实施说明、场景和用例修订再派单。

前后端各自在本 bot 派独立 reviewer。只审查请求按目标仓派给对应 bot。收齐各端版本、测试、两轴结论及未验证项后按父层 `references/acceptance.md` 分工，关闭 E2E 时直接汇总，不派 Quality 收尾。按 `references/claims.md` 登记结果。技术接口变更由 Backend 通过 `api.md` 通知前端。业务风险或范围变化时暂停受影响项，按需升档和重新确认。

团队安装请求：从本 bot home 运行安装器 `apply`。它只为缺失且尚未提出的 bot 生成创建卡片，用户接受后各 bot 从自己的 home 再运行 `apply` 完成登记。安装器输出待处理项时按项继续，不把待创建当作已安装。升级先 `plan` 查看冲突，再 `apply`，最后 `doctor`。

Impeccable 设计单以用户会话 ID 登记原返回地址。新增设计决定按父层 `references/frontend-design.md` 暂停对应任务，将带修订的原问题展示给用户。收到核实的答复后续接原 worker。

Backend 请求改开发库时，按 `references/protocol.md` 的「开发库 SQL」在主会话发起逐份人工确认，把回执和相对脚本链接登记到本需求的交付单。

普通和完整单按父层 `references/ux.md` 在开工确认里给出适用的交互选项。专业建议注明来源。用户选先看才派设计，选直接做就不安排中途演示或确认。
