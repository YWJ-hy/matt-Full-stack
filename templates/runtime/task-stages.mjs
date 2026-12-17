import { canonicalKey, validDirectoryId } from './task-spec.mjs';
import { deliveryDocument, pendingRequirements, requirements } from './task-progress.mjs';
import { readiness } from './task-coverage.mjs';

const coding = item => ['develop', 'connect'].includes(item.kind);

export function needsImplementation(task) {
  return task.stagePlan?.deferred.some(coding) === true;
}

function text(value, flag) {
  if (!value?.trim()) throw new Error(`阶段交接需要 --${flag}`);
  return value.trim();
}

function select(items, ids) {
  const selected = items.filter(item => ids.includes(item.key));
  if (selected.length !== ids.length) throw new Error('请核对本端延期事项编号，不能遗漏、重复或引用其他任务');
  return selected;
}

export function planStage(root, task, options, coverage) {
  if (!options.defer) {
    if (options.scope !== undefined) throw new Error('阶段范围 --scope 须同时指定获批延期的 --defer');
    return;
  }
  if (!task.tier || task.stagePlan || task.review || task.deliveryVersion) throw new Error('仅在首次分档交付前批准延期，不能覆盖已有阶段或审查阻塞');
  const document = deliveryDocument(root, task.key.split('/')[1]);
  const items = document?.pending.filter(item => item.task === canonicalKey(task.key)) ?? [];
  const deferred = select(items, options.defer);
  if (coverage) {
    const [role] = task.key.split('/');
    for (const item of deferred) {
      if (!coverage.inputs.some(input => input.role === role && input.name === item.capability)) throw new Error(`请先登记本端 Dependency: ${item.capability}`);
    }
  }
  task.stagePlan = { number: 1, scope: text(options.scope, 'scope'), approval: task.basis, deferred, cases: [...new Set(deferred.map(item => item.test))] };
}

export function checkStage(root, task, revision) {
  if (!task.stagePlan) return;
  if (revision && revision === task.stagePlan.previous) throw new Error('接入阶段须提供新候选，不能沿用上一阶段交付版本');
  const pending = deliveryDocument(root, task.key.split('/')[1])?.pending ?? [];
  for (const item of task.stagePlan.deferred.filter(coding)) {
    if (!pending.some(entry => JSON.stringify(entry) === JSON.stringify(item))) throw new Error(`延期事项 ${item.key} 已变化，请核实原批准和交接记录`);
  }
}

export function parkStage(root, task, options) {
  if (task.status !== 'delivered' || !task.tier || task.owner !== options.actor || task.review || task.mergeEvidence || task.verification?.result === 'passed') {
    throw new Error('仅本端持单会话可交接已审查交付、未验收合回的阶段');
  }
  if (task.users?.length) throw new Error('工作树仍被占用，请先停止并核实回执');
  checkStage(root, task);
  const document = deliveryDocument(root, task.key.split('/')[1]);
  const pending = document?.pending.filter(item => !item.task || item.task === canonicalKey(task.key)) ?? [];
  if (!pending.length) throw new Error('请先登记本阶段 Pending 遗留事项和恢复条件');
  if (pending.some(item => coding(item) && !task.stagePlan?.deferred.some(entry => entry.key === item.key))) {
    throw new Error('待开发事项须先批准延期；已接入事项请更新交付记录');
  }
  const delivery = task.history[task.deliveryVersion - 1];
  if (!delivery?.revision || !delivery.tests || !delivery.spec || !delivery.standards) throw new Error('缺少固定版本、测试或审查回执');
  task.parked = { version: task.version + 1, source: text(options.source, 'source'), limits: text(options.limits, 'limits'),
    evidence: text(options.evidence, 'evidence'), revision: delivery.revision, tests: delivery.tests, spec: delivery.spec,
    standards: delivery.standards, contract: task.contract, tree: task.tree, pending };
  options.handoff = task.parked;
}

export function takeStage(root, tasks, task, options) {
  if (!task.parked || task.status !== 'delivered' || task.review || task.users?.length) throw new Error('仅可接手已安全交接的阶段，不得重置阻塞轮次');
  const id = task.key.split('/')[1];
  const record = requirements(root).find(item => item.id === id);
  const document = deliveryDocument(root, id);
  if (!record?.versions.some(([key, version]) => key === task.key && version >= task.parked.version) || document?.token !== record.token) {
    throw new Error('请先确认阶段 checkpoint 已存档并读回');
  }
  const actor = text(options.actor, 'actor');
  const origin = text(options['return-to'], 'return-to');
  text(options.evidence, 'evidence');
  const basis = text(options.basis, 'basis');
  const state = readiness(root, tasks, task);
  const plan = task.stagePlan;
  if (state?.issue || state?.contract?.current === false) {
    if (options.item) throw new Error('范围或契约已变化，先不带 --item 接手，按原键重新批准后全审');
    task.status = 'held';
  } else if (options.item) {
    checkStage(root, task);
    const pickup = select(plan?.deferred.filter(coding) ?? [], options.item);
    for (const item of pickup) {
      const inputs = state?.dependencies.filter(input => input.name === item.capability) ?? [];
      if ((task.coverage && !inputs.length) || inputs.some(input => !['ready', 'verified'].includes(input.status))) throw new Error(`请先核实 ${item.capability} 的可对接版本和证据，口头通知不等于就绪`);
    }
    task.stagePlan = { number: plan.number + 1, scope: pickup.map(item => item.next).join('；'), approval: basis,
      pickup, deferred: plan.deferred.filter(item => !pickup.includes(item)), cases: plan.cases, previous: task.parked.revision };
    task.status = 'approved';
    task.basis = basis;
    delete task.inputs;
    delete task.claimId;
    delete task.dispatcher;
    delete task.verification;
  } else {
    if (needsImplementation(task)) throw new Error('尚有计划内开发，请用 --item 选择已就绪事项');
    task.dispatcher = actor;
  }
  if (task.cleanup?.state === 'removed') {
    delete task.tree;
    delete task.cleanup;
  }
  task.owner = actor;
  task.returns = [origin, ...task.returns.filter(value => value !== origin)];
  delete task.parked;
}

export function acceptanceGate(root, tasks, id) {
  if (!validDirectoryId(id)) return;
  const document = deliveryDocument(root, id);
  if (document?.pending.length) throw new Error('仍有 Pending 遗留事项，不能登记验收通过');
  if (document?.integration.some(item => item.result !== 'real')) throw new Error('存在未通过真实联调的记录，不能登记验收通过');
  for (const task of tasks) {
    if (task.key.split('/')[1] !== id || task.status === 'canceled' || !task.stagePlan) continue;
    if (needsImplementation(task) || task.status !== 'delivered' || task.parked) throw new Error('仍有阶段待接手、开发或交付');
    for (const test of task.stagePlan.cases) {
      if (!document?.integration.some(item => item.key === test && item.result === 'real')) throw new Error(`缺少 ${test} 的真实联调证据`);
    }
  }
}

export function discover(root, tasks, query) {
  const keyword = query?.trim().toLowerCase();
  const matches = value => !keyword || value?.toLowerCase().includes(keyword);
  const candidates = [];
  for (const { id } of pendingRequirements(root, tasks)) {
    try {
      const document = deliveryDocument(root, id);
      const pending = [...(document?.pending ?? [])];
      const inputs = [];
      for (const task of tasks.filter(item => item.key.split('/')[1] === id && item.status !== 'canceled')) {
        for (const saved of task.stagePlan?.deferred.filter(coding) ?? []) {
          if (!pending.some(item => item.key === saved.key)) pending.push({ ...saved, issue: '交付记录缺失，核对原批准' });
        }
        const state = readiness(root, tasks, task);
        if (state?.issue) candidates.push({ id, task: task.key, issue: state.issue });
        for (const input of state?.dependencies ?? []) {
          if ([id, input.name, input.provider].some(matches) || pending.some(item => item.capability === input.name && matches(item.remaining))) {
            inputs.push({ task: task.key, ...input });
          }
        }
      }
      const items = pending.filter(item => [id, ...Object.values(item)].some(matches) || inputs.some(input => input.name === item.capability));
      if (items.length || inputs.length) candidates.push({ id, pending: items, inputs, next: '仅候选：核实代码、契约、环境和版本证据，向用户确认续做范围' });
    } catch (error) { candidates.push({ id, issue: error.message }); }
  }
  return candidates;
}
