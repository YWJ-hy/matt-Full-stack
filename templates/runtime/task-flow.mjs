import { codegraphInstruction, sessionPlan } from './sessions.mjs';
import { frontendEvidenceFormat, pendingInput } from './task-coverage.mjs';
import { needsImplementation } from './task-stages.mjs';

function evidence(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.trim() !== value) throw new Error(`需要 ${field}`);
  return value;
}

function exhausted(review) {
  return review && review.round >= review.limit;
}

export function extendReview(task, approval) {
  if (exhausted(task.review)) {
    evidence(approval, '--review-extension 用户明确同意再审一轮的证据');
    task.review.limit++;
  } else if (approval !== undefined) throw new Error('仅在审查轮次耗尽后可追加一轮');
}

export function recordReview(task, event) {
  const passing = event.command === 'deliver' && event.reviewers;
  if (!passing) {
    if (event.command !== 'progress' || !(event.blocker || event.resolved || event.revision !== undefined)) return;
    if (!task.tier || task.status !== 'working' || event.stage !== 'review' || !event.blocker || event.tree !== undefined || event.contract !== undefined) {
      throw new Error('分档任务开工后用 progress --stage review --revision <版本> --blocker <ID> 单独登记阻塞轮次');
    }
  }
  const previous = task.review;
  const revision = evidence(event.revision, '--revision 本轮候选 SHA 或补丁摘要');
  if (revision === previous?.revision) throw new Error('该候选已登记阻塞，请合并两轴报告，返修后核对新版本');
  const blockers = event.blocker ?? [];
  const resolved = event.resolved ?? [];
  const ids = [...blockers, ...resolved];
  if (ids.some(id => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) || new Set(ids).size !== ids.length) {
    throw new Error('问题 ID 应为 R01 等不重复编号，不可同时阻塞和关闭');
  }
  const open = previous?.blockers ?? [];
  for (const id of resolved) if (!open.includes(id)) throw new Error(`上轮没有阻塞项 ${id}`);
  for (const id of open) if (!ids.includes(id)) throw new Error(`遗漏上轮阻塞项 ${id}，请保留或核实后用 --resolved 关闭`);
  event.reviewRound = (previous?.round ?? 0) + 1;
  event.reviewLimit = previous?.limit ?? 3;
  if (passing) {
    delete task.review;
    return;
  }
  task.review = { round: event.reviewRound, limit: event.reviewLimit, revision, blockers, evidence: event.evidence };
  if (exhausted(task.review)) task.status = 'held';
}

function reviewPlan(task, { host, agent, model, effort, models, dual }) {
  const review = task.review;
  if (exhausted(review)) return { reviewers: [], reviewInstruction: '审查轮次已耗尽，暂停并请用户决策。' };
  const args = ['review', '--tier', task.tier ?? 'full'];
  if (dual) args.push('--dual');
  if (host !== undefined) args.push('--host', host, '--repo', task.key.split('/')[0]);
  if (agent !== undefined) args.push('--agent', agent);
  if (model !== undefined) args.push('--model', model);
  if (effort !== undefined) args.push('--effort', effort);
  if (models !== undefined) args.push('--models', models);
  const { reviewers } = sessionPlan(args);
  return { reviewers, reviewInstruction: reviewInstruction(task) };
}

export function reviewInstruction(task) {
  const review = task.review;
  const retry = review ? `本轮 ${review.round + 1}/${review.limit}，上轮阻塞 ${review.blockers.join('、')}。核实原报告、版本和返修差异，逐项举证关闭或保留。reviewScope 为 full 须全审；incremental 用 node 执行 diff。冲突、大改、规则、契约或用例变化升级全审。` : '';
  const stage = task.stagePlan ? '按 stagePlan.scope 与 pickup 审本阶段变更及回归。仅获批的 deferred 可延期，不因其未接入返修；核对隔离、权限、契约及替身边界，安全缺陷、虚假通过或本阶段遗漏仍阻塞。' : '';
  const changes = task.readiness?.databaseChanges;
  const database = changes ? `Spec 按 data-model.md 的 ${changes.join('、')} 核对审查范围内的业务示例、各表写入和读回结果与字段约束、实现及脚本是否一致。` : '';
  const basis = task.sourceScope ? 'Spec 与本端实施者使用同一交接修订及 readiness.sources 范围，独立核对实现；依据冲突升级，不另审全局覆盖。' : '';
  const frontend = task.key.startsWith('frontend/') ? 'Spec 涉及接口时从本端场景和用例独立核实页面交互能否由同版契约支撑，不以核对回执或替身代替。' : '';
  return codegraphInstruction('review') + basis + stage + database + frontend + retry;
}

export function implementationSession(role, options, task, worker) {
  let implementationMode = options.implementationMode;
  if (options.host === 't3' && task) {
    if (options.view === 'worker' && implementationMode === 'direct') throw new Error('本单由主会话直接开发，不可派实现 worker');
    if (worker || task.status === 'accepted' || options.view === 'worker') implementationMode = 'worker';
  }
  const args = [role];
  if (options.host !== undefined) args.push('--host', options.host);
  if (options.models !== undefined) args.push('--models', options.models);
  const session = sessionPlan(args, { implementationMode });
  if (options.host === 't3' && worker) session.resumeWorker = worker;
  return session;
}

export function taskSessions(task, options, worker) {
  if (options.view === 'review') return reviewPlan(task, options);
  const role = task.key.split('/')[0];
  const session = implementationSession(role, options, task, worker);
  return options.view === 'worker' ? { session } : { session, ...reviewPlan(task, options) };
}

export function nextStep(task, { scopeIssue, integrationIssue, acceptance, e2e } = {}) {
  const next = (action, hint) => ({ action, hint });
  if (task.cleanup?.state === 'pending') return next('confirm-cleanup', '由原清理会话核对现场后登记 removed 或 retain');
  if (task.parked && task.status !== 'canceled') return next('takeover', '先 checkpoint 存档读回并停会话。待依赖核实、用户同意后在新会话 takeover；不自动派单');
  if (task.cleanup?.state === 'removed' || task.status === 'canceled') return next('stop', '停止执行，核对遗留事项和回报会话');
  if (task.status === 'held') return next('resolve-hold', exhausted(task.review)
    ? '审查轮次已耗尽，停止返修和派审。用户明确同意后重新批准时用 --review-extension 登记再审一轮的证据'
    : '核实暂停原因，按授权重新批准后续接原树');
  const state = task.readiness;
  if (scopeIssue || state?.issue) return next('resolve-scope', scopeIssue ?? state.issue);
  const missing = pendingInput(state, 'development');
  if (missing) return next('wait-development', `等待开发所需能力：${missing}`);
  if (task.developmentBlockedBy.length) return next('wait-development', '等待开发依赖交付，换版后核对原派单');
  if (task.status !== 'delivered' && task.key.startsWith('frontend/') && state?.contract && !state.contract.published) {
    return next('wait-contract', '等待后端发布本包同版接口契约');
  }
  if (task.status === 'approved') return next('claim', '由派发会话认领，成功后再派发');
  if (task.status === 'claimed') return next('confirm-dispatch', '先核对消息，登记 sent 或 receipt；直收亲自执行用 start');
  if (task.status === 'sent') return next('begin', '接单方核对 claimId，使用 worker 时先 begin，亲自执行用 start');
  if (task.status === 'accepted' || task.status === 'working') {
    if (task.isolated && !task.tree) return next('record-tree', task.status === 'accepted' ? '核对工作树后用 begin 登记建树回执' : '写代码前核对本端工作树与初始化回执，用 progress --tree 登记');
    if (task.status === 'accepted') return next('record-start', '取得 worker 实际启动回执后用 begin 登记');
    if (state?.contract && !state.contract.current) {
      if (task.key.startsWith('backend/')) return next('publish-contract', state.contract.issue ?? '核对 api.md 后以 progress --contract 登记当前摘要和证据');
      return next('confirm-contract', `编码前从获批交互反推接口需求；调用方式问题直接与 Backend 协商，契约补充由 Backend 更新 api.md，业务取舍问用户，系统性技术风险才升级架构师。核实后用 progress --contract 登记，${frontendEvidenceFormat}（${state.mapping.map(item => item.scene).join('、')}）`);
    }
    if (task.review) return next('complete', '仅返修阻塞项，复测后增量复审。仍阻塞用 progress --stage review --revision … --blocker …；通过才 complete，逐项 --resolved');
    return task.tier ? next('complete', '自测后有授权的独立任务分支先本地提交，否则固定补丁。首审两轴通过后交付，仍阻塞用 progress --stage review --revision … --blocker …') : next('deliver', '按原交接约定核实本端交付');
  }
  if (state?.contract?.current === false) return next('resolve-scope', '交付契约已失效，请先核实换版影响并按原键返修');
  if (needsImplementation(task)) return next('park', '已完成本阶段，核对停写和恢复材料后 park 并 checkpoint，不等待外部接入');
  if (task.integrationBlockedBy.length) return next('wait-integration', '等待组合依赖，不能单端登记验收通过');
  for (const phase of ['integration', 'acceptance']) {
    const capability = pendingInput(state, phase);
    if (capability) return next(`wait-${phase}`, `等待外部能力：${capability}`);
  }
  if (integrationIssue) return next('resolve-scope', integrationIssue);
  if (acceptance === 'failed' || acceptance === 'unverified') return next('resolve-verification', '核实失败或未验证项，按授权返修或复验');
  if (!acceptance || ['unrecorded', 'stale'].includes(acceptance) || (acceptance === 'not-run' && e2e?.enabled)) {
    return next('verify', e2e?.enabled === false ? 'E2E 已关闭，核对组合后登记 not-run' : '核对当前候选，登记实际验收结果');
  }
  if (!task.mergeEvidence) return next('confirm-merge', '向用户报告验收情况，按授权合回并登记实际回执');
  return next('finalize', '核对目录占用和清理授权，汇总各端回执');
}

export function advance(command, options, task, step) {
  if (command === 'deliver' && task?.tier) throw new Error('已分档任务请用 complete 登记同版测试及独立审查证据');
  if (command === 'dispatch') {
    const { actor, ...approval } = options;
    evidence(approval.tier, '--tier fast|standard|full');
    const approved = step('approve', approval);
    return step('claim', { actor, at: String(approved.version) });
  }
  if (command === 'begin') {
    const { tree, worker, evidence: receipt, 'tree-evidence': treeReceipt, ...identity } = options;
    if ([tree, treeReceipt, worker, receipt].every(value => value === undefined)) return step('accept', identity);
    if (task && identity.at !== String(task.version)) throw new Error('任务版本已变化，请 list 核对负责人和回执');
    if (task?.status !== 'accepted' || identity['claim-id'] !== task.claimId) throw new Error('先核对本次派单并接单，再登记建树和启动回执');
    if (tree !== undefined || treeReceipt !== undefined) {
      task = step('progress', { at: identity.at, actor: identity.actor, tree: evidence(tree, '--tree'), evidence: evidence(treeReceipt, '工作树回执 --tree-evidence') });
      identity.at = String(task.version);
    }
    if (worker === undefined && receipt === undefined) return task;
    if (task.isolated && !task.tree) throw new Error('先登记实际工作树和建树回执');
    return step('start', { ...identity, worker: evidence(worker, '--worker'), evidence: evidence(receipt, '实际启动回执 --evidence') });
  }
  if (command === 'complete') {
    if (!task) throw new Error('缺少此任务的批准或明确修复授权记录');
    if (exhausted(task.review)) throw new Error('审查轮次已耗尽，须暂停并请用户决策');
    for (const name of ['revision', 'tests', 'standards', 'spec']) evidence(options[name], `--${name}`);
    const { reviewer = [], models, model, agent, effort, host, ...delivery } = options;
    const minimum = reviewPlan(task, options).reviewers.length;
    const identity = id => id?.replace(/^orca_session_id:/, '');
    const authors = new Set(task.history.filter(event => event.command === 'start').flatMap(event => [identity(event.actor), identity(event.worker)]));
    authors.add(identity(task.owner));
    const reports = reviewer.map(value => {
      const match = /^(.+):(standards(?:,spec)?|spec(?:,standards)?)$/u.exec(value);
      if (!match) throw new Error('独立 reviewer 格式为 --reviewer ID:standards,spec 或分别标注 ID:standards、ID:spec');
      return { id: match[1], axes: match[2].split(',') };
    });
    const ids = reports.map(report => identity(report.id));
    const covered = new Set(reports.flatMap(report => report.axes));
    if (reports.length < minimum || new Set(ids).size !== ids.length || covered.size !== 2 ||
        (minimum === 2 && reports.some(report => report.axes.length !== 1)) ||
        ids.some(id => !id.trim() || id.trim() !== id || authors.has(id))) {
      throw new Error(`需要至少 ${minimum} 位独立 reviewer，覆盖 standards 和 spec，双审时分别标注一轴`);
    }
    return step('deliver', { ...delivery, reviewers: reports });
  }
  return step(command, options);
}

const stages = { approve: 'approved', claim: 'dispatch', start: 'implementation', deliver: 'verification',
  hold: 'held', park: 'waiting', takeover: 'approved', verify: 'merge', merged: 'cleanup', removed: null, cancel: null };

function durations(events) {
  const elapsed = {};
  let stage, since;
  for (const event of events) {
    if (!Object.hasOwn(stages, event.command) && !event.stage) continue;
    const time = Date.parse(event.time);
    if (stage && time >= since) elapsed[stage] = (elapsed[stage] ?? 0) + time - since;
    if (event.blocker) stage = event.reviewRound === event.reviewLimit ? 'held' : 'implementation';
    else stage = event.stage ?? stages[event.command];
    since = time;
  }
  return elapsed;
}

export function deliveryReport(tasks, requirement, events, summarize) {
  const records = Map.groupBy(events, event => event.key);
  const agents = new Set();
  let reworks = 0;
  for (const event of events) {
    if ((event.command === 'hold' && event.reason === 'rework') || (event.blocker && event.reviewRound < event.reviewLimit) || event['review-extension']) reworks++;
    if (event.worker) agents.add(event.worker);
    for (const reviewer of event.reviewers ?? []) agents.add(reviewer.id);
    for (const id of [...(event.reviewer ?? []), ...(event.agent ?? [])]) agents.add(id);
  }
  const rows = tasks.filter(task => records.has(task.key)).map(task => {
    const history = records.get(task.key);
    const current = summarize(task);
    const event = task.status === 'delivered' && history.find(item => item.version === task.deliveryVersion && item.command === 'deliver');
    const delivery = event?.revision ? { revision: event.revision, reviewRound: event.reviewRound, tests: event.tests, standards: event.standards,
      spec: event.spec, reviewers: event.reviewers ?? event.reviewer, unchecked: event.unchecked ?? null } : null;
    return { ...current, version: task.version, tier: task.tier ?? null, review: task.review, delivery, stageMs: durations(history),
      cleanup: task.cleanup?.state ?? 'unrecorded', users: task.users ?? [] };
  });
  return { requirement, tasks: rows, metrics: { recordedAgents: agents.size, reworks } };
}
