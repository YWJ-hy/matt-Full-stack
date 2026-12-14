import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { source } from '../src/release.mjs';
import { get, put, repo, run, snapshot, temp } from './helpers.mjs';

const approval = ['--tier', 'full', '--return-to', 'chat', '--basis', 'approved batch'];
const dispatcher = ['--actor', 'matt'];
const reviews = ['--tests', 'tests passed', '--revision', 'patch', '--spec', 'scenarios', '--standards', 'rules',
  '--reviewer', 'first:standards', '--reviewer', 'second:spec', '--evidence', 'delivery'];

function fixture() {
  const root = temp('coverage-');
  const ui = repo(root, 'ui', true), api = repo(root, 'api', false);
  snapshot(ui);
  snapshot(api);
  put(api, '.matt-docs.json', { version: 1, specs: 'requirements', agentDocs: 'rules' });
  run(root, process.execPath, [join(source, 'bin/matt.mjs'), 'init', '--apply', '--e2e', 'off']);
  const path = join(api, 'requirements', '排班');
  const entry = join(root, '.matt/runtime/tasks.mjs');
  const template = (name, content) => get(root, `.matt/spec-templates/${name}.md`).replace(/^(\|[-|]+\|)\r?$/m, `$1\n${content}`);
  const call = (...args) => JSON.parse(run(ui, process.execPath, [entry, ...args]));
  const denied = (...args) => run(ui, process.execPath, [entry, ...args], 1);
  const shared = template('shared', '| S1 | 成员 | 领取 | 进入我的排班 |') + '\nUX: none 沿用现状\n';
  const cases = template('acceptance', '| C1 | S1 | 成员 | 领取 | 可见 |');
  const card = template('task', '| backend | S1 | [后端](backend.md) |');
  put(path, 'shared.md', shared);
  const pack = (dir, text = card) => {
    put(dir, 'task.md', text);
    put(dir, 'backend.md', 'S1 只允许领取一次');
    put(dir, 'acceptance.md', cases);
  };
  const start = key => {
    const claim = call('dispatch', key, ...dispatcher, ...approval);
    return call('start', key, '--actor', key, '--at', '2', '--claim-id', claim.claimId);
  };
  return { root, path, template, shared, cases, card, pack, call, denied, start };
}

test('轻量和普通单只更新自动进度时保持交接修订，手改规格或受管块不能沿用', () => {
  const { path, call, denied } = fixture();
  for (const tier of ['fast', 'standard']) {
    const dir = join(path, '..', tier);
    const key = `frontend/${tier}`;
    const card = `UX: none 沿用现状\nS1 保留原权限\n## 分端职责\n| 键 | 场景 |\n|---|---|\n| ${key} | S1 |\n`;
    put(dir, 'task.md', tier === 'fast' ? card : (card + '## 交付记录\n原有说明\n').replaceAll('\n', '\r\n'));
    const claim = call('dispatch', key, ...dispatcher, '--tier', tier, '--basis', 'S1', '--return-to', 'chat');
    const revision = call('handoff', key).handoffRevision;
    const open = ['handoff', key, '--revision', revision, '--brief'];
    assert.equal(call('checkpoint', tier, '--apply').changed, true);
    assert.equal(call(...open).handoffRevision, revision);
    call('sent', key, ...dispatcher, '--at', '2', '--claim-id', claim.claimId, '--evidence', 'sent');
    assert.equal(call('checkpoint', tier, '--apply').changed, true);
    assert.equal(call(...open).version, 3);
    const saved = get(dir, 'task.md');
    for (const edit of [saved.replace('保留原权限', '放开权限'), saved + '新规则\n', saved.replace('阶段历史', '手改历史'), saved.replace('<!-- /matt:progress -->', '')]) {
      put(dir, 'task.md', edit);
      assert.match(denied(...open), /交接修订|阶段记录/);
    }
    put(dir, 'task.md', saved.replace('保留原权限', '修改规则'));
    call('checkpoint', tier, '--apply');
    assert.match(denied(...open), /交接修订/);
  }
});

test('精简回执保留版本、下一步和阻塞，完整历史与独立审查不变', () => {
  const { path, pack, call, denied } = fixture();
  const key = 'backend/排班/T01';
  pack(join(path, 'task1-领取'));
  const brief = (command, ...args) => call(command, key, '--brief', ...args);
  const claim = brief('dispatch', ...dispatcher, ...approval, '--integration', 'frontend/其他');
  assert.equal(claim.next.action, 'confirm-dispatch');
  assert.equal(claim.version, 2);
  assert.deepEqual(claim.integrationBlockedBy, ['frontend/其他']);
  const sent = brief('sent', ...dispatcher, '--at', '2', '--claim-id', claim.claimId, '--evidence', 'message');
  assert.equal(sent.status, 'sent');
  const owner = ['--actor', 'api'];
  brief('start', ...owner, '--at', String(sent.version), '--claim-id', claim.claimId);
  const progress = ['progress', key, '--brief', ...owner, '--at', '4', '--evidence', 'tests'];
  const receipt = call(...progress);
  assert.equal(receipt.version, 5);
  assert.match(denied(...progress), /版本/);
  assert.match(denied('complete', key, '--brief', ...owner, '--at', '5', ...reviews.slice(0, 10), '--evidence', 'delivery'), /reviewer/);
  const live = brief('context');
  const full = call('context', key);
  assert.deepEqual(live.next, full.next);
  assert.ok(JSON.stringify(live).length < JSON.stringify(full).length / 2);
  assert.deepEqual(call('list', '--brief'), brief('list'));
  for (const result of [claim, sent, receipt, live, ...brief('list')]) {
    for (const field of ['history', 'roleConstraints', 'session', 'reviewers', 'documents', 'lastReceipt']) assert.ok(!(field in result));
  }
  const [detail] = call('list', key);
  assert.equal(detail.history.length, 5);
  assert.equal(detail.history.at(-1).evidence, 'tests');
  assert.ok(detail.history.every(event => !('brief' in event)));
  assert.equal(brief('complete', ...owner, '--at', '5', ...reviews).next.action, 'wait-integration');
});

test('阶段摘要保留阻塞、用例缺口、复验步骤与保存结果，不重复回传报告', () => {
  const { path, call, denied, pack, start } = fixture();
  const key = 'backend/排班/T01';
  pack(join(path, 'task1-领取'));
  start(key);
  call('complete', key, '--actor', key, '--at', '3', ...reviews, '--unchecked', 'C1 待真实联调');
  put(path, 'delivery.md', 'Integration: C1 | mock | 仅替身\nPending: P1 | 名册 | 未联调 | 名册部署 | 复验 C1\n');
  for (const command of ['finalize', 'resume']) {
    const full = call(command, '排班');
    const brief = call(command, '排班', '--brief');
    assert.equal(brief.brief, true);
    assert.equal(brief.requirement, '排班');
    assert.equal(brief.progress.phase, full.progress.phase);
    assert.deepEqual(brief.progress.integration, full.progress.integration);
    assert.deepEqual(brief.progress.pending, full.progress.pending);
    assert.deepEqual(brief.steps, full.steps);
    assert.equal(brief.tasks[0].unchecked, 'C1 待真实联调');
    assert.equal(brief.tasks[0].revision, 'patch');
    assert.equal(brief.tasks[0].targets, undefined);
    assert.equal(brief.tasks[0].stageMs, undefined);
    assert.ok(JSON.stringify(brief).length < JSON.stringify(full).length);
  }
  const preview = call('checkpoint', '排班', '--brief');
  assert.equal(preview.applied, false);
  assert.equal(preview.content, call('checkpoint', '排班').content);
  assert.equal(preview.progress.scenes, undefined);
  assert.equal(get(path, 'delivery.md').includes('阶段进度'), false);
  const applied = call('checkpoint', '排班', '--brief', '--apply');
  assert.ok(applied.current && applied.applied && applied.readBack && applied.changed);
  assert.equal(applied.content, undefined);
  assert.equal(applied.document, preview.document);
  assert.ok(get(path, 'delivery.md').includes(preview.content));
  assert.equal(call('checkpoint', '排班', '--apply', '--brief').changed, false);
  put(path, 'delivery.md', get(path, 'delivery.md').replace('<!-- /matt:progress -->', ''));
  assert.match(call('finalize', '排班', '--brief').progress.issue, /标记/);
  assert.match(denied('checkpoint', '排班', '--apply', '--brief'), /标记/);
});

test('完整单按模板检查所有场景、角色与用例，分包批准只约束本包', () => {
  const { root, path, shared, cases, pack, call, denied } = fixture();
  const key = 'backend/排班/T01';
  const first = join(path, 'task1-领取');
  pack(first);
  put(path, 'shared.md', shared.replace('进入我的排班 |', '进入我的排班 |\n| S2 | 主管 | 分配 | 已分配 |'));
  assert.deepEqual(JSON.parse(denied('check', '排班')).uncovered, ['S2']);
  put(first, 'acceptance.md', cases.replace('C1 | S1', 'C1 | S2'));
  assert.match(denied('dispatch', key, ...approval, ...dispatcher), /未分配的场景/);
  assert.equal(existsSync(join(root, '.matt/private/tasks.json')), false);
  put(first, 'acceptance.md', cases);
  assert.match(denied('approve', 'frontend/排班/T1', ...approval), /未给 frontend/);
  const other = join(path, 'task02');
  pack(other);
  for (const file of ['task.md', 'acceptance.md']) put(other, file, get(other, file).replaceAll('S1', 'S2'));
  const report = call('check', '排班');
  assert.deepEqual(report.issues, []);
  assert.equal(report.packages.length, 2);
  const draft = call('checkpoint', '排班').progress;
  assert.equal(draft.total, 2);
  const pending = call('finalize', '排班', '--brief');
  assert.deepEqual(pending.progress.missing, draft.missing);
  assert.deepEqual(pending.progress.unpassedScenes.toSorted(), ['S1', 'S2']);
  assert.equal(draft.scenes.length, 2);
  assert.equal(draft.delivered, 0);
  assert.deepEqual(report.packages.find(plan => plan.keys.includes(key)).mapping, [{ scene: 'S1', roles: ['backend'], cases: ['C1'] }]);
  assert.equal(existsSync(join(root, '.matt/private/tasks.json')), false);
  call('approve', key, ...approval);
  assert.deepEqual(call('finalize', '排班').coverage.unregistered, ['backend/排班/T02']);
  put(other, 'acceptance.md', '');
  assert.equal(call('context', key).next.action, 'claim');
  put(first, 'acceptance.md', cases.replace('可见', '需复核'));
  assert.match(denied('claim', key, ...dispatcher, '--at', '1'), /变化/);
  put(path, 'shared.md', shared.replace('Coverage: v1', ''));
  assert.match(denied('claim', key, ...dispatcher, '--at', '1'), /Coverage/);
});

test('外部能力区分开发、联调与验收，证据变化使通过记录失效', () => {
  const { root, path, template, card, pack, call, denied, start } = fixture();
  const key = 'backend/排班';
  pack(path, card + '\nDependency: backend development people contract\nDependency: backend acceptance audit\n');
  const update = (people, audit, revision = 'v1') => put(path, 'architecture.md', template('architecture', '| S1 | 领取 | 名单 | 状态 | 创建账号 |')
    .replace(/^\|---\|---\|---\|---\|$/m, `$&\n| people | 目录 | ${people} | 名单 ${revision} |\n| audit | 审计 | ${audit} | 回执 |`));
  assert.match(denied('dispatch', key, ...approval, ...dispatcher), /architecture.md/);
  update('requirements', 'missing');
  assert.match(denied('dispatch', key, ...approval, ...dispatcher), /未就绪：people/);
  update('contract', 'implemented');
  start(key);
  const context = () => call('context', key);
  assert.equal(context().documents.files.architecture, join(path, 'architecture.md'));
  call('complete', key, '--actor', key, '--at', '3', ...reviews);
  assert.equal(context().next.action, 'wait-integration');
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  const verify = ['verify', key, ...dispatcher, '--at', '4', '--result', 'passed', '--evidence', 'actual pair', '--candidate'];
  assert.match(denied(...verify, context().candidate), /people/);
  update('verified', 'implemented');
  assert.equal(context().next.action, 'wait-acceptance');
  assert.match(denied(...verify, context().candidate), /audit/);
  update('verified', 'verified');
  call(...verify, context().candidate);
  assert.equal(context().acceptance, 'passed');
  put(path, 'delivery.md', 'Integration: C1 | mock | 替身测试\n');
  assert.equal(call('finalize', '排班').progress.phase, '待真实联调');
  assert.equal(call('resume', '排班').steps[0].action, 'resolve-pending');
  put(path, 'delivery.md', 'Integration: C1 | real | v1 真实版本测试通过\n');
  assert.equal(call('finalize', '排班').progress.phase, '已验收');
  update('verified', 'verified', 'v2');
  assert.equal(context().acceptance, 'stale');
  assert.equal(call('finalize', '排班').progress.phase, '待复验');
  assert.equal(call('finalize', '排班', '--brief').tasks[0].acceptance, 'stale');
});

test('同包双端按当前契约及本地引用交接，禁止漏确认或沿用过期摘要', () => {
  const { path, card, pack, call, denied, start } = fixture();
  const backend = 'backend/排班', frontend = 'frontend/排班';
  pack(path, card.replace('| backend |', '| frontend | S1 | [前端](frontend.md) |\n| backend |'));
  put(path, 'frontend.md', 'S1 领取');
  const context = key => call('context', key);
  const send = (key, version, hash) => ['progress', key, '--actor', key, '--at', String(version), '--contract', hash, '--evidence', 'checked fields'];
  const complete = (key, version) => ['complete', key, '--actor', key, '--at', String(version), ...reviews];
  assert.deepEqual(start(backend).integration, [frontend]);
  assert.equal(context(backend).next.action, 'publish-contract');
  assert.match(denied('dispatch', frontend, ...approval, ...dispatcher), /api.md/);
  put(path, 'api.md', 'API-Revision: v1\nAPI-File: design/../shared.md');
  assert.match(denied(...send(backend, 3, 'x')), /路径/);
  put(path, 'api.md', 'API-Revision: v1\nAPI-File: design/api.yaml');
  put(path, 'design/api.yaml', 'operationId: claim');
  const revision = context(backend).readiness.contract.digest;
  assert.match(denied('dispatch', frontend, ...approval, ...dispatcher), /等待 Backend/);
  call(...send(backend, 3, revision));
  assert.deepEqual(start(frontend).integration, [backend]);
  assert.equal(context(frontend).next.action, 'confirm-contract');
  assert.match(denied(...complete(frontend, 3)), /progress --contract/);
  call(...send(frontend, 3, revision));
  put(path, 'design/api.yaml', 'operationId: claimSeat');
  assert.match(denied(...complete(backend, 4)), /progress --contract/);
  assert.match(denied(...send(backend, 4, revision)), /契约摘要/);
  const next = context(backend).readiness.contract.digest;
  assert.match(denied(...send(frontend, 4, next)), /等待 Backend/);
  call(...send(backend, 4, next));
  assert.match(denied(...complete(frontend, 4)), /progress --contract/);
  call(...send(frontend, 4, next));
  call(...complete(backend, 5));
  call(...complete(frontend, 5));
  assert.equal(context(backend).next.action, 'verify');
  put(path, 'api.md', 'API-Revision: v2\nAPI-File: design/api.yaml');
  assert.match(context(frontend).integrationIssue, /契约已失效/);
  for (const key of [frontend, backend]) assert.equal(context(key).next.action, 'resolve-scope');
});

test('无跨端契约时保留组合检查，分端依赖只阻止对应端开工', () => {
  const { path, card, pack, call, denied, start } = fixture();
  const backend = 'backend/排班', frontend = 'frontend/排班';
  pack(path, card.replace('| backend |', '| frontend | S1 | [前端](frontend.md) |\n| backend |') +
    '\nContract: none 两端沿用已有入口，无接口变更\nDependency: backend development queue\n');
  put(path, 'frontend.md', 'S1 领取');
  put(path, 'architecture.md', '| 能力 ID | 提供方 | 状态 | 版本与证据 |\n|---|---|---|---|\n| queue | 任务中心 | conflict | 版本不符 |');
  assert.equal(start(frontend).readiness.contract, undefined);
  assert.match(denied('dispatch', backend, ...dispatcher, ...approval), /queue/);
  const task = call('complete', frontend, '--actor', frontend, '--at', '3', ...reviews);
  assert.deepEqual(task.integrationBlockedBy, [backend]);
  assert.equal(task.next.action, 'wait-integration');
});

test('阶段交付保留原文，索引反查上游，只续接剩余任务，不把替身或未执行计为验收通过', () => {
  const { root, path, card, pack, call, start, denied } = fixture();
  const key = 'backend/排班';
  pack(path, card + '\nDependency: backend development roster contract\n');
  put(path, 'architecture.md', '| 能力 ID | 提供方 | 状态 | 版本与证据 |\n|---|---|---|---|\n| roster | 目录 | contract | 合同 v1 |');
  const original = '# 原有交付\r\n\r\nPending: P01 | 名册 | 核对名单 | 真实版本可用 | 联调并读回\r\n';
  put(path, 'delivery.md', original);
  start(key);
  call('complete', key, '--actor', key, '--at', '3', ...reviews);
  const first = call('checkpoint', '排班');
  assert.equal(first.progress.scenes[0].delivered, true);
  assert.equal(first.progress.scenes[0].passed, false);
  assert.equal(first.progress.pending[0].next, '联调并读回');
  assert.equal(get(path, 'delivery.md'), original);
  assert.equal(existsSync(join(root, '.matt/private/requirements.json')), false);
  call('checkpoint', '排班', '--apply');
  const saved = get(path, 'delivery.md');
  assert.ok(saved.startsWith(original));
  assert.match(saved, /部分交付.*等待依赖/);
  assert.doesNotMatch(saved, /tests passed|approved batch|合同 v1/);
  assert.equal(call('checkpoint', '排班', '--apply').changed, false);
  assert.equal(get(path, 'delivery.md'), saved);
  assert.deepEqual(call('pending')[0].waitingFor, ['名册']);
  const parent = join(path, '..', '名册');
  put(parent, 'task.md', '# 提供名单\nProvides: roster\n');
  const sourceKey = 'backend/名册';
  const claim = call('dispatch', sourceKey, '--actor', 'matt', '--tier', 'fast', '--return-to', 'chat', '--basis', 'ok');
  call('start', sourceKey, '--actor', sourceKey, '--claim-id', claim.claimId, '--at', '2');
  assert.deepEqual(call('finalize', '名册').progress.reminders, []);
  call('complete', sourceKey, '--actor', sourceKey, '--at', '3', ...reviews);
  const upper = call('checkpoint', '名册', '--apply');
  assert.equal(upper.progress.reminders[0].requirement, '排班');
  assert.deepEqual(upper.progress.reminders[0].capabilities, ['roster']);
  assert.deepEqual(call('checkpoint', '名册', '--apply', '--brief').progress.reminders, upper.progress.reminders);
  assert.ok(upper.document.endsWith('task.md'));
  const ledger = get(root, '.matt/private/tasks.json');
  assert.equal(call('resume', '排班').steps[0].action, 'wait-integration');
  put(path, 'architecture.md', get(path, 'architecture.md').replace('contract', 'verified'));
  put(path, 'delivery.md', saved.replace('Pending:', 'Resolved:'));
  const resumed = call('resume', '排班');
  assert.equal(resumed.steps[0].action, 'verify');
  assert.equal(get(root, '.matt/private/tasks.json'), ledger);
  call('verify', key, ...dispatcher, '--at', '4', '--result', 'not-run', '--evidence', 'e2e off', '--candidate', resumed.tasks[0].candidate);
  assert.ok(call('pending').find(item => item.id === '排班').changed);
  assert.equal(call('checkpoint', '排班', '--apply').progress.phase, '已交付，E2E 未执行');
  assert.equal(get(path, 'delivery.md').match(/^- \d{4}-/gm).length, 2);
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  assert.equal(call('resume', '排班').steps[0].action, 'verify');
  assert.deepEqual(call('finalize', '名册').progress.reminders, []);
  put(path, 'delivery.md', saved.replace('<!-- /matt:progress -->', ''));
  assert.match(denied('checkpoint', '排班', '--apply'), /标记/);
  assert.match(call('finalize', '排班').progress.issue, /标记/);
});
