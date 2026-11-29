# Impeccable integration research

**研究范围与版本。** 本报告只读审阅了本仓库当前 checkout（`matt-Full-stack`，`package.json` version `1.20.1`，HEAD `876b76d7e483bb0dc0a4d5e77848bf8c167231bd`）和 `/tmp/impeccable-review`（上游 `pbakaus/impeccable`，HEAD `2fc5e1459efbbf06d92c7306517c286bf12490cf`，其 `package.json`/`.claude-plugin/plugin.json` 为 `4.11.1`，引擎 `ENGINE_VERSION` 为 `0.1.31`）。未安装包、未运行上游 CLI、未修改上游 checkout；本次只新增本文件。

## 结论

建议把 Impeccable 接入为**显式可选的前端设计能力**，而不是 Matt 的默认依赖或父目录初始化步骤：

1. Matt 继续拥有共同父目录、两独立子仓、工单/规格、任务认领、worktree、API 契约、双轴审查和 E2E 验收的权威性。
2. 用户在需要时，按前端子仓或工作区安装/链接上游的 `impeccable` Codex skill（推荐 pinned submodule/link 或上游 CLI 的 project-scope install）；Matt 只在派单提示中声明如何协同，不复制上游根规则、hook 或 engine。
3. `PRODUCT.md` 与 `DESIGN.md` 应作为前端设计上下文文件，放在 Impeccable 解析到的前端 project root；不要把它们当作 Matt 共享规格、后端契约或父目录全局真相。
4. `detect`/design hook 作为设计质量的附加信号运行；其结果不能替代 Matt 的 standards/spec review、验收或交付证据。默认先使用手动/CI `detect`，只有用户明确同意并完成 Codex `/hooks` 信任后才启用 hook。

## 上游能力与安装边界

### Codex skill 安装模型

- 上游 README 宣布从项目根运行 `npx impeccable install`，然后在 agent 中运行 `/impeccable init`（Codex 使用 `$impeccable init`）；同一 README 的命令表列出 `init`、`document`、`critique`、`audit`、`polish`、`layout`、`typeset`、`live` 等 24 个设计命令（`/tmp/impeccable-review/README.md:1-8,44-105`）。
- Codex 的 project-scope skill 目录是 `.agents/skills/impeccable/`，全局目录是 `~/.agents/skills/`；上游也提供 `npx impeccable link --source=vendor/impeccable --providers=claude,cursor` 的 pinned submodule 路径，并明确 link 安装 skills、不会安装 hooks（`/tmp/impeccable-review/README.md` 的 “Git submodule” 与 “Manual copy” 小节）。
- 4.11.1 生成的 Codex skill frontmatter 名为 `impeccable`，只针对前端/界面设计，明确排除 backend-only/non-UI 任务；它要求每次会话先运行 `<skill-base-dir>/scripts/impeccable context`，随后读取相应 playbook，UI 编辑前读取 `reference/craft-floor.md`（`/tmp/impeccable-review/skill/SKILL.src.md:1-31`；生成副本 `/tmp/impeccable-review/.agents/skills/impeccable/SKILL.md:1-21`）。这与 Matt 的新鲜上下文派单相容，但必须由派单者显式传入已批准的任务包和目标子仓。
- 上游自身把根 harness 文件夹（含 `.agents/`、`.codex/` 等）定位为生成的分发产物，而 `skill/` 是源文件真相；不要把整个 `/tmp/impeccable-review` checkout 或其生成目录复制进 Matt 工具包（`/tmp/impeccable-review/AGENTS.md` 的 Project Structure、Generated Provider Output Policy）。
- 上游 `package.json` 将 `impeccable` CLI 暴露为 `cli/bin/cli.js`，Node engine 为 `>=18.19.0`；可选平台 engine 包为 `0.1.31`（`/tmp/impeccable-review/package.json:1-44,86-105`）。本仓库要求 Node `>=22.12.0`（`package.json:1-7`），版本兼容不是主要风险，但不应把上游 npm 依赖并入 Matt 的私有 package。

### PRODUCT.md / DESIGN.md

- 上游 PRODUCT.md 是由 `/impeccable init` 捕获的持久产品事实，涵盖 platform、users、purpose、positioning、capabilities、brand commitments、evidence 和 accessibility；上游 `skill/reference/init.md` 明确 init 不写 DESIGN.md、不得静默覆盖已有 PRODUCT.md，并要求在 child app 继承 root context 时确认 shared/app-specific scope（`/tmp/impeccable-review/PRODUCT.md:1-69`; `/tmp/impeccable-review/skill/reference/init.md:1-21`）。
- DESIGN.md 是现有视觉系统的规范：可选 YAML token frontmatter 后接固定顺序的 Overview、Colors、Typography、Layout、Elevation & Depth、Shapes、Components、Do's and Don'ts；tokens 是规范层，正文是应用语境（`/tmp/impeccable-review/skill/reference/document.md:1-62`）。上游还会写 `.impeccable/design.json` sidecar，保存 frontmatter 无法承载的阴影、motion、breakpoints、组件片段及叙事（同文件 `:253-257`）。
- 上游要求团队提交 `PRODUCT.md`、`DESIGN.md`、`.impeccable/config.json`、`.impeccable/surfaces/`、`.impeccable/design.json`、live 配置及 critique ignore；运行时截图/问题目录自忽略（`/tmp/impeccable-review/skill/reference/init.md:120-133`）。因此集成时应把这些视作**前端子仓的可选设计资产**，在交付包中记录路径/版本，而不是加入 Matt `.matt/manifest.json` 的受管文件集合。
- 上游 context 解析支持 `PRODUCT.md`/`DESIGN.md` 的大小写变体、`.agents/context` 和 `docs` fallback，并识别 monorepo workspace；当 target 在另一个 Git 边界内时，显式 target 优先其 Git root，避免调用方上下文泄漏（`/tmp/impeccable-review/crates/context/src/context.rs:14-27,164-206,272-359`）。这项边界设计值得 Matt 在提示中尊重：从共同父目录派前端任务时，必须把前端子仓绝对路径/目标传入，而不是让 Impeccable把父目录的 Matt 文档误当作产品上下文。
- 实际建议：若前端子仓已有自己的 PRODUCT/DESIGN，直接复用；若父目录只有 Matt 的 `agentDocs`、`specs` 或 `AGENTS.md`，不要把它们重命名为 PRODUCT/DESIGN。没有设计文件时，可在用户同意后于前端子仓运行 `$impeccable init`，再按需求运行 `$impeccable document`；不要在 backend 子仓或共同父目录无目标地初始化。

## detect CLI 与 hooks

### Detector

- 上游 README 将 detector 描述为 62 条 deterministic rules，无 LLM/API key；可扫描目录、URL、JSON、GitHub annotations、SARIF，并以 exit `2` 表示发现问题、exit `1` 表示目标无法扫描（`/tmp/impeccable-review/README.md` 的 “Why/Three ways to run the detector” 小节）。
- CLI contract 明确 `impeccable detect` 是独立 CLI；`--json` 输出 stdout，`--github` 输出 Actions 命令，`--sarif` 输出 SARIF 2.1.0，且 clean scan 仍写空 `results` 以关闭旧告警（`/tmp/impeccable-review/docs/CLI-CONTRACT.md:19-30,76-112`）。对 Matt 来说，最安全的接入点是前端子仓 CI 或 review 阶段针对固定 SHA 的 `detect --json/--sarif`，把输出作为附加 evidence，而不是让 detector 变更 Matt 的任务状态。
- detector 默认读取项目 `.impeccable/config.json` 中 `detector.ignoreRules`、`ignoreFiles`、`ignoreValues`、`designSystem.enabled`；`--no-config` 可获得原始扫描（`/tmp/impeccable-review/skill/reference/hooks.md:11-16`）。因此报告中要记录扫描目标、commit、配置/ignore 文件和退出码，否则“无 findings”不可复现。

### Design hook

- 上游 Codex project hook 是 `.codex/hooks.json`：`PostToolUse` 匹配 `Edit|Write|apply_patch`，调用相对当前项目的 `.codex/skills/impeccable/scripts/impeccable hook`，timeout 5s；`Stop` 再调用一次深度检查，timeout 30s（`/tmp/impeccable-review/.codex/hooks.json:1-30`）。
- hooks reference 说明它扫描 `.tsx/.jsx/.html/.vue/.svelte/.astro/.css/.scss/.sass/.less`，以及在存在 PRODUCT/DESIGN/.impeccable 时的 `.ts/.js`；per-edit 只提示机械问题，Stop 做去重的深扫；hook 是 post-edit reminder，不会阻塞写入（旧 Cursor gate 例外）（`/tmp/impeccable-review/skill/reference/hooks.md:1-11,109-115`）。Codex 首次安装还需用户在 `/hooks` 显式批准（同文件 `:17,115`；README Installation 小节）。
- hook 设置写 `.impeccable/config.json` 与开发者私有 `.impeccable/config.local.json`，并合并/修复 provider manifest；`hooks on/off/status` 管理它们。它会运行带 agent 环境与网络权限的 engine，不能宣称 sandboxed（`/tmp/impeccable-review/skill/reference/hooks.md:11,23-27,109-115`）。这扩大了 Matt 安装器的权限和支持面，是不应默认接入的理由。

**推荐顺序：** (a) 先手动 `detect`/CI；(b) 用户明确启用后再 `npx impeccable install --providers=codex --scope=project` 或 pinned `link`；(c) 用户在 Codex `/hooks` 信任后才开启 hook；(d) hook findings 仅作为实现者修正提示，最终以 Matt Quality 的 standards/spec 两轴和 configured E2E 为准。

## 与 matt-Full-stack 的边界和冲突

### 父目录、子仓与 manifest

- Matt README 明确工具安装在前后端两个独立 Git 子仓的共同父目录，**不接管子仓**；首次 install 要求至少两个独立 Git 子仓（`README.md:3-9`; `src/install.mjs:193-200`）。`discover` 只枚举父目录直接下属、非点号目录且含 `.git` 的候选仓（`src/discover.mjs:34-43`）。
- Matt `safePath` 拒绝符号链接、非目录/非文件类型，以及路径中含 `.git` 的子目录；因此其受管写入不会穿越子仓边界（`src/install.mjs:33-45`）。受管目标由 `src/release.mjs` 固定为 `.matt/runtime/*`、`.matt/AI_SETUP.md`、`.matt/ORCA_SETUP.md`、`.agents/skills/matt-full-stack/**` 和标记段 `AGENTS.md`/`.gitignore`（`src/release.mjs:7-31`）。Impeccable 的 `.agents/skills/impeccable/**` 不在其中，理论上可共存，但同一 `.agents` provider 目录会产生产品级命名/升级冲突风险。
- Matt 的 manifest 只记录自己受管文件的 SHA-256 和 seeded 文件，冲突时整批不应用；不应把 Impeccable skill、hooks、PRODUCT/DESIGN 或 `.impeccable` 文件塞进 `.matt/manifest.json`，否则 Matt update 会错误地承担第三方生命周期（`src/install.mjs:82-189`）。
- 若在共同父目录直接 project-scope 安装 Impeccable，它的 `.agents/skills/impeccable` 和 `.codex/hooks.json` 会成为父层共享 harness；父层可能含两个业务仓，detector 可能扫描错误的 root，且 hook 命令的相对路径随会话 cwd 改变。更安全的是在前端子仓根安装，或使用用户级安装并在前端目标上显式运行。

### Skill/命令与任务契约

- Matt 的父会话入口是 `$matt-full-stack`，由 `.agents/skills/matt-full-stack/SKILL.md` 派单；前端实现必须遵循批准的 task/spec，后端先交付同版 `api.md`，Quality 负责 standards/spec review 和 acceptance（`README.md:23-31,45-52`; `templates/matt-full-stack/SKILL.md`及 references）。
- Impeccable 的 `$impeccable polish|audit|critique|...` 适合前端 UI 工作，但它的“finish the job”设计导向不能扩大 Matt 批准范围；尤其 `init`/`document` 可能写 PRODUCT/DESIGN，`polish`/`harden` 可能改代码。派单必须明确：目标子仓、任务 key/spec 路径、允许修改的文件、固定起始 SHA，以及“设计能力不改变业务契约/验收范围”。
- 不要把 Impeccable 的 `critique`/`audit` verdict 当作 Matt ship/no-ship。前者是 UX/technical design report；后者还必须核对 issue、领域约定、API、两端组合版本、dirty/commit 证据和 E2E。

## 推荐接入方案（仅设计，不在本次实施）

1. **文档层契约。** 在 Matt 前端派单模板/文档中增加可选字段（未来实现时）：`designCapability: off|impeccable`、`impeccableRoot`、`productPath`、`designPath`、`detectorCommand`。默认 `off`；字段只描述能力和证据，不成为 Matt manifest 受管文件。
2. **显式 opt-in。** 用户在前端子仓选择 pinned submodule/link 或 project-scope `npx impeccable install --providers=codex --scope=project --no-hooks`；首次启用时明确确认上游版本（skill `4.11.1`、engine `0.1.31`）及网络/执行权限。优先 `--no-hooks`，把 detector 放到 CI/review。
3. **上下文初始化。** 从前端子仓根运行 `$impeccable init`（仅在用户同意且缺失 PRODUCT.md 时）和 `$impeccable document`（已有 UI 需要记录 DESIGN.md 时）；把生成/更新的文件作为前端仓的普通提交，在 Matt task packet 中引用其路径和 SHA。不要在共同父目录或 backend 子仓运行。
4. **实现阶段。** 前端 worker 先读取 Matt task/spec、项目 instructions，再按 Impeccable Setup 运行 context 并读取对应 playbook；仅修改批准范围。若 hook 已启用，接受其 post-edit findings，但不因 findings 自动派新任务或扩大 scope。
5. **审查阶段。** 对固定前端 SHA 运行 `impeccable detect --json <target>` 或 `--sarif`，保存报告到 Matt 约定的 review evidence（不把其本地 `.impeccable` runtime 截图混入公共证据）。随后仍执行 Matt standards/spec review；detect 失败/退出 1 应标为工具失败，不等同于 clean。
6. **验收与升级。** E2E 仍由 Matt configured Orca/Midscene 负责。Impeccable 升级由用户或单独维护流程执行；Matt `update` 只更新自己的 `.matt` 文件和 `matt-full-stack` skill，不自动更新/删除 Impeccable。

## 风险与缓解

| 风险 | 证据 | 缓解 |
|---|---|---|
| 父/子仓上下文串线 | Impeccable context 有 Git/monorepo project-root 解析（`crates/context/src/context.rs:272-359`）；Matt 以父目录协调两子仓 | 传入前端绝对 root/target；在前端仓运行 skill；task packet 明确 PRODUCT/DESIGN 路径 |
| `.agents`/hook 共享冲突 | Matt 管 `.agents/skills/matt-full-stack`（`src/release.mjs:13-20`）；Impeccable 生成 `.agents/skills/impeccable` 与 `.codex/hooks.json` | 不复制整棵上游 checkout；不由 Matt installer 写第三方文件；project install 只在前端仓，或 user install |
| 自动 hook 执行权限/噪声 | 上游 hook 运行 engine 环境权限、PostToolUse/Stop、需 `/hooks` 信任（`skill/reference/hooks.md:109-115`; `.codex/hooks.json:1-30`） | 默认关闭；先 CI/manual detect；opt-in 记录 consent，提供 `hooks off` 回退 |
| 设计资产覆盖产品/规格 | `init`/`document` 写 PRODUCT/DESIGN 且禁止静默覆盖（`skill/reference/init.md:1-21`; `document.md:64-80`） | 不把 Matt docs/spec 当设计上下文；缺失时先询问；已有文件只 merge/refresh，经用户授权 |
| 误把 detector clean 当交付通过 | CLI exit 1/2 语义与 JSON/SARIF 输出（`docs/CLI-CONTRACT.md:90-112`） | 保存 target+SHA+config+exit code；Matt review/E2E 仍是 gate |
| 版本漂移与不可复现 | 上游 skill `4.11.1`、engine `0.1.31`，README 支持 npx latest | pinned submodule/link 或记录 package/engine 版本；升级单独审阅，不随 Matt update 自动漂移 |
| 命令/角色边界混淆 | 两者都提供 review/design 入口，但 Matt 负责任务/契约 | 在提示中把 Impeccable 定义为 frontend design advisor；Matt task/spec/Quality 权威 |

## 决策

**采用“可选、前端子仓范围、咨询式”集成。** 第一阶段只需要文档/派单约定和用户 opt-in，不改 Matt 的安装器、manifest、discover、模板或测试。禁止默认 vendor Impeccable、默认启用 Codex hook、把 PRODUCT.md/DESIGN.md 提升为父目录共享规格，或让 detect/critique 取代 Matt 的审查与验收。后续若产品要提供一键接入，应先实现独立的第三方 capability manifest/consent 机制，并保持 `.matt/manifest.json` 与 Impeccable 配置、版本、hook 状态完全分离。

**未检查。** 本研究未运行浏览器/live mode、未调用网络安装、未验证 Codex 主机实际 `/hooks` UI、未在真实前后端父目录执行 detector；结论基于上述两个本地 checkout 的源码、生成 manifest、README 与契约文档。
