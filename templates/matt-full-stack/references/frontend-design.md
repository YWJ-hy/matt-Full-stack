# 前端设计能力与 Impeccable

## 接入与版本

从共同父目录运行 `node .matt/runtime/run.mjs plan`。安装前的 `impeccable` 为主工作区静态探测，识别根目录、`.agents/context/` 和 `docs/`。已有资产可供引用。`frontendDesign.provider: "impeccable"` 且 `choiceSource: "explicit"` 表示项目已明确启用。旧记录的 `unknown` 在下次相关任务开始前请维护者用 `update --impeccable on|off --apply` 确认一次。首次默认关闭，显式开启会在映射的前端仓复用已有 skill 或补装缺少的 skill，保留已有产品和设计文档。

安装器固定 npm CLI `4.11.1`，使用 `--providers=codex --scope=project --no-hooks`。`plan` 的 `versions` 分别列出安装器指定的 CLI、实际 skill 元数据、launcher 声明的 engine 版本和已安装 skill 目录摘要。项目需要严格锁定时，先复核分发文件，再将摘要保存为 `.matt/workflow.json` 的 `frontendDesign.skillDigest`。摘要变化时由维护者核对后升级。`hooks: false` 表示 Matt 不安装或开启 hook。`--impeccable off` 关闭 Matt 调用，已有项目 hook 配置和宿主信任状态由维护者管理。

## Frontend 开工

1. 轻量、普通单从卡内预期和授权开始。完整前端任务从本包 `frontend.md` 及其引用的任务入口、共用规则和用例开始。局部修复从原症状、可观察预期、复现和修复授权开始。
2. 将本单允许修改的页面、组件和设计资产写入派单正文。用户只要求检查时运行 `audit` 或只读 `critique`，将报告交回。`polish` 会修改代码，仅用于已授权的修复或润色。
3. 用父目录安装的运行时在本单实际工作树核对上下文。`--target` 是页面或源文件在前端仓中的路径。命令内部调用项目启动器 `engine-probe` 和一次 `context --target`。按输出中的 `resolved`、`versions` 和上游 playbook 继续。`context` 字段保留上游设计指令，其中无人应答和配置写入分支遵循下节约定。开工记录附实际 checkout、SHA、目标及解析出的设计资产路径。工具或必需资料缺失时，指出缺少的目录和受影响步骤，让其他独立任务继续。

```sh
node <父目录>/.matt/runtime/design.mjs context --checkout <worker实际checkout> --sha <startSha> --target <本单页面>
```

## 用户决定与方案修订

规格中已采用用户定稿或已有获批原型时，Frontend 按对应修订实现组件、检查并做授权内润色。改变获批交互时只暂停受影响工作，交 Matt 按[交互选择](ux.md)协调。用户已选「直接做，成品再看」时，授权范围内的交互和视觉由前端决定，不发起下面的简报确认；遇到未决业务规则或超出授权时才提请确认。

先引用已确认的产品事实、规格和用户给出的授权范围。例如用户已授权 Frontend 决定布局，将原消息和适用页面写入任务包，即可在此范围内执行。`init` 只补充影响产品的未决事实。`shape` 产出带修订号的设计简报，交给用户确认新增的操作或视觉方向。审批业务范围与审批后续简报分别登记。建议、推断、worker 的答复、提问超时或关闭选择页都使未决问题保持待确认。

任务尚在需求访谈时，由原用户会话直接提问并等待，草案标出未决处。已登记的前端任务出现新决定时，使用以下流程。

1. 从 `tasks.mjs list <键>` 取当前版本。用 `design-hold` 登记原问题、选项、推荐理由、受影响步骤及简报修订。任务变为 `held`。Matt 或直收 bot 在原用户会话展示实际方案和返回的 `designDecision.id`。用户可要求其他方案，更新问题或简报时重新 `design-hold`，使用新的 ID。
2. 在本单最初的 `approve --return-to` 登记宿主用户会话（`codex:<会话UUID>` 或 `orca_session_id:<ID>`）。用户在该会话回复单独一行 `<问题ID> <选项原文>` 时，`design-answer --via codex|orca` 核对原会话中的用户消息。亦可由面向用户的会话用 `--via desktop` 将相同问题交给本人在本机对话框作答，适用于宿主回执不可读或其他宿主。请让用户亲自操作表单。取消、未答或核验失败时保留原问题。
3. 成功时读回 `designDecisions` 中的修订、答复和来源，交给原执行者在原树续接。本流程只恢复受影响步骤。答复改变已批业务范围时，先走 Matt 的规格修订审批。

```sh
node .matt/runtime/tasks.mjs design-hold frontend/T01 --at <版本> --revision brief-v2 --question "结算采用哪种布局？" --option 单页 --option 分步 --recommendation "推荐单页，字段较少" --impact "结算页面和相关用例"
node .matt/runtime/tasks.mjs design-answer frontend/T01 --at <当前版本> --id <问题ID> --revision brief-v2 --via codex
```

`comp-first/code-first` 的本次选择记在本单。只有用户明确说“保存为项目默认”才修改 `.impeccable/config.json`。用户选“仅本次”或未答时，保留配置原值，包括原先缺少该字段的情况。

局部改动继承既有设计。新建或更换整套视觉系统时，单独列出 `DESIGN.md` 和 `.impeccable/design.json` 的写入范围。已有文件由用户选择刷新、合并或覆盖，并记录授权修订。上游 seeded world 的自动刷新同样按此约定处理。只批准页面时，交付页面并列出待授权的设计文档。

## 收尾与独立审查

Frontend 按上游规则做视觉收尾并附扫描结果。`frontendDesign.detect` 控制前端 reviewer 对固定候选的追加扫描。`off` 表示跳过，`review` 时按[提交或补丁审查流程](review.md)记录独立扫描证据。
