# T3 Code 接入与迁移

在 T3 Code 打开两个独立 Git 子仓的**共同父目录**，用 Codex 主会话协调。工具包单独存放，父目录可以不是 Git 仓。无需安装 Orca、创建 Bot、启动常驻服务或为每个角色开线程。要求 Node 22.12+、Git。下文的 `--host t3` 是 Matt 安装参数，不是 T3 CLI 命令。

## 首次安装或从 Orca 切换

先停止旧会话派单，检查 `node .matt/runtime/tasks.mjs list --active --brief`（已有工作区）。在原宿主核对已派、执行中和暂停任务，交付或按已批准的阶段交接；取消须另获授权。不要删除台账或伪造旧会话身份。`park` 后的任务先 `checkpoint`，切换后核实依赖并经同意 `takeover`，不复用旧 Bot。旧会话绑定的确认应先在原会话完成。

在业务父目录发送，替换工具包路径：

```text
请按 C:\path\to\matt-Full-stack\T3_CODE_SETUP.md 接入 T3 Code。
先核对双仓、现有配置、在途任务和共享约定。首次安装用 init，已有工作区用 update。
仅开发，不新增外发或改库权限。展示预览，等我确认后应用并验证。
```

手动使用 PowerShell 时，在业务父目录执行：

```powershell
$matt = 'C:\path\to\matt-Full-stack\bin\matt.mjs'
node $matt discover
node $matt docs
$action = if (Test-Path .matt/manifest.json) { 'update' } else { 'init' }
node $matt $action --host t3 --e2e off
```

按 [通用手册](AI_SETUP.md) 第 1 节核对 `frontend.repo`、`backend.repo`、工单与领域文档位置。有歧义先确认，不在子仓重复安装。已有团队约定直接复用。缺约定需补齐时由用户在环境会话显式调用 `$mattpocock-skills:setup-matt-pocock-skills`；入口缺失先启用原版插件。新装默认关闭 E2E 和 Impeccable，默认本地跟踪。升级要保留已有 Midscene 开关时，预览和应用都省略 `--e2e off`。原 Orca 浏览器默认停用，改用 T3 验收需明确指定 `--e2e on --e2e-provider t3`。检查预览中既有 GitHub 同步范围、前端设计和冲突，确认后才继续：

```powershell
node $matt $action --host t3 --e2e off --apply
node $matt update --host t3
node .matt/runtime/run.mjs plan
node .matt/runtime/sessions.mjs review --repo backend --tier standard
node .matt/runtime/tasks.mjs intake --role architect --pending --lean
```

期望 `changes=0`、已选验收配置、默认一个双轴 reviewer、主会话 `route: parent`，并核实文档路径。命令不会启动 Agent。请在同一父目录新开需求会话，核实能加载项目 Skill 和宿主子 Agent 工具。未提供工具时先报告缺口，不以自审代替。

## 日常使用

默认直接处理普通需求，不自动接单、访谈或派单。要为当前任务启用工作流，请明确调用：

```text
$matt-full-stack 给工单列表增加按处理人筛选。先确认范围；批准后允许按需派独立子 Agent 开发和审查，不提交、不合并。
```

若 `$` 未列出，明确说「请使用 matt-full-stack 工作流」。同一任务的后续回复不必重复调用，新任务不继承。按 [T3 派单指南](.agents/skills/matt-full-stack/references/t3.md) 执行。只查进度用 `node .matt/runtime/tasks.mjs resume <需求ID> --brief`。需要浏览器验收时预览并应用 `update --host t3 --e2e on --e2e-provider t3`，在需求会话明确请求浏览器验收并指定测试环境。不要把配置就绪当作验收通过。

## 角色与隔离

`.matt/manifest.json` 记住 T3 选择，后续命令可省略 `--host t3`。只编辑 `.matt/t3-sessions.json` 的 `roles`，不改受管清单。旧 `.matt/sessions.json`、Orca 登记、工单历史和工作树保留但不用于 T3 调度。下面是可合并到 `roles` 的示例，不是可用模型承诺：

```json
{
  "backend": { "implementationMode": "auto", "worktree": false, "reviewers": { "spec": { "model": "@review" } } },
  "quality": { "e2e": { "agent": "codex", "model": "@browser", "effort": "low" } }
}
```

`@别名` 在 `.matt/private/models.json` 映射为本机实际模型 ID；也可直接填模型。`agent` 是宿主提供的驱动，`effort` 取宿主支持值。默认继承，主线程模型在 T3 选择；`direct` 不切模型。指定子模型、驱动、强度或隔离时 `auto` 走委派。单审两轴设置不一致会拆成双审。CLI 只生成计划，启动、权限和模型可用性以 T3 工具回执为准。

默认共享 checkout，每仓同时只允许一个写入任务。需要隔离时先在对应子仓核实项目绑定、起始 SHA 和工作树能力，再设 `worktree: true`；父目录的工作树不等于前后端各自的工作树。无法绑定具体子仓或核实基线时暂停，不静默改为共享。切回通用模式同样先停写，预览 `update --host generic`。原生浏览器已开启时明确选择 `--e2e off` 或 `--e2e-provider midscene`，确认后再应用。
