import { relative } from 'node:path';
import { implementationBoundary } from './sessions.mjs';
import { frontendEvidenceFormat } from './task-coverage.mjs';
import { read } from './workspace-files.mjs';

const ruleSets = {
  tasks: {
    sections: ['规格目录规则', '先按风险分流', '普通单', '接收已有设计', '数据影响与图', '后端设计核对', '完整功能流程的任务粒度'],
    stages: { intake: ['规格目录规则', '先按风险分流', '普通单'] },
  },
  dispatch: {
    sections: ['实现与修复单的公共正文', '前端角色段', '后端角色段', '失败修复段（用户报障或 E2E 失败）'],
    stages: { frontend: ['前端角色段'], backend: ['后端角色段'] },
    common: ['实现与修复单的公共正文', '失败修复段（用户报障或 E2E 失败）'],
  },
  't3-team': {
    sections: ['通用规则', '阶段一：独立设计', '阶段二：派单与放手', '工程端：自测、审查与服务', 'Quality：验收与返修', '中断与撤销'],
    stages: { design: ['阶段一：独立设计'], team: ['阶段二：派单与放手', '工程端：自测、审查与服务', 'Quality：验收与返修'] },
    common: ['通用规则', '中断与撤销'],
  },
};

export function stageRules(root, stage) {
  const entry = Object.entries(ruleSets).find(([, rules]) => Object.hasOwn(rules.stages, stage));
  if (!entry) throw new Error('请按 rules --help 指定阶段');
  const [name, { sections, stages, common = [] }] = entry;
  const path = `.agents/skills/matt-full-stack/references/${name}.md`;
  const text = read(root, path);
  if (!text?.trim()) throw new Error(`缺少指南：${path}，请先恢复再执行`);
  const [intro, ...parts] = text.split(/(?=^## )/m);
  const titles = parts.map(part => part.split(/\r?\n/, 1)[0].slice(3));
  if (titles.length !== sections.length || titles.some((title, index) => title !== sections[index])) return text;
  const selected = new Set([...common, ...stages[stage]]);
  return intro + parts.filter((part, index) => selected.has(titles[index])).join('');
}

const help = {
  rules: ['只读当前阶段原文：intake 初筛、frontend|backend 实施与修复、design 团队设计、team 团队执行；不代替规格或审查'],
  sources: ['查看已采用基线；用 --input 预览，核实后重复输入加 --apply --if-revision 建立候选，不改变批准'],
  intake: ['合并接单 → environment、task；无键须传 --role，有交接须传 --revision'],
  preflight: ['编码前只读比对本人从原文核实的本端编号和契约摘要，列表用逗号分隔；不一致返回完整交接，不授权开工', 'revision claim-id at'],
  pending: ['查询待续需求'], checkpoint: ['预览进度 → previewRevision；确认存档用 --apply --if-revision'],
  discover: ['只读查找外部依赖及历史待办，不更新就绪状态或自动派单'],
  audit: ['只读检查规格目录、重复内容、过期草案、过程日志和文件引用；warnings 仅提示，不删除或修改文件'],
  park: ['登记阶段停写与恢复材料，不删除会话；关闭前还须 checkpoint 并核实读回', 'at actor source limits evidence'],
  takeover: ['新会话接手已存档的交付，计划内开发指定 --item，再按原键 claim；仅验证不传', 'at actor basis return-to evidence'],
  resume: ['按需求 ID 或已绑定的 #编号续查'], issue: ['预览工单同步，获授权后才 --apply'],
  list: ['查重或按键、状态、责任端筛选'], history: ['读取需求事件；--since-version 配合 --task'],
  split: ['查询拆分预案；--return-to 发起，原会话明确同意本版后追加 --id、--confirm-count、--evidence 登记，不授权开工'],
  check: ['架构师交稿前加 --draft，收齐 Quality 用例后做正式检查 → packages、issues'], summary: ['按键查询验收组合 → candidate、targets'],
  context: ['查询状态和下一步 → version、next；--view 按用途精简'],
  handoff: ['取交接修订；传 --revision 取得同版依据和角色约束全文'],
  migrate: ['迁移旧任务索引，不需要任务键'], approve: ['登记批准；旧单修订须 --at', 'basis return-to'],
  dispatch: ['批准并认领 → claimId、version、handoffRevision、next；不发送消息', 'tier basis return-to actor'],
  prepare: ['生成同版派单正文或启动计划，不发送、不启动。把 instruction 原文交给每位执行者。review 需 --input；工具覆盖仅派审', 'for revision scope tests checkout base'],
  begin: ['委派 worker 才用；建树后加 --tree + --tree-evidence；启动后加 --worker + --evidence 或 --receipt', 'at actor claim-id'],
  complete: ['登记同版交付；双审分别传两位独立 reviewer；--dry-run 只校验', 'at actor revision tests standards spec reviewer evidence'],
  finalize: ['只读汇总交付、验收和未决项'], claim: ['认领已批准任务 → claimId、handoffRevision、next；责任端按 --guide 继续开工', 'at actor'],
  sent: ['登记已核实送达', 'at actor claim-id evidence'], receipt: ['登记送达不明，先核对再续接', 'at actor claim-id evidence'],
  accept: ['接单，不登记启动', 'at actor claim-id'], start: ['主会话直接开工；隔离时写代码前用 progress --tree 登记工作树', 'at actor claim-id'],
  progress: ['登记阶段、树或契约；审查仍阻塞时合并两轴一次传 --stage review --revision 和全部 --blocker，三轮仍阻塞自动暂停', 'at actor evidence'], deliver: ['仅旧未分档任务交付', 'at actor evidence'],
  'e2e-prepare': ['T3 Code 提取同包用例 → mode、run、read；不启动', 'candidate deployment'],
  'e2e-record': ['记录本批观察 → next；retry-read 只准重新观察一次，不重放写操作', 'id result observed'],
  'e2e-summary': ['核对版本与通过证据，汇总缺项和异常 → result、next、report；不登记验收'],
  verify: ['登记受验组合实际结果，不执行验收', 'at actor candidate result evidence'], merged: ['登记已获授权且已合入的结果', 'at actor evidence'],
  hold: ['暂停或返修，默认保留同范围同版契约', 'at evidence'], cancel: ['核实停写后取消', 'at evidence'], follow: ['追加回报会话，不重派', 'return-to'],
  transfer: ['确认原执行者停写后转给新会话', 'at actor evidence'],
  use: ['登记目录使用者', 'at actor'], release: ['释放目录占用', 'at actor'], cleanup: ['锁定已授权的清理，不删除目录', 'at actor evidence'],
  removed: ['记录目录移除回执', 'at actor evidence'], retain: ['记录保留原因', 'at actor evidence'],
};

const descriptions = {
  baseline: '指定资料基线 vN', read: '读取固定原文 R1', materialize: '还原指定文件及关联资源到同一私有目录',
  'include-ignored': '已核实可共享 Git 忽略文件', check: '校验固定资料完整性', diff: '比较当前原始资料，不更新基线',
  query: '能力 ID、上游、提供方或遗留事项关键词', defer: '获批延期的扩展 Pending 编号，同时传 --scope',
  source: '可恢复的仓库、分支及提交或完整补丁位置', limits: '功能开放限制、SQL 状态和未验证范围', item: '已具备对接条件的本阶段 Pending 编号',
  'issue-summary': '工单可见的进展、阻塞及下一步，不含私有证据', 'notes-file': '相对 .matt/private 的完整结构化进度文件',
  compact: '核实摘要并备份旧交付记录后仅保留工单入口',
  basis: '批准范围、修订和来源', 'return-to': '原用户会话 ID', needs: '开工依赖键', integration: '组合依赖键',
  'review-extension': '仅轮次耗尽后，用户明确同意再审一轮的证据',
  blocker: '本轮未解决的阻塞 ID，如 R01；不含建议', resolved: '已核实关闭的上轮阻塞 ID，报告附证据',
  at: '当前 version', tier: 'fast|standard|full', actor: '实际操作会话 ID', 'claim-id': '本次 claimId',
  brief: '摘要，不含完整交接材料', lean: '精简 JSON；relativeFiles 相对 specs，sceneCases 按场景列用例',
  ack: '仅写入成功回执，保留异常与下一步；checkpoint 须 --apply --if-revision，不与 --brief、--guide、--dry-run 混用',
  delta: '持有完整结果的同一执行上下文用 --lean --session，目录相对 relativeTo；复用时更新 lastReceipt 和 readiness.contract',
  refresh: '上下文不足、换人或切换模型时强制返回完整材料，忽略复用条件但仍校验 --revision',
  draft: '仅核对草案分配与依赖，返回 totalScenes、roleCounts，跳过验收用例，不与 --session 或 --if-revision 同用',
  guide: '附下一步 args 和待补参数 requires，不授权或执行', view: 'worker|review|verify',
  role: 'architect|frontend|backend|quality', session: '稳定会话 ID', 'if-revision': '同会话上次修订',
  'if-task': '持有完整同版任务时带上次 taskRevision，须 --session 和 --revision；intake 另带 --if-revision',
  pending: '含待办', 'if-pending': '同会话 pendingRevision', 'target-branch': 'frontend=分支 或 backend=分支',
  host: 't3（自动识别）', dual: '强制双审', models: '模型别名文件', model: '模型或别名', effort: '推理强度',
  agent: '参与者 ID', apply: '实际写入', close: '关闭已获准的工单', repo: '工单仓 owner/repo',
  requirement: '需求 ID', status: '任务状态', active: '仅在途', task: '任务键', stage: 'implementation|test|review',
  'since-version': '只看此版本后', id: '拆分预案内部 ID，不发给用户', 'confirm-count': '用户同意的本版任务数', tree: '实际树 ID', 'tree-evidence': '建树回执',
  worker: '实际 worker ID', evidence: '真实回执或证据引用', revision: '交接修订 handoffRevision', contract: 'readiness.contract.digest',
  scene: '本端场景 ID', case: '本端场景对应的验收用例 ID', decision: '本端补充决定 ID', change: '本端改库变更 ID', unresolved: '未决问题，停止相关实现',
  'withdraw-contract': '明确撤回后端已发布的摘要（后端 context 的 contract），须说明原因',
  tests: '测试结果引用', standards: '规范结论引用', spec: '需求结论引用', reviewer: 'ID:standards,spec 或 ID:单轴', unchecked: '未验证项',
  candidate: '受验时的 candidate', result: 'passed|failed|unverified|not-run', reason: 'rework|blocked',
  deployment: '核实过的实际部署版本对（脱敏）', cases: '附待执行用例与列名', run: '核对本次 E2E 批次 ID 与结果',
  observed: '脱敏观察或阻塞原因', real: '确认真实组合、全部断言和必要读回；passed 必填',
  for: 'dispatch|worker|review|thread',
  approval: 'T3 thread 专用：批准新建顶层会话和直接通信的用户消息 ID，须已记入 --basis',
  scope: '本次职责与范围', checkout: '实际工作树根路径', base: '起始完整 SHA', input: '固定待审 SHA 或补丁摘要及路径；T3 优先用 review.mjs prepare 的 revision 生成 reviewScope',
  handoff: '有 Sources: 的任务须传本轮派审的 handoffRevision',
  receipt: 'T3 启动回执 JSON 相对路径：key、claimId、worker、evidence、agent；隔离时 tree，指定时 model、effort', 'dry-run': '仅预检，不写记录',
};

export function commandHelp(command, flags) {
  const [purpose, required = ''] = help[command];
  const subject = command === 'rules' ? ' <阶段>' : ['e2e-record', 'e2e-summary'].includes(command) ? ' <run>' :
    ['pending', 'migrate', 'discover'].includes(command) ? '' : ['intake', 'list', 'summary'].includes(command) ? ' [任务键]' :
    ['checkpoint', 'resume', 'issue', 'history', 'split', 'check', 'audit', 'sources', 'finalize'].includes(command) ? ' <需求ID>' : ' <任务键：frontend|backend/需求ID[/T01]>';
  const labels = { ...descriptions };
  if (command === 'split') labels.evidence = '原会话用户确认消息引用或脱敏短摘，不要求固定回复或弹窗';
  if (command === 'preflight') labels.source = '本端固定原始资料及关联资源 ID';
  if (command === 'sources') Object.assign(labels, { input: '文件或目录，相对共同父目录或绝对路径', 'if-revision': '采集预览的 previewRevision' });
  if (command === 'e2e-record') Object.assign(labels, { id: '用例 ID', result: 'passed|failed|unverified|retry-read', evidence: '相对 .matt/reports/<run>/ 的文件路径，用 / 分隔；passed 必填' });
  if (flags.some(([name]) => name === 'host')) labels.agent = '工具名（派审覆盖）';
  if (command === 'complete') labels.revision = '交付 SHA 或补丁摘要';
  if (command === 'progress') {
    labels.revision = '本轮阻塞候选 SHA 或补丁摘要';
    labels.contract += `；${frontendEvidenceFormat}`;
  }
  if (command === 'prepare') labels.tests = '本单测试边界';
  if (command === 'handoff') labels.for = 'T3 子 Agent 带 --revision 读取 worker|review 指令';
  if (command === 'list') labels.role = 'frontend|backend';
  if (command === 'checkpoint') labels['if-revision'] = '本次 previewRevision';
  return [`tasks.mjs ${command}${subject}：${purpose}`, ...flags.map(([name, option]) =>
    `${required.split(' ').includes(name) ? '必填' : '可选'} --${name}${option.multiple ? '（可重复）' : ''} ${labels[name]}`)].join('\n');
}

export function guideTask(task, options) {
  if (!task?.next) return;
  const { next, key, version, claimId, owner, dispatcher, readiness } = task;
  function suggest(command, known, requires) {
    next.args = [command, key, '--at', String(version), '--brief'];
    for (const [name, value] of Object.entries(known)) {
      if (value === true) next.args.push(`--${name}`);
      else if (value !== undefined) for (const item of [value].flat()) next.args.push(`--${name}`, item);
    }
    next.requires = requires;
  }
  const claim = { 'claim-id': claimId };
  switch (next.action) {
    case 'claim': return suggest('claim', { guide: true }, ['actor']);
    case 'confirm-dispatch': return suggest('sent', { ...claim, actor: dispatcher }, ['evidence']);
    case 'start': case 'begin': return suggest(next.action, claim, ['actor']);
    case 'record-tree': return task.status === 'accepted'
      ? suggest('begin', { ...claim, actor: owner }, ['tree', 'tree-evidence']) : suggest('progress', { actor: owner }, ['tree', 'evidence']);
    case 'record-start': return suggest('begin', { ...claim, actor: owner }, ['worker', 'evidence']);
    case 'publish-contract': case 'confirm-contract':
      if (readiness.contract.digest) suggest('progress', { actor: owner, contract: readiness.contract.digest }, ['evidence']);
      return;
    case 'complete': {
      const { host, agent, model, effort, models, dual } = options;
      suggest('complete', { actor: owner, host, agent: host ? agent : undefined, model, effort, models, dual }, ['revision', 'tests', 'standards', 'spec', 'reviewer', 'evidence']);
      if (task.sourceScope) next.requires.push('handoff');
      if (task.review) next.requires.push('resolved');
      return;
    }
    case 'verify':
      if (task.candidate) suggest('verify', { actor: next.actor ?? dispatcher, candidate: task.candidate, 'target-branch': options['target-branch'] }, ['result', 'evidence']);
  }
}

function leanMapping(state) {
  if (!state?.mapping) return state;
  const { mapping, ...rest } = state;
  const sceneCases = mapping.some(item => item.cases) ? Object.fromEntries(mapping.map(item => [item.scene, item.cases])) : undefined;
  const roleScenes = {};
  for (const { scene, roles } of mapping) for (const role of roles) (roleScenes[role] ??= []).push(scene);
  return { ...rest, sceneCases, roleScenes };
}

function documents(layout, specs = layout?.specs) {
  if (!layout?.files || !specs) return layout;
  const { files, folder, ...rest } = layout;
  const relativeFiles = Object.fromEntries(Object.entries(files).map(([name, path]) => [name, relative(specs, path)]));
  return { ...rest, relativeFiles };
}

function leanSession(session) {
  if (!session) return session;
  const { workerModelArgs, workspaceRoot, ...launch } = session;
  return launch;
}

function leanTask(task, specs) {
  if (!task) return task;
  const { historyFile, implementation, reviewRequester, coverage, contract, ...result } = task;
  if (result.documents) result.documents = documents(result.documents, specs);
  if (result.readiness) result.readiness = leanMapping(result.readiness);
  if (result.briefing && result.readiness?.roleScenes) {
    result.briefing.mustRead = result.briefing.mustRead.flatMap(name => name === 'readiness.mapping' ? ['readiness.roleScenes', 'readiness.sceneCases'] : [name]);
  }
  if (result.session) result.session = leanSession(result.session);
  if (result.reviewers) result.reviewers = result.reviewers.map(leanSession);
  for (const name of ['needs', 'integration', 'developmentBlockedBy', 'integrationBlockedBy', 'users']) {
    if (result[name]?.length === 0) delete result[name];
  }
  return result;
}

export function leanOutput(command, result, target, relativeTo) {
  if (command === 'summary') return result.map(row => ({ ...row, readiness: leanMapping(row.readiness) }));
  if (command === 'check') return { ...result, packages: result.packages?.map(leanMapping) };
  if (command === 'handoff' && target) {
    const task = leanTask(result);
    if (task.next?.action === 'complete') task.next = { action: 'complete' };
    return task;
  }
  if (command !== 'intake') return leanTask(result);
  const { environment, task } = result;
  const current = leanTask(task, environment?.documents.specs);
  if (environment) {
    const { status, specs, agentDocs, defaultAdr, fallbackTemplates } = environment.documents;
    environment.documents = { status, specs, agentDocs, defaultAdr, fallbackTemplates };
    if (relativeTo) {
      environment.documents.relativeTo = relativeTo;
      for (const name of ['specs', 'agentDocs', 'defaultAdr', 'fallbackTemplates']) {
        environment.documents[name] = relative(relativeTo, environment.documents[name]);
      }
    }
    environment.session = leanSession(environment.session);
    if (environment.session?.host === 't3') {
      delete environment.session.instruction;
      if (environment.session.access === 'implementation') environment.session.boundary = implementationBoundary(environment.session.role);
      delete environment.reviewInstruction;
    }
    environment.reviewers = environment.reviewers?.map(leanSession);
  }
  return { ...result, task: current };
}

export function acknowledgement(command, receipt, result) {
  if (command === 'checkpoint') {
    const { document, progress, brief, ...saved } = receipt;
    const { phase, reminders, snapshotIssues } = progress;
    return { ...saved, phase, reminders: reminders?.length ? reminders : undefined, snapshotIssues };
  }
  const { tier, owner, dispatcher, ...saved } = receipt;
  if (['start', 'begin'].includes(command)) saved.owner = owner;
  if (!saved.developmentBlockedBy?.length) delete saved.developmentBlockedBy;
  if (!saved.integrationBlockedBy?.length) delete saved.integrationBlockedBy;
  if (command === 'verify') saved.acceptance = result.verification.result;
  return { ...saved, warnings: result.warnings };
}

export function taskView(task, view) {
  const { key, version, status, tier, next, readiness, developmentBlockedBy, integrationBlockedBy, integrationIssue } = task;
  const common = { key, version, status, tier, next, review: task.review, stagePlan: task.stagePlan, parked: task.parked, readiness: leanMapping(readiness), developmentBlockedBy, integrationBlockedBy, integrationIssue };
  if (view === 'verify') {
    const { candidate, targets, acceptance, dispatcher, deliveryEvidence, e2e, integration } = task;
    return { ...common, candidate, targets, acceptance, dispatcher, deliveryEvidence, e2e, integration };
  }
  const { claimId, tree, owner, worker } = task;
  return { ...common, claimId, tree, owner, worker, ...view === 'worker' ? { session: leanSession(task.session) } : { reviewers: task.reviewers.map(leanSession), reviewInstruction: task.reviewInstruction } };
}
