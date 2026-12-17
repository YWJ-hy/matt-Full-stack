T3 Code 默认按用户要求直接处理，遵循子仓指令。仅当用户为本任务明确调用 `$matt-full-stack` 或要求使用 matt-full-stack 工作流时，才读取 `.agents/skills/matt-full-stack/SKILL.md`。仅提及、询问或配置工作流不算调用。未启用时不运行 `intake`，不自动访谈、建单或派单。已启用任务的后续回复和派单无需重复调用，新任务不继承。

仅启用后，主会话按 `.agents/skills/matt-full-stack/references/t3.md` 协调，用 `node .matt/runtime/tasks.mjs intake --role architect --pending --lean` 接单。新功能先完成 `grilling` 和 `domain-modeling`，用户确认需求摘要后再询问交互稿采用方式。只加载本阶段规则，参数查子命令 `--help`。环境配置见 `.matt/T3_CODE_SETUP.md`。

已派的子 Agent 只执行本单，按交接修订读 `handoff` 和本角色规则，不重复接单、不再委派。实现与审查分离，未授权不提交、合回、改库或清理。
