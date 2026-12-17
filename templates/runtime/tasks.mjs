import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { digest, encode, json, read, safePath, write } from './workspace-files.mjs';
import { detailedTask, findTask, loadLedger, migrateLedger, timeline, updateTask } from './task-store.mjs';
import { advance, deliveryReport, extendReview, implementationSession, nextStep, recordReview, taskSessions } from './task-flow.mjs';
import { configuredMode } from './sessions.mjs';
import { canonicalKey, handoffInputs, integrationIssue, taskDocuments, validDirectoryId } from './task-spec.mjs';
import { auditSpec } from './spec-audit.mjs';
import { splitReview } from './task-split.mjs';
import { checkCoverage, checkStep, coverageReceipt, pendingInput, readiness, specificationSnapshot, taskPlan } from './task-coverage.mjs';
import { briefReport, checkpoint, deliveryDocument, linkDelivery, pendingRequirements, progressReport, requirements, saveRequirements } from './task-progress.mjs';
import { acceptanceGate, checkStage, discover, needsImplementation, parkStage, planStage, takeStage } from './task-stages.mjs';
import { syncIssue } from './github-issues.mjs';
import { issueDetails, issueText } from './issue-summary.mjs';
import { listChanges } from './database-mcp/local-changes.mjs';
import { taskIssues } from './registry/issues.mjs';
import { issueSettings, parseWorkflow, savedProvider, workflowPath, workflowPlan } from './workflow.mjs';
import { dispatchScope } from './ux-review.mjs';
import { verifyAnswer } from './design-answer.mjs';
import { documentLocations, roleConstraints } from './docs.mjs';
import { systemEnv } from './system-env.mjs';
import { commandHelp, guideTask, leanOutput, taskView } from './task-cli.mjs';
import { prepareTask, startReceipt } from './task-prepare.mjs';
import { batchSummary, prepareBatch, recordCase } from './task-e2e.mjs';
import { bindRoom, requireRoom, roomProgress } from './orca-room.mjs';
import { checkTaskRole, notifyBot, orcaCaller, requireRole } from './orca-access.mjs';
import { botRoute, chatTitle } from './orca-chat.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const approvalFlags = ['basis', 'return-to', 'needs', 'integration', 'at', 'tier', 'agent', 'review-extension', 'scope', 'defer'];
const reviewFlags = ['dual', 'host', 'agent', 'model', 'effort', 'models'];
const progressStages = ['implementation', 'test', 'review'];
const taskStatuses = ['approved', 'claimed', 'sent', 'accepted', 'working', 'held', 'delivered', 'canceled'];
const reportCommands = new Set(['finalize', 'checkpoint', 'resume']);
const briefCommands = new Set([...reportCommands, 'context', 'handoff', 'list', 'dispatch', 'begin', 'complete', 'approve', 'claim', 'sent', 'receipt',
  'accept', 'start', 'progress', 'deliver', 'verify', 'merged', 'follow', 'hold', 'transfer', 'cancel', 'use', 'release', 'cleanup', 'removed', 'retain', 'park', 'takeover']);
const commands = {
  intake: ['role', 'session', 'if-revision', 'pending', 'if-pending', 'revision', 'target-branch', ...reviewFlags],
  pending: [], checkpoint: ['apply', 'if-revision', 'notes-file'], resume: [], issue: ['repo', 'apply', 'close', 'compact', 'if-revision'],
  discover: ['query'], park: ['at', 'actor', 'source', 'limits', 'evidence'], takeover: ['at', 'actor', 'basis', 'return-to', 'item', 'evidence'],
  notify: [],
  room: ['apply', 'report', 'if-revision'],
  list: ['requirement', 'role', 'status', 'active'], history: ['task', 'stage', 'since-version'],
  split: ['return-to', 'id', 'via'],
  audit: [], check: ['draft', 'session', 'if-revision'], summary: ['target-branch'], context: ['target-branch', 'view', ...reviewFlags], handoff: ['revision'], migrate: [], approve: approvalFlags,
  prepare: ['for', 'revision', 'scope', 'tests', 'checkout', 'base', 'input', ...reviewFlags],
  dispatch: [...approvalFlags, 'actor'], begin: ['at', 'actor', 'claim-id', 'tree', 'tree-evidence', 'worker', 'evidence', 'receipt'],
  complete: ['at', 'actor', 'evidence', 'revision', 'tests', 'standards', 'spec', 'reviewer', 'resolved', 'unchecked', 'dry-run', ...reviewFlags], finalize: [],
  claim: ['at', 'actor'], sent: ['at', 'actor', 'claim-id', 'evidence', 'chat'],
  accept: ['at', 'actor', 'claim-id'], start: ['at', 'actor', 'claim-id', 'evidence'], receipt: ['at', 'actor', 'claim-id', 'evidence'],
  progress: ['at', 'actor', 'evidence', 'tree', 'stage', 'agent', 'contract', 'revision', 'blocker', 'resolved'], deliver: ['at', 'actor', 'evidence'],
  'e2e-prepare': ['candidate', 'deployment', 'target-branch'], 'e2e-record': ['id', 'result', 'observed', 'real', 'evidence'], 'e2e-summary': ['cases'],
  verify: ['at', 'actor', 'candidate', 'result', 'evidence', 'target-branch', 'agent', 'run'], merged: ['at', 'actor', 'evidence'],
  cancel: ['at', 'evidence'], hold: ['at', 'evidence', 'reason', 'withdraw-contract'], follow: ['return-to'], transfer: ['at', 'actor', 'evidence'],
  'design-hold': ['at', 'revision', 'question', 'option', 'recommendation', 'impact'],
  'design-answer': ['at', 'id', 'revision', 'via'],
  use: ['at', 'actor'], release: ['at', 'actor'],
  cleanup: ['at', 'actor', 'evidence'], removed: ['at', 'actor', 'evidence'], retain: ['at', 'actor', 'evidence'],
};
const required = (value, label) => {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim()) throw new Error(`需要 ${label}`);
  return value;
};

function taskKey(tasks, key) {
  if (!/^(frontend|backend)\/[^\s/].*$/u.test(required(key, '责任端/任务引用'))) throw new Error('任务键格式：frontend/<引用> 或 backend/<引用>');
  return findTask(tasks, key)?.key ?? canonicalKey(key);
}

function selectTasks(tasks, ref, { requirement, role, status, active }) {
  const key = ref === undefined ? undefined : taskKey(tasks, ref);
  if (requirement !== undefined && !validDirectoryId(requirement)) throw new Error('--requirement 需要单段需求 ID');
  if (role !== undefined && !['frontend', 'backend'].includes(role)) throw new Error('--role 使用 frontend 或 backend');
  if (status !== undefined && !taskStatuses.includes(status)) throw new Error('--status 使用 ' + taskStatuses.join('|'));
  return tasks.filter(task => (!key || key === task.key) && (!role || task.key.startsWith(`${role}/`)) &&
    (!requirement || task.key.split('/')[1] === requirement) && (!status || task.status === status) &&
    (!active || !['delivered', 'canceled'].includes(task.status)));
}

function taskHistory(db, id, options) {
  required(id, '需求 ID，例如 ticket-claim');
  const { task, stage, 'since-version': since } = options;
  const key = task === undefined ? undefined : taskKey(db.tasks, task);
  if (key && key.split('/')[1] !== id) throw new Error('指定任务不属于此需求');
  if (stage !== undefined && !progressStages.includes(stage)) throw new Error('--stage 使用 ' + progressStages.join('|'));
  if (since !== undefined && (!/^\d+$/.test(since) || !Number.isSafeInteger(Number(since)))) throw new Error('--since-version 需要非负安全整数');
  return timeline(db, id, { key, stage, since: Number(since ?? 0) });
}

function blockers(tasks, refs, inputs) {
  if (!refs.length) return [];
  const verified = new Map();
  function delivered(key, versions) {
    const task = findTask(tasks, key);
    if (task?.status !== 'delivered' || needsImplementation(task) || (versions && versions[key] !== task.deliveryVersion)) return false;
    if (!verified.has(task)) {
      verified.set(task, false);
      const state = readiness(root, tasks, task);
      verified.set(task, !state?.issue && !pendingInput(state, 'development') && state?.contract?.current !== false &&
        task.needs.every(dep => delivered(dep, task.inputs)));
    }
    return verified.get(task);
  }
  return refs.filter(key => !delivered(key, inputs));
}

function inspect(tasks, task) {
  const constraints = task.history?.find(event => event.command === 'claim')?.roleConstraints;
  const state = readiness(root, tasks, task);
  return { ...task, ...(constraints && { roleConstraints: constraints }),
    ...(state && { readiness: state }),
    developmentBlockedBy: blockers(tasks, task.needs, task.inputs), integrationBlockedBy: blockers(tasks, task.integration) };
}

function readTarget(role, branch) {
  const repo = json(root, '.matt/workspace.json', {})[role]?.repo;
  if (typeof repo !== 'string' || !repo || /[\\/]/.test(repo) || repo === '.' || repo === '..') return null;
  try {
    const checkout = realpathSync(resolve(root, repo));
    const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], {
      cwd: checkout, env: systemEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }).trimEnd();
    if (dirname(checkout) !== realpathSync(root) || realpathSync(git('rev-parse', '--show-toplevel')) !== checkout) return null;
    const ref = branch ? `refs/heads/${branch}` : git('symbolic-ref', '--quiet', 'HEAD');
    if (!ref.startsWith('refs/heads/')) return null;
    const match = git('for-each-ref', '--format=%(refname)%09%(objectname)%09%(upstream)', '--', ref)
      .split('\n').map(line => line.split('\t')).find(([name]) => name === ref);
    if (!match) return null;
    const [, sha, upstreamRef] = match;
    const upstream = upstreamRef || null;
    let upstreamSha = null;
    if (upstream) {
      try { upstreamSha = git('rev-parse', '--verify', '--end-of-options', `${upstream}^{commit}`); }
      catch { return { branch: ref.slice('refs/heads/'.length), sha, upstream, upstreamSha: null }; }
    }
    return { branch: ref.slice('refs/heads/'.length), sha, upstream, upstreamSha };
  } catch { return null; }
}

function targetReader(flags = []) {
  const selected = new Map();
  for (const value of flags) {
    const match = /^(frontend|backend)=(.+)$/u.exec(value);
    if (!match || selected.has(match[1])) throw new Error('目标分支使用 --target-branch frontend=<分支> 或 backend=<分支>，每端一次');
    selected.set(match[1], required(match[2], '目标分支'));
  }
  const cache = new Map();
  return task => {
    const roles = [...new Set([task.key, ...task.integration].map(key => key.split('/')[0]))].sort();
    if ([...selected.keys()].some(role => !roles.includes(role))) throw new Error('目标分支必须属于本次验收的组合');
    return Object.fromEntries(roles.map(role => {
      const branch = selected.get(role) ?? task.verification?.targets?.[role]?.branch;
      const key = JSON.stringify([role, branch]);
      if (!cache.has(key)) cache.set(key, readTarget(role, branch));
      return [role, cache.get(key) ?? (branch ? { branch, sha: null } : null)];
    }));
  };
}

function summary(tasks, task, targetsFor) {
  const { developmentBlockedBy, integrationBlockedBy, readiness: state } = inspect(tasks, task);
  let issue = integrationIssue(root, task);
  const pair = task.integration.map(key => [key, findTask(tasks, key)?.deliveryVersion ?? null]);
  const inputs = [task.key, task.deliveryVersion, pair, developmentBlockedBy, integrationBlockedBy];
  for (const member of [task, ...task.integration.map(key => findTask(tasks, key))]) {
    if (!member?.coverage) continue;
    const checks = member === task ? state : readiness(root, tasks, member);
    inputs.push([member.key, checks]);
    const missing = checks.dependencies.find(input => !input.ready);
    if (checks.issue) issue ??= `${member.key}：${checks.issue}`;
    if (missing) issue ??= `${member.key}：${missing.phase} 所需能力未就绪：${missing.name}`;
    if (member.status === 'delivered' && checks.contract?.current === false) issue ??= `${member.key}：交付契约已失效，需核实后返修`;
  }
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const targets = task.status === 'delivered' ? targetsFor(task) : null;
  const candidate = targets ? hash([...inputs, targets]) : null;
  let acceptance = task.verification?.result ?? 'unrecorded';
  if (task.verification) {
    const legacyNonPass = !task.verification.targets && acceptance !== 'passed';
    if ((issue && acceptance === 'passed') || task.verification.candidate !== (legacyNonPass && targets ? hash(inputs) : candidate)) acceptance = 'stale';
  }
  return {
    key: task.key, ...(task.tier && { tier: task.tier }), stagePlan: task.stagePlan, parked: task.parked, implementation: task.status, reviewRequester: task.owner ?? null, candidate, targets,
    deliveryEvidence: candidate ? task.deliveryEvidence ?? task.history?.findLast(event => event.command === 'deliver')?.evidence ?? null : null,
    developmentBlockedBy, integrationBlockedBy, ...(state && { readiness: state }), ...(issue && { integrationIssue: issue }), acceptance, acceptanceEvidence: task.verification?.evidence ?? null,
    merge: task.mergeEvidence ? 'merged' : 'unrecorded', mergeEvidence: task.mergeEvidence ?? null,
  };
}

function checkScope(task) {
  if (['approved', 'claimed', 'sent', 'accepted'].includes(task.status)) {
    try { dispatchScope(root, task.key, task.ux, false, undefined, task.tier); }
    catch (error) { return error.message; }
  }
}

function openingStep(mode, worker) {
  if (worker) return { action: 'begin', hint: '用 begin 续接原 worker 和原树，核实并登记续接回执，不另行开工' };
  if (mode === 'worker') return { action: 'begin', hint: '用 begin 接单，按配置核实并登记工作树，准备并启动实现 worker，核实并登记启动回执；主会话不代写' };
  const choice = mode === 'direct' ? '仅由本会话 start' : '默认由本会话 start，复杂或并行任务可在开工前改用 begin 委派并登记真实启动回执';
  return { action: 'start', hint: `${choice}；按配置核实并登记工作树后开始实现、自测` };
}

function downstream(caller, key, recheck = false) {
  const db = loadLedger();
  const { tasks } = db;
  const source = findTask(tasks, key);
  const [role, requirement] = key.split('/');
  if (!caller || !source?.owner) throw new Error('请从当前任务的 Orca 责任端复核通知');
  checkTaskRole(caller, 'begin', role, source.owner);
  const notifications = [];
  function send(target, subject, body, revision, owner) {
    try { notifications.push(notifyBot(root, caller, target, subject, body, revision, requirement, owner)); }
    catch (error) { notifications.push({ role: target, status: 'blocked', detail: error.message }); }
  }
  const delivered = source.status === 'delivered' && !needsImplementation(source);
  const published = role === 'backend' && source.contract && readiness(root, tasks, source)?.contract?.current;
  if (!delivered && !published) return notifications;
  const e2e = parseWorkflow(read(root, workflowPath)).e2e;
  const targetsFor = targetReader();
  const groups = new Map();
  for (const task of tasks) {
    const [target, id] = task.key.split('/');
    if (id !== requirement) continue;
    const related = task.key === key || [...task.integration, ...task.needs].some(dep => canonicalKey(dep) === canonicalKey(key));
    if (!related) continue;
    const resume = recheck && task.status === 'claimed';
    if ((task.status === 'approved' || resume) && target !== role) {
      const state = inspect(tasks, task);
      if (nextStep(state, { scopeIssue: checkScope(task) }).action !== (resume ? 'confirm-dispatch' : 'claim')) continue;
      if (!task.needs.some(dep => canonicalKey(dep) === canonicalKey(key)) && !state.readiness?.contract?.published) continue;
      const { history } = detailedTask(db, task);
      const mode = executorMode(target, history);
      const step = openingStep(mode, latestReceipts(history, 'orca').worker);
      const receipt = history.findLast(event => event.command === 'claim');
      if (resume && receipt?.receiver !== target) continue;
      const action = resume ? '已认领，待开工。核对原 claimId 和会话回执，按最新 next 续接' : '仍待认领时按原键 claim --guide，已有认领则核对原会话及回执，按最新 next 续接';
      const body = `${key} 已就绪。请接手已批准的 ${task.key} v${task.version} 并继续开发。先用 intake ${task.key} --guide 核对当前批准、版本和依赖；${action}，不重复认领或启动。${mode} 模式：${step.hint}。不得仅认领或接单就结束本轮；受阻或回执不明时报告原因。`;
      send(target, `${resume ? '待开工' : '依赖就绪'} · ${task.key}`, body, resume ? ['resume', task.key, task.claimId] : ['ready', task.key, task.version], resume ? task.dispatcher : task.owner);
    }
    if (!delivered || !e2e.enabled || task.tier === 'fast' || task.status !== 'delivered') continue;
    const outcome = summary(tasks, task, targetsFor);
    const group = JSON.stringify([task.key, ...task.integration].map(canonicalKey).sort());
    if (!groups.has(group)) groups.set(group, { candidates: [], combination: [] });
    const { candidates, combination } = groups.get(group);
    combination.push([task.key, outcome.candidate]);
    if (nextStep({ ...task, ...outcome }, { ...outcome, e2e }).action === 'verify' &&
        Object.values(outcome.targets).every(target => target?.sha && (!target.upstream || target.upstreamSha))) candidates.push([task.key, outcome.candidate]);
  }
  for (const { candidates, combination } of groups.values()) {
    if (!candidates.length) continue;
    candidates.sort();
    send('quality', `组合验收 · ${requirement}`, `核对以下任务的 context --view verify、用例及真实版本后验收，按键登记 verify，失败直接联系责任端：${JSON.stringify(candidates)}`, ['verify', combination.sort()]);
  }
  return notifications;
}

function taskState(db, ref, options, workflow, layout) {
  const key = taskKey(db.tasks, ref);
  const task = findTask(db.tasks, key);
  if (!task) throw new Error(`任务未登记：${key}，请用 list 核对已有派单`);
  return currentState(db.tasks, detailedTask(db, task), options, workflow, layout);
}

function currentState(tasks, task, options, workflow, layout) {
  const { history, designDecisions, verification, ...current } = inspect(tasks, task);
  const outcome = task.status === 'delivered' ? summary(tasks, task, targetReader(options['target-branch'])) : {};
  const { e2e } = workflow ?? parseWorkflow(read(root, workflowPath));
  const scopeIssue = checkScope(task);
  const state = { ...current, ...outcome, documents: taskDocuments(root, task.key, layout),
    next: nextStep(current, { ...outcome, e2e, scopeIssue }) };
  return { state, history, e2e };
}

function latestReceipts(history, host) {
  const receipt = history.findLast(event => event.evidence);
  const start = host === 'orca'
    ? history.findLast(event => ['transfer', 'park', 'takeover'].includes(event.command) || (event.command === 'start' && event.worker))
    : history.findLast(event => ['start', 'approve'].includes(event.command));
  return { worker: start?.worker ?? null,
    lastReceipt: receipt ? { command: receipt.command, time: receipt.time, evidence: receipt.evidence } : null };
}

function executorMode(role, history) {
  const previous = history.findLast(event => ['accept', 'start', 'transfer', 'park', 'takeover'].includes(event.command));
  if (previous?.command === 'accept') return 'worker';
  if (previous?.command === 'start') return previous.worker ? 'worker' : 'direct';
  return configuredMode(role);
}

function checkExecutor(task, command, options) {
  if (command === 'start' && task.status === 'accepted') throw new Error('已选择委派，请用 begin 登记实际 worker 和启动回执');
  const mode = executorMode(task.key.split('/')[0], task.history);
  const { worker } = latestReceipts(task.history, 'orca');
  if (worker) {
    if (command === 'start' || options.worker !== undefined && options.worker !== worker) throw new Error('返修请用 begin 续接原 worker');
  } else if (mode === 'worker' && command === 'start') {
    throw new Error('本单必须委派实现 worker，请用 begin 接单，不可直接 start');
  } else if (mode === 'direct' && command !== 'start') {
    throw new Error('本单仅可由主会话直接 start，返修沿用原主会话，不可委派实现 worker');
  }
}

function receivingStep(task, role, e2eEnabled, worker, mode) {
  if (!task.key.startsWith(`${role}/`)) return;
  if (task.next.action === 'claim') task.next.hint = '核实本端批准与依赖后 claim --guide，按回执继续开工，不向自己派单';
  if (['confirm-dispatch', 'begin'].includes(task.next.action)) {
    task.next = openingStep(mode, worker);
    task.next.hint = `待开工：核对 claimId 后${task.next.hint}。受阻时报告原因`;
  }
  if (task.next.action === 'verify') {
    if (e2eEnabled && task.tier !== 'fast') task.next = { action: 'wait-owner', hint: '由 quality Bot 登记验收状态' };
    else task.next.actor = task.owner;
  }
}

function context(db, ref, options) {
  const { state, history, e2e } = taskState(db, ref, options);
  const role = state.key.split('/')[0];
  const caller = orcaCaller(root, { preview: !options.view || options.view === 'verify' });
  if (caller) options.host = 'orca';
  if (options.view && options.view !== 'verify' && caller) checkTaskRole(caller, 'begin', role, state.owner);
  const receipts = latestReceipts(history, options.host);
  const otherRole = caller && (caller.role !== role || state.owner && ![caller.actor, process.env.ORCA_AGENT_SESSION_ID].includes(state.owner));
  if (options.host === 'orca' && !otherRole) {
    options.implementationMode = executorMode(role, history);
    if (caller || state.status === 'sent' || options.view === 'worker') {
      receivingStep(state, role, e2e.enabled, receipts.worker, options.implementationMode);
    }
    if (options.view === 'worker' && !receipts.worker) {
      if (state.status === 'working') throw new Error('主会话已开工，不可重复派 worker');
      if (state.next.action === 'start' && options.implementationMode === 'auto') state.next = { action: 'begin', hint: '仅在确需委派时接单，再准备 worker' };
    }
  }
  if (otherRole && state.next.action === 'verify') {
    const verifier = e2e.enabled && state.tier !== 'fast' ? 'quality' : role;
    if (caller.role === 'quality' && verifier === 'quality') state.next.actor = caller.actor;
    else state.next = { action: 'wait-owner', hint: `由 ${verifier} Bot 原执行会话登记验收状态` };
  }
  const sessions = options.view === 'verify' || otherRole ? {} : taskSessions(state, options, receipts.worker);
  if (otherRole && (['begin', 'record-tree', 'record-start', 'publish-contract', 'confirm-contract', 'complete', 'deliver'].includes(state.next.action) ||
      caller.role !== 'architect' && ['claim', 'confirm-dispatch'].includes(state.next.action))) {
    state.next = { action: 'wait-owner', hint: `由 ${role} Bot 在本端执行，请核实原消息和回执，不代开工或派审` };
  }
  return { ...state, ...sessions, e2e: { enabled: e2e.enabled, provider: savedProvider(e2e) }, ...receipts };
}

function intake(ref, options, lean) {
  const caller = orcaCaller(root, { preview: true });
  if (caller) options.host ??= 'orca';
  const { session, host, 'if-revision': previous } = options;
  const role = required(options.role ?? ref?.split('/')[0], '--role 角色');
  if (host !== undefined && host !== 'orca') throw new Error('--host 仅支持 orca');
  if (ref !== undefined && !ref.startsWith(`${role}/`)) throw new Error('接单角色必须与任务责任端一致');
  requireRole(caller, role);
  if (!ref && options.revision !== undefined) throw new Error('交接修订需要已有任务键');
  if (options['if-pending'] !== undefined && (!session || !options.pending)) throw new Error('--if-pending 需要 --pending 和 --session');
  if (!ref && (options.dual || options.model !== undefined || options.agent !== undefined || options.effort !== undefined || options['target-branch'])) throw new Error('派审和目标分支选项需要已有任务键');
  if (previous !== undefined || session !== undefined) required(session, '--session 当前会话标识');
  if (previous !== undefined && !/^[a-f0-9]{64}$/.test(previous)) throw new Error('--if-revision 需要上次的 environmentRevision');
  const manifest = json(root, '.matt/manifest.json');
  const workspace = json(root, '.matt/workspace.json');
  const layout = documentLocations(root, workspace);
  if (layout.status === 'ambiguous') throw new Error('共享文档目录有歧义，请先用 matt docs 选择 --owner');
  const workflow = parseWorkflow(read(root, workflowPath));
  const db = ref || options.pending ? loadLedger() : null;
  const environment = { documents: layout, plan: workflowPlan(root, workspace, workflow) };
  let task;
  if (ref !== undefined) {
    const { state, history } = taskState(db, ref, options, workflow, layout);
    const receipts = latestReceipts(history, host);
    if (host === 'orca') {
      options.implementationMode = executorMode(role, history);
      receivingStep(state, role, workflow.e2e.enabled, receipts.worker, options.implementationMode);
    }
    if (options.revision !== undefined) state.handoffRevision = handoff(state, options.revision).handoffRevision;
    const { roleConstraints: pinned, documents, ...live } = state;
    const claimed = history.some(event => event.command === 'claim');
    environment.roleConstraints = claimed ? pinned ?? null : roleConstraints(root, role, layout);
    Object.assign(environment, taskSessions(state, options, receipts.worker));
    task = { ...live, documents: documents && { folder: documents.folder, files: documents.files }, ...receipts };
  } else {
    environment.roleConstraints = roleConstraints(root, role, layout);
    if (['frontend', 'backend'].includes(role) || host === 'orca' && ['architect', 'ux', 'quality'].includes(role)) {
      environment.session = implementationSession(role, options);
    }
  }
  const environmentRevision = digest(JSON.stringify([manifest.version, workspace, workflow, role, host, session, task?.key, environment, ...lean ? ['lean'] : []]));
  const reused = previous === environmentRevision;
  if (lean && reused && task?.documents) task.documents.specs = layout.specs;
  const result = { role, environmentRevision, reused, environment: reused ? undefined : environment, task };
  if (options.pending) {
    if (session) Object.assign(result, pendingRequirements(root, db.tasks, { role, environmentRevision, previous: options['if-pending'] }));
    else result.pending = pendingRequirements(root, db.tasks);
  }
  return result;
}

function handoff(task, revision) {
  if (!task.claimId || !['claimed', 'sent', 'accepted', 'working'].includes(task.status)) throw new Error('需要当前有效的认领，先用 context 核对状态');
  if (!task.roleConstraints) throw new Error('旧单缺少首次认领约束，沿用原交接约定');
  const [, id, code] = task.key.split('/');
  const cardRecord = !code && task.documents?.files.task && !task.documents.files.shared && !task.documents.files.delivery
    ? requirements(root).find(record => record.id === id) : undefined;
  const { packet, handoffRevision } = handoffInputs(task, cardRecord);
  if (revision !== undefined && revision !== handoffRevision) throw new Error('交接修订已变化，请核对认领、约束和获批规格后重新交接');
  if (task.status === 'working') dispatchScope(root, task.key, task.ux, false, undefined, task.tier);
  if (['resolve-scope', 'wait-development', 'wait-contract'].includes(task.next.action)) throw new Error(task.next.hint);
  const reference = { ...briefTask(task), handoffRevision };
  if (revision === undefined) return reference;
  return { ...packet, ...reference, readiness: task.readiness, returns: task.returns };
}

function verificationContext(key, branches) {
  const { state, e2e } = taskState(loadLedger(), key, { 'target-branch': branches });
  return { ...state, e2e: { enabled: e2e.enabled, provider: savedProvider(e2e) } };
}

function recordOutcome(tasks, task, command, options) {
  if (task.status !== 'delivered' || !options.actor || (!options.orcaRole && options.actor !== task.dispatcher)) throw new Error('由本单派发会话在本端交付后登记实际结果');
  if (options.orcaRole && options.orcaRole !== 'quality' && options.actor !== task.owner) throw new Error('由本端原执行会话登记交付后的结果');
  if (options.orcaRole && command === 'verify' && !json(root, workflowPath).e2e.enabled && options.result !== 'not-run') throw new Error('E2E 关闭时责任端只可登记 not-run');
  const evidence = required(options.evidence, '固定版本、结果及其回执引用');
  if (command === 'merged') {
    task.mergeEvidence = evidence;
    return;
  }
  const result = options.result;
  if (!['passed', 'failed', 'unverified', 'not-run'].includes(result)) throw new Error('验收结果使用 passed、failed、unverified 或 not-run');
  const { candidate, targets, developmentBlockedBy, integrationBlockedBy, integrationIssue } = summary(tasks, task, targetReader(options['target-branch']));
  if (options.candidate !== candidate) throw new Error('请按实际受验版本核对组合，保留原回执并在换版后复验');
  if (options.run !== undefined) {
    const batch = batchSummary(root, options.run, verificationContext);
    if (batch.key !== task.key || batch.candidate !== candidate || batch.result !== result) throw new Error('任务、候选或验收结果与 E2E 批次不符');
  }
  if (result === 'passed' && integrationIssue) throw new Error(integrationIssue);
  if (result === 'passed' && (developmentBlockedBy.length || integrationBlockedBy.length)) throw new Error('依赖未就绪，无法登记组合验收通过');
  if (result === 'passed') acceptanceGate(root, tasks, task.key.split('/')[1]);
  if (result === 'passed' && json(root, '.matt/workflow.json').e2e?.enabled !== true) throw new Error('E2E 已关闭，请记录实际验收结果');
  if (result === 'passed' && Object.values(targets).some(target => !target?.sha || (target.upstream && !target.upstreamSha))) {
    throw new Error('无法核实合并目标或其上游提交，请核对目标分支后复验');
  }
  task.verification = { result, evidence, candidate, targets, run: options.run };
}

function checkCycle(tasks, key, needs, visited = new Set()) {
  for (const ref of needs) {
    if (canonicalKey(ref) === canonicalKey(key)) throw new Error('开发依赖形成循环：' + key);
    const dep = findTask(tasks, ref);
    if (!dep || visited.has(dep)) continue;
    visited.add(dep);
    checkCycle(tasks, key, dep.needs, visited);
  }
}

function approve(tasks, task, key, options) {
  if (task && task.status !== 'held') throw new Error('已有任务请续接；修订批准前先 hold');
  if (!task && options.at !== undefined) throw new Error('待修订的原任务不存在');
  const basis = required(options.basis, '获批修订和确认来源，或局部修复授权');
  const origin = required(options['return-to'], '原会话');
  const resolveKeys = refs => [...new Set((refs ?? []).map(ref => taskKey(tasks, ref)))];
  const needs = resolveKeys(options.needs);
  const integration = resolveKeys(options.integration);
  const tier = options.tier ?? task?.tier;
  const tiers = ['fast', 'standard', 'full'];
  if (tier !== undefined && !tiers.includes(tier)) throw new Error('--tier 使用 fast、standard 或 full');
  if (task?.tier && tiers.indexOf(tier) < tiers.indexOf(task.tier)) throw new Error('已有任务不能降档');
  if (tier === 'standard' && key.split('/').length !== 2) throw new Error('普通单使用 责任端/需求ID，不分包');
  if (tier === 'fast' && [...needs, ...integration].some(dep => dep.split('/')[0] !== key.split('/')[0])) throw new Error('跨端任务至少使用 standard 档');
  checkCycle(tasks, key, needs);
  if (!task) {
    task = { key, version: 0, returns: [], history: [] };
    tasks.push(task);
  }
  if (!task.returns.includes(origin)) task.returns.push(origin);
  extendReview(task, options['review-extension']);
  Object.assign(task, { basis, needs, integration, status: 'approved' });
  if (tier) task.tier = tier;
  delete task.inputs;
  delete task.verification;
  delete task.mergeEvidence;
  delete task.dispatcher;
  delete task.claimId;
  return task;
}

function manageTree(task, command, options) {
  const actor = options.actor;
  if (command === 'use' || command === 'release') {
    required(actor, '使用该目录的任务、服务或会话');
    if (!task.tree) throw new Error('尚未绑定工作树');
    task.users ??= [];
    if (command === 'use' && !task.users.includes(actor)) task.users.push(actor);
    if (command === 'release') task.users = task.users.filter(user => user !== actor);
  } else if (command === 'cleanup') {
    if (!['delivered', 'canceled'].includes(task.status) || !task.tree || task.users?.length) throw new Error('尚无可清理的交付，或工作树仍被占用');
    required(options.evidence, '合入、干净状态、服务释放及清理授权的核对记录');
    task.cleanup = { state: 'pending', actor: required(actor, '清理会话') };
  } else if (command === 'removed' || command === 'retain') {
    if (task.cleanup?.state !== 'pending' || task.cleanup.actor !== actor) throw new Error('请由本次清理会话核对结果');
    required(options.evidence, '工作树清理回执或保留原因');
    if (command === 'removed') task.cleanup.state = 'removed';
    else delete task.cleanup;
  }
}

function dispatch(tasks, task, command, options) {
  const actor = options.actor;
  required(actor, '执行或派发会话 --actor');
  const recordingAcceptedTree = command === 'progress' && task.status === 'accepted' && options.tree !== undefined;
  const missing = blockers(tasks, task.needs, task.inputs);
  if (!recordingAcceptedTree && !['receipt', 'sent'].includes(command) && missing.length) throw new Error('开发依赖未交付或已换版：' + missing.join(', '));
  switch (command) {
    case 'claim': {
      if (task.status !== 'approved') throw new Error('任务已认领或暂停，请核对已有派单');
      task.dispatcher = actor;
      task.claimId = randomUUID();
      task.inputs = Object.fromEntries(task.needs.map(dep => [dep, findTask(tasks, dep).deliveryVersion]));
      task.status = 'claimed';
      break;
    }
    case 'sent':
    case 'receipt': {
      if (actor !== task.dispatcher || options['claim-id'] !== task.claimId) throw new Error('请核对本次派单及派发会话');
      required(options.evidence, '回执或结果不明的依据');
      if (command === 'sent' && task.status === 'claimed') task.status = 'sent';
      break;
    }
    case 'accept':
    case 'start': {
      const allowed = command === 'start' ? ['claimed', 'sent', 'accepted'] : ['claimed', 'sent'];
      if (!allowed.includes(task.status) || options['claim-id'] !== task.claimId || (task.owner && task.owner !== actor)) throw new Error('请核对派单，续接原执行会话，勿重复开工');
      if (command === 'start' && task.status === 'accepted') required(options.evidence, 'worker 实际启动回执');
      const role = task.key.split('/', 1)[0];
      const isolated = task.isolated ?? (json(root, '.matt/sessions.json').roles[role]?.worktree === true);
      if (!isolated && tasks.some(other => other !== task && other.key.startsWith(role + '/') && other.isolated === false && other.owner && !['delivered', 'canceled'].includes(other.status))) {
        throw new Error('共享 checkout 仍有写入任务，请等待交接');
      }
      task.isolated = isolated;
      task.owner = actor;
      task.status = command === 'accept' ? 'accepted' : 'working';
      break;
    }
    case 'progress':
    case 'deliver': {
      if (actor !== task.owner || (task.status !== 'working' && !recordingAcceptedTree)) throw new Error('当前会话未持有本任务');
      required(options.evidence, '阶段证据、交接引用或阻塞原因');
      if (options.tree !== undefined) {
        if (!task.isolated) throw new Error('共享 checkout 的路径记入交接证据，不能登记为可清理的隔离工作树');
        if (task.tree && task.tree !== options.tree) throw new Error('任务已绑定其他工作树，请核对原树');
        if (tasks.some(other => other !== task && other.tree === options.tree && other.cleanup?.state !== 'removed')) throw new Error('工作树已绑定到其他任务');
        task.tree = required(options.tree, '实际工作树标识');
      }
      if (command === 'deliver') {
        if (task.isolated && !task.tree) throw new Error('请先登记本次交付实际使用的隔离工作树');
        task.status = 'delivered';
        task.deliveryVersion = task.version + 1;
      }
      break;
    }
  }
}

function transition(tasks, command, key, options, receipt) {
  let task = tasks.find(item => item.key === key);
  const actor = options.actor;
  if (task && command !== 'follow' && String(task.version) !== options.at) throw new Error('任务已登记或版本已变化，请 list 核对负责人和回执');
  if (!task && command !== 'approve') throw new Error('缺少此任务的批准或明确修复授权记录');
  if (task?.status === 'canceled' && !['follow', 'receipt', 'release', 'cleanup', 'retain', 'removed'].includes(command)) throw new Error('任务已取消');
  if (task?.parked && !['takeover', 'follow', 'release', 'cleanup', 'removed', 'retain', 'cancel'].includes(command)) throw new Error('阶段已交接，请先核实 checkpoint 并 takeover，不续接旧会话');
  if (task?.cleanup && !['follow', 'receipt', 'removed', 'retain'].includes(command) && !(command === 'takeover' && task.cleanup.state === 'removed')) throw new Error('工作树正在清理或已移除，请先核对现场');
  if (task?.designDecision && !['design-answer', 'design-hold', 'cancel', 'follow', 'release', 'receipt'].includes(command)) throw new Error('待用户确认设计问题');
  if (['claim', 'sent', 'accept', 'start'].includes(command)) dispatchScope(root, key, task.ux, false, undefined, task.tier);
  if (options.stage !== undefined && !progressStages.includes(options.stage)) throw new Error('--stage 使用 implementation、test 或 review');
  if (options.reason !== undefined && !['rework', 'blocked'].includes(options.reason)) throw new Error('--reason 使用 rework 或 blocked');
  for (const agent of options.agent ?? []) required(agent, '实际 Agent 标识');
  if (command === 'park') {
    parkStage(root, task, options);
  } else if (command === 'takeover') {
    takeStage(root, tasks, task, options);
  } else if (command === 'design-hold') {
    if (!key.startsWith('frontend/') || (!task.designDecision && !['approved','claimed','sent','accepted','working'].includes(task.status))) throw new Error('需要正在开发或待派的前端任务');
    const choices = [...new Set((options.option ?? []).map(value => required(value, '可选择的答复')))];
    if (!choices.length || choices.some(value => /[\r\n]/.test(value))) throw new Error('需要单行 --option');
    const decision = { id: randomUUID(), revision: required(options.revision, '方案修订'), question: required(options.question, '原问题'),
      options: choices, recommendation: required(options.recommendation, '推荐及理由'), impact: required(options.impact, '受影响步骤'),
      origin: options.origin ?? task.returns[0], resumeStatus: task.designDecision?.resumeStatus ?? task.status };
    task.designDecision = decision;
    task.status = 'held';
  } else if (command === 'design-answer') {
    const decision = task.designDecision;
    if (!receipt || decision?.id !== options.id || decision.revision !== options.revision) throw new Error('待用户确认的方案已变化');
    (task.designDecisions ??= []).push({ ...decision, ...receipt });
    task.status = decision.resumeStatus;
    delete task.designDecision;
  } else if (command === 'approve') {
    const tier = options.tier ?? task?.tier;
    const { ux, integration } = dispatchScope(root, key, task?.ux, true, options['return-to'], tier);
    const plan = taskPlan(root, key, Boolean(task?.coverage));
    if (plan && tier !== 'full') throw new Error('启用场景覆盖的任务需要 --tier full');
    if (plan) integration.push(...plan.keys.filter(other => other !== canonicalKey(key)));
    if (integration.length) options = { ...options, integration: [...new Set([...integration, ...(options.integration ?? [])])] };
    task = approve(tasks, task, key, options);
    planStage(root, task, options, plan);
    if (plan) {
      if (task.coverage !== plan.scope) delete task.contract;
      task.coverage = plan.scope;
      options = { ...options, coverage: plan.scope };
    }
    if (ux) task.ux = ux;
    else delete task.ux;
  } else if (command === 'verify' || command === 'merged') {
    recordOutcome(tasks, task, command, options);
  } else if (command === 'follow') {
    const origin = required(options['return-to'], '返回会话');
    if (task.returns.includes(origin)) return task;
    task.returns.push(origin);
  } else if (['use', 'release', 'cleanup', 'removed', 'retain'].includes(command)) {
    manageTree(task, command, options);
  } else if (command === 'cancel') {
    required(options.evidence, '执行者已退出或从未启动及待处理操作的核对结果');
    task.status = 'canceled';
    delete task.designDecision;
  } else if (command === 'hold') {
    required(options.evidence, '暂停或返修依据');
    if (options['withdraw-contract'] !== undefined) {
      if (!key.startsWith('backend/') || options['withdraw-contract'] !== task.contract) throw new Error('仅可撤回后端已登记的契约摘要，请核对本单 contract');
      delete task.contract;
    }
    task.status = 'held';
  } else if (command === 'transfer') {
    if (task.status !== 'held' || !task.owner) throw new Error('交接执行者前需暂停已有执行任务');
    required(options.evidence, '原执行者停止写入的证据');
    task.owner = required(actor, '接替的执行会话');
  } else {
    if (command === 'deliver') checkStage(root, task, options.revision);
    if (['claim', 'accept', 'start', 'deliver'].includes(command) || options.contract !== undefined) {
      if (options.contract !== undefined && task.status !== 'working') throw new Error('开工后由执行方交接契约');
      checkStep(root, tasks, task, command, options);
    }
    dispatch(tasks, task, command, options);
  }
  const event = { command, ...options, time: new Date().toISOString() };
  recordReview(task, event);
  if (command === 'claim' && !task.history.some(prior => prior.command === 'claim')) {
    event.roleConstraints = roleConstraints(root, task.key.split('/')[0]);
  }
  task.version++;
  task.history.push(event);
  return task;
}

function requirementReport(db, id, records, document) {
  const targetsFor = targetReader();
  const report = deliveryReport(db.tasks, id, timeline(db, id), task => summary(db.tasks, task, targetsFor));
  if (document?.covered || report.tasks.some(task => task.readiness)) {
    try {
      const coverage = checkCoverage(root, id);
      const registered = new Set(report.tasks.map(task => canonicalKey(task.key)));
      report.coverage = { ...coverage, unregistered: coverage.packages.flatMap(plan => plan.keys).filter(key => !registered.has(key)) };
    } catch (error) { report.coverage = { issues: [error.message] }; }
  }
  report.progress = progressReport(report, document, records);
  return report;
}

function databaseProgress(id, tracker, list, endpoint) {
  if (!tracker.dbChanges?.enabled) return [];
  const config = { repositoryUrl: `https://github.com/${tracker.repository}`, database: tracker.dbChanges.database };
  const belongs = task => task.split('/')[0] === id;
  const local = listChanges(root).filter(item => belongs(item.task));
  const entries = [];
  if (local.length) {
    const issues = list(`${endpoint}?labels=db-change&state=all&sort=created&direction=asc&per_page=100`);
    const claims = taskIssues([issues], config).filter(item => belongs(item.task));
    for (const claim of claims) {
      const plan = local.find(item => item.task === claim.task);
      if (!plan || claims.some(other => other !== claim && !other.result && other.task === claim.task)) continue;
      if (plan.objects.slice().sort().join('\n') !== claim.objects.slice().sort().join('\n')) continue;
      entries.push({ claim, plan });
    }
  }
  for (const plan of local) if (!entries.some(item => item.plan === plan)) entries.push({ plan });
  const states = { planned: ['developing', '准备脚本'], approval: ['approval', '等待人工审批'], approved: ['developing', '已批准，待执行'],
    declined: ['blocked', '未批准'], executing: ['developing', '执行中'], uncertain: ['blocked', '执行结果待核实'],
    applied: ['done', '已执行'], reused: ['done', '已复用'], withdrawn: ['canceled', '已撤回'] };
  return entries.map(({ claim, plan }) => {
    const stage = claim?.result ?? (plan.state === 'planned' ? plan.approval ?? 'planned' : plan.state);
    const [status, result] = states[stage];
    return { number: claim?.number, author: claim?.authorId, task: claim?.task, database: claim?.database, status, result };
  });
}

function requirementAction(command, ref, values) {
  let id = required(ref, '需求 ID，例如 ticket-claim');
  if (command === 'finalize') {
    let document, records;
    try {
      records = requirements(root);
      document = validDirectoryId(id) ? deliveryDocument(root, id) : null;
    } catch (error) {
      const report = requirementReport(loadLedger(), id, [], null);
      report.progress = { ...report.progress, phase: '待核对交付记录', issue: error.message };
      return report;
    }
    return requirementReport(loadLedger(), id, records, document);
  }
  const records = requirements(root);
  let tracker;
  if (command === 'issue' || command === 'resume' && /^#\d+$/.test(id)) {
    tracker = issueSettings(parseWorkflow(read(root, workflowPath)).issueTracker);
    if (!tracker.enabled) throw new Error('未启用 GitHub Issues，使用本地需求 ID 续接');
    if (command === 'resume') {
      const matches = records.filter(item => item.issue?.repository === tracker.repository && `#${item.issue.number}` === id);
      if (matches.length !== 1) throw new Error('本项目没有唯一的工单绑定，请核对工单仓和原需求');
      id = matches[0].id;
    }
  }
  const document = validDirectoryId(id) ? deliveryDocument(root, id, values['notes-file']) : null;
  if (command === 'resume' && tracker && document?.token !== records.find(item => item.id === id)?.token) {
    throw new Error('当前规格与工单绑定不一致，请核对原交付文档及标识');
  }
  const db = loadLedger();
  const report = requirementReport(db, id, records, document);
  if (command === 'checkpoint') {
    const expected = values['if-revision'];
    if (expected !== undefined && !values.apply) throw new Error('确认预览修订需要 --apply');
    const keys = [...report.tasks.map(task => task.key), ...(report.coverage?.unregistered ?? []), `frontend/${id}`, `backend/${id}`];
    const snapshotIssues = new Set();
    const snapshot = specificationSnapshot(root, id, keys, snapshotIssues);
    if (snapshotIssues.size) report.progress.snapshotIssues = [...snapshotIssues];
    const previewRevision = digest(JSON.stringify([report, document, records.find(item => item.id === id), read(root, workflowPath), snapshot]));
    if (expected !== undefined && expected !== previewRevision) throw new Error('阶段预览已变化，请重新预览并确认');
    const settings = issueSettings(parseWorkflow(read(root, workflowPath)).issueTracker);
    const result = checkpoint(root, report, document, records, !!values.apply, settings.enabled);
    if (values.apply) return result;
    const { warnings } = auditSpec(root, id, db.tasks);
    return { ...report, ...result, previewRevision, ...(warnings.length && { warnings }) };
  }
  if (command === 'issue') {
    const record = records.find(item => item.id === id);
    if (!record || !checkpoint(root, report, document, records, false).current) throw new Error('请先核对并保存当前阶段 checkpoint --apply');
    if (values.compact && values.close) throw new Error('请单独迁移交付单');
    const details = issueDetails(document, report, timeline(db, id));
    const revision = digest(JSON.stringify([record, document, details, tracker]));
    if (values.apply && values.compact && values['if-revision'] !== revision) throw new Error('请核实旧交付记录、工单摘要和备份范围，再用 --compact --if-revision 确认迁移');
    const beforeWrite = () => {
      const latest = deliveryDocument(root, id);
      const ledger = loadLedger();
      const snapshot = requirementReport(ledger, id, records, latest);
      if (JSON.stringify(issueSettings(parseWorkflow(read(root, workflowPath)).issueTracker)) !== JSON.stringify(tracker) ||
          JSON.stringify(issueDetails(latest, snapshot, timeline(ledger, id))) !== JSON.stringify(details) ||
          !checkpoint(root, snapshot, latest, records, false).current) throw new Error('同步过程中配置或交付版本已变化，请重新核对');
    };
    const saveBinding = binding => {
      record.issue = binding;
      saveRequirements(root, records);
    };
    const database = (list, endpoint) => databaseProgress(id, tracker, list, endpoint);
    const { binding, ...result } = syncIssue(tracker, record, records, report.progress, { ...values, details, database, beforeWrite, saveBinding });
    if (values.compact) result.previewRevision = revision;
    if (binding) {
      saveBinding(binding);
      Object.assign(result, linkDelivery(root, document, records, record, values.compact, report.progress));
      if (record.syncPending) {
        delete record.syncPending;
        saveRequirements(root, records);
      }
    }
    return result;
  }
  if (command === 'resume') {
    if (!document && !report.tasks.length) throw new Error('找不到原需求，请核对需求 ID 和规格目录');
    const { e2e } = parseWorkflow(read(root, workflowPath));
    report.document = document && resolve(document.dir, document.name);
    report.steps = report.tasks.map(row => {
      const task = findTask(db.tasks, row.key);
      const step = nextStep({ ...task, ...row, cleanup: task.cleanup }, { ...row, e2e, scopeIssue: checkScope(task) });
      const unresolved = report.progress.pending.length || report.progress.integration.some(item => item.result !== 'real');
      if (unresolved && ['confirm-merge', 'finalize'].includes(step.action)) {
        return { key: row.key, version: row.version, action: 'resolve-pending', hint: '先核实本需求遗留事项和真实联调结果' };
      }
      return { key: row.key, version: row.version, ...step };
    });
  }
  return report;
}

function withLock(name, operation) {
  const lock = safePath(root, `.matt/private/${name}.lock`);
  mkdirSync(dirname(lock), { recursive: true });
  let fd;
  try { fd = openSync(lock, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(`派单记录正在写入，请 list 后重试；持续占用时核对 ${name}.lock 的 PID`);
    throw error;
  }
  try {
    writeFileSync(fd, String(process.pid));
    return operation();
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

function briefTask(task) {
  const { key, version, status, tier, claimId, dispatcher, owner, tree, developmentBlockedBy, integrationBlockedBy,
    integrationIssue, acceptance, merge, next } = task;
  return { key, version, status, tier, claimId, dispatcher, owner, tree, review: task.review, stagePlan: task.stagePlan, parked: task.parked, developmentBlockedBy, integrationBlockedBy,
    scopeIssue: task.readiness?.issue, integrationIssue, acceptance, merge, next, implementationMode: task.implementationMode, handoffRevision: task.handoffRevision, notifications: task.notifications, issueSync: task.issueSync };
}

const issueEvents = ['approve', 'dispatch', 'start', 'begin', 'progress', 'hold', 'design-hold', 'design-answer', 'complete', 'deliver', 'verify', 'cancel'];

function publishProgress(id, tracker) {
  const settings = issueSettings(parseWorkflow(read(root, workflowPath)).issueTracker);
  if (JSON.stringify(settings) !== JSON.stringify(tracker)) throw new Error('同步配置已变，请重新核对');
  withLock('tasks', () => requirementAction('checkpoint', id, { apply: true }));
  const records = requirements(root);
  const record = records.find(item => item.id === id);
  record.syncPending = true;
  saveRequirements(root, records);
  const { action, number, url, migrationRequired, unlinkedRequirements } = requirementAction('issue', id, { apply: true, repo: tracker.repository });
  return { action, number, url, migrationRequired, unlinkedRequirements };
}

export function autoSync(id) {
  try {
    const tracker = issueSettings(parseWorkflow(read(root, workflowPath)).issueTracker);
    if (!tracker.autoSync) return;
    if (!validDirectoryId(id)) throw new Error('请核实需求 ID');
    const queue = '.matt/private/issue-queue';
    const scope = digest(JSON.stringify(tracker));
    write(root, `${queue}/${randomUUID()}.json`, encode({ id, scope }), null, 0o600);
    return withLock('requirements', () => {
      const attempted = new Set();
      let result;
      for (let pass = 0; pass < 2; pass++) {
        const files = readdirSync(safePath(root, queue, { directory: true })).filter(name => /^[a-f0-9-]{36}\.json$/.test(name));
        const batches = new Map();
        for (const name of files) {
          const path = `${queue}/${name}`;
          const item = json(root, path);
          if (item.scope !== scope || !validDirectoryId(item.id) || attempted.has(item.id)) continue;
          if (!batches.has(item.id)) batches.set(item.id, []);
          batches.get(item.id).push(path);
        }
        if (!batches.size) break;
        for (const [requirement, paths] of batches) {
          try {
            const receipt = publishProgress(requirement, tracker);
            for (const path of paths) unlinkSync(safePath(root, path));
            if (requirement === id) result = receipt;
          } catch (error) {
            attempted.add(requirement);
            if (requirement === id) result = { action: 'pending', reason: error.message, retry: `checkpoint ${id} --apply` };
          }
        }
      }
      return result;
    });
  } catch (error) {
    return { action: 'pending', reason: error.message, retry: `checkpoint ${id} --apply` };
  }
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === '--help') return `tasks.mjs <命令> --help\n${Object.keys(commands).join(' ')}`;
  if (!Object.hasOwn(commands, command)) throw new Error('tasks.mjs ' + Object.keys(commands).join('|') + ' [责任端/任务引用] [选项]');
  const multiple = ['needs', 'integration', 'option', 'target-branch', 'reviewer', 'blocker', 'resolved', 'defer', 'item'];
  if (!commands[command].includes('host')) multiple.push('agent');
  const flags = commands[command].map(name => [name, { type: ['dual', 'apply', 'close', 'compact', 'active', 'pending', 'dry-run', 'real', 'cases', 'report', 'draft'].includes(name) ? 'boolean' : 'string', multiple: multiple.includes(name) }]);
  if (['progress', 'hold', 'complete', 'deliver', 'verify', 'cancel'].includes(command)) flags.push(['issue-summary', { type: 'string' }]);
  if (briefCommands.has(command)) flags.push(['brief', { type: 'boolean' }]);
  if (['intake', 'handoff', 'context', 'check', 'summary'].includes(command)) flags.push(['lean', { type: 'boolean' }]);
  if (['intake', 'context', 'dispatch', 'claim', 'begin', 'start'].includes(command)) flags.push(['guide', { type: 'boolean' }]);
  if (args.includes('--help')) return commandHelp(command, flags);
  const { positionals, values: { brief, lean, guide, ...values } } = parseArgs({ args, allowPositionals: true, options: Object.fromEntries(flags) });
  if (positionals.length > 1) throw new Error('每次操作仅接受一个任务键');
  if (brief && (lean || values.view)) throw new Error('--brief 不与 --lean 或 --view 混用');
  if (values['issue-summary'] !== undefined) values['issue-summary'] = issueText(values['issue-summary']);
  const result = execute(command, positionals, values, lean);
  if (!values['dry-run'] && issueEvents.includes(command)) result.issueSync = autoSync(result.key.split('/')[1]);
  if (command === 'checkpoint' && values.apply) result.issueSync = autoSync(positionals[0]);
  if (command === 'prepare' || command === 'room' || command.startsWith('e2e-') || values['dry-run']) return JSON.stringify(result);
  if (guide) guideTask(command === 'intake' ? result.task : result, values);
  if (values.view) return JSON.stringify(taskView(result, values.view));
  if (lean) return JSON.stringify(leanOutput(command, result));
  if (!brief) return encode(result).trimEnd();
  if (reportCommands.has(command)) return JSON.stringify(briefReport(result));
  return JSON.stringify(command === 'list' ? result.map(briefTask) : briefTask(result));
}

function execute(command, positionals, values, lean) {
  if (command === 'room') {
    const requirement = required(positionals[0], '需求 ID');
    if (values.report) {
      if (values.apply) throw new Error('--report 只读，不与 --apply 同用');
      const room = requireRoom(root, requirement);
      if (!room) throw new Error('请从已绑定的原群聊话题汇报');
      return roomProgress(room, requirementAction('finalize', requirement, {}), values['if-revision']);
    }
    if (values['if-revision'] !== undefined) throw new Error('--if-revision 需要 --report');
    const bind = () => bindRoom(root, requirement, loadLedger().tasks, values.apply);
    return values.apply ? withLock('tasks', bind) : bind();
  }
  if (command === 'e2e-prepare') {
    const caller = orcaCaller(root);
    requireRole(caller, 'quality');
    if (caller) {
      const key = taskKey(loadLedger().tasks, positionals[0]);
      const requirement = key.split('/')[1];
      const room = requireRoom(root, requirement, undefined, 'quality');
      if (!room) botRoute(root, requirement, caller.bound('quality').id).resolve(null, caller.actor);
    }
    return prepareBatch(root, positionals[0], values, verificationContext);
  }
  if (command === 'e2e-record') {
    requireRole(orcaCaller(root, { preview: true }), 'quality');
    return withLock('tasks', () => recordCase(root, positionals[0], values, verificationContext));
  }
  if (command === 'e2e-summary') return batchSummary(root, positionals[0], verificationContext, values.cases);
  if (command === 'intake') return intake(positionals[0], values, lean);
  if (command === 'split') {
    if (values['return-to'] !== undefined || values.id !== undefined) {
      const room = requireRoom(root, positionals[0], values['return-to'], 'architect');
      const caller = orcaCaller(root, { room, preview: true });
      requireRole(caller, 'architect');
      if (caller && values['return-to'] && values['return-to'] !== caller.actor) throw new Error('请从架构师当前提问会话确认拆分');
    }
    return splitReview(root, required(positionals[0], '需求 ID'), values);
  }
  if (command === 'audit') return auditSpec(root, required(positionals[0], '需求 ID'), loadLedger().tasks);
  if (command === 'check') {
    if (values.draft && (values.session !== undefined || values['if-revision'] !== undefined)) throw new Error('--draft 不生成或复用正式检查回执，请省略 --session 和 --if-revision');
    if (values.session !== undefined || values['if-revision'] !== undefined) required(values.session, '--session 当前会话标识');
    const report = checkCoverage(root, required(positionals[0], '需求 ID'), { draft: values.draft });
    if (report.issues.length) process.exitCode = 1;
    if (values.draft) return report;
    const result = values.session ? coverageReceipt(root, report, values.session, values['if-revision']) : report;
    const { warnings } = auditSpec(root, report.requirement, loadLedger().tasks);
    if (warnings.length) result.warnings = warnings;
    return result;
  }
  if (['context', 'prepare'].includes(command)) {
    if (values.host !== undefined && values.host !== 'orca') throw new Error('--host 仅支持 orca');
    const view = command === 'prepare' ? values.for : values.view;
    if (view !== undefined && view !== 'review' && ['agent', 'model', 'effort', 'dual'].some(flag => values[flag] !== undefined)) {
      throw new Error('任务工具、模型、强度和双审选项仅覆盖派审；临时指定实现工具请用 sessions.mjs');
    }
  }
  if (command === 'context') {
    if (values.view !== undefined && !['verify', 'worker', 'review'].includes(values.view)) throw new Error('--view 使用 verify|worker|review');
    return context(loadLedger(), positionals[0], values);
  }
  if (command === 'handoff') return handoff(taskState(loadLedger(), positionals[0], values).state, values.revision);
  if (command === 'prepare') {
    if (!['dispatch', 'worker', 'review'].includes(values.for)) throw new Error('--for 使用 dispatch|worker|review');
    const { state, history } = taskState(loadLedger(), positionals[0], values);
    const [role, requirement] = state.key.split('/');
    const room = requireRoom(root, requirement, state.returns[0]);
    const caller = orcaCaller(root, { room });
    if (caller) values.host = 'orca';
    if (values.for === 'dispatch') {
      requireRole(caller, 'architect');
      checkTaskRole(caller, 'dispatch', role, state.dispatcher);
    } else checkTaskRole(caller, 'begin', role, state.owner);
    const packet = handoff(state, required(values.revision, '--revision 本次交接修订'));
    const prepared = prepareTask(root, state, latestReceipts(history, values.host).worker, packet, values);
    if (values.for === 'dispatch') {
      if (room) {
        if (!room.members[role] || room.actor !== state.dispatcher) throw new Error('请由原派发会话核对本话题接单成员');
        prepared.recipientArgs = ['--to', `bot:${room.members[role].botId}`, '--type', 'handoff'];
      } else if (caller) {
        const botId = caller.bound(role).id;
        const route = botRoute(root, requirement, botId);
        const chat = route.resolve(state.owner);
        prepared.recipientArgs = ['--to', `bot:${botId}`, '--type', 'handoff', '--chat', chat, '--full', '--subject', chatTitle(root, requirement, role)];
        prepared.instruction += ' 此前只读咨询不授权开工，以本次正式交接为准。';
        if (chat === 'new' && route.previous) prepared.instruction += ' 原调查会话不可续接，派单正文须附已核实的调查结论。';
      }
    }
    return prepared;
  }
  if (command === 'complete' && values['dry-run']) {
    const db = loadLedger();
    const key = taskKey(db.tasks, positionals[0]);
    const caller = orcaCaller(root);
    checkTaskRole(caller, command, key.split('/')[0], values.actor);
    if (caller) values.host ??= 'orca';
    const tasks = db.tasks.map(task => task.key === key ? detailedTask(db, task) : task);
    const current = findTask(tasks, key);
    const { 'dry-run': dryRun, ...options } = values;
    advance(command, options, current, (action, next) => transition(tasks, action, key, next));
    return { dryRun, key, version: Number(values.at), revision: options.revision, checked: ['delivery', 'reviewers'], recorded: false };
  }
  if (command === 'history') return taskHistory(loadLedger(), positionals[0], values);
  if (command === 'discover') {
    if (positionals.length) throw new Error('discover 使用 --query <上游、能力或关键词>，省略查全部');
    return discover(root, loadLedger().tasks, values.query);
  }
  if (command === 'pending') {
    if (positionals.length) throw new Error('pending 读取本地待办索引，不需要任务键');
    return pendingRequirements(root, loadLedger().tasks);
  }
  if (reportCommands.has(command) || command === 'issue') {
    const action = () => requirementAction(command, positionals[0], values);
    if (!values.apply) return action();
    const room = requireRoom(root, positionals[0]);
    requireRole(orcaCaller(root, { room, preview: true }), 'frontend', 'backend');
    return withLock('requirements', () => command === 'checkpoint' ? withLock('tasks', action) : action());
  }
  if (command === 'list' || command === 'summary') {
    const db = loadLedger();
    const selected = selectTasks(db.tasks, positionals[0], values);
    if (command === 'summary') {
      if (values['target-branch']?.length && !positionals.length) throw new Error('指定合并目标时请提供任务键');
      const targetsFor = targetReader(values['target-branch']);
      return selected.map(task => summary(db.tasks, task, targetsFor));
    }
    return selected.map(task => inspect(db.tasks, positionals.length ? detailedTask(db, task) : task));
  }
  if (command === 'migrate' && positionals.length) throw new Error('migrate 迁移整个工作区，无需任务键');
  let receipt;
  if (command === 'design-answer') {
    const { tasks } = loadLedger();
    const key = taskKey(tasks, positionals[0]);
    const task = tasks.find(item => item.key === key);
    const decision = task?.designDecision;
    if (!decision || task.status !== 'held' || String(task.version) !== values.at || decision.id !== values.id || decision.revision !== values.revision) throw new Error('核对待用户确认的问题 ID、任务版本和方案修订');
    const author = orcaCaller(root);
    if (author && (author.role !== 'frontend' || decision.origin !== author.actor)) throw new Error('请由原提问会话核实答复');
    receipt = verifyAnswer({ ...decision, requirement: key.split('/')[1] }, values.via, root);
  }
  let caller;
  if (command === 'notify') {
    const key = taskKey(loadLedger().tasks, positionals[0]);
    const room = requireRoom(root, key.split('/')[1], undefined, key.split('/')[0]);
    return downstream(orcaCaller(root, { room }), key, true);
  }
  const result = withLock('tasks', () => {
    const ledger = loadLedger();
    const key = command === 'migrate' ? null : taskKey(ledger.tasks, positionals[0]);
    if (key) {
      const [role, requirement] = key.split('/');
      const room = requireRoom(root, requirement, values['return-to'] ?? findTask(ledger.tasks, key)?.returns[0]);
      caller = orcaCaller(root, { room });
      if (caller && command === 'complete') values.host ??= 'orca';
      if (!['follow', 'use', 'release'].includes(command)) {
        const e2e = command === 'verify' && findTask(ledger.tasks, key)?.tier !== 'fast' && parseWorkflow(read(root, workflowPath)).e2e.enabled;
        checkTaskRole(caller, command, role, values.actor, e2e);
      }
      if (caller && ['verify', 'merged'].includes(command)) values.orcaRole = caller.role;
      if (command === 'claim' && caller?.role === role) values.receiver = role;
      if (caller && command.startsWith('design-')) {
        const task = findTask(ledger.tasks, key);
        if (task?.owner) checkTaskRole(caller, command, role, task.owner);
        if (command === 'design-hold') values.origin = caller.actor;
        else if (task?.designDecision?.origin !== caller.actor) throw new Error('请回原提问会话确认');
      }
      if (room && ['approve', 'dispatch', 'claim'].includes(command) && !room.members[role]) throw new Error('本话题缺少对应接单成员');
      if (room && ['approve', 'dispatch'].includes(command) && room.reporter !== room.role && room.role !== 'architect' && !findTask(ledger.tasks, key)?.owner) throw new Error('请由架构师或本端直收者登记批准');
    }
    const db = migrateLedger(ledger);
    if (command === 'migrate') return { version: db.version, tasks: db.tasks.length };
    let handoffRevision, implementationMode;
    const changed = updateTask(db, key, tasks => {
      const current = tasks.find(task => task.key === key);
      if (caller && current && ['begin', 'accept', 'start'].includes(command)) checkExecutor(current, command, values);
      const options = command === 'begin' && values.receipt !== undefined && current
        ? startReceipt(root, current, latestReceipts(current.history, 'orca').worker, values) : values;
      if (caller && options.worker && options.worker.replace(/^orca_session_id:/, '') === options.actor?.replace(/^orca_session_id:/, '')) {
        throw new Error('实现 worker 必须独立于接单主会话');
      }
      const previousOwner = current?.owner;
      if (command === 'takeover' && caller && !caller.members && [caller.actor, process.env.ORCA_AGENT_SESSION_ID].includes(previousOwner)) {
        throw new Error('请从新的本需求专属会话接手，不复用已交接的旧会话');
      }
      const result = advance(command, options, current,
        (action, options) => transition(tasks, action, key, options, receipt));
      if (values.chat !== undefined && (!caller || caller.members)) throw new Error('--chat 仅用于 Orca 私聊派单回执');
      if (command === 'dispatch' || command === 'claim') {
        if (caller && key.startsWith(`${caller.role}/`)) implementationMode = executorMode(caller.role, result.history);
        const { state } = currentState(tasks, result, values);
        if (state.roleConstraints) handoffRevision = handoff(state).handoffRevision;
      }
      if (caller && !caller.members) {
        const [role, requirement] = key.split('/');
        const delivery = command === 'sent' && values.chat !== undefined;
        const executing = caller.role === role && ['dispatch', 'claim', 'start', 'accept', 'begin', 'transfer', 'takeover'].includes(command);
        if (delivery || executing || command === 'verify' && caller.role === 'quality') {
          const route = botRoute(root, requirement, caller.bound(delivery ? role : caller.role).id);
          route.bind(delivery ? values.chat : caller.actor, { owner: delivery || executing ? previousOwner : null, transfer: ['transfer', 'takeover'].includes(command) });
        }
      }
      return result;
    });
    const result = inspect(db.tasks, changed);
    if (['dispatch', 'claim', 'begin', 'start', 'complete', 'park', 'takeover'].includes(command) || command === 'progress' && values.blocker) {
      result.next = nextStep(result, { integrationIssue: integrationIssue(root, changed) });
      if (implementationMode) {
        result.implementationMode = implementationMode;
        receivingStep(result, caller.role, undefined, latestReceipts(changed.history, 'orca').worker, implementationMode);
      }
      if (handoffRevision) result.handoffRevision = handoffRevision;
      if (command !== 'start' && command !== 'claim') {
        delete result.history;
        delete result.designDecisions;
      }
    }
    return result;
  });
  if (caller && (['complete', 'deliver'].includes(command) || command === 'progress' && values.contract)) {
    try { result.notifications = downstream(caller, result.key); }
    catch (error) { result.notifications = [{ status: 'blocked', detail: error.message }]; }
  }
  return result;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) try { console.log(main()); }
catch (error) {
  const command = process.argv[2];
  const help = Object.hasOwn(commands, command) ? ` ${command}` : '';
  const usage = `tasks.mjs${help} --help`;
  if (process.argv.includes('--guide')) {
    const code = String(error.code ?? 'TASK_BLOCKED');
    const hint = code.startsWith('ERR_PARSE_ARGS') ? '按帮助修正参数' : '核对当前状态、授权和原回执；不自动重发';
    console.error(JSON.stringify({ code, message: error.message, hint, usage }));
  } else console.error(`${error.message}\n参数：${usage}`);
  process.exitCode = 1;
}
