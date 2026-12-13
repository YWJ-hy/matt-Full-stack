import { sessionPlan } from './sessions.mjs';

function evidence(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.trim() !== value) throw new Error(`需要 ${field}`);
  return value;
}

export function advance(command, options, task, step) {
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
    for (const name of ['revision', 'tests', 'standards', 'spec']) evidence(options[name], `--${name}`);
    const reviewers = options.reviewer ?? [];
    const args = ['review', '--tier', task?.tier ?? 'full'];
    if (options.dual) args.push('--dual');
    if (options.host !== undefined) args.push('--host', options.host, '--repo', task?.key.split('/')[0] ?? '');
    for (const flag of ['model', 'models']) if (options[flag] !== undefined) args.push(`--${flag}`, options[flag]);
    const minimum = sessionPlan(args).reviewers.length;
    const worker = task?.history.findLast(event => event.command === 'start')?.worker;
    if (reviewers.length < minimum || new Set(reviewers).size !== reviewers.length ||
        reviewers.some(id => !id.trim() || id.trim() !== id || id === task?.owner || id === worker)) {
      throw new Error(`需要至少 ${minimum} 位独立 reviewer 的实际标识`);
    }
    const { models, model, host, ...delivery } = options;
    return step('deliver', delivery);
  }
  return step(command, options);
}

const stages = { approve: 'approved', claim: 'dispatch', start: 'implementation', deliver: 'verification',
  hold: 'held', 'design-hold': 'held', verify: 'merge', merged: 'cleanup', removed: null, cancel: null };

function durations(events) {
  const elapsed = {};
  let stage, since, resume;
  for (const event of events) {
    if (!Object.hasOwn(stages, event.command) && !event.stage && event.command !== 'design-answer') continue;
    const time = Date.parse(event.time);
    if (stage && time >= since) elapsed[stage] = (elapsed[stage] ?? 0) + time - since;
    if (event.command === 'design-hold' && stage !== 'held') resume = stage;
    stage = event.command === 'design-answer' ? resume : event.stage ?? stages[event.command];
    since = time;
  }
  return elapsed;
}

export function deliveryReport(tasks, requirement, events, summarize) {
  const records = Map.groupBy(events, event => event.key);
  const agents = new Set();
  let reworks = 0;
  for (const event of events) {
    if (event.command === 'hold' && event.reason === 'rework') reworks++;
    if (event.worker) agents.add(event.worker);
    for (const id of [...(event.reviewer ?? []), ...(event.agent ?? [])]) agents.add(id);
  }
  const rows = tasks.filter(task => records.has(task.key)).map(task => {
    const history = records.get(task.key);
    const current = summarize(task);
    const event = task.status === 'delivered' && history.find(item => item.version === task.deliveryVersion && item.command === 'deliver');
    const delivery = event?.revision ? { revision: event.revision, tests: event.tests, standards: event.standards,
      spec: event.spec, reviewers: event.reviewer, unchecked: event.unchecked ?? null } : null;
    return { ...current, version: task.version, tier: task.tier ?? null, delivery, stageMs: durations(history),
      cleanup: task.cleanup?.state ?? 'unrecorded', users: task.users ?? [] };
  });
  return { requirement, tasks: rows, metrics: { recordedAgents: agents.size, reworks } };
}
