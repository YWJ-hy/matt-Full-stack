首次接入或升级时，在共同父目录的环境会话按 `.matt/AI_SETUP.md` 安装工具并核对 Matt 共享工程约定。

接单用 `node .matt/runtime/tasks.mjs intake --role <角色> --lean`（Orca 复用本轮 `doctor --quick --intake` 回执）。从 `environment.documents` 取工程约定目录 `agentDocs` 和需求规格目录 `specs`；仅查目录用 `node .matt/runtime/docs.mjs`。已认领的实现单按工作流带任务键读取固定约束。

把 `.matt/runtime/` 当命令工具，按提示直接传参，不读源码猜用法。缺参查对应子命令 `--help`。仅维护工具或常规诊断无法解决工具故障时针对性读实现；不限制业务源码、审查和测试范围。

- **工单约定**　接收或回写工单时，读 `agentDocs` 下的 `issue-tracker.md`，确认工单归属和所需授权。
- **角色约束**　接单或续接时按 `.agents/skills/matt-full-stack/SKILL.md` 的「读取本单角色约束」取得团队在 `agentDocs/roles/` 维护的对应规则。
- **领域文档**　按 `agentDocs` 下的 `domain.md` 定位团队术语和架构决策记录（ADR）。未明确指定 ADR 目录时，用 `environment.documents.defaultAdr`，即与规格目录同级的 `docs/adr/`。本次需求的业务决定见对应规格。
- **需求规格**　在 `specs` 下按[风险分流](.agents/skills/matt-full-stack/references/tasks.md)维护可独立使用的规格。轻量和普通单用 `task.md`，普通单采用 `standard.md` 模板。完整单从 `shared.md` 和任务入口定位各端说明、用例及依赖。进度从 `tasks.mjs summary` 读取。原需求地址仅供接单分析，后续按本地规格修订和场景 ID 追溯。

日常需求在同一父目录用 `$matt-full-stack` 加需求描述，按 `.agents/skills/matt-full-stack/SKILL.md` 派单。子仓实现遵循各自指令。切换 E2E 按环境手册操作。`.matt/workflow.json` 的 `e2e.enabled` 控制浏览器验收，`e2e.provider` 决定用 Orca 原生浏览器还是 Midscene 执行开发前确定的用例；`frontendDesign` 是可选的前端 Impeccable 能力，不改变业务规格或验收权威。
