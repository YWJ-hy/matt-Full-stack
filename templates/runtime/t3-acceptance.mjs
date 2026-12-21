import { randomUUID } from 'node:crypto';
import { batchSummary, prepareBatch } from './t3-e2e.mjs';
import { acceptanceGate } from './task-stages.mjs';
import { loadLedger } from './task-store.mjs';
import { checkCandidate } from './review.mjs';
import { teamTransition, verificationContext } from './tasks.mjs';
import { developerRoles, identifier, workspace } from './t3-projects.mjs';
import { digest, encode, json } from './workspace-files.mjs';

export function workflowStatus(team) {
  const { phase, scope, tier, permissions, cases, readiness, defects, round, acceptance } = team;
  return { phase, scope, tier, permissions, cases, readiness, defects, round, acceptance };
}

function checkDelivery(team, role, task, args) {
  const receipt = task.delivery;
  if (task.status !== 'delivered' || !receipt?.reviewers?.length || !receipt.tests || !receipt.spec || !receipt.standards ||
      !receipt.evidence || receipt.revision !== args.revision || task.version !== args.version || task.merge === 'merged' ||
      receipt.reviewers.some(item => [team.architect, team.quality?.worker, ...Object.values(team.members).map(member => member.worker)].includes(item.id))) {
    throw new Error(`${role} 需要同版已交付版本、自测和独立审查回执`);
  }
  if (team.permissions.enabled && (!args.service || args.serviceVersion !== receipt.revision)) throw new Error('需要实际服务地址及匹配已审候选的 serviceVersion');
  const review = team.reviews?.[role];
  if (team.permissions.reviews) {
    if (!review || review.version !== task.deliveryVersion || review.revision !== receipt.revision ||
        review.digest !== digest(encode(json(workspace, receipt.evidence)))) throw new Error('本端独立审查回执已变化或未登记');
    checkCandidate(role, review.revision, review.patch);
  }
  return { version: task.version, deliveryVersion: task.deliveryVersion, ...receipt, service: args.service, serviceVersion: args.serviceVersion };
}

function validateCombination(team, tasks) {
  const inputs = {};
  for (const [role, task] of Object.entries(tasks)) {
    const ready = team.readiness[role];
    if (!ready || ready.deliveryVersion !== task.deliveryVersion || encode(ready) !== encode(checkDelivery(team, role, task, ready))) throw new Error('交付或就绪记录已变化');
    if (!task.candidate || !['verify', 'resolve-verification'].includes(task.next.action) ||
        Object.values(task.targets).some(target => !target?.sha || target.upstream && !target.upstreamSha)) throw new Error(`验收前置未满足：${task.next.hint}`);
    inputs[role] = { candidate: task.candidate, revision: ready.revision, service: ready.service };
  }
  if (team.permissions.enabled) acceptanceGate(workspace, loadLedger().tasks, team.scope.split('/')[0]);
  return digest(encode([inputs, team.cases?.revision, team.permissions]));
}

function checkRound(team, tasks, args, phase) {
  if (!team.permissions.enabled || team.phase !== phase || !team.round || team.round.id !== args.round ||
      team.round.combination !== validateCombination(team, tasks)) throw new Error('非当前验收轮次或组合已变化');
  return team.round;
}

function summarize(round, run) {
  const target = round.batches.find(batch => batch.run === run);
  if (!target) throw new Error('批次不属于当前团队和验收轮次');
  const result = batchSummary(workspace, run, verificationContext);
  if (target.key !== result.key || target.candidate !== result.candidate || result.deployment !== round.deployment) throw new Error('受验版本或部署已变化');
  return { run, ...result };
}

function finishRound(team, outcome) {
  if (team.round) (team.history ??= []).push({ ...team.round, outcome });
  delete team.round;
}

function checkReview(team, role, args) {
  if (!args.evidence.startsWith('.matt/reports/')) throw new Error('请提供 .matt/reports/ 下的独立审查回执 JSON');
  const report = json(workspace, args.evidence);
  if (report.key !== team.members[role].key || report.revision !== args.revision || report.tests !== args.tests ||
      report.testResult !== 'passed' || !Array.isArray(report.reviews) || report.reviews.length !== args.reviewers.length ||
      args.reviewers.some(value => !report.reviews.some(review => review.reviewer === value && review.result === 'passed' &&
        review.revision === args.revision && typeof review.receipt === 'string' && review.receipt.trim()))) throw new Error('缺少同版测试或独立审查通过回执');
  checkCandidate(role, args.revision, report.patch);
  team.reviews ??= {};
  team.reviews[role] = { version: args.version + 1, revision: args.revision, patch: report.patch, digest: digest(encode(report)) };
}

function reportReady(team, role, tasks, name, args, notify) {
  const defect = Object.values(team.defects).find(item => item.state === 'fixing' && item.targets.includes(role));
  if (defect ? name !== 'report_fix_ready' || args.defectId !== defect.defectId : name !== 'report_ready') throw new Error('请按当前派修单上报责任端');
  const delivery = checkDelivery(team, role, tasks[role], args);
  if (team.readiness[role]) {
    if (encode(team.readiness[role]) !== encode(delivery)) throw new Error('请先撤销旧就绪');
    return;
  }
  if (defect) {
    if (delivery.deliveryVersion <= defect.before[role].deliveryVersion || delivery.revision === defect.before[role].revision || !defect.accepted.includes(role)) {
      throw new Error('需要接修后新交付和独立复审');
    }
    defect.history.push({ role, revision: args.revision, state: 'ready_for_retest' });
  }
  team.readiness[role] = delivery;
  if (!Object.keys(tasks).every(item => team.readiness[item])) {
    if (!defect) team.phase = 'awaiting_ready';
    return;
  }
  const combination = validateCombination(team, tasks);
  if (!team.permissions.enabled) {
    team.phase = 'completed';
    team.acceptance = { result: 'not-run', combination };
    notify('architect', '工程交付就绪，E2E 已关闭，请核对并登记 not-run。');
    return;
  }
  if (defect) defect.state = 'ready_for_retest';
  team.round = { id: randomUUID(), combination };
  team.phase = 'ready';
  notify('quality', `组合就绪 ${team.round.id}，请独立核验授权、部署、连通性和版本后 begin_acceptance。`);
}

function diagnose(team, tasks, args, notify) {
  const defect = team.defects[args.defectId];
  if (!defect || defect.state !== 'diagnosing' || team.phase !== 'diagnosing') throw new Error('缺陷不在诊断阶段');
  if ([team.architect, team.quality.worker, ...Object.values(team.members).map(item => item.worker)].includes(args.diagnostician)) throw new Error('需要独立只读诊断回执');
  defect.history.push({ ...args, state: 'diagnosed' });
  if (args.target === 'escalate' || !team.permissions.repairs || defect.attempts >= team.permissions.limit) {
    team.phase = defect.state = 'blocked';
    notify('architect', `${args.defectId} 无法自动派修，请核实诊断、授权或返修上限。`);
    return;
  }
  if (args.target === 'quality') {
    defect.state = 'ready_for_retest';
    defect.attempts++;
    team.phase = 'ready';
    team.round = { id: randomUUID(), combination: validateCombination(team, tasks) };
    return;
  }
  const targets = args.target === 'both' ? developerRoles : [args.target];
  if (targets.some(role => !tasks[role])) throw new Error('责任端不在本次授权范围');
  validateCombination(team, tasks);
  Object.assign(defect, { state: 'fixing', targets, before: {}, accepted: [], attempts: defect.attempts + 1 });
  team.phase = 'rework';
  for (const role of targets) {
    defect.before[role] = team.readiness[role];
    delete team.readiness[role];
    notify(role, `${defect.defectId} 已确认责任，请核实诊断、授权及版本，用 accept_fix 接修后再改代码。`);
  }
}

export function workflowEvent(team, role, name, args, tasks, notify) {
  const engineering = developerRoles.includes(role);
  if (!team.approval || !team.permissions || team.phase === 'completed' || team.phase === 'blocked') throw new Error('尚未授权实施或本轮已结束、阻塞');
  if (engineering) {
    if (name === 'withdraw_ready') {
      if (!team.readiness[role] || ['diagnosing', 'rework'].includes(team.phase)) throw new Error('当前没有可撤销的就绪状态');
      if (team.round) notify('quality', `${role} 已撤回就绪，停止旧批次。`);
      finishRound(team, args.reason);
      delete team.readiness[role];
      team.phase = 'awaiting_ready';
      return;
    }
    if (name === 'report_ready' || name === 'report_fix_ready') return reportReady(team, role, tasks, name, args, notify);
    if (!team.permissions.reviews) throw new Error('本次未授权开发端发起独立审查');
    if (name === 'accept_fix') {
      const defect = team.defects[args.defectId];
      if (team.phase !== 'rework' || !team.permissions.repairs || defect?.state !== 'fixing' || !defect.targets.includes(role) ||
          defect.before[role].version !== args.version || defect.accepted.includes(role)) throw new Error('无匹配的本端返修授权');
      defect.accepted.push(role);
      defect.history.push({ role, state: 'accepted', version: args.version });
    } else if (name === 'complete_review') checkReview(team, role, args);
    else if (name !== 'review_blocked') throw new Error('仅限 Quality 操作');
    const result = teamTransition(team, role, name, args);
    if (result.status === 'held') notify('architect', `${role} 独立审查已达上限，请核对阻塞。`);
    return result;
  }
  if (role !== 'quality' || !team.permissions.enabled) throw new Error('仅已获验收授权的 Quality 可执行');
  if (name === 'service_blocked') {
    checkRound(team, tasks, args, team.phase === 'ready' ? 'ready' : 'accepting');
    if (!tasks[args.serviceRole]) throw new Error('未绑定的运行依赖请升级架构师');
    finishRound(team, { result: 'unverified', reason: args.reason });
    delete team.readiness[args.serviceRole];
    team.phase = 'awaiting_ready';
    notify(args.serviceRole, '服务异常，核对记录并恢复原受审版本后重新 report_ready；本通知不授权代码修改。');
    return;
  }
  if (name === 'begin_acceptance') {
    const round = checkRound(team, tasks, args, 'ready');
    if (args.environment !== team.permissions.environment) throw new Error('测试环境不在本次授权范围');
    round.deployment = args.deployment;
    round.preflight = args.evidence;
    round.batches = Object.values(tasks).map(({ key, candidate }) => ({ key, candidate,
      ...prepareBatch(workspace, key, { candidate, deployment: args.deployment, team: { id: team.id, round: round.id } }, verificationContext) }));
    team.phase = 'accepting';
    const regression = [];
    for (const defect of Object.values(team.defects)) {
      if (defect.state !== 'ready_for_retest') continue;
      defect.state = 'retesting';
      regression.push({ defectId: defect.defectId, caseId: defect.caseId, targets: defect.targets });
    }
    if (regression.length) round.regression = { priority: regression, requireAllCases: true };
    return;
  }
  if (name === 'assign_fix') return diagnose(team, tasks, args, notify);
  if (name === 'report_defect') {
    const round = checkRound(team, tasks, args, 'accepting');
    const batch = summarize(round, args.run);
    const failure = batch.exceptions.find(item => item.id === args.caseId && item.result === 'failed');
    if (!failure) throw new Error('仅可登记本轮真实失败的用例');
    const defectId = identifier(args.defectId, 'defectId');
    const old = Object.values(team.defects).find(item => item.caseId === args.caseId && item.state === 'retesting');
    if (old ? old.defectId !== defectId : defectId in team.defects) throw new Error('请核实缺陷 ID，同一失败用例沿用原编号');
    const defect = old ?? { defectId, caseId: args.caseId, attempts: 0, history: [] };
    defect.history.push({ ...args, failure, state: 'open' });
    team.defects[defectId] = defect;
    finishRound(team, { result: 'failed', defectId });
    if (!team.permissions.repairs || defect.attempts >= team.permissions.limit) {
      team.phase = defect.state = 'blocked';
      notify('architect', `${defectId} 未获自动诊断返修授权或已达上限，请决策。`);
    } else {
      team.phase = defect.state = 'diagnosing';
      return { diagnosis: { access: 'read-only', defectId, caseId: args.caseId, report: batch.report,
        instruction: 'Quality 按 diagnosis.md 派独立只读 Diagnosis；核实跨仓根因、证据和责任端，不修改、不派修。' } };
    }
    return;
  }
  if (name !== 'report_acceptance') throw new Error('此操作仅限工程会话');
  const round = checkRound(team, tasks, args, team.phase === 'ready' && args.result === 'unverified' ? 'ready' : 'accepting');
  const reports = (round.batches ?? []).map(batch => summarize(round, batch.run));
  if (args.result === 'passed' && (!reports.length || reports.some(item => item.result !== 'passed') ||
      Object.values(team.defects).some(item => item.state !== 'retesting' && item.state !== 'closed'))) throw new Error('必须通过本轮所有真实 E2E 批次');
  if (args.result === 'failed' && !reports.some(item => item.result === 'failed')) throw new Error('缺少本轮失败批次');
  team.acceptance = { result: args.result, evidence: args.evidence, reports, combination: round.combination };
  if (args.result === 'passed') {
    for (const defect of Object.values(team.defects)) {
      defect.state = 'closed';
      defect.history.push({ state: 'closed', round: round.id });
    }
    team.phase = 'completed';
  } else team.phase = 'blocked';
  finishRound(team, args.result);
  notify('architect', `Quality 验收 ${args.result}，请逐端复核报告并登记 verify。`);
}
