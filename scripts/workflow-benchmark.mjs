import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { source } from '../src/release.mjs';
import { get, put, repo, run, snapshot, temp } from '../tests/helpers.mjs';

const names = ['fast', 'standard', 'full', 'repair', 'resume'];
const { values } = parseArgs({ options: { usage: { type: 'string' }, baseline: { type: 'string' }, 'same-flow': { type: 'boolean' } } });
const usage = values.usage ? JSON.parse(readFileSync(values.usage, 'utf8')) : {};
const object = value => value && typeof value === 'object' && !Array.isArray(value);
if (!object(usage) || Object.entries(usage).some(([mode, items]) => !['baseline', 'optimized'].includes(mode) ||
  !object(items) || Object.entries(items).some(([name, count]) => !names.includes(name) || !Number.isSafeInteger(count) || count < 0))) {
  throw new Error('宿主 Token 用量应为按 baseline/optimized、场景名提供的非负整数');
}

function prepare(root, toolkit) {
  snapshot(repo(root, 'ui', true));
  snapshot(repo(root, 'api', false));
  run(root, process.execPath, [join(toolkit, 'bin/matt.mjs'), 'init', '--apply', '--e2e', 'off']);
  const session = JSON.parse(get(root, '.matt/sessions.json'));
  for (const role of ['frontend', 'backend']) session.roles[role].worktree = true;
  put(root, '.matt/sessions.json', session);
  const card = '沿用现有行为\n';
  put(root, 'spec/fast/task.md', card + '按钮文字改为保存');
  put(root, 'spec/standard/task.md', card + '## 分端职责\n| 键 | 场景 |\n|---|---|\n| backend/standard | S1 支持筛选 |\n');
  put(root, 'spec/repair/task.md', card + '复现：空列表显示异常；修复后显示空状态');
  put(root, 'spec/resume/task.md', card + '继续已批准的文案修改');
  const scenes = Array.from({ length: 12 }, (_, index) => `S${index + 1}`);
  const template = (name, rows) => get(root, `spec/_templates/${name}.md`).replace(/^(\|[-|]+\|)\r?$/m, `$1\n${rows.join('\n')}`);
  const current = template('shared', []).includes('Coverage: v2');
  put(root, 'spec/full/shared.md', template('shared', scenes.map(id => `| ${id} | 主管 | 分配 | 已分配 |${current ? ' 口述 | — |' : ''}`))
    .replace('Sources: pending', 'Sources: oral 主管分配后可见').replace('Database: pending', 'Database: none 复用现有结构') + '\n' + card);
  put(root, 'spec/full/task.md', template('task', ['backend', 'frontend'].map(role => `| ${role} | ${scenes.join(' ')} |${current ? ' 口述 |' : ''} ${role}.md |`)));
  put(root, 'spec/full/acceptance.md', template('acceptance', scenes.map(id => `| C${id} | ${id} |${current ? ' 口述 |' : ''} 主管 | 分配 | 可见 |`)));
  put(root, 'spec/full/backend.md', '限定可分配成员');
  put(root, 'spec/full/frontend.md', '仅显示可分配成员');
  put(root, 'spec/full/api.md', 'API-Revision: v1\nPOST /assign');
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
    state = ownerCall('progress', key, ...owner, '--at', String(state.version), '--contract', worker.readiness.contract.digest, '--evidence', 'contract v1');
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

function measure(mode, toolkit) {
  const lean = mode === 'optimized';
  const optimized = lean || values['same-flow'];
  const root = temp('benchmark-');
  const raw = (...args) => run(root, process.execPath, ['.matt/runtime/tasks.mjs', ...args]).trim();
  const scenarios = {};
  const byCommand = {}, byRole = {};
  try {
    prepare(root, toolkit);
    let previous;
    for (const name of names) {
      const metrics = { commands: 0, outputChars: 0, launchedAgents: 0, hostTokens: usage[mode]?.[name] ?? null };
      const call = (...args) => call.as('architect', ...args);
      call.as = (role, ...args) => {
        if (lean && ['intake', 'check', 'handoff'].includes(args[0])) args.push('--lean');
        if (lean && args[0] === 'context') args.push('--view', 'verify');
        const output = raw(...args);
        const size = [...output].length;
        for (const row of [metrics, byCommand[args[0]] ??= { commands: 0, outputChars: 0 }, byRole[role] ??= { commands: 0, outputChars: 0 }]) {
          row.commands++;
          row.outputChars += size;
        }
        return JSON.parse(output);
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
      const roles = name === 'full' ? ['backend', 'frontend'] : [name === 'standard' ? 'backend' : 'frontend'];
      const keys = roles.map(role => deliver(call, name, role, optimized));
      for (const key of keys) {
        const task = call('context', key);
        call('verify', key, '--actor', 'architect', '--candidate', task.candidate, '--at', String(task.version), '--result', 'not-run', '--evidence', 'E2E off', '--brief');
      }
      if (!optimized) call('finalize', name, '--brief');
      const preview = call('checkpoint', name, '--brief');
      assert.equal(preview.progress.delivered, roles.length);
      assert.equal(preview.progress.notRun, roles.length);
      assert.equal(preview.progress.passed, 0);
      const confirm = optimized ? ['--if-revision', preview.previewRevision] : [];
      assert.equal(call('checkpoint', name, '--apply', '--brief', ...confirm).readBack, true);
      metrics.recordedAgents = JSON.parse(raw('finalize', name)).metrics.recordedAgents;
      scenarios[name] = metrics;
    }
  } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
  const total = {};
  for (const field of Object.keys(scenarios.fast)) {
    const counts = Object.values(scenarios).map(item => item[field]);
    total[field] = counts.includes(null) ? null : counts.reduce((sum, value) => sum + value, 0);
  }
  return { version: JSON.parse(get(toolkit, 'package.json')).version, scenarios, total, byCommand, byRole };
}

console.log(JSON.stringify({ baseline: measure('baseline', resolve(values.baseline ?? source)), optimized: measure('optimized', source) }, null, 2));
