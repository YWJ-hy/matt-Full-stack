# 前端设计能力与 Impeccable

Impeccable 是 Matt 的**可选前端设计能力**，不是默认依赖，也不是 Matt 的业务事实或验收权威。Matt 负责通用调度、范围批准、任务状态和跨端影响；Architect 调查需求与未决业务问题；Frontend 在批准范围内使用 Impeccable 完成界面设计与实现；Quality 仍负责 Standards/Spec 审查和真实验收。

## 初始化分流

从共同父目录运行 `node .matt/runtime/run.mjs plan`，查看 `frontendDesign` 和 `impeccable` 状态：

- `provider: "none"`：不安装，前端继续普通 Matt 流程。
- `provider: "impeccable"` 且 `status: "ready"`：复用前端子仓已有配置，不重新安装或初始化。
- `provider: "impeccable"` 且 `status: "partial"`：列出缺少的 skill、`PRODUCT.md`、`DESIGN.md` 或 `.impeccable` 资产，交给用户决定下一步。
- `provider: "impeccable"` 且 `status: "missing"` 表示前端仓里缺少安装产物。核对 `frontend.repo` 后，用 `update --impeccable on` 预览，再加 `--apply` 重试。安装器核实前端的 `SKILL.md` 后才保存此次启用选择。
- `provider: "none"` 且首次初始化：可用 `matt init --impeccable on|off` 明确选择；交互式初始化默认不安装。非交互环境安全默认为 `off`，建议显式传参记录用户决定。

用户明确选择安装后，Matt 只在前端子仓执行 pinned 命令：

```sh
cd <frontend-checkout>
npx --yes impeccable@4.11.1 install --yes --providers=codex --scope=project --no-hooks
```

安装 skill 和运行 `$impeccable init` / `$impeccable document` 是两个步骤。安装不会创建或覆盖 `PRODUCT.md`、`DESIGN.md`，也不会在父目录、后端子仓或 Matt manifest 写入文件。

## 必须询问用户的问题

AI 不得替用户回答 Impeccable 的产品或视觉问题。无法在当前宿主直接提问时，返回「待用户确认」并暂停相关步骤。

- `$impeccable init`：platform、用户、产品目的、定位、能力、品牌承诺、证据与无障碍要求。
- `$impeccable document`：已有 `DESIGN.md` 时的 refresh、merge、overwrite 选择，以及哪些页面/组件代表当前系统。
- `$impeccable shape`：页面目标、目标用户、内容/状态、边界条件和成功信号。
- 新页面或重大重设计：视觉方向、composition、comp-first/code-first 和设计取舍。

已有 `PRODUCT.md`、`DESIGN.md` 或 `.impeccable/` 时只读取和引用，不静默覆盖。设计资产属于前端子仓普通项目文件；Matt 任务包记录路径、提交 SHA 和用户决定。

## 工作流分流

1. Frontend 先读取本任务的 `shared.md`、`frontend.md`、`task.md`、`acceptance.md`，再从前端子仓根运行 Impeccable `context`。
2. 设计能力只能改善 UI 设计和代码质量，不能改变已批准的业务范围、API 契约、权限、数据语义或验收条件。需要改变时回到 Matt/Architect，请用户确认。
3. `$impeccable critique`、`audit`、`polish` 等报告是设计证据，不是 ship/no-ship 结论。Quality 仍运行 Matt 两轴审查；E2E 仍由配置的 Orca/Midscene 负责。
4. `frontendDesign.detect: "review"` 时，Quality 或 Frontend 在固定 SHA 上手动运行 `impeccable detect --json` 或 `--sarif`，记录目标、SHA、配置/ignore 文件和退出码。退出 1 是扫描失败，退出 2 是发现问题；两者都不能直接改变任务状态。
5. 第一阶段固定 `hooks: false`。不要创建或启用 `.codex/hooks.json`，不要运行 `impeccable hooks on`，也不要把 hook findings 当作阻塞门禁。

## 新同事与升级

新同事初始化 Matt 时只发现和复用前端已有 Impeccable 配置，不运行 `$impeccable init` / `$impeccable document`，不重装、不覆盖。`matt update` 只更新 Matt 自己受管文件；Impeccable skill、hook、产品/设计资产和 `.impeccable` 由项目维护者单独升级。
