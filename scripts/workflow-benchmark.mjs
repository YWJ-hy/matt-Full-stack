import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { source } from '../src/release.mjs';
import { get, put, repo, run, snapshot, temp } from '../tests/helpers.mjs';

const { values } = parseArgs({ options: { usage: { type: 'string' }, 'usage-only': { type: 'boolean' }, baseline: { type: 'string' }, 'same-flow': { type: 'boolean' }, t3: { type: 'boolean' } } });
const names = ['fast', 'standard', 'full', 'repair', 'resume'];
const scenes = Array.from({ length: 12 }, (_, index) => `S${index + 1}`);
const contractEvidence = role => role === 'backend' ? 'api.md v1' : scenes.map(id => `${id} | 主管分配 | POST /assign 提交成员，按 assignedTo 展示结果`).join('\n');
if (values.t3) names.push('cross', 'diagnosis', 'recheck', 'acceptance', 'held');
const tokenFields = ['hostTokens', 'inputTokens', 'cachedInputTokens', 'outputTokens', 'reasoningTokens'];
const hostFields = [...tokenFields, 'agents', 'mcpCalls', 'confirmations', 'elapsedMs', 'reworks'];
const count = value => Number.isSafeInteger(value) && value >= 0;
const usage = values.usage ? JSON.parse(readFileSync(values.usage, 'utf8')) : {};
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const label = value => typeof value === 'string' && /^[\w./:@+-]{1,100}$/.test(value);
function validUsage(entry) {
  if (count(entry)) return true;
  if (!values.t3) return false;
  if (object(entry)) return Object.entries(entry).every(([field, value]) => hostFields.includes(field) && count(value));
  return Array.isArray(entry) && entry.length > 0 && entry.every(row => {
    if (!object(row)) return false;
    const { role, model, effort, ...tokens } = row;
    return label(role) && label(model) && (effort === undefined || label(effort)) && Object.keys(tokens).length > 0 &&
      Object.entries(tokens).every(([field, value]) => tokenFields.includes(field) && count(value));
  });
}
if (!object(usage) || Object.entries(usage).some(([mode, items]) => !['baseline', 'optimized'].includes(mode) || !object(items) ||
  Object.entries(items).some(([name, entry]) => !names.includes(name) || !validUsage(entry)))) {
  throw new Error('请核对 baseline/optimized、场景名及宿主 Token 用量（非负整数）；分角色记录须注明 role 和 model');
}

function tokenTotals(rows) {
  return Object.fromEntries(tokenFields.map(field => {
    if (!rows.length || rows.some(row => !count(row?.[field]))) return [field, null];
    const total = rows.reduce((sum, row) => sum + row[field], 0);
    if (!count(total)) throw new Error('Token 总量超出安全整数');
    return [field, total];
  }));
}

function hostUsage(mode) {
  const host = {}, samples = [];
  for (const name of names) {
    const entry = usage[mode]?.[name];
    if (Array.isArray(entry)) {
      host[name] = tokenTotals(entry);
      for (const row of entry) samples.push({ ...row, scenario: name });
    } else host[name] = count(entry) ? { hostTokens: entry } : entry ?? null;
  }
  const groups = Map.groupBy(samples, row => JSON.stringify([row.role, row.model, row.effort]));
  const byModelRole = [...groups.values()].map(rows => {
    const { role, model, effort } = rows[0];
    return { role, model, effort, scenarios: [...new Set(rows.map(row => row.scenario))], records: rows.length, ...tokenTotals(rows) };
  });
  return { host, hostTotals: tokenTotals(Object.values(host)), byModelRole };
}

function prepare(root, toolkit) {
  snapshot(repo(root, 'ui', true));
  snapshot(repo(root, 'api', false));
  run(root, process.execPath, [join(toolkit, 'bin/matt.mjs'), 'init', '--apply', '--e2e', 'off', ...values.t3 ? ['--host', 't3'] : []]);
  if (!values.t3) {
    const session = JSON.parse(get(root, '.matt/sessions.json'));
    for (const role of ['frontend', 'backend']) session.roles[role].worktree = true;
    put(root, '.matt/sessions.json', session);
  }
  const card = '沿用现有行为\n';
  put(root, 'spec/fast/task.md', card + '按钮文字改为保存');
  put(root, 'spec/standard/task.md', card + '## 分端职责\n| 键 | 场景 |\n|---|---|\n| backend/standard | S1 支持筛选 |\n');
  put(root, 'spec/repair/task.md', card + '复现：空列表显示异常；修复后显示空状态');
  put(root, 'spec/resume/task.md', card + '继续已批准的文案修改');
  if (values.t3) {
    for (const id of ['cross', 'diagnosis']) put(root, `spec/${id}/task.md`, card +
      `## 分端职责\n| 键 | 场景 |\n|---|---|\n| backend/${id} | S1 查询 |\n| frontend/${id} | S1 展示 |`);
    for (const id of ['recheck', 'held']) put(root, `spec/${id}/task.md`, card + '修复空状态');
    put(root, 'spec/acceptance/task.md', get(root, 'spec/_templates/standard.md').split('## 分端职责')[0].trimEnd() +
      '\n| C1 | 查询 | 出现结果 |\n' + card + '## 分端职责\n| 键 | 场景 |\n|---|---|\n| frontend/acceptance | S1 查询 |');
  }
  const template = (name, rows) => get(root, `spec/_templates/${name}.md`).replace(/^(\|[-|]+\|)\r?$/m, `$1\n${rows.join('\n')}`);
  const current = template('shared', []).includes('Coverage: v2');
  put(root, 'spec/full/shared.md', template('shared', scenes.map(id => `| ${id} | 主管 | 分配 | 已分配 |${current ? ' 口述 | — |' : ''}`))
    .replace('Sources: pending', 'Sources: oral 主管分配后可见').replace('Database: pending', 'Database: none 复用现有结构') + '\n' + card);
  put(root, 'spec/full/task.md', template('task', ['backend', 'frontend'].map(role => `| ${role} | ${scenes.join(' ')} |${current ? ' 口述 |' : ''} ${role}.md |`)));
  put(root, 'spec/full/acceptance.md', template('acceptance', scenes.map(id => `| C${id} | ${id} |${current ? ' 口述 |' : ''} 主管 | 分配 | 可见 |`)));
  put(root, 'spec/full/backend.md', '限定可分配成员');
  put(root, 'spec/full/frontend.md', '仅显示可分配成员');
  put(root, 'spec/full/api.md', 'API-Revision: v1\nPOST /assign 提交 memberId，返回 assignedTo');
}

function deliver(call, id, role, optimized) {
  const key = `${role}/${id}`;
  const tier = ['repair', 'resume'].includes(id) ? 'fast' : id;
  const team = id === 'full' && role === 'backend' ? ['--agent', 'architect', '--agent', 'quality'] : [];
  const claim = call('dispatch', key, '--tier', tier, '--actor', 'architect', '--basis', 'fixture approval', '--return-to', 'chat', ...team, '--brief');
  const revision = optimized ? claim.handoffRevision : call('handoff', key).handoffRevision;
  const identity = ['--claim-id', claim.claimId];
  call('sent', key, '--actor', 'architect', ...identity, '--at', String(claim.version), '--evidence', 'message', '--brief');
  const ownerCall = (...args) => call.as(role, ...args);
  const intake = ownerCall('intake', key, ...optimized ? ['--revision', revision] : []);
  if (optimized) assert.equal(intake.task.handoffRevision, revision);
  else ownerCall('handoff', key, '--revision', revision, '--brief');
  const owner = ['--actor', role, '--brief'];
  const accepted = ownerCall('begin', key, ...owner, ...identity, '--at', String(intake.task.version));
  let state = ownerCall('begin', key, ...owner, ...identity, '--at', String(accepted.version), '--tree', `tree-${key}`,
    '--tree-evidence', 'checkout', '--worker', `worker-${key}`, '--evidence', 'start');
  const worker = call.as('worker', 'handoff', key, '--revision', revision);
  if (tier === 'full') {
    state = ownerCall('progress', key, ...owner, '--at', String(state.version), '--contract', worker.readiness.contract.digest, '--evidence', contractEvidence(role));
  }
  if (id === 'repair') state = ownerCall('progress', key, ...owner, '--at', String(state.version), '--stage', 'test', '--evidence', 'reproduced; regression and original case');
  const axes = tier === 'full' ? ['standards', 'spec'] : ['standards,spec'];
  for (const axis of axes) assert.equal(call.as('reviewer', 'handoff', key, '--revision', revision).version, state.version, axis);
  const reviewers = axes.flatMap((axis, index) => ['--reviewer', `review-${key}-${index}:${axis}`]);
  const receipt = ownerCall('complete', key, ...owner, '--at', String(state.version), ...reviewers, '--revision', `patch-${role}`,
    ...worker.readiness?.sources ? ['--handoff', revision] : [], '--tests', 'fixture tests', '--standards', 'fixture standards', '--spec', 'fixture spec', '--evidence', 'fixture delivery');
  assert.equal(receipt.status, 'delivered');
  return key;
}

function t3Deliver(root, call, id, role, lean, optimized) {
  const key = `${role}/${id}`;
  const tier = ['standard', 'cross', 'diagnosis', 'acceptance'].includes(id) ? 'standard' : id === 'full' ? 'full' : 'fast';
  const owner = ['--actor', 'main', '--brief'];
  const claim = call('dispatch', key, '--tier', tier, ...owner, '--basis', 'fixture approval', '--return-to', 'main', ...lean ? [] : ['--guide'],
    ...id === 'diagnosis' ? ['--agent', `diagnosis-${role}`] : []);
  const revision = ['--revision', claim.handoffRevision];
  const checkout = join(root, role === 'backend' ? 'api' : 'ui');
  const base = run(checkout, 'git', ['rev-parse', 'HEAD']).trim();
  const prepare = ['prepare', key, ...revision, '--checkout', checkout, '--base', base, '--scope', id, '--tests', 'suite', '--for'];
  const delegated = tier === 'full' || role === 'frontend' && ['cross', 'diagnosis'].includes(id);
  const start = (command, version, ...extra) => call(command, key, ...owner, '--at', String(version), '--claim-id', claim.claimId, ...extra);
  let state = start(delegated ? 'begin' : 'start', claim.version);
  if (delegated) {
    const worker = call(...prepare, 'worker');
    assert.equal(call.as('worker', ...worker.task.read.slice(1)).claimId, claim.claimId);
    state = start('begin', state.version, '--worker', `worker-${role}`, '--evidence', 'fixture launch');
  }
  const args = ['intake', key, ...revision, '--session', 'main'];
  const first = call(...args);
  if (tier === 'full' && (lean || !values.baseline)) {
    assert.ok(first.task.briefing.mustRead.includes('readiness.sources'));
    const checked = call.as('worker', 'preflight', key, ...revision, '--claim-id', claim.claimId, '--at', String(state.version),
      '--scene', scenes.join(','), '--case', scenes.map(scene => `C${scene}`).join(','), '--contract', first.task.readiness.contract.digest);
    assert.equal(checked.version, state.version);
  }
  if (tier === 'full') state = call('progress', key, ...owner, '--at', String(state.version), '--contract', first.task.readiness.contract.digest, '--evidence', contractEvidence(role));
  if (['diagnosis', 'repair'].includes(id)) state = call('progress', key, ...owner, '--at', String(state.version), '--stage', 'test', '--evidence', 'fixture reproduction');
  const current = call(...args, '--if-revision', first.environmentRevision, ...optimized ? ['--if-task', first.taskRevision] : []);
  assert.equal(current.task.version, state.version);
  if (lean) {
    assert.equal(current.taskReused, true);
    if (tier === 'full') assert.equal(current.task.readiness.contract.current, true);
    if (['diagnosis', 'repair'].includes(id)) assert.equal(current.task.lastReceipt.evidence, 'fixture reproduction');
  }
  for (let round = 1; round <= 3; round++) {
    const recheck = id === 'held' || id === 'recheck';
    let input = `fixture-${round}`;
    if (recheck) {
      put(checkout, `${id}.txt`, `round ${round}\n`);
      input = JSON.parse(run(root, process.execPath, ['.matt/runtime/review.mjs', 'prepare', role, '--checkout', checkout,
        '--base', base, '--file', `${id}.txt`])).revision;
    }
    const packet = call(...prepare, 'review', '--input', input);
    if (lean && round > 1) {
      assert.equal(packet.task.reviewScope.mode, 'incremental');
      assert.deepEqual(packet.task.reviewScope.changedFiles, [`${id}.txt`]);
    }
    assert.equal(packet.jobs.length, tier === 'full' ? 2 : 1);
    const reviewers = packet.jobs.flatMap(job => {
      assert.equal(call.as('reviewer', ...packet.task.read.slice(1)).version, state.version);
      return ['--reviewer', `review-${role}-${job.role}-${round}:${job.axes.join(',')}`];
    });
    const candidate = [key, ...owner, '--at', String(state.version), '--revision', input, '--handoff', claim.handoffRevision];
    if (id === 'held' || id === 'recheck' && round === 1) {
      const report = `.matt/reports/${id}-${round}/review.json`;
      put(root, report, { key, revision: input, basis: packet.task.reviewScope?.basis, blockers: ['R01'], evidence: 'fixture' });
      state = call('progress', ...candidate, '--stage', 'review', '--blocker', 'R01', '--evidence', report);
      assert.equal(state.review.round, round);
      continue;
    }
    state = call('complete', ...candidate, ...reviewers, '--tests', 'suite', '--spec', 'S1', '--standards', 'ok', '--evidence', 'fixture review', ...round > 1 ? ['--resolved', 'R01'] : []);
    break;
  }
  assert.equal(state.status, id === 'held' ? 'held' : 'delivered');
  return key;
}

function measure(mode, toolkit) {
  const lean = mode === 'optimized';
  const optimized = lean || values['same-flow'];
  const root = temp('benchmark-');
  const raw = (...args) => run(root, process.execPath, ['.matt/runtime/tasks.mjs', ...args]).trim();
  const scenarios = {};
  const byCommand = {}, byRole = {}, outcomes = {};
  const measured = hostUsage(mode);
  try {
    prepare(root, toolkit);
    let previous;
    for (const name of names) {
      const metrics = { commands: 0, outputChars: 0, launchedAgents: 0, hostTokens: measured.host[name]?.hostTokens ?? null };
      if (name === 'acceptance') run(root, process.execPath, [join(toolkit, 'bin/matt.mjs'), 'update', '--apply', '--e2e', 'on', '--e2e-provider', 't3']);
      const call = (...args) => call.as('architect', ...args);
      call.as = (role, ...args) => {
        if ((lean || values.t3) && ['intake', 'check', 'handoff'].includes(args[0]) && !args.includes('--lean')) args.push('--lean');
        if (lean && values.t3 && args[0] === 'intake') args.push('--delta');
        if (lean && values.t3 && args.includes('--brief') && (['start', 'begin', 'progress', 'complete', 'verify'].includes(args[0]) ||
          args[0] === 'checkpoint' && args.includes('--apply'))) args[args.indexOf('--brief')] = '--ack';
        if ((lean || values.t3) && args[0] === 'context') args.push('--view', 'verify');
        const output = raw(...args);
        const size = [...output].length;
        for (const row of [metrics, byCommand[args[0]] ??= { commands: 0, outputChars: 0 }, byRole[role] ??= { commands: 0, outputChars: 0 }]) {
          row.commands++;
          row.outputChars += size;
        }
        const receipt = JSON.parse(output);
        if (args.includes('--ack') && args[0] === 'verify') assert.equal(receipt.acceptance, args[args.indexOf('--result') + 1]);
        if (args.includes('--ack') && receipt.status === 'held') {
          assert.equal(receipt.next.action, 'resolve-hold');
          assert.deepEqual(receipt.review.blockers, ['R01']);
        }
        return receipt;
      };
      const environment = previous ? ['--if-revision', previous.environmentRevision] : [];
      const pending = previous && optimized ? ['--if-pending', previous.pendingRevision] : [];
      previous = call('intake', '--role', 'architect', '--session', 'chat', '--pending', ...environment, ...pending);
      if (name === 'full') {
        const options = optimized ? ['--session', 'chat'] : [];
        const report = call('check', name, ...options);
        const repeat = call('check', name, ...options, ...optimized ? ['--if-revision', report.coverageRevision] : []);
        assert.deepEqual(repeat.issues, []);
        if (optimized) assert.equal(repeat.assignedScenes, 12);
      }
      if (name === 'resume') {
        raw('checkpoint', name, '--apply');
        assert.equal(call('resume', name, '--brief').progress.phase, '待派单');
      }
      const roles = ['full', 'cross', 'diagnosis'].includes(name) ? ['backend', 'frontend'] : [name === 'standard' ? 'backend' : 'frontend'];
      const keys = roles.map(role => values.t3 ? t3Deliver(root, call, name, role, lean, optimized) : deliver(call, name, role, optimized));
      for (const key of keys) {
        const task = call('context', key);
        if (name === 'held') {
          assert.equal(task.status, 'held');
          continue;
        }
        if (name === 'acceptance') {
          const batch = call.as('quality', 'e2e-prepare', key, '--candidate', task.candidate, '--deployment', 'fixture');
          call.as('quality', 'e2e-record', batch.run, '--id', 'C1', '--result', 'failed', '--observed', 'fixture failure');
          assert.equal(call.as('quality', 'e2e-summary', batch.run).result, 'failed');
          call('verify', key, '--actor', 'main', '--candidate', task.candidate, '--at', String(task.version), '--result', 'failed', '--run', batch.run, '--evidence', batch.report, '--brief');
          continue;
        }
        call('verify', key, '--actor', values.t3 ? 'main' : 'architect', '--candidate', task.candidate, '--at', String(task.version), '--result', 'not-run', '--evidence', 'E2E off', '--brief');
      }
      if (!optimized) call('finalize', name, '--brief');
      const preview = call('checkpoint', name, '--brief');
      assert.equal(preview.progress.delivered, name === 'held' ? 0 : roles.length);
      assert.equal(preview.progress.notRun, ['held', 'acceptance'].includes(name) ? 0 : roles.length);
      assert.equal(preview.progress.passed, 0);
      const confirm = optimized ? ['--if-revision', preview.previewRevision] : [];
      assert.equal(call('checkpoint', name, '--apply', '--brief', ...confirm).readBack, true);
      const report = JSON.parse(raw('finalize', name));
      metrics.recordedAgents = report.metrics.recordedAgents;
      if (values.t3) {
        metrics.reworks = report.metrics.reworks;
        outcomes[name] = report.tasks.map(task => ({ key: task.key, status: task.implementation, acceptance: task.acceptance,
          rounds: task.review?.round ?? task.delivery?.reviewRound }));
      }
      scenarios[name] = metrics;
    }
  } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
  const total = {};
  for (const field of Object.keys(scenarios.fast)) {
    const counts = Object.values(scenarios).map(item => item[field]);
    total[field] = counts.includes(null) ? null : counts.reduce((sum, value) => sum + value, 0);
  }
  return { version: JSON.parse(get(toolkit, 'package.json')).version, scenarios, total, byCommand, byRole, ...values.t3 && { ...measured, outcomes } };
}

if (values['usage-only']) {
  if (!values.t3 || !values.usage || values.baseline || values['same-flow']) throw new Error('--usage-only 仅和 --t3 --usage <文件> 一起使用');
  console.log(JSON.stringify({ baseline: hostUsage('baseline'), optimized: hostUsage('optimized') }, null, 2));
} else {
  const baseline = measure('baseline', resolve(values.baseline ?? source));
  const optimized = measure('optimized', source);
  if (values.t3) assert.deepEqual(optimized.outcomes, baseline.outcomes);
  console.log(JSON.stringify({ baseline, optimized }, null, 2));
}
