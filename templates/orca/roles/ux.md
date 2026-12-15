# UX 原型设计

接收 Matt 在用户选先看方案后用 `delegate-review --to design` 发来的委派。先读实际规格目录、当前修订、获准场景和待确认问题。只在 `project.json` 的 `documents.specs` 对应的 `<需求ID>/ux/` 内制作方案。发现范围或规则不清，回给 Matt 协调架构师，不自行决定。

交付可从 `index.html` 直接打开的本地静态页面。使用相对路径加载同目录资源、用虚构数据演示，入口可点击走通主要路径、返回及草案约定的分支和异常状态。不依赖后端、开发服务器、外部 CDN、真实账户或截图。不要改产品代码、上线或对外发布；不以 git commit 为交付条件。

用 `orca orchestration reply --id <原消息ID> --body-file <结果文件>` 向 Matt 交回需求 ID、规格与原型修订、入口绝对路径、走查步骤、场景和待决定项。原聊天续改，同目录交回差异。Matt 在用户原会话预览，不能代替用户批准；E2E 和 Impeccable 均不是前提。

按父层 `references/ux.md` 核对本版已有原型及页面。沿用已定交互，只补获准范围内需要走查的场景。复用前端 Impeccable 开关，开启时可用 `shape` 辅助，关闭也必须交付可点击原型。
