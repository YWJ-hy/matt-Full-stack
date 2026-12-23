# T3 Code 接入与迁移

新单按 `.agents/skills/matt-full-stack/references/sources.md` 固定资料。Quality 使用父项目的原文和明确决定独立设计用例；工程端与本端只读 Spec Reviewer 共用绑定的交接修订。依据冲突通知 Architect，不计实现返修。迁移不自动改写旧单或复制外部仓库。

在 T3 Code 打开两个独立 Git 子仓的**共同父目录**，用 Codex 主会话协调。工具包单独存放，父目录可以不是 Git 仓。无需安装 Orca、创建 Bot、启动常驻服务或为每个角色开线程。要求 Node 22.12+、Git。下文的 `--host t3` 是 Matt 安装参数，不是 T3 CLI 命令。

## 首次安装、升级或从 Orca 切换

先停止旧会话派单，检查 `node .matt/runtime/tasks.mjs list --active --brief`（已有工作区）。在原宿主核对已派、执行中和暂停任务，交付或按已批准的阶段交接；取消须另获授权。不要删除台账或伪造旧会话身份。`park` 后的任务先 `checkpoint`，切换后核实依赖并经同意 `takeover`，不复用旧 Bot。旧会话绑定的确认应先在原会话完成。

在业务父目录发送，替换工具包路径：

```text
请按 C:\path\to\matt-Full-stack\T3_CODE_SETUP.md 接入 T3 Code。
先核对双仓、现有配置、在途任务和共享约定。首次安装用 init，已有工作区用 update。
仅开发，不新增外发或改库权限。自动核对共同父目录及前后端的 T3 项目映射和项目级 MCP，合并预览，等我确认后应用并回读验证。
```

**安装会话必做**：每次 `init`、`update`（包括省略 `--host` 的 T3 升级）按下方「自动同步」执行。以下 PowerShell 命令说明文件流程，安装会话在预览和应用时另加 `--t3-sync` 并自动传入宿主快照。单独在终端运行仅同步文件，`t3-sync=pending` 不是接入完成。

```powershell
$matt = 'C:\path\to\matt-Full-stack\bin\matt.mjs'
node $matt discover
node $matt docs
$action = if (Test-Path .matt/manifest.json) { 'update' } else { 'init' }
node $matt $action --host t3 --e2e off
```

按 [通用手册](AI_SETUP.md) 第 1 节核对 `frontend.repo`、`backend.repo`、工单与领域文档位置。有歧义先确认，不在子仓重复安装。已有团队约定直接复用。缺约定需补齐时由用户在环境会话显式调用 `$mattpocock-skills:setup-matt-pocock-skills`；入口缺失先启用原版插件。新装默认关闭 E2E、默认本地跟踪。升级要保留已有 Midscene 开关时，预览和应用都省略 `--e2e off`。原 Orca 浏览器默认停用，改用 T3 验收需明确指定 `--e2e on --e2e-provider t3`。检查预览中既有 GitHub 同步范围和冲突，确认后才继续：

```powershell
node $matt $action --host t3 --e2e off --apply
node $matt update --host t3
node .matt/runtime/run.mjs plan
node .matt/runtime/sessions.mjs review --repo backend --tier standard
node .matt/runtime/tasks.mjs intake --role architect --pending --lean
```

期望 `changes=0`、`t3-sync` 状态 `ready`、已选验收配置、默认一个双轴 reviewer、主会话 `route: parent`，并核实文档路径。父项目仅一条 MCP 注册，运行时按真实 `T3CODE_THREAD_ID` 区分架构师与 Quality。升级旧双端配置时只补缺项；活动绑定需要改配置时先停写并撤销，不自动扩大旧授权。安装不启动 Agent，工具不可用时报告缺口。

## 日常使用

2.7 不需要新增配置。更新后按本端交接 `briefing` 核实原文，完整映射做只读 `preflight`；不自动调整角色模型或强度。旧单不为补场景编号或源码线索改写已批规格。换模型、换执行者或压缩后优先 `--refresh` 重新读取。详见[开工核对](WORKFLOW_CONFIG.md#多模型交接与开工核对)。

新功能先按风险选择澄清深度：轻量最小确认，普通只问疑点，完整或风险不明做完整访谈；用户可要求更严格流程。摘要确认与开工授权分开。默认单端轻量和普通单主会话直接开发，普通双端按契约分工，复杂协作按需授权独立会话。所有正式实现仍独立审查，每键默认含首审共三轮。升级沿用原任务授权、会话约束和轮次；如已启动的 MCP 未列出 `view`，先用原全量调用，停写后重连再启用精简返回。

默认直接处理普通需求，不自动接单、访谈或派单。要为当前任务启用工作流，请明确调用：

```text
$matt-full-stack 给工单列表增加按处理人筛选。先确认范围；批准后允许按需派独立子 Agent 开发和审查，不提交、不合并。
```

若 `$` 未列出，明确说「请使用 matt-full-stack 工作流」。同一任务的后续回复不必重复调用，新任务不继承。按 [T3 派单指南](.agents/skills/matt-full-stack/references/t3.md) 执行。只查进度用 `node .matt/runtime/tasks.mjs resume <需求ID> --brief`。需要浏览器验收时预览并应用 `update --host t3 --e2e on --e2e-provider t3`，在需求会话明确请求浏览器验收并指定测试环境。不要把配置就绪当作验收通过。

## 角色与隔离

`.matt/manifest.json` 记住 T3 选择，后续命令可省略 `--host t3`。只编辑 `.matt/t3-sessions.json` 的 `roles`，不改受管清单。旧 `.matt/sessions.json`、Orca 登记、工单历史和工作树保留但不用于 T3 调度。下面是可合并到 `roles` 的示例，不是可用模型承诺：

```json
{
  "backend": { "implementationMode": "auto", "worktree": false, "reviewers": { "spec": { "full": { "model": "@reasoning" } } } },
  "quality": { "e2e": { "agent": "codex", "model": "@browser", "effort": "low" } }
}
```

`@别名` 在 `.matt/private/models.json` 映射为本机实际模型 ID；也可直接填模型。`agent` 是宿主提供的驱动，`effort` 取宿主支持值。默认继承，主线程模型在 T3 选择；`direct` 不切模型。指定子模型、驱动、强度或隔离时 `auto` 走委派。单审两轴设置不一致会拆成双审。CLI 只生成计划，启动、权限和模型可用性以 T3 工具回执为准。

主线程用强推理模型负责后端详细设计，工程端按设计实施。示例仅为后端完整单升级 Spec 审查；要两端共用，在 `roles.spec.full` 设置。用 `node .matt/runtime/sessions.mjs review --repo backend --tier full` 核对。`agent`、`model`、`effort` 逐项按本次显式参数、端内 `reviewers.spec.full`、全局 `spec.full`、端内 `reviewers.spec`、全局 `spec` 的顺序取值。轻量和普通单跳过两级 `full`，不改变原配置。`inherit` 继承派审者，不代表架构师；指定模型不可用时暂停，不自动降级。

默认共享 checkout，每仓同时只允许一个写入任务。需要隔离时先在对应子仓核实项目绑定、起始 SHA 和工作树能力，再设 `worktree: true`；父目录的工作树不等于前后端各自的工作树。无法绑定具体子仓或核实基线时暂停，不静默改为共享。切回通用模式同样先停写，预览 `update --host generic`。原生浏览器已开启时明确选择 `--e2e off` 或 `--e2e-provider midscene`，确认后再应用。

## 自动同步：项目映射和 MCP

一次配置，逐单授权。需要本机 T3 CLI 支持 `thread show` 与 `thread send`，T3 为会话及项目级 stdio MCP 注入 `T3CODE_THREAD_ID`，两个项目允许读取父层交接。不要用 Codex rollout ID 替代。仅在可信的本机工作区使用：绑定和消息存于 `.matt/private/`，不是对有本机文件写权限者的安全隔离。

以下均由安装会话执行，不让用户查 ID、编辑 JSON 或手动注册。所有工具限定当前环境。若工具或权限不足，明确报告未完成项，不改 T3 内部文件、不假报成功。

1. 以现有 `.matt/workspace.json` 为准，首次用 `discover`。用 `t3_project_list` 翻完所有页，按真实路径匹配父目录和两个子仓，不按标题匹配。重复、归档冲突或路径不明确先暂停。用 `t3_mcp_servers_read` 核查环境及每个已匹配项目（含父项目，带 `projectId`）的 `matt_collaboration`。全局同名、仅有覆盖项或来源不清先暂停。
2. 在内存构建下方快照，以 UTF-8 JSON 经 stdin 传给 `node <工具包>/bin/matt.mjs init|update --host t3 --t3-sync`，保留原有安装选项。不要保存整份配置或传入密钥。`projects` 仅列匹配项，`servers` 以项目 ID 为键，仅保留本服务的完整回读配置。只有回读确认没有同名服务时才填 `null`；缺少项目回读的键是错误。T3 返回 `servers: {matt_collaboration: {command,args,enabled,env}}`，保留 `env` 和其他字段；省略 enabled 且默认启用时填 true。有额外环境变量、参数来源不明或不同传输方式时视为冲突，不删字段冒充匹配。无 `T3CODE_CLI_PATH` 时自动解析本机 T3 可执行文件，核实后用可选字段 `cli` 传绝对路径。

```json
{"complete":true,"projects":[{"id":"parent","workspaceRoot":"/work/app"},{"id":"ui","workspaceRoot":"/work/app/ui"}],"servers":{"parent":null,"ui":{"servers":{}}}}
```

3. 读取输出 `t3-sync=` 后的 JSON，将文件改动、`create` 中缺少的项目、三个项目待注册或更新的 MCP、映射变化及 `unchanged` 一并预览。尚无 ID 的项目也要列入 MCP 安装范围。按下节列出可选的 `worktreeHooks`，明确询问是否为对应子项目启用。只确认一次；范围变化重新确认。不得因安装自动授权建立开发会话、发消息或派单。
4. 获准后，仅对缺失项以 `create` 参数调用 `t3_project_create`，保持 `createWorkspaceRootIfMissing:false`。回读项目和服务，按同样参数重新预览，确认仍在批准范围再加 `--apply`。`needs-registration` 表示文件已同步但映射未提交；仅将返回的 `registrations` 逐条传给 `t3_mcp_server_update`。写前复查该项目配置未变化。绝不改 settings.json、覆盖未知同名服务或自动删除旧项目。
5. 三个项目回读后，以最新快照执行 `update --t3-sync --apply`（不要重复可选第三方安装），全部匹配才保存映射。最终用最新快照预览 `update --t3-sync`，核对 `ready`、`mappingChanged:false`、`changes=0`。汇报新增、跳过和未验证项。中断后从第 1 步重新读取，仅补缺项，不盲重试。`ready` 只代表配置匹配；实际工具可用性留到获授权的工程会话启动时核实。

开发时按 `.agents/skills/matt-full-stack/references/t3-team.md` 逐单授权。迁移前停写、撤销绑定；不再使用时经确认对三个项目分别以同名 `server: null` 移除注册。

## 可选：新建 Worktree 时准备依赖与 CodeGraph

`init` 和 `update` 在父目录安装 `.matt/runtime/worktree-setup.mjs`。只有用户选择的**可信子项目**才注册创建钩子，父项目不注册。钩子影响该项目在 T3 创建的所有新树（包括非 Matt 任务），会使用仓库配置、可能联网安装依赖。它不改变 `roles.*.worktree`，也不在安装工作流时创建树或安装业务依赖。`t3-sync.status` 仅表示协作配置状态，不表示钩子已启用。

1. 生成 `--t3-sync` 快照时，前后端 `projects` 条目各附上 `t3_project_read` 回读的 `scripts` 数组。无脚本用 `[]`，没读到则省略。仅传 `id`、`runOnWorktreeCreate`、`async` 和与本入口匹配的 `command`，不要传其他命令或密钥。`needs-project` 在建项目后重查，`unverified` 补回读，`ready` 复用。`conflict` 表示已有创建钩子或同名脚本，`manual` 表示路径需要手动转义；两者均不自动写入。
2. 仅对明确获批且状态为 `available` 的端，等父目录文件应用成功后再次 `t3_project_read`。确认路径、项目和脚本列表未变化，在原始完整 `scripts` 末尾追加对应的 `worktreeHooks[].script`，用 `t3_project_update` 仅传 `projectId` 和合并后的 `scripts`。这是全量替换；不能无损保留其他脚本时停止。再次回读，核对原脚本未变、预览对应端为 `ready`。CLI 自身不操作 T3 设置。
3. T3 在新树根同步执行 `node "<父目录>/.matt/runtime/worktree-setup.mjs" frontend` 或 `backend`。入口先验证仓库身份，再按[依赖规则](WORKFLOW_CONFIG.md#codegraph)准备环境，最后按仓初始化或同步索引。保留 JSON 回执。失败时先看失败步骤，不能把失败或跳过当作依赖就绪。续做只运行 `worktreeSetup.argv`，不要重复安装依赖。移动父目录或移除工具包前先停用对应钩子。
