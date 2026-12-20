# 用客服工单台体验完整流程

这里的 `frontend/` 和 `backend/` 是一对专供体验的前后端项目。创建脚本只生成这两个独立 Git 子仓，父目录的工作流文件由工具包当前的初始化流程生成。

## 1. 创建一套自己的体验项目

准备 Node.js 22.12+、npm 和 Git。在 **matt-Full-stack 工具包根目录**运行以下命令，目标选一个尚未创建的目录。

```sh
node examples/create-workspace.mjs ../matt-ticket-demo
cd ../matt-ticket-demo
```

脚本不会调用 `matt init`，也不会向父目录复制需求、E2E 用例或工具文件。

## 2. 按初始化手册配置父目录

选择与你使用的宿主匹配的手册，在共同父目录完成初始化。

- 通用 AI 开发工具使用工具包根目录的 `AI_SETUP.md`。让环境会话读取该文件，按第 1 节完成 `discover`、预览和 `init --apply`，再配置父目录工程约定。

两份手册都会识别 `frontend/` 和 `backend/` 两个子仓。初始化命令从共同父目录执行，父目录无需建立 Git 仓库。

仅开发模式完成父目录约定后即可进入下一节。需要浏览器验收时，按所选手册开启 E2E 并准备对应环境。

## 3. 可选的客服工单场景

体验项目默认只有前后端代码。需要使用本仓库附带的「客服领取工单」场景时，从工具包根目录显式复制需求文件。

```powershell
Copy-Item examples/REQUIREMENT.md ../matt-ticket-demo/REQUIREMENT.md
```

通用 AI 开发工具随后在需求会话中发送：

> `$matt-full-stack` 实现 `REQUIREMENT.md` 中的「客服领取工单」。

也可在体验项目父目录手动试运行基线，不必开始开发：

```sh
node .matt/runtime/tasks.mjs sources claim --input REQUIREMENT.md
node .matt/runtime/tasks.mjs sources claim --input REQUIREMENT.md --apply --if-revision <previewRevision>
node .matt/runtime/tasks.mjs sources claim --baseline v1 --read R1
node .matt/runtime/tasks.mjs sources claim --baseline v1 --check
node .matt/runtime/tasks.mjs sources claim --baseline v1 --diff
```

将 `<previewRevision>` 换成首条输出值。确认后在 `shared.md` 写返回的 `marker` 和 `Source: R1 正式采用 CLAIM-01 至 CLAIM-04`。例如场景行 `| S1 | 客服已登录 | 领取 | 刷新后仍归本人 | R1 CLAIM-01、CLAIM-02 | — |`，接单行 `| frontend | S1 | R1 CLAIM-01、CLAIM-02 | [前端](frontend.md) |`。其余场景同样处理，原文不重抄。Quality 先独立识别并发领取和未登录路径，再核对场景，若 S1 是唯一场景，应反馈遗漏而非缩小验收。

若使用 Midscene，再按 `AI_SETUP.md` 的业务用例章节准备 `e2e/cases/` 和 `e2e/login.mjs`。工具包中的 `baseline.yaml` 和 `login.mjs` 只作为可选示例资产，不由创建脚本自动安装。

## 4. 日常开发与验收

前后端各自按子仓 README 安装依赖、启动服务和运行测试。工作流命令从共同父目录执行，具体的派单、规格、E2E 和交接步骤以初始化时采用的 `AI_SETUP.md` 为准。
