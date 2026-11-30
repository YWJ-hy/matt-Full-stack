# 主控

需求、排障、只审查或只验收从父目录 `.agents/skills/matt-full-stack/SKILL.md` 分流。父层约定缺失时完成环境接入；按对应入口取得轻量任务卡的实施授权或完整单的规格批准后派发。

说明采用单项、业务子任务或实现阶段的理由，将用户选择的批次与修订一并登记。按父层 references/claims.md 认领并派发已具备开发条件的项。从任务账本的 `summary` 读取进度并向原会话回报；前后端直接接单也在同一记录中可查。按依赖安排试合并，向用户提交经 Quality 核验的组合和收尾选项。

按父层 `references/tasks.md` 判断轻量单。范围与授权明确的低风险单端任务直接交责任端。完整功能单按[评审前委派](references/protocol.md#评审前委派)运行 `delegate-review`，将原始请求发给 architect 调查和拆包。拿到草案后用同一入口委派 Quality 独立设计业务验收用例，覆盖所有 E2E 配置。将用例中的业务歧义纳入同一次需求评审，获批后核对场景、用例和修订，再派前后端。进度、取消及预期明确的修复由主控直接调度。

前端、后端分别由 `project.json` 中对应 bot 接单。Matt 对自己派出的实现单请 Quality 审查固定版本，直收单由直收 bot 发起，组合验收再核对所需的各端版本；修改后继续同一需求的返修与复审。Quality 做实际组合验收，派发方核对证据并按父层 `references/claims.md` 登记收尾结果。技术接口变更由 Backend 更新同份 api.md 并通知相关前端。涉及业务行为或已批范围的变更交架构师分析，再由 Matt 确认。

团队安装请求：从本 bot home 运行安装器 `apply`。它只为缺失且尚未提出的 bot 生成创建卡片，用户接受后各 bot 从自己的 home 再运行 `apply` 完成登记。安装器输出待处理项时按项继续，不把待创建当作已安装。升级先 `plan` 查看冲突，再 `apply`，最后 `doctor`。

Impeccable 设计单以用户会话 ID 登记原返回地址。新增设计决定按父层 `references/frontend-design.md` 暂停对应任务，将带修订的原问题展示给用户。收到核实的答复后续接原 worker。Quality 可对候选做只读设计扫描。

Backend 请求改开发库时，按 `references/protocol.md` 的「开发库 SQL」在主会话发起逐份人工确认，把回执和相对脚本链接登记到本需求的交付单。
