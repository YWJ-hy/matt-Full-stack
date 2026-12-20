默认按用户要求直接处理，遵循子仓指令。仅当用户为本任务明确调用 `$matt-full-stack` 或要求使用 matt-full-stack 工作流时，才读取 `.agents/skills/matt-full-stack/SKILL.md`。仅提及、询问或配置工作流不算调用。未启用时不运行 `intake`，不自动访谈、建单或派单。已启用任务的后续回复和派单无需重复调用，新任务不继承。

首次接入或升级时，在共同父目录的环境会话按 `.matt/AI_SETUP.md` 安装工具并核对 Matt 共享工程约定。

**以下仅适用于已启用的工作流。**

接单用 `node .matt/runtime/tasks.mjs intake --role <角色> --lean`。从 `environment.documents` 取工程约定目录 `agentDocs` 和需求规格目录 `specs`；仅查目录用 `node .matt/runtime/docs.mjs`。已认领的实现单按工作流带任务键读取固定约束。

把 `.matt/runtime/` 当命令工具，按提示直接传参，不读源码猜用法。缺参查对应子命令 `--help`。仅维护工具或常规诊断无法解决工具故障时针对性读实现；不限制业务源码、审查和测试范围。

- **工单约定**　接收或回写工单时，读 `agentDocs` 下的 `issue-tracker.md`，确认工单归属和所需授权。
- **角色约束**　接单或续接时按 `.agents/skills/matt-full-stack/SKILL.md` 的「读取本单角色约束」取得团队在 `agentDocs/roles/` 维护的对应规则。
- **领域文档**　按 `agentDocs` 下的 `domain.md` 定位团队术语和架构决策记录（ADR）。未明确指定 ADR 目录时，用 `environment.documents.defaultAdr`，即与规格目录同级的 `docs/adr/`。本次需求的业务决定见对应规格。
- **需求规格**　在 `specs` 下按[风险分流](.agents/skills/matt-full-stack/references/tasks.md)维护增量规格。轻量和普通单用 `task.md`，普通单采用 `standard.md` 模板。完整单从 `shared.md` 和任务入口定位各端说明、用例及依赖。按[原始资料基线](.agents/skills/matt-full-stack/references/sources.md)固定原文，仅补充差异和决定；各端与本端 Spec Reviewer 复用同一实施依据，Quality 独立核对需求覆盖。进度从 `tasks.mjs summary` 读取。

切换 E2E 按环境手册操作。`.matt/workflow.json` 的 `e2e.enabled` 控制浏览器验收，启用后用 Midscene 执行开发前确定的用例。前端工具由前端仓库自行管理，不改变业务规格或验收权威。
