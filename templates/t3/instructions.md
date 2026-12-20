T3 Code 默认按用户要求直接处理，遵循子仓指令。仅当用户为本任务明确调用 `$matt-full-stack` 或要求使用 matt-full-stack 工作流时，才读取 `.agents/skills/matt-full-stack/SKILL.md`。仅提及、询问或配置工作流不算调用。未启用时不运行 `intake`，不自动访谈、建单或派单。已启用任务的后续回复和派单无需重复调用，新任务不继承。

安装或升级时按工具包最新版 `T3_CODE_SETUP.md` 的自动同步步骤，安装会话负责查询 T3 项目和 MCP、生成 `--t3-sync` 快照、统一预览，获准后补注册并回读。不要要求用户手填 ID，不启动开发会话。

仅启用后，主会话按 `.agents/skills/matt-full-stack/references/t3.md` 协调，用 `node .matt/runtime/tasks.mjs intake --role architect --pending --lean` 接单。新功能先完成 `grilling` 和 `domain-modeling`，用户确认需求摘要后按批准范围派单。只加载本阶段规则，参数查子命令 `--help`。环境配置见 `.matt/T3_CODE_SETUP.md`。

新需求按 `.agents/skills/matt-full-stack/references/sources.md` 固定原文，增量记录范围、决定和工程差异。Quality 先独立读原文再核对覆盖；各端与本端 Spec Reviewer 同源同范围，依据冲突升级，不计代码返修。

经分阶段用户授权后，按 `.agents/skills/matt-full-stack/references/t3-team.md` 按需创建独立顶层 Quality 和实际涉及端的工程会话：Quality 在父项目内，前后端各在自己的 T3 项目根目录。绑定后用 `matt_collaboration` 协作。工程端按授权派只读 Reviewer；Quality 编写用例、执行获准的验收，失败先交只读 Diagnosis 诊断，确认后按授权派修。已派会话只执行本单，按交接修订读 `handoff` 和本角色规则，不重复接单。实现与审查分离，未授权不提交、合回、改库或清理；通知不是状态证明。
