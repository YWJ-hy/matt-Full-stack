import test from 'node:test';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, realpathSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { source } from '../src/release.mjs';
import { apply } from '../src/orca/install.mjs';
import { doctor } from '../src/orca/doctor.mjs';
import { pathToFileURL } from 'node:url';
import { previewUx } from '../src/orca/preview-ux.mjs';
import { delegateReview } from '../src/orca/delegate-review.mjs';
import { buildPlan, configuration, configPath, groupPlan, installerCommand, markerPath, roles, statePath, team as orcaTeam } from '../src/orca/plan.mjs';
import { createClient, executable } from '../src/orca/cli.mjs';
import { digest } from '../src/orca/files.mjs';
import { get, put, repo, run, snapshot, temp } from './helpers.mjs';
import { applyDevelopmentSql, confirmDevelopmentSql, planDevelopmentChange } from '../templates/runtime/database-mcp/development.mjs';
import { confirmWithPerson } from '../templates/runtime/database-mcp/confirmation.mjs';

test('整版批准后两入口竞争同一认领，未登记项与开发依赖受检，返修沿用原树', async () => {
  const f = fixture();
  put(f.root, '.matt/sessions.json', { version: 1, roles: { frontend: { worktree: true }, backend: { worktree: true } } });
  const entry = join(f.root, '.matt/runtime/tasks.mjs');
  const call = (...args) => JSON.parse(run(f.frontend, process.execPath, [entry, ...args]));
  const denied = (...args) => run(f.frontend, process.execPath, [entry, ...args], 1);
  const ui = 'frontend/reschedule/T01', api = 'backend/reschedule/T01';
  const unapproved = 'backend/reschedule/T02';
  assert.deepEqual(call('list'), []);
  assert.ok(!existsSync(join(f.root, '.matt/private/tasks.json')));
  assert.match(denied('claim', unapproved, '--at', '1', '--actor', 'matt'), /批准/);
  call('approve', ui, '--basis', 'v1 整版同意 / chat 1', '--return-to', 'matt', '--integration', api);
  call('approve', api, '--basis', 'v1 整版同意 / chat 1', '--return-to', 'matt', '--needs', ui);
  assert.match(denied('claim', api, '--at', '1', '--actor', 'matt'), /开发依赖/);
  const contenders = await Promise.allSettled(['matt', 'direct'].map(actor =>
    promisify(execFile)(process.execPath, [entry, 'claim', ui, '--at', '1', '--actor', actor], { cwd: f.backend, windowsHide: true })));
  assert.equal(contenders.filter(result => result.status === 'fulfilled').length, 1);
  const [claim] = call('list', ui);
  assert.equal(claim.status, 'claimed');
  assert.deepEqual(claim.developmentBlockedBy, []);
  assert.deepEqual(claim.integrationBlockedBy, [api]);
  const followed = call('follow', ui, '--return-to', 'new-chat');
  assert.deepEqual(followed.returns, ['matt', 'new-chat']);
  const step = (command, task, ...args) => call(command, task.key, '--at', String(task.version), ...args);
  const worker = ['--actor', 'frontend-session'];
  const sent = step('sent', followed, '--actor', claim.dispatcher, '--claim-id', claim.claimId, '--evidence', 'message sent');
  assert.equal(sent.status, 'sent');
  const accepted = step('accept', sent, ...worker, '--claim-id', claim.claimId);
  assert.equal(accepted.status, 'accepted');
  assert.match(denied('start', ui, '--at', String(accepted.version), ...worker, '--claim-id', claim.claimId), /实际启动回执/);
  let current = step('start', accepted, ...worker, '--claim-id', claim.claimId, '--evidence', 'worker started');
  assert.match(denied('start', ui, '--at', String(current.version), '--actor', 'other', '--claim-id', claim.claimId), /重复开工/);
  current = step('progress', current, ...worker, '--tree', 'tree-1', '--evidence', 'stage 1 receipt');
  const held = step('hold', current, '--evidence', 'needs rework');
  const revised = step('approve', held, '--basis', 'v2 整版同意 / chat 2', '--return-to', 'matt', '--integration', api);
  const retry = step('claim', revised, '--actor', 'matt');
  assert.notEqual(retry.claimId, claim.claimId);
  assert.match(denied('start', ui, '--at', String(retry.version), ...worker, '--claim-id', claim.claimId), /核对派单/);
  current = step('start', retry, ...worker, '--claim-id', retry.claimId);
  assert.equal(current.tree, 'tree-1');
  assert.match(denied('progress', ui, '--at', String(current.version), ...worker, '--tree', 'tree-2', '--evidence', 'wrong tree'), /其他工作树/);
  current = step('deliver', current, ...worker, '--evidence', 'fixed version and test receipt');
  assert.equal(call('claim', api, '--at', '1', '--actor', 'matt').status, 'claimed');
  const service = ['--actor', 'test-server'], cleanup = ['--actor', 'matt', '--evidence', 'merge and clean tree checked; cleanup approved'];
  current = step('use', current, ...service);
  assert.match(denied('cleanup', ui, '--at', String(current.version), ...cleanup), /占用/);
  current = step('release', current, ...service);
  current = step('cleanup', current, ...cleanup);
  assert.match(denied('use', ui, '--at', String(current.version), ...service), /正在清理/);
  assert.equal(step('removed', current, '--actor', 'matt', '--evidence', 'Orca receipt; branch retained').cleanup.state, 'removed');
  assert.deepEqual(call('list', unapproved), []);
  const [apiTask] = call('list', api);
  const canceled = step('cancel', apiTask, '--evidence', 'dispatch withdrawn, no worker started');
  assert.equal(canceled.status, 'canceled');
  assert.match(denied('hold', api, '--at', String(canceled.version), '--evidence', 'late reply'), /已取消/);
});

test('单端文案直收和跨端权限单分别记录派审人、受验组合与合回回执', () => {
  const { root, frontend: uiRepo, backend: apiRepo } = fixture();
  const entry = join(root, '.matt/runtime/tasks.mjs');
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const summary = key => call('summary', key)[0];
  const step = (cmd, task, ...flags) => call(cmd, task.key, '--at', String(task.version), ...flags);
  const denied = (cmd, task, ...flags) => run(root, process.execPath, [entry, cmd, task.key, '--at', String(task.version), ...flags], 1);
  function implement(task, dispatcher, owner, evidence) {
    const claim = step('claim', task, '--actor', dispatcher);
    const working = step('start', claim, '--actor', owner, '--claim-id', claim.claimId);
    if (task.tier) return step('complete', working, '--actor', owner, '--revision', evidence, '--tests', 'tests passed',
      '--standards', 'standards report', '--spec', 'spec report', '--reviewer', 'reviewer-1:standards,spec', '--evidence', evidence);
    return step('deliver', working, '--actor', owner, '--evidence', evidence);
  }
  assert.deepEqual(call('summary'), []);
  assert.ok(!existsSync(join(root, '.matt/private/tasks.json')));
  const approved = call('approve', 'frontend/save-label', '--basis', 'chat: 改为保存', '--return-to', 'ui-chat');
  const local = implement(approved, 'ui-chat', 'ui-chat', 'task.md#button-test');
  const card = summary(local.key);
  assert.equal(card.reviewRequester, 'ui-chat');
  assert.equal(card.deliveryEvidence, 'task.md#button-test');
  assert.equal(card.acceptance, 'unrecorded');
  assert.equal(card.merge, 'unrecorded');
  const args = ['--actor', 'ui-chat', '--candidate', card.candidate, '--evidence', 'task.md#quality'];
  assert.match(denied('verify', local, ...args, '--result', 'passed'), /E2E 已关闭/);
  const reviewed = step('verify', local, ...args, '--result', 'not-run');
  assert.equal(summary(local.key).acceptance, 'not-run');
  step('merged', reviewed, '--actor', 'ui-chat', '--evidence', 'task.md#landed-sha');
  assert.equal(summary(local.key).merge, 'merged');

  snapshot(uiRepo);
  snapshot(apiRepo);
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  const ui = 'frontend/delegate-reschedule', api = 'backend/delegate-reschedule';
  put(root, 'spec/delegate-reschedule/task.md', `UX: none 沿用现有展示\n## 分端职责\n| 任务键 | 场景 |\n|---|---|\n| \`${ui}\` | S1 |\n| ${api} | S1 |`);
  const batch = ['--tier', 'standard', '--basis', 'approved: use existing access rules', '--return-to', 'matt-chat'];
  let backend = call('approve', api, ...batch);
  assert.deepEqual(backend.integration, [ui]);
  const frontend = implement(call('approve', ui, ...batch), 'matt-chat', 'ui-owner', 'ui SHA-1');
  assert.equal(summary(ui).reviewRequester, 'ui-owner');
  const verifyArgs = (candidate, actor = 'matt-chat') => ['--actor', actor, '--candidate', candidate, '--result', 'passed', '--evidence', 'delivery.md#pair-1'];
  assert.match(denied('verify', frontend, ...verifyArgs(summary(ui).candidate)), /依赖未就绪/);
  backend = implement(backend, 'matt-chat', 'api-owner', 'api SHA-1');
  assert.equal(summary(api).reviewRequester, 'api-owner');
  const candidate = summary(ui).candidate;
  assert.match(denied('verify', frontend, ...verifyArgs(candidate, 'ui-owner')), /派发会话/);
  const signed = step('verify', frontend, ...verifyArgs(candidate));
  assert.equal(summary(ui).acceptance, 'passed');
  assert.equal(summary(ui).merge, 'unrecorded');
  const held = step('hold', backend, '--evidence', 'permission fix');
  implement(step('approve', held, ...batch, '--integration', ui), 'matt-chat', 'api-owner', 'api SHA-2');
  assert.equal(summary(ui).acceptance, 'stale');
  assert.equal(summary(ui).acceptanceEvidence, 'delivery.md#pair-1');
  assert.match(denied('verify', signed, ...verifyArgs(candidate)), /换版后复验/);
  step('verify', signed, '--actor', 'matt-chat', '--candidate', summary(ui).candidate, '--result', 'failed', '--evidence', 'delivery.md#pair-2');
  assert.equal(summary(ui).acceptance, 'failed');
});

test('合并目标前移后，原验收回执保留，但当前组合必须复验', () => {
  const { root, backend } = fixture();
  snapshot(backend);
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  const key = 'backend/payment';
  const call = (...args) => JSON.parse(run(root, process.execPath, ['.matt/runtime/tasks.mjs', ...args]));
  const step = (cmd, task, ...flags) => call(cmd, key, '--at', String(task.version), '--actor', 'matt', ...flags);
  const summary = () => call('summary', key)[0];
  const approved = call('approve', key, '--basis', 'v1 approved', '--return-to', 'matt');
  const claim = step('claim', approved);
  const working = step('start', claim, '--claim-id', claim.claimId);
  const delivered = step('deliver', working, '--evidence', 'delivery.md#backend');
  const original = summary().candidate;
  const signed = step('verify', delivered, '--candidate', original, '--result', 'passed', '--evidence', 'delivery.md#quality-1');
  assert.equal(summary().acceptance, 'passed');

  put(backend, 'teammate.txt', 'new target content');
  snapshot(backend);
  const current = summary();
  assert.equal(current.acceptance, 'stale');
  assert.notEqual(current.candidate, original);
  assert.equal(current.acceptanceEvidence, 'delivery.md#quality-1');
  assert.match(run(root, process.execPath, ['.matt/runtime/tasks.mjs', 'verify', key, '--at', String(signed.version), '--actor', 'matt',
    '--candidate', original, '--result', 'passed', '--evidence', 'late receipt'], 1), /换版后复验/);
  step('verify', signed, '--candidate', current.candidate, '--result', 'passed', '--evidence', 'delivery.md#quality-2');
  assert.equal(summary().acceptance, 'passed');
});

test('跨端验收按选定目标跟踪已抓取的上游提交，不受无关 checkout 分支影响', () => {
  const { root, frontend, backend } = fixture();
  snapshot(frontend);
  snapshot(backend);
  const git = (...args) => run(backend, 'git', args).trim();
  const base = git('rev-parse', 'HEAD');
  git('branch', 'release', base);
  git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
  git('update-ref', 'refs/remotes/origin/release', base);
  git('branch', '--set-upstream-to=origin/release', 'release');

  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  const call = (...args) => JSON.parse(run(root, process.execPath, ['.matt/runtime/tasks.mjs', ...args]));
  const step = (cmd, task, ...flags) => call(cmd, task.key, '--at', String(task.version), '--actor', 'matt', ...flags);
  const api = 'backend/payment', ui = 'frontend/payment';
  const deliver = (key, ...flags) => {
    const approved = call('approve', key, '--basis', 'v1 approved', '--return-to', 'matt', ...flags);
    const claimed = step('claim', approved);
    const working = step('start', claimed, '--claim-id', claimed.claimId);
    return step('deliver', working, '--evidence', 'delivery.md#implementation');
  };
  deliver(api);
  const delivered = deliver(ui, '--integration', api);
  const target = ['--target-branch', 'backend=release'];
  const [initial] = call('summary', ui, ...target);
  assert.deepEqual(initial.targets.backend, { branch: 'release', sha: base, upstream: 'refs/remotes/origin/release', upstreamSha: base });
  step('verify', delivered, ...target, '--candidate', initial.candidate, '--result', 'passed', '--evidence', 'delivery.md#quality');
  put(backend, 'other-branch.txt', 'new content');
  snapshot(backend);

  assert.equal(call('summary', ui)[0].acceptance, 'passed');
  git('update-ref', 'refs/remotes/origin/release', git('rev-parse', 'HEAD'));
  const [current] = call('summary', ui);
  assert.equal(current.targets.backend.sha, base);
  assert.notEqual(current.targets.backend.upstreamSha, base);
  assert.equal(current.acceptance, 'stale');
});

test('普通单拒绝歧义表，旧单漏登对端不能沿用单端验收', () => {
  const { root, frontend } = fixture();
  snapshot(frontend);
  const key = 'frontend/name', entry = '.matt/runtime/tasks.mjs', card = 'spec/name/task.md';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const denied = (...args) => run(root, process.execPath, [entry, ...args], 1);
  const actor = ['--actor', 'chat'];
  const dispatch = ['dispatch', key, '--tier', 'standard', ...actor, '--return-to', 'chat', '--basis', 'v1'];
  const header = 'UX: none 现有列表\n## 分端职责\n| 任务键 | 场景 |\n|---|---|\n';
  for (const row of ['', '| backend/name | S1 |', '| frontend/name | S1 |\n| backend/other | S1 |']) {
    put(root, card, header + row);
    assert.match(denied(...dispatch), /分端职责/);
  }
  const single = header + '| frontend/name | S1 |\n';
  put(root, card, single + '## 交付记录\n| backend/name | S1 |');
  const claim = call(...dispatch);
  assert.deepEqual(claim.integration, []);
  call('start', key, ...actor, '--at', '2', '--claim-id', claim.claimId);
  call('complete', key, ...actor, '--at', '3', '--revision', 'sha', '--tests', 'ok', '--standards', 'ok', '--spec', 'ok', '--reviewer', 'peer:standards,spec', '--evidence', 'S1');
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  const verify = ['verify', key, ...actor, '--candidate', call('summary', key)[0].candidate, '--result', 'passed', '--evidence', 'S1'];
  call(...verify, '--at', '4');
  put(root, card, single + '| backend/name | S1 |');
  assert.equal(call('summary', key)[0].acceptance, 'stale');
  assert.match(denied(...verify, '--at', '5'), /漏登 backend\/name/);
});

test('日常派单按真实回执推进，自动从任务卡登记跨端验收组合', () => {
  const { root, frontend } = fixture();
  const entry = '.matt/runtime/tasks.mjs', key = 'frontend/filters';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const denied = (...args) => run(root, process.execPath, [entry, ...args], 1);
  put(root, '.matt/sessions.json', { version: 1, roles: { frontend: { worktree: true } } });
  const dispatch = ['dispatch', key, '--actor', 'matt', '--basis', 'v1 S1 chat', '--return-to', 'chat', '--tier', 'standard'];
  assert.match(denied(...dispatch), /task.md/);
  put(root, 'spec/filters/task.md', 'UX: none 现有控件\nS1 按处理人筛选\n\n## 分端职责\n\n| 责任端 / 任务键 | 场景 ID | 本端改动 |\n|---|---|---|\n| frontend/filters | S1 | 列表筛选 |\n| backend/filters | S1 | 筛选查询 |\n');
  assert.match(denied(...dispatch, '--needs', 'backend/missing'), /开发依赖/);
  assert.deepEqual(call('list'), []);
  const claimed = call(...dispatch);
  assert.equal(claimed.status, 'claimed');
  assert.equal(claimed.next.action, 'confirm-dispatch');
  assert.equal(claimed.version, 2);
  assert.equal(claimed.roleConstraints.role, 'frontend');
  assert.deepEqual(claimed.integration, ['backend/filters']);
  assert.match(denied(...dispatch), /版本/);
  const owner = ['--actor', 'front-chat'];
  const begin = ['begin', key, ...owner, '--claim-id', claimed.claimId];
  assert.match(denied(...begin, '--at', '2', '--worker', 'early', '--evidence', 'early'), /接单/);
  const accepted = call(...begin, '--at', '2');
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.next.action, 'record-tree');
  const start = [...begin, '--at', '3', '--tree', 'tree-1', '--tree-evidence', 'tree-created', '--worker', 'work-1'];
  assert.match(denied(...start), /回执/);
  assert.equal(call('list', key)[0].tree, undefined);
  assert.equal(call(...start, '--evidence', 'started').status, 'working');
  assert.match(denied(...start, '--evidence', 'retry'), /版本/);
  call('progress', key, ...owner, '--at', '5', '--stage', 'review', '--evidence', 'sha1');
  const complete = ['complete', key, ...owner, '--at', '6', '--revision', 'sha1', '--tests', 'test:ok', '--evidence', 'task.md#S1', '--standards', 'report A', '--spec', 'report B'];
  const both = ['--reviewer', 'review-1:standards,spec'];
  assert.match(denied(...complete, '--reviewer', 'review-1'), /standards/);
  assert.match(denied(...complete, '--reviewer', 'work-1:standards,spec'), /独立/);
  assert.match(denied(...complete, '--reviewer', 'front-chat:standards,spec'), /独立/);
  assert.match(denied(...complete, '--dual', ...both), /独立/);
  put(root, '.matt/sessions.json', { version: 1, roles: { frontend: { worktree: true }, spec: { model: 'specialist' } } });
  assert.match(denied(...complete, ...both), /独立/);
  put(root, '.matt/sessions.json', { version: 1, roles: { frontend: { worktree: true } } });
  const delivered = call(...complete, ...both);
  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.next.action, 'wait-integration');
  assert.equal(delivered.version, 7);
  const report = () => call('finalize', 'filters');
  const first = report();
  assert.deepEqual(first.tasks[0].integrationBlockedBy, ['backend/filters']);
  assert.equal(first.tasks[0].delivery.tests, 'test:ok');
  assert.equal(first.tasks[0].delivery.revision, 'sha1');
  assert.deepEqual(first.tasks[0].delivery.reviewers, [{ id: 'review-1', axes: ['standards', 'spec'] }]);
  assert.equal(first.tasks[0].acceptance, 'unrecorded');
  assert.equal(first.tasks[0].merge, 'unrecorded');
  assert.equal(first.metrics.recordedAgents, 2);
  assert.equal(first.metrics.reworks, 0);
  assert.ok(first.tasks[0].stageMs.review >= 0);
  assert.deepEqual(call('history', 'filters').map(event => event.command), ['approve', 'claim', 'accept', 'progress', 'start', 'progress', 'deliver']);
  call('verify', key, '--at', '7', '--actor', 'matt', '--candidate', first.tasks[0].candidate, '--result', 'not-run', '--evidence', 'task.md#E2E');
  assert.equal(report().tasks[0].acceptance, 'not-run');
  call('hold', key, '--at', '8', '--reason', 'rework', '--evidence', 'case S1');
  assert.equal(report().metrics.reworks, 1);
  assert.equal(report().tasks[0].delivery, null);
  assert.match(denied('dispatch', key, '--at', '9', '--tier', 'fast', '--actor', 'matt', '--basis', 'retry', '--return-to', 'chat'), /降档/);
  const second = call(...dispatch, '--at', '9', '--integration', 'backend/filters');
  assert.deepEqual(second.integration, ['backend/filters']);
  assert.equal(second.tree, 'tree-1');
  assert.notEqual(second.claimId, claimed.claimId);
  assert.equal(existsSync(join(frontend, '.matt')), false);
});

test('交接引用跨回执复用，绑定认领、角色快照和本端规格，失效时拒绝展开', () => {
  const { root, frontend, backend } = fixture();
  const entry = join(root, '.matt/runtime/tasks.mjs'), key = 'frontend/select/T1';
  const call = (...args) => JSON.parse(run(frontend, process.execPath, [entry, ...args]));
  const denied = (...args) => run(frontend, process.execPath, [entry, ...args], 1);
  put(backend, '.matt-docs.json', { version: 1, specs: 'requirements', agentDocs: 'rules' });
  put(backend, 'rules/roles/frontend.md', '固定约束');
  const folder = 'requirements/select/task1-list';
  put(backend, 'requirements/select/shared.md', 'UX: none 沿用现状');
  for (const name of ['task', 'frontend', 'acceptance', 'api']) put(backend, `${folder}/${name}.md`, name);
  const dispatch = ['dispatch', key, '--tier', 'full', '--actor', 'matt', '--return-to', 'chat', '--basis', 'approved S1'];
  const claim = call(...dispatch, '--brief');
  const ref = call('handoff', key);
  assert.match(ref.handoffRevision, /^[a-f0-9]{64}$/);
  assert.equal(ref.claimId, claim.claimId);
  assert.equal(ref.roleConstraints, undefined);
  const open = ['handoff', 'frontend/select/T001', '--revision', ref.handoffRevision];
  put(backend, 'rules/roles/frontend.md', '其他任务的新规则');
  call('sent', key, '--actor', 'matt', '--at', '2', '--claim-id', claim.claimId, '--evidence', 'msg');
  const ledger = get(root, '.matt/private/tasks.json');
  const packet = call(...open);
  assert.equal(packet.basis, 'approved S1');
  assert.equal(packet.version, 3);
  assert.equal(packet.next.action, 'begin');
  assert.equal(packet.roleConstraints.content, '固定约束');
  assert.equal(packet.documents.files.frontend, join(backend, folder, 'frontend.md'));
  for (const field of ['history', 'lastReceipt', 'reviewers', 'session']) assert.equal(packet[field], undefined);
  assert.equal(get(root, '.matt/private/tasks.json'), ledger);
  put(backend, `${folder}/backend.md`, '非本端');
  put(backend, `${folder}/delivery.md`, '进度');
  assert.equal(call(...open, '--brief').handoffRevision, ref.handoffRevision);
  for (const name of ['task', 'frontend', 'acceptance', 'api']) {
    put(backend, `${folder}/${name}.md`, 'changed');
    assert.match(denied(...open, '--brief'), /交接修订/);
    put(backend, `${folder}/${name}.md`, name);
  }
  call('hold', key, '--at', '3', '--evidence', 'rework');
  assert.match(denied(...open), /认领/);
  call(...dispatch, '--at', '4');
  assert.match(denied(...open), /交接修订/);
});

test('context 从独立目录读取本单固定约束、分包路径和下一步，不改写账本', () => {
  const { root, backend, frontend } = fixture();
  const entry = join(root, '.matt/runtime/tasks.mjs'), key = 'frontend/select/T1';
  const call = (...args) => JSON.parse(run(frontend, process.execPath, [entry, ...args]));
  const denied = (...args) => run(frontend, process.execPath, [entry, ...args], 1);
  put(backend, '.matt-docs.json', { version: 1, specs: 'requirements', agentDocs: 'rules' });
  put(backend, 'rules/roles/frontend.md', 'v1');
  put(backend, 'requirements/select/shared.md', 'UX: none 沿用现状');
  for (const file of ['task', 'frontend', 'backend', 'api', 'acceptance']) put(backend, `requirements/select/task1-list/${file}.md`, file);
  assert.match(denied('context', key), /未登记/);
  assert.ok(!existsSync(join(root, '.matt/private/tasks.json')));
  const claim = call('dispatch', key, '--tier', 'full', '--actor', 'matt', '--return-to', 'original', '--basis', 'approved S1');
  put(backend, 'rules/roles/frontend.md', 'v2');
  call('sent', key, '--at', '2', '--actor', 'matt', '--claim-id', claim.claimId, '--evidence', 'message 45');
  const ledger = get(root, '.matt/private/tasks.json'), history = get(root, claim.historyFile);
  const context = () => call('context', 'frontend/select/T001', '--host', 'orca');
  const handoff = context();
  assert.equal(handoff.key, claim.key);
  assert.equal(handoff.version, 3);
  assert.equal(handoff.next.action, 'start');
  assert.equal(handoff.session.mode, 'direct');
  assert.equal(handoff.lastReceipt.evidence, 'message 45');
  assert.equal(handoff.claimId, claim.claimId);
  assert.deepEqual(handoff.returns, ['original']);
  assert.equal(handoff.roleConstraints.content, 'v1');
  assert.equal(handoff.documents.files.task, join(backend, 'requirements/select/task1-list/task.md'));
  assert.equal(handoff.documents.files.backend, undefined);
  assert.equal(handoff.documents.files.shared, join(backend, 'requirements/select/shared.md'));
  assert.equal(handoff.session.botRole, 'frontend');
  assert.deepEqual(handoff.reviewers.map(item => item.axes), [['standards'], ['spec']]);
  assert.equal(handoff.e2e.enabled, false);
  assert.equal(handoff.history, undefined);
  assert.equal(get(root, '.matt/private/tasks.json'), ledger);
  assert.equal(get(root, claim.historyFile), history);
  put(backend, 'requirements/select/shared.md', 'UX: none 沿用现状\nBlocked-Task: frontend/select/T1');
  assert.equal(context().next.action, 'resolve-scope');
  call('hold', key, '--at', '3', '--evidence', 'requirements changed');
  assert.equal(context().next.action, 'resolve-hold');
  put(backend, 'requirements/select/T01/task.md', 'ambiguous');
  assert.match(denied('context', key), /多个规格目录/);
});

test('已有任务分步批准与直收可使用新汇总，旧交付不虚构统计或审查结果', () => {
  const { root } = fixture();
  const entry = '.matt/runtime/tasks.mjs', key = 'backend/direct';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const actor = ['--actor', 'backend-chat'];
  call('approve', key, '--basis', 'old repair', '--return-to', 'chat');
  const claim = call('claim', key, ...actor, '--at', '1');
  call('start', key, ...actor, '--at', '2', '--claim-id', claim.claimId);
  call('deliver', key, ...actor, '--at', '3', '--evidence', 'old delivery');
  const before = get(root, '.matt/private/tasks.json');
  const report = call('finalize', 'direct');
  assert.equal(report.tasks[0].delivery, null);
  assert.equal(report.tasks[0].deliveryEvidence, 'old delivery');
  assert.deepEqual(report.metrics, { recordedAgents: 0, reworks: 0 });
  assert.equal(get(root, '.matt/private/tasks.json'), before);
});

test('完整单按候选合并两轴阻塞，增量复审逐项关闭，第三轮仍阻塞须授权续审', () => {
  const { root, backend } = fixture();
  snapshot(backend);
  const base = run(backend, 'git', ['rev-parse', 'HEAD']).trim();
  const key = 'backend/recheck', entry = '.matt/runtime/tasks.mjs';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const denied = (...args) => run(root, process.execPath, [entry, ...args], 1);
  const owner = ['--actor', 'backend-chat'];
  const dispatch = ['dispatch', key, ...owner, '--tier', 'full', '--return-to', 'origin', '--basis', 'approved repair'];
  const start = claim => call('start', key, ...owner, '--claim-id', claim.claimId, '--at', String(claim.version));
  const claim = call(...dispatch);
  start(claim);
  const stage = ['progress', key, ...owner, '--stage', 'review', '--brief'];
  const entered = call(...stage, '--at', '3', '--evidence', 'review started');
  assert.equal(entered.review, undefined);
  const blocked = (version, sha) => [...stage, '--at', version, '--revision', sha, '--evidence', `reports/${sha}`];
  const first = call(...blocked('4', 'sha-A'), '--blocker', 'R01', '--blocker', 'R02');
  assert.deepEqual(first.review, { round: 1, limit: 3, revision: 'sha-A', blockers: ['R01', 'R02'], evidence: 'reports/sha-A' });
  const prepare = ['prepare', key, '--revision', claim.handoffRevision, '--for', 'review', '--scope', 'repair', '--tests', 'unit', '--checkout', backend, '--base', base, '--input', 'sha-B'];
  const plan = call(...prepare);
  assert.deepEqual(plan.review, first.review);
  assert.equal(plan.reviewers.length, 2);
  assert.match(plan.instruction, /增量复审.*2\/3.*R01、R02/);
  assert.deepEqual(call(...prepare), plan);
  assert.match(denied(...prepare.slice(0, -1), 'sha-A'), /已登记阻塞/);
  assert.match(denied(...blocked('5', 'sha-A'), '--blocker', 'R01', '--blocker', 'R02'), /已登记/);
  assert.match(denied(...blocked('5', 'sha-B'), '--blocker', 'R02'), /遗漏.*R01/);
  assert.match(denied(...blocked('5', 'sha-B'), '--blocker', 'R01', '--resolved', 'R01'), /不重复/);
  const second = call(...blocked('5', 'sha-B'), '--resolved', 'R01', '--blocker', 'R02', '--blocker', 'R03');
  assert.equal(second.status, 'working');
  const context = call('context', key, '--view', 'review', '--guide');
  assert.deepEqual(context.review.blockers, ['R02', 'R03']);
  assert.ok(context.next.requires.includes('resolved'));
  const delivery = ['--tests', 'unit OK', '--standards', 'report A', '--spec', 'report B', '--reviewer', 'first:standards', '--reviewer', 'second:spec', '--evidence', 'delivery'];
  assert.match(denied(...context.next.args, ...delivery, '--revision', 'sha-C', '--resolved', 'R02', '--dry-run'), /遗漏.*R03/);
  assert.equal(call(...context.next.args, ...delivery, '--revision', 'sha-C', '--resolved', 'R02', '--resolved', 'R03', '--dry-run').recorded, false);
  const held = call(...blocked('6', 'sha-C'), '--resolved', 'R02', '--blocker', 'R03');
  assert.equal(held.status, 'held');
  assert.equal(held.next.action, 'resolve-hold');
  assert.match(held.next.hint, /用户.*review-extension/);
  assert.deepEqual(call('context', key, '--view', 'review').reviewers, []);
  assert.match(denied('complete', key, ...owner, '--at', '7', ...delivery, '--revision', 'sha-D', '--resolved', 'R03'), /轮次已耗尽/);
  assert.match(denied(...prepare), /有效的认领/);
  assert.match(denied(...dispatch, '--at', '7'), /review-extension/);
  const resumed = start(call(...dispatch, '--at', '7', '--review-extension', 'origin approved one more round'));
  assert.equal(resumed.review.limit, 4);
  assert.equal(resumed.review.round, 3);
  const complete = ['complete', key, ...owner, '--at', String(resumed.version), '--revision', 'sha-D', ...delivery];
  assert.match(denied(...complete, '--resolved', 'R01'), /上轮没有/);
  assert.match(denied(...complete), /遗漏.*R03/);
  assert.equal(call(...complete, '--resolved', 'R03', '--dry-run').recorded, false);
  assert.equal(call(...complete, '--resolved', 'R03').status, 'delivered');
  const report = call('finalize', 'recheck');
  assert.equal(report.tasks[0].delivery.reviewRound, 4);
  assert.equal(report.metrics.reworks, 3);
  assert.deepEqual(call('history', 'recheck').filter(event => event.reviewRound).map(event => event.reviewRound), [1, 2, 3, 4]);
});

test('完整单保留双审要求，禁止旧 deliver 绕过审查证据', () => {
  const { root, backend } = fixture();
  snapshot(backend);
  const key = 'backend/booking', entry = '.matt/runtime/tasks.mjs';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const actor = ['--actor', 'direct'];
  const claim = call('dispatch', key, ...actor, '--tier', 'full', '--return-to', 'direct', '--basis', 'approved repair');
  call('start', key, ...actor, '--at', '2', '--claim-id', claim.claimId);
  const complete = ['complete', key, ...actor, '--at', '3', '--revision', 'patched', '--tests', 'test ok', '--standards', 'A', '--spec', 'B', '--evidence', 'delivery.md'];
  assert.match(run(root, process.execPath, [entry, 'deliver', key, ...actor, '--at', '3', '--evidence', 'pretend review passed'], 1), /complete/);
  assert.equal(call('list', key)[0].status, 'working');
  assert.match(run(root, process.execPath, [entry, ...complete, '--reviewer', 'first:standards'], 1), /独立 reviewer/);
  for (const second of ['first:spec', 'second:standards', 'direct:spec']) {
    assert.match(run(root, process.execPath, [entry, ...complete, '--reviewer', 'first:standards', '--reviewer', second], 1), /独立 reviewer/);
  }
  call(...complete, '--reviewer', 'first:standards', '--reviewer', 'second:spec');
  assert.deepEqual(call('list', key)[0].history.at(-1).reviewers, [{ id: 'first', axes: ['standards'] }, { id: 'second', axes: ['spec'] }]);
  const report = () => call('finalize', 'booking').tasks[0];
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  call('verify', key, ...actor, '--at', '4', '--candidate', report().candidate, '--result', 'passed', '--evidence', 'case1');
  assert.equal(report().acceptance, 'passed');
  put(backend, 'move', 'target changed'); snapshot(backend);
  assert.equal(report().acceptance, 'stale');
});

test('编号别名共用派单、依赖与旧账本，冲突时不猜测或覆盖历史', () => {
  const { root } = fixture();
  const entry = '.matt/runtime/tasks.mjs', ledger = '.matt/private/tasks.json';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const denied = (...args) => run(root, process.execPath, [entry, ...args], 1);
  const flags = ['--basis', 'v1', '--return-to', 'chat'];
  const ui = 'frontend/search/T01', api = 'backend/search/T1';
  const task = call('approve', ui, ...flags, '--needs', api, '--needs', 'backend/search/T001');
  assert.deepEqual(task.needs, ['backend/search/T01']);
  assert.match(denied('approve', 'frontend/search/T1', ...flags), /版本|已有/);
  assert.match(denied('approve', api, ...flags, '--needs', 'frontend/search/T001'), /循环/);
  assert.equal(call('summary', 'frontend/search/T1')[0].key, ui);
  assert.equal(call('follow', 'frontend/search/T001', '--return-to', 'other').version, 2);
  assert.equal(call('list').length, 1);
  const legacy = { key: 'backend/old/T1', version: 1, status: 'approved', returns: ['chat'], needs: [], integration: [], history: [{ command: 'approve' }] };
  put(root, ledger, { version: 1, tasks: [legacy] });
  assert.equal(call('claim', 'backend/old/T01', '--at', '1', '--actor', 'matt').key, legacy.key);
  assert.equal(call('list', 'backend/old/T001')[0].version, 2);
  const index = JSON.parse(get(root, ledger));
  index.tasks.push({ ...index.tasks[0], key: 'backend/old/T01' });
  put(root, ledger, index);
  assert.match(denied('follow', legacy.key, '--return-to', 'other'), /编号冲突/);
  assert.deepEqual(JSON.parse(get(root, ledger)), index);
});

test('索引按需求定位前后端和子任务，只读取当前需求的已提交历史', () => {
  const { root } = fixture();
  const entry = '.matt/runtime/tasks.mjs';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const approve = key => call('approve', key, '--basis', 'approved', '--return-to', 'matt');
  const ui = 'frontend/tickets/T01', api = 'backend/tickets/T02';
  const { historyFile } = approve(ui);
  assert.equal(approve(api).historyFile, historyFile);
  const other = approve('backend/Tickets');
  assert.notEqual(other.historyFile.toLowerCase(), historyFile.toLowerCase());
  assert.match(approve('frontend/../legacy').historyFile, /^\.matt\/private\/task-history\/_\w+\.json$/);
  put(root, other.historyFile, 'unreadable unrelated history');
  const tasks = call('list');
  assert.ok(tasks.every(task => !Object.hasOwn(task, 'history')));
  assert.equal(call('summary').length, tasks.length);

  // Simulate exit between the history rename and index rename, including a new task.
  const group = JSON.parse(get(root, historyFile));
  group.tasks[ui].history.push({ command: 'cancel', evidence: 'uncommitted' });
  group.tasks['backend/tickets/abandoned'] = { history: [] };
  put(root, historyFile, group);
  assert.deepEqual(call('history', 'tickets').map(e => e.key), [ui, api]);
  assert.equal(call('list', ui)[0].history.length, 1);
  call('follow', api, '--return-to', 'second-chat');
  call('follow', api, '--return-to', 'second-chat');
  const events = call('history', 'tickets');
  assert.deepEqual(events.map(e => [e.key, e.version, e.command]), [[ui, 1, 'approve'], [api, 1, 'approve'], [api, 2, 'follow']]);
  const saved = JSON.parse(get(root, historyFile));
  assert.equal(saved.tasks[ui].history.length, 1);
  assert.deepEqual(Object.keys(saved.tasks).sort(), [api, ui]);
  assert.equal(get(root, other.historyFile), 'unreadable unrelated history');
  saved.tasks[ui].history = [];
  put(root, historyFile, saved);
  assert.match(run(root, process.execPath, [entry, 'follow', ui, '--return-to', 'x'], 1), /历史不符/);
});

test('旧账本迁移可重试，保留原始事件、设计确认、受验组合与跨需求依赖', () => {
  const { root } = fixture();
  const entry = '.matt/runtime/tasks.mjs', ledger = '.matt/private/tasks.json';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const api = 'backend/upstream', ui = 'frontend/downstream';
  const approved = { command: 'approve', basis: 'v1', 'return-to': 'parent', time: '2026-01-01T00:00:00.000Z' };
  const delivery = { command: 'deliver', evidence: 'commit abc', actor: 'owner', time: '2026-01-01T01:00:00.000Z' };
  const task = { key: api, version: 2, status: 'delivered', owner: 'owner', needs: [], integration: [], returns: ['parent'],
    history: [approved, delivery], deliveryVersion: 2, designDecisions: [{ answer: 'A', source: 'original-user-receipt' }] };
  const legacy = { version: 1, tasks: [task, { key: ui, version: 1, status: 'approved', needs: [api], integration: [], returns: ['parent'], history: [approved] }] };
  put(root, ledger, legacy);
  const before = call('summary');
  assert.deepEqual(call('history', 'upstream').map(e => e.command), ['approve', 'deliver']);
  const conflict = '.matt/private/task-history/downstream.json';
  put(root, conflict, { unrelated: true });
  assert.match(run(root, process.execPath, [entry, 'migrate'], 1), /已有其他内容/);
  assert.deepEqual(JSON.parse(get(root, ledger)), legacy);
  assert.deepEqual(JSON.parse(get(root, conflict)), { unrelated: true });
  unlinkSync(join(root, conflict));

  // A normal write finishes the partial migration, then claims against the upstream version.
  assert.deepEqual(call('claim', ui, '--at', '1', '--actor', 'matt').inputs, { [api]: 2 });
  const index = JSON.parse(get(root, ledger));
  assert.equal(index.version, 2);
  assert.equal(index.tasks[0].deliveryEvidence, 'commit abc');
  assert.ok(!Object.hasOwn(index.tasks[0], 'designDecisions'));
  assert.ok(index.tasks.every(t => !Object.hasOwn(t, 'history')));
  const [detail] = call('list', api);
  for (const [field, value] of Object.entries(task)) assert.deepEqual(detail[field], value);
  assert.deepEqual(call('summary', api)[0], before[0]);
  assert.deepEqual(call('migrate'), { version: 2, tasks: 2 });
  assert.deepEqual(JSON.parse(get(root, ledger)), index);
});

function fixture() {
  const root = temp('orca-project-');
  const frontend = repo(root, 'ui', true), backend = repo(root, 'api', false);
  run(root, process.execPath, [join(source, 'bin/matt.mjs'), 'init', '--apply', '--e2e', 'off']);
  put(root, 'AGENTS.md', get(root, 'AGENTS.md') + '\n## Agent skills\nFixture shared conventions.\n');
  const homes = join(temp('orca-host-'), 'bots'); mkdirSync(homes);
  const config = { version: 1, projectId: 'tickets', bots: Object.fromEntries(roles.map(role => [role, `tickets-${role}`])), repos: { frontend: null, backend: null } };
  put(root, configPath, config);
  const bots = [], repos = [], calls = [];
  let self, failOffer;
  const client = { run(args) {
    calls.push([...args]);
    const command = args.slice(0, 2).join(' ');
    if (args[0] === 'agent-context') return { commands: ['bot list', 'bot create', 'repo list', 'repo add'].map(command => ({ command, flags: command === 'bot create' ? ['offer'] : [] })) };
    if (command === 'bot list') return { bots: bots.map(bot => ({ ...bot, ...(bot.id === self ? { self: true } : {}) })) };
    if (command === 'bot chats') return { chats: [{ id: args[3].replace('bot-', 'chat-'), home: false, closed: false }] };
    if (command === 'repo list') return { repos };
    if (command === 'repo add') { const entry = { id: `repo-${repos.length}`, path: args[args.indexOf('--path') + 1], kind: 'git' }; repos.push(entry); return { repo: entry }; }
    if (command === 'bot create') { if (failOffer) throw new Error('connection lost after accepting offer'); return { offered: true, message: 'card' }; }
    throw new Error(`unexpected Orca call: ${args}`);
  } };
  const accept = role => {
    // A suffix deliberately differs from the display name: never guess a bot's folder.
    const home = join(homes, `${role}-reserved-2`); mkdirSync(home);
    put(home, 'SOUL.md', `User-owned soul for ${role}.\n`);
    put(home, 'MEMORY.md', 'User-owned memory.');
    bots.push({ id: `bot-${role}`, name: config.bots[role], agent: role === 'quality' ? 'claude' : 'codex', paused: false });
    return home;
  };
  const options = (role, cwd) => { self = role ? `bot-${role}` : undefined; return { root, homes, cwd: cwd ?? root, client }; };
  return { root, homes, config, frontend, backend, bots, repos, calls, client, accept, options, failOffers: () => { failOffer = true; } };
}

test('实现与审查共用首次认领的约束，返修沿用原版，新单读取修改或删除后的文件', () => {
  const f = fixture();
  const cli = join(f.root, '.matt/runtime/tasks.mjs');
  const task = (cwd, ...args) => JSON.parse(run(cwd, process.execPath, [cli, ...args]));
  const rule = 'handbook/roles/frontend.md';
  put(f.backend, '.matt-docs.json', { version: 1, agentDocs: 'handbook', specs: 'spec' });
  const claim = (key, actor) => {
    task(f.root, 'approve', key, '--basis', 'chat/1', '--return-to', actor);
    return task(f.frontend, 'claim', key, '--actor', actor, '--at', '1');
  };
  const missing = claim('frontend/empty', 'direct').roleConstraints;
  assert.deepEqual(missing, { role: 'frontend', path: join(f.backend, rule), revision: null, content: null });
  assert.ok(!existsSync(join(f.backend, 'handbook')));
  const key = 'frontend/forms';
  put(f.backend, rule, 'v1 复用 FormField');
  const first = claim(key, 'matt');
  assert.equal(first.roleConstraints.content, 'v1 复用 FormField');
  put(f.backend, rule, 'v2 复用 AddressForm');
  const accepted = task(f.frontend, 'accept', key, '--actor', 'frontend-chat', '--claim-id', first.claimId, '--at', '2');
  assert.deepEqual(accepted.roleConstraints, first.roleConstraints);
  const tree = join(temp('role-review-'), 'tree');
  snapshot(f.frontend);
  run(f.frontend, 'git', ['worktree', 'add', '--detach', tree, 'HEAD']);
  assert.deepEqual(task(tree, 'list', key)[0].roleConstraints, first.roleConstraints);
  assert.deepEqual(task(tree, 'list', 'frontend/empty')[0].roleConstraints, missing);
  task(f.root, 'hold', key, '--at', '3', '--evidence', '返修');
  task(f.root, 'approve', key, '--basis', 'chat/2', '--return-to', 'matt', '--at', '4');
  assert.deepEqual(task(f.root, 'claim', key, '--actor', 'matt', '--at', '5').roleConstraints, first.roleConstraints);
  const direct = claim('frontend/next', 'direct').roleConstraints;
  assert.equal(direct.content, 'v2 复用 AddressForm');
  assert.notEqual(direct.revision, first.roleConstraints.revision);
  unlinkSync(join(f.backend, rule));
  assert.deepEqual(claim('frontend/after-removal', 'direct').roleConstraints, missing);
  assert.deepEqual(task(tree, 'list', key)[0].roleConstraints, first.roleConstraints);
});

test('接单方可在 worker 启动前登记实际工作树，取消后按授权清理', () => {
  const f = fixture();
  put(f.root, '.matt/sessions.json', { version: 1, roles: { frontend: { worktree: true } } });
  const entry = join(f.root, '.matt/runtime/tasks.mjs'), key = 'frontend/before-start';
  const call = (operation, ...args) => JSON.parse(run(f.root, process.execPath, [entry, operation, key, ...args]));
  call('approve', '--basis', 'approved v1', '--return-to', 'matt');
  const { claimId } = call('claim', '--actor', 'matt', '--at', '1');
  const accepted = call('accept', '--at', '2', '--actor', 'frontend-chat', '--claim-id', claimId);
  snapshot(f.frontend);
  const tree = join(f.root, 'accepted-tree');
  run(f.frontend, 'git', ['worktree', 'add', '-q', '--detach', tree, 'HEAD']);
  const at = ['--at', String(accepted.version)];
  for (const args of [['progress', '--actor', 'other', '--tree', tree], ['deliver', '--actor', 'frontend-chat']]) {
    const [op, ...flags] = args;
    run(f.root, process.execPath, [entry, op, key, ...at, ...flags, '--evidence', 'tree exists'], 1);
  }
  const bound = call('progress', ...at, '--actor', 'frontend-chat', '--tree', tree, '--evidence', 'worktree created');
  assert.equal(bound.status, 'accepted');
  const canceled = call('cancel', '--at', String(bound.version), '--evidence', 'worker never started');
  assert.equal(canceled.tree, tree);
  const pending = call('cleanup', '--at', String(canceled.version), '--actor', 'matt', '--evidence', 'clean and released; removal authorized');
  assert.equal(realpathSync(pending.tree), join(realpathSync(f.root), 'accepted-tree'));
  run(f.frontend, 'git', ['worktree', 'remove', tree]);
  assert.equal(call('removed', '--at', String(pending.version), '--actor', 'matt', '--evidence', 'git worktree removed').cleanup.state, 'removed');
});

function installAll(f, activeRoles = roles) {
  const homes = {};
  for (const role of activeRoles) {
    homes[role] = f.accept(role);
    apply(f.options(role, homes[role]));
  }
  return homes;
}

function launchFixture() {
  const team = fixture();
  const original = team.client.run;
  const updates = [];
  const agents = ['claude', 'codex', 'copilot', 'opencode'];
  team.client.run = args => {
    if (args[0] === 'agent-context') {
      const schema = original(args);
      const flags = ['agent', 'model', 'effort'];
      schema.commands.find(item => item.command === 'bot create').flags.push(...flags);
      schema.commands.push({ command: 'bot set', flags: ['bot', 'model', 'effort'] },
        { command: 'agent installed' }, { command: 'orchestration worker-start', flags });
      return schema;
    }
    if (args.join(' ') === 'agent installed') return { agents: agents.map(id => ({ id })) };
    if (args[0] === 'bot' && args[1] === 'set') {
      updates.push(args);
      const value = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
      const bot = team.bots.find(item => item.id === value('--bot'));
      return { bot: { ...bot, launch: { model: value('--model'), options: { effort: value('--effort') } } } };
    }
    return original(args);
  };
  return { ...team, updates, agents };
}

test('Quality 仅在启用并配置 E2E 后解析执行模型，保留原用例设计和其他角色设置', () => {
  const team = launchFixture();
  const { root } = team;
  const cli = ['.matt/runtime/sessions.mjs', '--host', 'orca'];
  const plan = (...args) => JSON.parse(run(root, process.execPath, [...cli, 'quality', ...args]));
  const preview = () => buildPlan(team.options()).sessions.quality;
  const quality = { agent: 'claude', model: 'design', effort: 'high', worktree: true };
  const save = () => put(root, '.matt/sessions.json', { version: 1, roles: { quality } });
  save();
  const original = plan();
  assert.deepEqual(plan('--e2e'), { mode: 'not-run' });
  quality.e2e = { agent: 'codex', model: '@light', effort: 'low' };
  save();
  assert.deepEqual(preview(), original);
  assert.deepEqual(plan('--e2e'), { mode: 'not-run' });
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  assert.deepEqual(plan(), { ...original, e2eConfigured: true });
  assert.throws(preview, /models.json/);
  put(root, '.matt/private/models.json', { light: 'small' });
  const worker = plan('--e2e');
  assert.deepEqual(preview().e2e, worker);
  assert.deepEqual(worker.workerArgs, ['--agent', 'codex', '--model', 'small', '--effort', 'low']);
  assert.deepEqual([worker.mode, worker.botRole, worker.access, worker.worktree], ['worker', 'quality', 'verification', false]);
  assert.equal(plan('--e2e', '--model', 'override').model, 'override');
  assert.match(run(root, process.execPath, [...cli, 'frontend', '--e2e'], 1), /仅用于 quality/);
  for (const invalid of [null, [], { worktree: true }, { model: '' }, { effort: '-high' }]) {
    quality.e2e = invalid;
    save();
    assert.throws(preview, /quality.e2e/);
  }
  quality.e2e = { agent: 'missing' };
  save();
  assert.deepEqual(plan('--e2e').workerArgs, ['--agent', 'missing']);
  assert.throws(preview, /未检测到工具/);
  quality.e2e = { effort: 'low' };
  save();
  assert.deepEqual(plan('--e2e').workerArgs, ['--agent', 'claude', '--model', 'design', '--effort', 'low']);
  delete quality.e2e;
  save();
  assert.deepEqual(plan(), original);
  assert.deepEqual(plan('--e2e'), { mode: 'direct' });
  assert.deepEqual(team.updates, []);
});

function qualityBatch(tier) {
  const { root, frontend } = fixture();
  snapshot(frontend);
  const key = 'frontend/filters';
  const entry = '.matt/runtime/tasks.mjs';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const denied = (...args) => run(root, process.execPath, [entry, ...args], 1);
  const card = 'UX: none 沿用现状\n## 分端职责\n| 任务键 | 场景 |\n|---|---|\n| frontend/filters | S1 |\n';
  const file = tier === 'standard' ? 'spec/filters/task.md' : 'spec/filters/acceptance.md';
  put(root, 'spec/filters/task.md', card);
  if (tier === 'standard') put(root, file, get(source, 'templates/spec/standard.md').split('## 分端职责')[0].trimEnd() + '\n| C1 | 查询 | 出现结果 |\n| C2 | 保存 | 重载后可见 |\n' + card + '## 交付记录\n');
  else put(root, file, get(source, 'templates/spec/acceptance.md').replace('|---|---|---|---|---|', '$&\n| C1 | S1 | 业务员 | 保存 | 重载后可见 |'));
  const { claimId } = call('dispatch', key, '--actor', 'matt', '--basis', 'chat-v1', '--tier', tier, '--return-to', 'chat');
  call('start', key, '--at', '2', '--actor', 'owner', '--claim-id', claimId);
  const reviewers = tier === 'standard' ? ['--reviewer', 'both:standards,spec'] : ['--reviewer', 'first:standards', '--reviewer', 'second:spec'];
  call('complete', key, '--at', '3', '--actor', 'owner', '--revision', 'sha', '--tests', 'tested', '--standards', 'A', '--spec', 'B', ...reviewers, '--evidence', 'receipt');
  const { candidate } = call('context', key, '--view', 'verify');
  const prepare = ['e2e-prepare', key, '--candidate', candidate, '--deployment', 'ui-build-1 + api-build-3'];
  const verify = ['verify', key, '--at', '4', '--actor', 'matt', '--candidate', candidate, '--result', 'passed', '--evidence', 'delivery'];
  assert.equal(call(...prepare).mode, 'not-run');
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  assert.equal(call(...prepare).mode, 'direct');
  assert.equal(existsSync(join(root, '.matt/reports')), false);
  put(root, '.matt/sessions.json', { version: 1, roles: { quality: { e2e: { model: 'small' } } } });
  return { root, frontend, call, denied, file, prepare, verify };
}

test('普通单批量验收拒绝漏测、缺证、覆盖失败和反复重试，异常退回 Quality', () => {
  const { root, call, denied, prepare, verify } = qualityBatch('standard');
  const { run: batch, read, count, report } = call(...prepare);
  assert.equal(count, 2);
  assert.deepEqual(call(...read).pending, ['C1', 'C2']);
  const first = ['e2e-record', batch, '--id', 'C1', '--observed', '查询结果', '--result', 'passed'];
  assert.match(denied(...first), /--real/);
  assert.match(denied(...first, '--real', '--evidence', '../file'), /无效受管路径/);
  put(root, `.matt/reports/${batch}/result.txt`, 'synthetic result');
  const pass = [...first, '--real', '--evidence', 'result.txt'];
  assert.equal(call(...pass).next, 'continue');
  assert.match(denied(...pass), /已登记/);
  assert.deepEqual(call(...read).cases.map(item => item.id), ['C2']);
  assert.match(denied(...verify, '--run', batch), /批次不符/);
  const retry = ['e2e-record', batch, '--id', 'C2', '--observed', '读回超时', '--result', 'retry-read'];
  assert.equal(call(...retry).next, 'retry-read');
  assert.equal(call(...retry).next, 'quality');
  assert.match(denied(...retry), /已登记/);
  const incomplete = call('e2e-summary', batch);
  assert.deepEqual([incomplete.result, incomplete.next, incomplete.passed], ['unverified', 'quality', 1]);
  assert.equal(incomplete.exceptions[0].id, 'C2');
  assert.equal(JSON.parse(get(root, report)).cases[1].attempts.length, 2);
  const failed = call(...prepare).run;
  assert.equal(call('e2e-record', failed, '--id', 'C1', '--observed', '返回错误', '--result', 'failed').next, 'quality');
  assert.equal(call('e2e-summary', failed).result, 'failed');
  assert.equal(call('e2e-summary', failed, '--cases').next, 'quality');
  assert.match(denied(...verify, '--run', failed), /批次不符/);
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'midscene' } });
  assert.match(denied('e2e-summary', batch), /执行工具/);
  put(root, '.matt/workflow.json', { e2e: { enabled: false, provider: 'orca' } });
  assert.equal(call(...prepare).mode, 'not-run');
  assert.match(denied('e2e-record', failed, '--id', 'C2', '--result', 'unverified', '--observed', '关闭'), /E2E 开关/);
  assert.equal(call('list', 'frontend/filters')[0].version, 4);
});

test('完整单 E2E 固定候选、用例和证据，配置变更只影响新批次，只有派发者能登记', () => {
  const { root, frontend, file, call, denied, prepare, verify } = qualityBatch('full');
  const { run: batch, read, workerArgs } = call(...prepare);
  assert.deepEqual(workerArgs, ['--model', 'small']);
  assert.deepEqual(call(...read).cases[0].inputs, ['S1', '业务员', '保存']);
  put(root, '.matt/sessions.json', { version: 1, roles: { quality: { e2e: { model: 'new' } } } });
  const later = call(...prepare);
  assert.deepEqual(later.workerArgs, ['--model', 'new']);
  const evidence = `.matt/reports/${batch}/proof.txt`;
  put(root, evidence, 'read back');
  call('e2e-record', batch, '--id', 'C1', '--result', 'passed', '--real', '--observed', '已读回', '--evidence', 'proof.txt');
  assert.equal(call('e2e-summary', batch).result, 'passed');
  put(root, evidence, 'changed');
  assert.match(denied(...verify, '--run', batch), /证据变化/);
  put(root, evidence, 'read back');
  const cases = get(root, file);
  put(root, file, cases + '\n修改预期');
  assert.match(denied(...verify, '--run', batch), /用例版本/);
  put(root, file, cases);
  assert.match(denied(...verify.map(arg => arg === 'matt' ? 'worker' : arg), '--run', batch), /派发会话/);
  assert.equal(call(...verify, '--run', batch).verification.run, batch);
  assert.equal(call('e2e-summary', batch).result, 'passed');
  put(frontend, 'new.txt', 'new target');
  snapshot(frontend);
  assert.match(denied('e2e-summary', batch), /受验候选/);
});

async function modelSyncFixture() {
  const team = launchFixture();
  const homes = installAll(team, ['architect', 'quality']);
  const initial = get(team.root, statePath);
  const command = [join(source, 'bin/matt.mjs'), 'update', '--host', 'orca'];
  run(team.root, process.execPath, [...command, '--apply']);
  assert.match(run(team.root, process.execPath, command), /changes=0/);
  assert.equal(get(team.root, statePath), initial);
  const { syncModels } = await import(pathToFileURL(join(team.root, '.matt/orca/sync-models.mjs')));
  const logs = [];
  const sync = (apply = true) => syncModels({ ...team.options(), apply, log: line => logs.push(line) });
  team.calls.length = 0;
  return { ...team, homesByRole: homes, initial, sync, logs };
}

test('双击同步纠正回执为 high 但 Orca 实际为 max 的偏差，换模型也核验强度', async () => {
  const team = await modelSyncFixture();
  const { root, sync, logs } = team;
  const architect = { model: 'lead-one', effort: 'high' };
  const save = () => put(root, configPath, { ...team.config, botSettings: { architect } });
  save();
  sync();
  const before = get(root, statePath);
  const original = team.client.run;
  let effort = 'max', ignoreEffort = false;
  team.client.run = args => {
    const result = original(args);
    if (result.bot) {
      if (!ignoreEffort && args.includes('--effort')) effort = args[args.indexOf('--effort') + 1];
      result.bot.launch.options.effort = effort;
    }
    return result;
  };
  logs.length = 0;
  sync(false);
  assert.equal(effort, 'max');
  assert.equal(team.updates.length, 1);
  sync();
  assert.equal(effort, 'high');
  assert.deepEqual(team.updates[1], team.updates[0]);
  assert.match(logs.join('\n'), /已核实.*--model lead-one --effort high/);
  assert.equal(get(root, statePath), before);
  architect.model = 'lead-two';
  save();
  effort = 'max';
  ignoreEffort = true;
  assert.throws(sync, /bot set 回执/);
  assert.deepEqual(team.updates[2].slice(-4), ['--model', 'lead-two', '--effort', 'high']);
  assert.equal(get(root, statePath), before);
});

test('双击同步沿用旧项目绑定，只下发显式配置，暂停、未登记角色和本地文件保持原样', async () => {
  const team = await modelSyncFixture();
  const { root, initial, sync, homesByRole } = team;
  sync();
  assert.deepEqual(team.calls, []);
  assert.equal(get(root, statePath), initial);
  assert.match(get(root, '.matt/sync-orca-models.cmd'), /node\.exe "%~dp0orca\\sync-models\.mjs" --apply\r\n/);
  if (process.platform === 'win32') {
    const launch = status => run(team.backend, 'cmd.exe', ['/d', '/c', '..\\.matt\\sync-orca-models.cmd'], status);
    assert.match(launch(0), /无需同步/);
    put(root, configPath, { ...team.config, botSettings: { architect: { model: '@missing' } } });
    assert.match(launch(1), /models.json/);
  }
  team.bots[0].paused = true;
  team.config.botSettings = { architect: { agent: 'codex', model: '@lead', effort: 'high' } };
  put(root, configPath, team.config);
  put(root, '.matt/private/models.json', { lead: 'lead-one' });
  put(root, '.matt/sessions.json', { version: 1, roles: { architect: { effort: 'medium' } } });
  put(homesByRole.architect, 'skills/matt-orca/role.md', 'local');
  sync(false);
  assert.equal(team.updates.length, 0);
  assert.equal(get(root, statePath), initial);
  assert.match(team.logs.join('\n'), /--model lead-one --effort high/);
  sync();
  assert.deepEqual(team.updates, [['bot', 'set', '--bot', 'bot-architect', '--model', 'lead-one', '--effort', 'high']]);
  put(root, '.matt/private/models.json', { lead: 'lead-two' });
  delete team.config.botSettings.architect.effort;
  put(root, configPath, team.config);
  sync();
  assert.deepEqual(team.updates[1], ['bot', 'set', '--bot', 'bot-architect', '--model', 'lead-two']);
  assert.deepEqual(JSON.parse(get(root, statePath)).bots.architect.synced, { model: 'lead-two' });
  delete team.config.botSettings;
  put(root, configPath, team.config);
  assert.throws(sync, /--effort/);
  put(root, '.matt/sessions.json', { version: 1, roles: {} });
  sync();
  assert.equal(team.updates.length, 2);
  assert.equal(get(root, statePath), initial);
  assert.equal(get(homesByRole.architect, 'skills/matt-orca/role.md'), 'local');
  assert.ok(team.bots[0].paused);
  assert.ok(team.calls.every(args => ['agent-context', 'bot list'].includes(args.join(' '))));
});

test('双击同步先核对整批身份和派单配置，遇到锁或回执异常立即停止', async () => {
  const team = await modelSyncFixture();
  const { root, initial, sync, homesByRole } = team;
  const settings = team.config.botSettings = { architect: { model: 'first' }, quality: { agent: 'codex', model: 'second' } };
  put(root, configPath, team.config);
  assert.throws(sync, /工具仅在创建时指定/);
  settings.quality.agent = 'claude';
  put(root, configPath, team.config);
  const lock = '.matt/private/orca-install.lock';
  put(root, lock, 'held');
  assert.throws(sync, { code: 'EEXIST' });
  assert.equal(get(root, lock), 'held');
  unlinkSync(join(root, lock));
  const marker = get(homesByRole.quality, markerPath);
  put(homesByRole.quality, markerPath, '{}');
  assert.throws(sync, /已绑定其他项目/);
  put(homesByRole.quality, markerPath, marker);
  team.bots[1].server = 'remote';
  assert.throws(sync, /本机身份/);
  delete team.bots[1].server;
  put(root, '.matt/sessions.json', { version: 1, roles: { spec: { model: '@missing' } } });
  assert.throws(sync, /models.json/);
  put(root, '.matt/sessions.json', { version: 1, roles: {} });
  assert.equal(get(root, statePath), initial);
  assert.deepEqual(team.updates, []);
  const original = team.client.run;
  team.client.run = args => {
    const result = original(args);
    if (result.bot?.id === 'bot-quality') result.bot.id = 'other';
    return result;
  };
  assert.throws(sync, /bot set 回执/);
  const saved = JSON.parse(get(root, statePath));
  assert.deepEqual(saved.bots.architect.synced, { model: 'first' });
  assert.equal(saved.bots.quality.synced, undefined);
  assert.equal(team.updates.length, 2);
  assert.ok(!existsSync(join(root, lock)));
});

test('按角色创建 Orca 卡片，只向已核实的本机 bot 同步变动，工具不符不重建', () => {
  const team = launchFixture();
  const settings = team.config.botSettings = {
    architect: { agent: 'codex', model: '@lead', effort: 'high' },
    quality: { agent: 'claude', model: 'quality-model', effort: 'medium' },
    backend: { agent: 'claude', model: 'wrong-provider' },
  };
  put(team.root, configPath, team.config);
  put(team.root, '.matt/private/models.json', { lead: 'lead-one' });
  const preview = doctor(team.options());
  assert.match(preview.bootstrap, /--agent codex --model lead-one --effort high/);
  assert.equal(team.updates.length, 0);
  const home = team.accept('architect');
  apply(team.options('architect', home));
  const cards = team.calls.filter(args => args[1] === 'create');
  assert.equal(cards.length, 4);
  assert.deepEqual(cards.find(args => args.includes('tickets-quality')).slice(-6), ['--agent', 'claude', '--model', 'quality-model', '--effort', 'medium']);
  assert.ok(!cards.find(args => args.includes('tickets-frontend')).includes('--agent'));
  assert.deepEqual(team.updates, [['bot', 'set', '--bot', 'bot-architect', '--model', 'lead-one', '--effort', 'high']]);
  const quality = team.accept('quality');
  apply(team.options());
  assert.equal(team.updates.length, 1);
  const registered = apply(team.options('quality', quality));
  assert.deepEqual(registered.sessions.quality.workerArgs, ['--agent', 'claude', '--model', 'quality-model', '--effort', 'medium']);
  const backend = team.accept('backend');
  const mismatch = apply(team.options('backend', backend));
  assert.ok(mismatch.pending.some(item => item.kind === 'bot-agent' && item.role === 'backend'));
  assert.deepEqual(mismatch.sessions.backend.workerArgs, ['--agent', 'codex']);
  assert.equal(team.updates.length, 2);
  assert.equal(team.calls.filter(args => args[1] === 'create').length, 4);
  put(team.root, '.matt/private/models.json', { lead: 'lead-two' });
  settings.quality.effort = 'high';
  put(team.root, configPath, team.config);
  const pending = doctor(team.options());
  assert.equal(pending.pending.filter(item => item.kind === 'bot-settings').length, 2);
  assert.equal(pending.sessions.architect.model, 'lead-one');
  assert.equal(team.updates.length, 2);
  const result = apply(team.options());
  assert.equal(result.sessions.architect.model, 'lead-two');
  assert.deepEqual(team.updates.slice(2), [['bot', 'set', '--bot', 'bot-architect', '--model', 'lead-two', '--effort', 'high'],
    ['bot', 'set', '--bot', 'bot-quality', '--model', 'quality-model', '--effort', 'high']]);
  assert.deepEqual(apply(team.options()).applied, []);
  delete team.config.botSettings;
  put(team.root, configPath, team.config);
  assert.ok(doctor(team.options()).pending.some(item => item.kind === 'bot-unmanage'));
  assert.deepEqual(apply(team.options()).sessions.architect.workerArgs, []);
  assert.equal(team.updates.length, 4);
  assert.equal(get(home, 'MEMORY.md'), 'User-owned memory.');
});

test('旧 Orca 项目升级保留会话配置和身份，未显式配置不调用新增命令，回执不符不记成功', () => {
  const team = fixture();
  const home = team.accept('architect');
  const settings = { version: 1, roles: { frontend: { worktree: true, model: 'old-model' }, spec: { model: 'inherit' } } };
  put(team.root, '.matt/sessions.json', settings);
  apply(team.options('architect', home));
  const state = JSON.parse(get(team.root, statePath));
  state.toolkitVersion = '1.37.0';
  delete state.bots.architect.agent;
  put(team.root, statePath, state);
  const marker = get(home, markerPath);
  const before = get(team.root, '.matt/sessions.json');
  run(team.root, process.execPath, [join(source, 'bin/matt.mjs'), 'update', '--host', 'orca', '--apply']);
  const upgraded = apply(team.options());
  assert.equal(get(team.root, '.matt/sessions.json'), before);
  assert.deepEqual(JSON.parse(get(team.root, configPath)), team.config);
  assert.equal(get(home, markerPath), marker);
  assert.deepEqual(upgraded.sessions.frontend.workerModelArgs, ['--model', 'old-model']);
  assert.deepEqual(upgraded.sessions.architect.workerModelArgs, []);
  assert.ok(!team.calls.some(args => ['installed', 'set'].includes(args[1])));
  team.config.botSettings = { architect: { model: 'new-model' } };
  put(team.root, configPath, team.config);
  assert.throws(() => apply(team.options()), /不支持 bot set/);
  const original = team.client.run;
  let attempts = 0;
  team.client.run = args => {
    if (args[1] === 'set') { attempts++; return { bot: { id: 'replacement', launch: { model: 'new-model' } } }; }
    const result = original(args);
    if (args[0] === 'agent-context') result.commands.push({ command: 'bot set', flags: ['bot', 'model'] });
    return result;
  };
  assert.throws(() => apply(team.options()), /bot set 回执/);
  assert.equal(attempts, 1);
  assert.equal(JSON.parse(get(team.root, statePath)).bots.architect.synced, undefined);
  assert.ok(doctor(team.options()).pending.some(item => item.kind === 'bot-settings'));
});

test('派单工具按责任仓与审查轴解析，临时切换工具不沿用其他工具的模型', () => {
  const team = launchFixture();
  const { root } = team;
  const entry = '.matt/runtime/sessions.mjs';
  const invoke = (...args) => JSON.parse(run(root, process.execPath, [entry, '--host', 'orca', ...args]));
  const review = (repo, ...args) => invoke('review', '--tier', 'standard', '--repo', repo, ...args).reviewers;
  const shared = { agent: 'codex', model: '@review', effort: 'high' };
  const roles = {
    frontend: { agent: 'claude', model: 'ui-model', effort: 'medium', reviewers: { standards: { effort: 'low' } } },
    backend: { reviewers: { standards: { agent: 'copilot' }, spec: { agent: 'copilot' } } },
    standards: shared, spec: shared, architect: { agent: 'codex' }, quality: { agent: 'claude' },
  };
  put(root, '.matt/sessions.json', { version: 1, roles });
  put(root, '.matt/private/models.json', { review: 'review-model' });
  const preview = doctor(team.options());
  assert.equal(preview.sessions.frontend.reviewers.standards.effort, 'low');
  assert.deepEqual(invoke('frontend').workerArgs, ['--agent', 'claude', '--model', 'ui-model', '--effort', 'medium']);
  assert.deepEqual(invoke('frontend', '--agent', 'codex').workerArgs, ['--agent', 'codex']);
  assert.deepEqual(invoke('frontend', '--agent', 'codex', '--model', '@review', '--effort', 'high').workerArgs, ['--agent', 'codex', '--model', 'review-model', '--effort', 'high']);
  assert.deepEqual(review('frontend').map(item => item.effort), ['low', 'high']);
  assert.equal(review('frontend', '--effort', 'medium').length, 1);
  assert.equal(review('backend').length, 1);
  assert.deepEqual(review('backend')[0].workerArgs, ['--agent', 'copilot']);
  roles.frontend.reviewers = { spec: { agent: 'claude', model: '@review', effort: 'high' } };
  put(root, '.matt/sessions.json', { version: 1, roles });
  assert.deepEqual(review('frontend').map(item => item.agent), ['codex', 'claude']);
  assert.equal(invoke('spec', '--repo', 'frontend').access, 'read-only');
  assert.equal(JSON.parse(run(root, process.execPath, [entry, 'review', '--tier', 'standard'])).reviewers.length, 1);
  team.agents.splice(team.agents.indexOf('copilot'), 1);
  assert.throws(() => apply(team.options()), /未检测到工具：copilot/);
  assert.equal(team.repos.length, 0);
  assert.equal(team.updates.length, 0);
  for (const invalid of [{ effort: 'high' }, { agent: '--bad' }, { reviewers: { specc: {} } }, { reviewers: { spec: { agent: 'opencode', model: 'one', effort: 'medium' } } }]) {
    put(root, '.matt/sessions.json', { version: 1, roles: { frontend: invalid } });
    assert.match(run(root, process.execPath, [entry, '--host', 'orca'], 1), /effort|agent|specc/);
  }
});

test('CodeGraph 指令直接进入指定角色的启动正文，架构调查和独立审查只用现成索引', () => {
  const team = fixture(), homes = installAll(team);
  const plan = (...args) => JSON.parse(run(team.root, process.execPath, ['.matt/runtime/sessions.mjs', ...args]));
  const orca = ['--host', 'orca'];
  const implementation = plan('backend', ...orca);
  assert.equal(plan('frontend').instruction, implementation.instruction);
  assert.match(implementation.instruction, /codegraph sync .*codegraph affected .*测试/);
  const intake = doctor({ ...team.options('architect', homes.architect), quick: true, intake: true, lean: true });
  const investigation = intake.environment.session;
  assert.equal(investigation.access, 'specification');
  assert.equal(investigation.instruction, plan('architect', ...orca).instruction);
  assert.match(investigation.instruction, /调查 SHA/);
  assert.match(investigation.instruction, /本项目绑定.*旧系统.*用户明确授权.*不探测外部目录.*不列举 Orca 项目/);
  assert.match(investigation.instruction, /文档转述和源码实证/);
  const single = plan('review', '--tier', 'fast', ...orca, '--repo', 'backend');
  const dual = plan('review', '--tier', 'full');
  assert.equal(single.reviewers.length, 1);
  assert.equal(dual.reviewers.length, 2);
  assert.equal(single.instruction, dual.instruction);
  assert.match(single.instruction, /完整差异.*补丁.*基线/);
  for (const axis of ['standards', 'spec']) assert.equal(plan(axis, ...orca, '--repo', 'frontend').instruction, dual.instruction);
  for (const { instruction } of [single, investigation]) {
    assert.match(instruction, /只读.*禁止初始化或同步/);
    assert.doesNotMatch(instruction, /codegraph (?:init|sync|affected)/);
  }
  for (const { instruction } of [implementation, single, investigation]) {
    assert.match(instruction, /CodeGraph 优先.*实际工作树.*codegraph status --json .*目标版本/);
    assert.match(instruction, /codegraph query .*codegraph callers .*codegraph impact .*未启用.*结果不足.*rg.*源码/);
  }
  for (const role of ['ux', 'quality']) assert.equal(plan(role, ...orca).instruction, undefined);
  assert.doesNotMatch(JSON.stringify(plan(...orca)), /CodeGraph/);
  for (const checkout of [team.frontend, team.backend]) assert.equal(existsSync(join(checkout, '.codegraph')), false);
});

test('Orca 合并接单和交付使用同一派审参数，返修续接原 worker，新单读取新配置', () => {
  const { root } = fixture();
  const entry = '.matt/runtime/tasks.mjs', key = 'frontend/label';
  const call = (...args) => JSON.parse(run(root, process.execPath, [entry, ...args]));
  const host = ['--host', 'orca'];
  const dispatch = ['dispatch', key, '--tier', 'fast', '--actor', 'architect', '--return-to', 'origin', '--basis', 'approved'];
  const owner = ['--actor', 'front-chat'];
  const role = { agent: 'claude', model: 'first', reviewers: { spec: { agent: 'codex' }, standards: { agent: 'claude' } } };
  const save = () => put(root, '.matt/sessions.json', { version: 1, roles: { frontend: role } });
  save();
  const first = call(...dispatch);
  const fresh = call('intake', key, ...host, '--session', 'chat');
  assert.equal(fresh.environment.session.mode, 'direct');
  assert.equal(fresh.environment.session.model, undefined);
  assert.equal(call('context', key, ...host, '--view', 'worker').session.model, 'first');
  assert.equal(fresh.environment.reviewers.length, 2);
  const begin = ['begin', key, ...owner, '--claim-id', first.claimId];
  call(...begin, '--at', '2');
  call(...begin, '--at', '3', '--worker', 'worker-A', '--evidence', 'started');
  role.agent = 'copilot'; role.model = 'second';
  save();
  const active = call('intake', key, ...host, '--session', 'chat', '--if-revision', fresh.environmentRevision);
  assert.equal(active.environment.session.resumeWorker, 'worker-A');
  assert.deepEqual(active.environment.session.workerArgs, []);
  assert.equal(call('intake', '--role', 'frontend', ...host).environment.session.mode, 'direct');
  assert.equal(JSON.parse(run(root, process.execPath, ['.matt/runtime/sessions.mjs', 'frontend', ...host])).model, 'second');
  call('hold', key, '--at', '4', '--reason', 'rework', '--evidence', 'fix');
  const retry = call(...dispatch, '--at', '5');
  const resume = call('context', key, ...host);
  assert.equal(resume.session.freshContext, false);
  assert.equal(resume.session.resumeWorker, 'worker-A');
  assert.equal(resume.session.instruction, fresh.environment.session.instruction);
  assert.deepEqual(resume.session.workerArgs, []);
  call('start', key, ...owner, '--claim-id', retry.claimId, '--at', '7');
  assert.equal(call('context', key, ...host).session.resumeWorker, 'worker-A');
  const complete = ['complete', key, ...owner, '--at', '8', '--revision', 'sha', '--tests', 'test', '--standards', 'A', '--spec', 'B', '--reviewer', 'other:standards,spec', '--evidence', 'ok', ...host];
  assert.match(run(root, process.execPath, [entry, ...complete], 1), /至少 2 位/);
  const override = ['--agent', 'codex', '--model', 'new', '--effort', 'high'];
  assert.deepEqual(call('context', key, ...host, ...override).reviewers[0].workerArgs, override);
  assert.equal(call(...complete, ...override).status, 'delivered');
});

test('工作流按子命令查帮助不触发写入，精简交接、启动核验和交付预检沿用实际任务门禁', () => {
  const { root, frontend } = fixture();
  snapshot(frontend);
  const base = run(frontend, 'git', ['rev-parse', 'HEAD']).trim();
  const entry = '.matt/runtime/tasks.mjs';
  const raw = (...args) => run(root, process.execPath, [entry, ...args]);
  const call = (...args) => JSON.parse(raw(...args));
  const denied = (...args) => run(root, process.execPath, [entry, ...args], 1);
  const key = 'frontend/change';
  for (const name of raw('--help').trim().split('\n')[1].split(' ')) {
    const help = raw(name, '--help');
    assert.ok(help.startsWith(`tasks.mjs ${name}`));
    assert.doesNotMatch(help, /undefined/);
  }
  assert.match(raw('dispatch', key, '--help'), /必填 --tier[\s\S]+必填 --actor/);
  assert.ok(!existsSync(join(root, '.matt/private/tasks.json')));
  put(root, 'spec/change/task.md', 'UX: none 沿用现状\n按钮改为保存');
  put(root, 'docs/agents/roles/frontend.md', '使用团队组件');
  put(root, '.matt/sessions.json', { version: 1, roles: { frontend: { agent: 'codex', model: 'test', effort: 'high' } } });
  const claimed = call('dispatch', key, '--tier', 'fast', '--actor', 'architect', '--basis', 'approved', '--return-to', 'chat', '--brief', '--guide');
  const revision = ['--revision', claimed.handoffRevision];
  const prepare = ['prepare', key, ...revision, '--checkout', frontend, '--base', base, '--scope', 'S1', '--tests', 'unit', '--host', 'orca', '--for'];
  const dispatch = call(...prepare, 'dispatch');
  assert.equal(dispatch.claimId, claimed.claimId);
  assert.doesNotMatch(dispatch.instruction, /CodeGraph/);
  assert.match(denied(...prepare, 'worker'), /接单/);
  assert.equal(call(...claimed.next.args, '--evidence', 'sent').status, 'sent');
  const intake = call('intake', key, ...revision, '--host', 'orca', '--session', 'owner', '--lean', '--guide');
  assert.deepEqual(intake.task.next.requires, ['actor']);
  assert.equal(JSON.parse(denied('intake', key, '--revision', 'old', '--guide')).code, 'TASK_BLOCKED');
  assert.match(denied(...prepare, 'worker', '--agent', 'claude'), /仅覆盖派审/);
  assert.equal(intake.task.next.args[0], 'start');
  const delegate = call('context', key, '--host', 'orca', '--view', 'worker', '--guide');
  assert.equal(delegate.next.args[0], 'begin');
  const accepted = call(...delegate.next.args, '--actor', 'owner', '--guide');
  assert.equal(accepted.next.action, 'record-start');
  const job = call(...prepare, 'worker');
  assert.deepEqual(job.session.workerArgs, ['--agent', 'codex', '--model', 'test', '--effort', 'high']);
  assert.match(job.instruction, /CodeGraph 优先.*codegraph affected/);
  assert.match(job.instruction, /自测通过.*本地提交授权.*独立任务分支.*固定补丁/);
  assert.ok(job.instruction.includes(intake.environment.session.instruction));
  assert.equal(JSON.stringify(job).match(/CodeGraph/g).length, 1);
  put(root, 'docs/agents/roles/frontend.md', '新约束');
  const packet = JSON.parse(run(frontend, process.execPath, job.read));
  assert.equal(packet.roleConstraints.content, '使用团队组件');
  assert.equal(join(packet.documents.specs, packet.documents.relativeFiles.task), join(root, 'spec/change/task.md'));
  assert.match(denied('handoff', key, '--revision', 'old', '--lean'), /交接修订/);
  const receipt = '.matt/private/receipt.json';
  const start = [...accepted.next.args, '--receipt', receipt];
  const actual = { key, claimId: claimed.claimId, worker: 'worker', evidence: 'run/1', agent: 'codex', model: 'test', effort: 'high' };
  put(root, receipt, { ...actual, model: 'wrong' });
  assert.match(denied(...start), /model/);
  put(root, receipt, actual);
  assert.equal(call(...start).status, 'working');
  assert.match(denied(...start), /接单状态/);
  const resumed = call(...prepare, 'worker');
  assert.equal(resumed.session.resumeWorker, 'worker');
  assert.equal(resumed.instruction, job.instruction);
  const review = call(...prepare, 'review', '--input', base, '--dual');
  assert.equal(review.reviewers.length, 2);
  assert.ok(review.reviewers.every(item => item.access === 'read-only'));
  assert.equal(JSON.stringify(review).match(/CodeGraph/g).length, 1);
  assert.match(review.instruction, /只读.*CodeGraph 优先.*完整差异/);
  assert.doesNotMatch(review.instruction, /codegraph (?:init|sync|affected)/);
  const context = call('context', key, '--view', 'review', '--guide', '--host', 'orca');
  assert.equal(context.session, undefined);
  assert.equal(context.reviewInstruction, intake.environment.reviewInstruction);
  assert.ok(review.instruction.includes(context.reviewInstruction));
  const complete = [...context.next.args, '--revision', 'patch', '--tests', 'unit', '--standards', 'report-A', '--spec', 'report-B', '--evidence', 'delivery'];
  const index = get(root, '.matt/private/tasks.json');
  assert.match(denied(...complete, '--reviewer', 'worker:standards,spec', '--dry-run'), /独立/);
  complete.push('--reviewer', 'other:standards,spec');
  assert.equal(call(...complete, '--dry-run').recorded, false);
  assert.equal(get(root, '.matt/private/tasks.json'), index);
  assert.equal(call(...complete).status, 'delivered');
  const verify = call('context', key, '--view', 'verify', '--guide');
  assert.equal(verify.candidate, call('context', key).candidate);
  assert.equal(verify.reviewers, undefined);
  assert.equal(call(...verify.next.args, '--result', 'not-run', '--evidence', 'off').status, 'delivered');
});

function privateChat(team, role, session = `chat-${role}`) {
  const mock = `./mock-orca-${session}.mjs`;
  put(team.root, mock, `
    import child from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const spawn = child.spawnSync;
    process.env.ORCA_AGENT_SESSION_ID = ${JSON.stringify(session)};
    child.spawnSync = (exe, args, options) => {
      if (args[0] === 'bot' && args[1] === 'chats') {
        const fs = process.getBuiltinModule('node:fs');
        const chats = fs.existsSync('chats.json') ? JSON.parse(fs.readFileSync('chats.json')) : [{ id: args[3].replace('bot-', 'chat-'), home: false, closed: false }];
        return { status: 0, stdout: JSON.stringify({ result: { chats } }) };
      }
      if (args[0] === 'bot' && args[1] === 'item') {
        const fs = process.getBuiltinModule('node:fs');
        const view = JSON.parse(fs.readFileSync('item.json'));
        if (args.includes('--after') && view.pages) Object.assign(view, view.pages[args[args.indexOf('--after') + 1]]);
        if (args[2] === 'set') {
          view.item.question = { eventId: fs.existsSync('questions.jsonl') ? 'e6' : 'e3' };
          fs.appendFileSync('questions.jsonl', JSON.stringify(args) + '\\n');
        }
        return { status: 0, stdout: JSON.stringify({ result: view }) };
      }
      if (args[0] === 'orchestration' && args[1] === 'send') {
        process.getBuiltinModule('node:fs').appendFileSync('mail.jsonl', JSON.stringify(args) + '\\n');
        if (process.getBuiltinModule('node:fs').existsSync('missing-receipt')) return { status: 0, stdout: '{"result":{}}' };
        const message = { id: 'notice', to_handle: 'orca_session_id:' + args[3].replace('bot:bot-', 'chat-') };
        return { status: 0, stdout: JSON.stringify({ ok: true, result: args.includes('--full') ? { message } : { messageId: 'notice' } }) };
      }
      if (args.join(' ') !== 'bot list --environment local --json') return spawn(exe, args, options);
      const bots = ${JSON.stringify(team.bots.map(bot => ({ ...bot, self: bot.id === `bot-${role}` })))};
      return { status: 0, stdout: JSON.stringify({ ok: true, result: { bots } }) };
    };
    syncBuiltinESMExports();
  `);
  const invoke = (name, args, status) => run(team.root, process.execPath, ['--import', mock, `.matt/runtime/${name}.mjs`, ...args], status);
  return { actor: `orca_session_id:${session}`, call: (...args) => JSON.parse(invoke('tasks', args, 0)),
    ux: (...args) => JSON.parse(invoke('ux-review', args, 0)), deniedUx: (...args) => invoke('ux-review', args, 1),
    denied: (...args) => invoke('tasks', args, 1), deniedSession: (...args) => invoke('sessions', args, 1) };
}

test('Orca 两端独立限制执行方式，派单、接单、启动回执和返修沿用同一执行者', () => {
  const team = fixture();
  installAll(team);
  const { root } = team;
  const frontend = privateChat(team, 'frontend'), backend = privateChat(team, 'backend');
  const roles = { frontend: { implementationMode: 'direct', model: '@unused' }, backend: { implementationMode: 'worker', model: '@coder' } };
  const save = () => put(root, '.matt/sessions.json', { version: 1, roles });
  put(root, '.matt/private/models.json', { coder: 'small' });
  save();
  const preview = JSON.parse(run(root, process.execPath, ['.matt/runtime/sessions.mjs', '--host', 'orca']));
  assert.equal(preview.frontend.workerArgs, undefined);
  assert.equal(preview.frontend.reviewers.spec.access, 'read-only');
  assert.deepEqual(preview.backend.workerArgs, ['--agent', 'codex', '--model', 'small']);
  assert.equal(backend.call('intake', '--role', 'backend').environment.session.mode, 'worker');
  assert.match(frontend.deniedSession('frontend', '--host', 'orca', '--model', 'other'), /不可覆盖/);

  const dispatch = (owner, key) => owner.call('dispatch', key, '--actor', owner.actor, '--return-to', owner.actor, '--tier', 'fast', '--basis', 'repair', '--guide');
  const direct = dispatch(frontend, 'frontend/form');
  const directArgs = [...direct.next.args.slice(1), '--actor', frontend.actor];
  assert.equal(direct.next.action, 'start');
  for (const command of ['begin', 'accept']) assert.match(frontend.denied(command, ...directArgs), /主会话直接 start/);
  assert.match(frontend.denied('context', direct.key, '--view', 'worker'), /不可派实现 worker/);
  frontend.call('start', ...directArgs);

  const delegated = dispatch(backend, 'backend/order');
  const actor = ['--actor', backend.actor];
  assert.equal(delegated.next.args[0], 'begin');
  const intake = backend.call('intake', delegated.key, '--revision', delegated.handoffRevision, '--guide', '--lean');
  assert.equal(intake.environment.session.model, 'small');
  assert.equal(intake.task.next.action, 'begin');
  assert.equal(backend.call('context', delegated.key, '--guide').next.args[0], 'begin');
  assert.match(backend.denied('start', ...delegated.next.args.slice(1), ...actor), /必须委派/);
  const accepted = backend.call(...delegated.next.args, ...actor, '--guide');
  assert.match(backend.denied(...accepted.next.args, '--worker', 'chat-backend', '--evidence', 'self'), /独立于接单主会话/);

  roles.backend.implementationMode = 'direct';
  roles.frontend.implementationMode = 'worker';
  save();
  assert.equal(frontend.call('context', direct.key).session.mode, 'direct');
  const offline = JSON.parse(run(root, process.execPath, ['.matt/runtime/tasks.mjs', 'context', direct.key, '--host', 'orca']));
  assert.equal(offline.session.mode, 'direct');
  assert.equal(backend.call('context', delegated.key).session.mode, 'worker');
  assert.match(backend.denied('start', ...accepted.next.args.slice(1)), /已选择委派/);
  const receipt = '.matt/private/worker.json';
  put(root, receipt, { key: delegated.key, claimId: delegated.claimId, agent: 'codex', model: 'small', worker: 'worker-A', evidence: 'run' });
  assert.equal(backend.call(...accepted.next.args, '--receipt', receipt).status, 'working');
  assert.equal(backend.call('context', delegated.key).session.resumeWorker, 'worker-A');
  assert.equal(backend.call('intake', '--role', 'backend').environment.session.mode, 'direct');
});

test('implementationMode 仅允许前后端实现角色设置，缺省为 auto，不改变通用宿主', () => {
  const { root } = fixture();
  const entry = '.matt/runtime/sessions.mjs';
  const save = roles => put(root, '.matt/sessions.json', { version: 1, roles });
  assert.equal(JSON.parse(run(root, process.execPath, [entry, 'frontend', '--host', 'orca'])).implementationMode, 'auto');
  for (const roles of [{ frontend: { implementationMode: 'always' } }, { backend: { implementationMode: null } },
    { quality: { implementationMode: 'worker' } }, { frontend: { reviewers: { spec: { implementationMode: 'direct' } } } }]) {
    save(roles);
    assert.match(run(root, process.execPath, [entry, '--host', 'orca'], 1), /implementationMode/);
  }
  save({ frontend: { implementationMode: 'direct', model: 'coding' } });
  const generic = JSON.parse(run(root, process.execPath, [entry, 'frontend']));
  assert.equal(generic.model, 'coding');
  assert.equal(generic.implementationMode, undefined);
});

test('Orca 普通单主会话直接开工、绑定工作树、原会话返修并独立派审，不解析未用的实现模型', () => {
  const team = fixture();
  installAll(team);
  const { root, frontend } = team;
  snapshot(frontend);
  const base = run(frontend, 'git', ['rev-parse', 'HEAD']).trim();
  const lead = privateChat(team, 'architect'), owner = privateChat(team, 'frontend');
  const key = 'frontend/filters';
  put(root, 'spec/filters/task.md', 'UX: none 沿用现状\n## 分端职责\n| 键 | 场景 |\n|---|---|\n| frontend/filters | S1 筛选 |\n');
  put(root, '.matt/sessions.json', { version: 1, roles: { frontend: { worktree: true, model: '@unused' } } });
  const dispatch = ['dispatch', key, '--tier', 'standard', '--basis', 'v1', '--actor', lead.actor, '--return-to', lead.actor];
  const claim = lead.call(...dispatch);
  lead.call('sent', key, '--at', '2', '--claim-id', claim.claimId, '--actor', lead.actor, '--evidence', 'message');
  const intake = owner.call('intake', key, '--revision', claim.handoffRevision, '--lean', '--guide');
  const { session, reviewers } = intake.environment;
  assert.equal(session.mode, 'direct');
  assert.equal(session.freshContext, false);
  assert.equal(session.worktree, true);
  assert.equal(session.workerArgs, undefined);
  assert.equal(reviewers[0].access, 'read-only');
  assert.equal(intake.task.next.args[0], 'start');
  const treePlan = JSON.parse(run(root, process.execPath, ['.matt/runtime/sessions.mjs', 'frontend', '--host', 'orca', '--worktree-base']));
  assert.equal(treePlan.worktreeBase.startSha, base);
  assert.equal(treePlan.workerArgs, undefined);
  const actor = ['--actor', owner.actor];
  const started = owner.call(...intake.task.next.args, ...actor, '--guide');
  assert.equal(started.status, 'working');
  assert.equal(started.next.args[0], 'progress');
  assert.deepEqual(started.next.requires, ['tree', 'evidence']);
  const prepare = ['prepare', key, '--revision', claim.handoffRevision, '--checkout', frontend, '--base', base, '--scope', 'S1', '--tests', 'unit', '--for'];
  assert.match(owner.denied(...prepare, 'worker'), /主会话已开工/);
  assert.match(owner.denied('context', key, '--view', 'worker'), /主会话已开工/);
  const complete = ['complete', key, ...actor, '--revision', 'patch', '--tests', 'unit', '--standards', 'A', '--spec', 'B', '--evidence', 'ok'];
  assert.match(owner.denied(...complete, '--at', '4', '--reviewer', 'other:standards,spec'), /隔离工作树/);
  owner.call(...started.next.args, '--tree', 'tree-A', '--evidence', 'checked');
  owner.call('hold', key, '--at', '5', '--reason', 'rework', '--evidence', 'fix');
  put(root, '.matt/sessions.json', { version: 1, roles: { frontend: { implementationMode: 'worker', worktree: true, model: '@unused' } } });
  const retry = lead.call(...dispatch, '--at', '6');
  const resume = owner.call('intake', key, '--revision', retry.handoffRevision, '--guide');
  assert.equal(resume.task.next.args[0], 'start');
  assert.equal(resume.task.tree, 'tree-A');
  assert.match(owner.denied('begin', key, '--claim-id', retry.claimId, ...actor, '--at', '8'), /原主会话/);
  const other = privateChat(team, 'frontend', 'other');
  assert.match(other.denied(...resume.task.next.args, '--actor', other.actor), /原执行会话/);
  assert.equal(owner.call(...resume.task.next.args, ...actor).next.action, 'complete');
  for (const id of [owner.actor, 'chat-frontend']) {
    assert.match(owner.denied(...complete, '--at', '9', '--reviewer', `${id}:standards,spec`), /独立/);
  }
  assert.equal(owner.call(...complete, '--at', '9', '--reviewer', 'other:standards,spec').status, 'delivered');
  const history = owner.call('history', 'filters');
  assert.ok(history.every(event => !event.worker && event.command !== 'accept'));
  assert.equal(history.filter(event => event.command === 'start').length, 2);
});

test('Orca 明确委派后只续接原 Worker，停写交接后才可切回主会话', () => {
  const team = fixture();
  installAll(team);
  const owner = privateChat(team, 'backend');
  const key = 'backend/order';
  const actor = ['--actor', owner.actor];
  const dispatch = ['dispatch', key, ...actor, '--tier', 'fast', '--basis', 'repair', '--return-to', owner.actor, '--guide'];
  const first = owner.call(...dispatch);
  const begin = ['begin', key, ...actor, '--claim-id', first.claimId];
  owner.call(...begin, '--at', '2');
  assert.equal(owner.call('intake', key).environment.session.mode, 'worker');
  assert.match(owner.denied('start', key, ...actor, '--at', '3', '--claim-id', first.claimId, '--evidence', 'run'), /实际 worker/);
  owner.call(...begin, '--at', '3', '--worker', 'worker-A', '--evidence', 'started');
  put(team.root, '.matt/sessions.json', { version: 1, roles: { backend: { implementationMode: 'direct' } } });
  owner.call('hold', key, '--at', '4', '--reason', 'rework', '--evidence', 'fix');
  const retry = owner.call(...dispatch, '--at', '5');
  assert.equal(retry.next.args[0], 'begin');
  const resume = owner.call('intake', key, '--guide');
  assert.equal(resume.environment.session.resumeWorker, 'worker-A');
  assert.equal(resume.task.next.args[0], 'begin');
  assert.match(owner.denied('start', key, ...actor, '--at', '7', '--claim-id', retry.claimId), /原 worker/);
  const accepted = owner.call(...retry.next.args, ...actor, '--guide');
  assert.match(owner.denied(...accepted.next.args, '--worker', 'worker-B', '--evidence', 'wrong'), /原 worker/);
  owner.call(...accepted.next.args, '--worker', 'worker-A', '--evidence', 'resumed');
  owner.call('hold', key, '--at', '9', '--evidence', 'stopped');
  owner.call('transfer', key, '--at', '10', ...actor, '--evidence', 'worker stopped');
  const transferred = owner.call(...dispatch, '--at', '11');
  assert.equal(transferred.next.args[0], 'start');
  assert.equal(owner.call(...transferred.next.args, ...actor).status, 'working');
});

test('Orca 阶段交接后新专属会话可接手，旧聊天已移除不复用旧 worker 或重置交付', () => {
  const team = fixture();
  installAll(team);
  const { root } = team;
  const key = 'backend/order';
  put(root, 'spec/order/task.md', '# 订单\nPending: D1 | - | 复验 | 订单环境 | 核实 C1\n');
  const owner = privateChat(team, 'backend');
  const actor = ['--actor', owner.actor];
  const claim = owner.call('dispatch', key, ...actor, '--tier', 'fast', '--basis', 'fix', '--return-to', owner.actor);
  const begin = ['begin', key, ...actor, '--claim-id', claim.claimId];
  owner.call(...begin, '--at', '2');
  owner.call(...begin, '--at', '3', '--worker', 'old-worker', '--evidence', 'started');
  owner.call('complete', key, ...actor, '--at', '4', '--revision', 'sha', '--tests', 'tested', '--spec', 'ok', '--standards', 'ok', '--reviewer', 'reviewer:standards,spec', '--evidence', 'delivery');
  owner.call('park', key, ...actor, '--at', '5', '--source', 'api branch', '--limits', 'test only', '--evidence', 'stopped');
  owner.call('checkpoint', 'order', '--apply');
  assert.match(owner.denied('takeover', key, ...actor, '--at', '6', '--return-to', owner.actor, '--basis', 'approved', '--evidence', 'old'), /新.*专属会话/);
  const next = privateChat(team, 'backend', 'fresh');
  const take = ['takeover', key, '--actor', next.actor, '--at', '6', '--basis', 'approved', '--return-to', next.actor, '--evidence', 'verified handoff'];
  put(root, 'chats.json', [{ id: 'fresh', home: true }]);
  assert.match(next.denied(...take), /Home/);
  put(root, 'chats.json', [{ id: 'fresh', home: false }]);
  assert.equal(next.call(...take).status, 'delivered');
  const current = next.call('context', key);
  assert.equal(current.owner, next.actor);
  assert.equal(current.session.resumeWorker, undefined);
  assert.equal(current.deliveryVersion, 5);
  assert.match(owner.denied('verify', key, ...actor, '--at', '7', '--candidate', current.candidate, '--result', 'not-run', '--evidence', 'off'), /原执行会话/);
});

test('升级注销旧主控，不迁移其权限、聊天或模型到架构师', () => {
  const team = fixture();
  const homes = installAll(team);
  const config = structuredClone(team.config);
  config.bots.matt = 'previous-lead';
  config.botSettings = { matt: { model: '@retired' } };
  put(team.root, configPath, config);
  const old = JSON.parse(get(team.root, statePath));
  old.toolkitVersion = '1.45.0';
  old.bots.matt = { id: 'bot-matt', home: join(team.homes, 'legacy'), files: {} };
  old.offers.matt = { status: 'unknown' };
  put(team.root, statePath, old);
  team.bots.push({ id: 'bot-matt', name: 'previous-lead', agent: 'codex' });
  put(team.root, '.matt/sessions.json', { version: 1, roles: { matt: { model: '@retired' } } });
  const preview = buildPlan(team.options());
  assert.equal(preview.config.bots.matt, undefined);
  assert.equal(preview.sessions.matt, undefined);
  assert.equal(JSON.parse(get(team.root, configPath)).bots.matt, 'previous-lead');
  const retired = privateChat(team, 'matt');
  assert.match(retired.denied('approve', 'frontend/change'), /唯一的 Orca Bot/);
  assert.equal(apply(team.options()).status, 'ready');
  const state = JSON.parse(get(team.root, statePath));
  assert.equal(state.bots.matt, undefined);
  assert.equal(state.offers.matt, undefined);
  assert.equal(state.bots.architect.home, homes.architect);
  assert.equal(JSON.parse(get(team.root, configPath)).botSettings.matt, undefined);
  assert.match(retired.deniedSession('matt', '--host', 'orca'), /唯一的 Orca Bot/);
  assert.deepEqual(apply(team.options()).applied, []);
});

test('前端直接咨询后端不经架构师，不认领任务，按发送方和问题去重', () => {
  const team = fixture(), homes = installAll(team);
  const mail = [], original = team.client.run;
  team.client.run = args => {
    if (args[0] !== 'orchestration') return original(args);
    mail.push(args);
    return { message: { id: `peer-${mail.length}`, to_handle: 'orca_session_id:chat-backend' } };
  };
  put(team.root, 'ask.txt', 'status 取值是什么？');
  const options = { ...team.options('frontend', homes.frontend), peer: true, role: 'backend', request: 'orders/status', subject: '确认字段', bodyFile: join(team.root, 'ask.txt') };
  put(team.root, 'spec/orders/backend-inquiry.md', '仅咨询');
  assert.throws(() => delegateReview({ ...options, bodyFile: join(team.root, 'spec/orders/backend-inquiry.md') }), /private\/messages/);
  assert.equal(mail.length, 0);
  assert.equal(delegateReview(options).messageId, 'peer-1');
  assert.equal(delegateReview(options).messageId, 'peer-1');
  assert.throws(() => delegateReview({ ...options, role: 'frontend' }), /自己/);
  assert.throws(() => delegateReview({ ...options, peer: false, role: 'quality' }), /架构师/);
  assert.equal(delegateReview({ ...options, ...team.options('quality', homes.quality) }).messageId, 'peer-2');
  assert.deepEqual(mail.map(args => args.slice(2, 8)), ['new', 'chat-backend'].map(chat => ['--to', 'bot:bot-backend', '--chat', chat, '--type', 'question']));
  assert.ok(!existsSync(join(team.root, '.matt/private/tasks.json')));
});

test('同需求调查、补充咨询、正式派单和返修复用实际后端聊天，跨需求隔离', () => {
  const team = fixture(), homes = installAll(team);
  const { root, backend } = team;
  snapshot(backend);
  const base = run(backend, 'git', ['rev-parse', 'HEAD']).trim();
  const sent = [], original = team.client.run;
  team.client.run = args => {
    if (args[0] !== 'orchestration') return original(args);
    sent.push(args);
    return { message: { id: `question-${sent.length}`, to_handle: 'orca_session_id:chat-backend' } };
  };
  put(root, 'ask.txt', '只读核对字段');
  const options = { ...team.options('architect', homes.architect), peer: true, role: 'backend', subject: '字段', bodyFile: join(root, 'ask.txt') };
  const ask = request => delegateReview({ ...options, request });
  assert.equal(ask('orders/fields').chatId, 'chat-backend');
  assert.equal(ask('orders/fields').messageId, 'question-1');
  assert.equal(ask('orders/types').chat, 'chat-backend');
  assert.deepEqual(sent.map(args => args[5]), ['new', 'chat-backend']);
  assert.ok(sent.every(args => args.includes('--full')));
  const lead = privateChat(team, 'architect'), owner = privateChat(team, 'backend', 'replacement');
  const key = 'backend/orders';
  const dispatch = (key, ...extra) => lead.call('dispatch', key, '--tier', 'fast', '--actor', lead.actor, '--return-to', lead.actor, '--basis', 'approved', ...extra);
  const prepare = claim => ['prepare', claim.key, '--for', 'dispatch', '--revision', claim.handoffRevision, '--checkout', backend, '--base', base, '--scope', 'S1', '--tests', 'unit'];
  const claim = dispatch(key);
  const args = prepare(claim);
  assert.deepEqual(lead.call(...args).recipientArgs, ['--to', 'bot:bot-backend', '--type', 'handoff', '--chat', 'chat-backend', '--full', '--subject', 'orders · 后端开发']);
  assert.equal(lead.call(...prepare(dispatch('backend/other'))).recipientArgs[5], 'new');
  put(root, 'chats.json', []);
  assert.match(lead.denied(...args), /唯一/);
  put(root, 'chats.json', [{ id: 'chat-backend', home: false, closed: true }]);
  assert.equal(lead.call(...args).recipientArgs[5], 'new');
  put(root, 'chats.json', [{ id: 'chat-backend', home: false, closed: true }, { id: 'replacement', home: false, closed: false }]);
  lead.call('sent', key, '--at', '2', '--actor', lead.actor, '--claim-id', claim.claimId, '--evidence', 'msg', '--chat', owner.actor);
  owner.call('start', key, '--at', '3', '--actor', owner.actor, '--claim-id', claim.claimId);
  owner.call('hold', key, '--at', '4', '--evidence', '返修');
  const retry = prepare(dispatch(key, '--at', '5'));
  assert.equal(lead.call(...retry).recipientArgs[5], 'replacement');
  put(root, 'chats.json', [{ id: 'replacement', home: false, closed: true }]);
  assert.match(lead.denied(...retry), /transfer/);
});

test('首次咨询缺少目标聊天回执时，补问和正式派单都不再新开聊天', () => {
  const team = fixture(), homes = installAll(team);
  const { root, backend } = team;
  snapshot(backend);
  const base = run(backend, 'git', ['rev-parse', 'HEAD']).trim();
  const original = team.client.run;
  let sends = 0;
  team.client.run = args => {
    if (args[0] !== 'orchestration') return original(args);
    sends++;
    return { messageId: 'unconfirmed' };
  };
  put(root, 'ask.txt', '核对字段');
  const ask = request => delegateReview({ ...team.options('architect', homes.architect), peer: true, role: 'backend', request, subject: '字段', bodyFile: join(root, 'ask.txt') });
  assert.throws(() => ask('orders/first'), /缺少目标会话/);
  assert.throws(() => ask('orders/second'), /送达待核对/);
  assert.equal(sends, 1);
  const lead = privateChat(team, 'architect');
  const claim = lead.call('dispatch', 'backend/orders', '--tier', 'fast', '--actor', lead.actor, '--return-to', lead.actor, '--basis', 'approved');
  assert.match(lead.denied('prepare', claim.key, '--for', 'dispatch', '--revision', claim.handoffRevision, '--checkout', backend, '--base', base, '--scope', 'S1', '--tests', 'unit'), /送达待核对/);
});

test('专属聊天拒绝 Home、跨需求和错误执行会话；直收与分步认领都受检', () => {
  const team = fixture();
  installAll(team);
  const { root } = team;
  const lead = privateChat(team, 'architect'), home = privateChat(team, 'frontend', 'home');
  const owner = privateChat(team, 'frontend'), other = privateChat(team, 'frontend', 'other');
  put(root, 'chats.json', [{ id: 'home', home: true }, { id: owner.actor, home: false }, { id: 'other', home: false }]);
  const approval = ['--tier', 'fast', '--basis', 'approved', '--return-to', lead.actor];
  const key = 'frontend/orders';
  assert.match(home.denied('dispatch', key, ...approval, '--actor', home.actor), /Home/);
  lead.call('approve', key, ...approval);
  const claim = ['claim', key, '--at', '1', '--actor'];
  assert.match(home.denied(...claim, home.actor), /Home/);
  const result = owner.call(...claim, owner.actor, '--guide');
  assert.equal(result.implementationMode, 'auto');
  assert.equal(result.next.action, 'start');
  assert.equal(owner.call('finalize', 'orders', '--brief').progress.phase, '待开工');
  assert.match(other.denied(...result.next.args, '--actor', other.actor), /复用/);
  assert.match(owner.denied('dispatch', 'frontend/other', ...approval, '--actor', owner.actor), /其他需求/);
  assert.equal(owner.call(...result.next.args, '--actor', owner.actor).status, 'working');
  const dispatched = lead.call('dispatch', 'frontend/pay', ...approval, '--actor', lead.actor, '--guide');
  assert.equal(dispatched.next.action, 'confirm-dispatch');
  assert.match(lead.denied(...dispatched.next.args, '--chat', home.actor, '--evidence', 'msg'), /Home/);
});

test('依赖解阻后 worker 模式从认领续接到真实启动，复查只提醒原会话一次', () => {
  const team = fixture();
  installAll(team);
  const { root } = team;
  put(root, '.matt/sessions.json', { version: 1, roles: { frontend: { implementationMode: 'worker', worktree: true } } });
  const lead = privateChat(team, 'architect'), backend = privateChat(team, 'backend'), frontend = privateChat(team, 'frontend');
  const key = 'backend/orders/T01', ui = 'frontend/orders/T02';
  const approval = ['--tier', 'full', '--return-to', lead.actor, '--basis', 'approved'];
  lead.call('approve', ui, ...approval, '--needs', key);
  const api = lead.call('dispatch', key, ...approval, '--actor', lead.actor);
  backend.call('start', key, '--at', '2', '--actor', backend.actor, '--claim-id', api.claimId);
  const sent = backend.call('complete', key, '--at', '3', '--actor', backend.actor, '--revision', 'sha', '--tests', 'ok', '--standards', 'A', '--spec', 'B', '--reviewer', 'one:standards', '--reviewer', 'two:spec', '--evidence', 'tested');
  assert.equal(sent.notifications[0].chatId, 'chat-frontend');
  const mail = () => get(root, 'mail.jsonl').trim().split('\n').map(line => JSON.parse(line));
  const [first] = mail();
  assert.equal(first[first.indexOf('--chat') + 1], 'new');
  assert.match(first[first.indexOf('--body') + 1], /claim --guide.*worker 模式.*begin.*工作树.*启动实现 worker.*启动回执.*不得仅认领.*报告原因/);
  const intake = () => frontend.call('intake', ui, '--guide').task;
  const actor = ['--actor', frontend.actor];
  const claim = frontend.call(...intake().next.args, ...actor);
  assert.equal(claim.implementationMode, 'worker');
  assert.equal(claim.handoffRevision, frontend.call('handoff', ui).handoffRevision);
  assert.equal(claim.next.action, 'begin');
  assert.deepEqual(intake().next, claim.next);
  const reminder = backend.call('notify', key);
  assert.equal(reminder[0].chatId, 'chat-frontend');
  assert.deepEqual(backend.call('notify', key), reminder);
  assert.equal(mail().length, 2);
  const second = mail()[1];
  assert.equal(second[second.indexOf('--chat') + 1], 'chat-frontend');
  assert.match(second[second.indexOf('--body') + 1], /已认领，待开工.*不重复认领/);
  const accepted = frontend.call(...claim.next.args, ...actor, '--guide');
  assert.equal(accepted.status, 'accepted');
  assert.deepEqual(backend.call('notify', key), []);
  const tree = frontend.call(...accepted.next.args, '--tree', 'tree', '--tree-evidence', 'created', '--guide');
  assert.equal(tree.next.action, 'record-start');
  assert.match(frontend.denied(...tree.next.args, '--worker', 'worker'), /回执/);
  assert.equal(frontend.call(...tree.next.args, '--worker', 'worker', '--evidence', 'started').status, 'working');
});

test('完整单先登记前端，契约发布后只唤醒前端，E2E 关闭由本端收尾', () => {
  const team = fixture();
  installAll(team);
  const { root } = team;
  const dir = join(root, 'spec', 'orders');
  put(root, '.matt/sessions.json', { version: 1, roles: { frontend: { implementationMode: 'direct' } } });
  const template = (name, rows) => get(source, `templates/spec/${name}.md`).replace(/^(\|[-|]+\|)\r?$/m, `$1\n${rows}`);
  put(dir, 'shared.md', template('shared', '| S1 | 本人 | 查询 | 订单 |').replace('Database: pending', 'Database: none 只读查询') + '\nUX: none 沿用现状\n');
  put(dir, 'task.md', template('task', '| backend | S1 | backend.md |\n| frontend | S1 | frontend.md |'));
  put(dir, 'acceptance.md', template('acceptance', '| C1 | S1 | 本人 | 查询 | 订单 |'));
  put(dir, 'frontend.md', '订单列表');
  put(dir, 'backend.md', '订单查询');
  const lead = privateChat(team, 'architect'), backend = privateChat(team, 'backend'), frontend = privateChat(team, 'frontend');
  const approved = ['--tier', 'full', '--return-to', lead.actor, '--basis', 'v1'];
  const ui = 'frontend/orders', api = 'backend/orders';
  lead.call('approve', ui, ...approved);
  const claim = lead.call('dispatch', api, '--actor', lead.actor, ...approved);
  backend.call('start', api, '--at', '2', '--actor', backend.actor, '--claim-id', claim.claimId);
  const accept = ['claim', ui, '--at', '1', '--actor', frontend.actor];
  assert.match(frontend.denied(...accept), /api.md/);
  put(dir, 'api.md', 'API-Revision: v1\nGET /orders');
  const contract = backend.call('context', api).readiness.contract.digest;
  const published = backend.call('progress', api, '--at', '3', '--actor', backend.actor, '--contract', contract, '--evidence', 'api.md');
  assert.equal(published.notifications[0].target, 'bot-frontend');
  const uiClaim = frontend.call(...accept, '--guide', '--brief');
  assert.equal(uiClaim.status, 'claimed');
  assert.equal(uiClaim.implementationMode, 'direct');
  assert.equal(uiClaim.next.args[0], 'start');
  assert.match(uiClaim.next.hint, /待开工/);
  const delivery = ['--revision', 'sha', '--tests', 'ok', '--standards', 'A', '--spec', 'B', '--reviewer', 'one:standards', '--reviewer', 'two:spec', '--evidence', 'tested'];
  backend.call('complete', api, '--at', '4', '--actor', backend.actor, ...delivery);
  assert.equal(backend.call('intake', api, '--host', 'orca', '--guide').task.next.action, 'wait-integration');
  frontend.call('start', ui, '--at', '2', '--actor', frontend.actor, '--claim-id', uiClaim.claimId);
  frontend.call('progress', ui, '--at', '3', '--actor', frontend.actor, '--contract', contract, '--evidence', 'checked');
  frontend.call('complete', ui, '--at', '4', '--actor', frontend.actor, ...delivery);
  const candidate = backend.call('context', api, '--view', 'verify').candidate;
  assert.equal(backend.call('intake', api, '--host', 'orca', '--guide').task.next.actor, backend.actor);
  const verify = ['verify', api, '--at', '5', '--candidate', candidate, '--result', 'not-run', '--evidence', 'off'];
  assert.match(lead.denied(...verify, '--actor', lead.actor), /仅 backend/);
  backend.call(...verify, '--actor', backend.actor);
  const mail = JSON.parse(get(root, 'mail.jsonl'));
  assert.equal(mail[3], 'bot:bot-frontend');
  assert.match(mail[mail.indexOf('--body') + 1], /direct 模式.*start/);
});

test('通知丢失不回滚交付，复查不重发，不唤醒同需求无关任务', () => {
  const team = fixture();
  installAll(team);
  const { root } = team;
  put(root, 'missing-receipt', 'simulate');
  const lead = privateChat(team, 'architect'), backend = privateChat(team, 'backend');
  const basis = ['--tier', 'full', '--return-to', lead.actor, '--basis', 'approved'];
  const key = 'backend/orders/T01';
  lead.call('approve', 'frontend/orders/T02', ...basis, '--needs', key);
  lead.call('approve', 'frontend/orders/T03', ...basis);
  const claim = lead.call('dispatch', key, ...basis, '--actor', lead.actor);
  backend.call('start', key, '--at', '2', '--actor', backend.actor, '--claim-id', claim.claimId);
  const result = backend.call('complete', key, '--at', '3', '--actor', backend.actor, '--revision', 'sha', '--tests', 'ok', '--standards', 'A', '--spec', 'B', '--reviewer', 'one:standards', '--reviewer', 'two:spec', '--evidence', 'tested');
  assert.equal(result.status, 'delivered');
  assert.equal(result.notifications[0].status, 'blocked');
  assert.match(backend.call('notify', key)[0].detail, /不重复发送/);
  assert.match(lead.denied('notify', key), /仅 backend/);
  const mail = JSON.parse(get(root, 'mail.jsonl'));
  assert.match(mail[mail.indexOf('--body') + 1], /T02/);
  assert.equal(backend.call('context', key).status, 'delivered');
});

test('跨端交付后仅就绪组合通知一次 Quality，实际验收和合回不再需要派发者', () => {
  const team = fixture();
  const homes = installAll(team);
  const { root } = team;
  snapshot(team.frontend);
  snapshot(team.backend);
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  put(root, 'spec/orders/task.md', 'UX: none 沿用现状\n## 分端职责\n| 任务键 | 场景 |\n|---|---|\n| frontend/orders | S1 |\n| backend/orders | S1 |');
  const list = team.client.run;
  team.client.run = args => args[0] === 'orchestration' ? { message: { id: 'cases', to_handle: 'orca_session_id:chat-quality' } } : list(args);
  const cases = delegateReview({ ...team.options('architect', homes.architect), role: 'quality', request: 'orders/cases', subject: '设计用例', bodyFile: join(root, 'spec/orders/task.md') });
  assert.equal(cases.chat, 'new');
  const lead = privateChat(team, 'architect');
  const complete = role => {
    const owner = privateChat(team, role);
    const key = `${role}/orders`;
    const claim = lead.call('dispatch', key, '--tier', 'standard', '--actor', lead.actor, '--return-to', lead.actor, '--basis', 'approved');
    owner.call('start', key, '--actor', owner.actor, '--claim-id', claim.claimId, '--at', '2');
    return owner.call('complete', key, '--at', '3', '--actor', owner.actor, '--revision', 'sha', '--tests', 'tests', '--standards', 'A', '--spec', 'B', '--reviewer', 'review:standards,spec', '--evidence', 'receipt', '--brief');
  };
  assert.deepEqual(complete('backend').notifications, []);
  const delivered = complete('frontend');
  assert.equal(delivered.notifications[0].messageId, 'notice');
  const owner = privateChat(team, 'frontend');
  assert.deepEqual(owner.call('notify', delivered.key), delivered.notifications);
  const notice = JSON.parse(get(root, 'mail.jsonl'));
  assert.deepEqual(notice.slice(0, 6), ['orchestration', 'send', '--to', 'bot:bot-quality', '--type', 'handoff']);
  assert.equal(notice[notice.indexOf('--chat') + 1], cases.chatId);
  assert.match(notice[notice.indexOf('--body') + 1], /frontend\/orders/);
  assert.match(notice[notice.indexOf('--body') + 1], /backend\/orders/);
  const quality = privateChat(team, 'quality');
  const verify = quality.call('context', delivered.key, '--view', 'verify', '--guide');
  assert.equal(owner.call('intake', delivered.key, '--host', 'orca', '--guide').task.next.action, 'wait-owner');
  assert.ok(verify.next.args.includes(quality.actor));
  const home = privateChat(team, 'quality', 'home');
  const prepare = ['e2e-prepare', delivered.key, '--candidate', verify.candidate, '--deployment', 'pair'];
  assert.match(home.denied(...prepare), /复用/);
  assert.equal(quality.call(...prepare).mode, 'direct');
  assert.match(lead.denied('verify', delivered.key, '--actor', lead.actor), /仅 quality/);
  assert.match(owner.denied('verify', delivered.key, '--actor', owner.actor), /仅 quality/);
  quality.call(...verify.next.args, '--result', 'passed', '--evidence', 'pair');
  assert.deepEqual(owner.call('notify', delivered.key), delivered.notifications);
  assert.equal(get(root, 'mail.jsonl').trim().split('\n').length, 1);
  assert.equal(owner.call('merged', delivered.key, '--at', '5', '--actor', owner.actor, '--evidence', 'approved merge').mergeEvidence, 'approved merge');
});

test('Orca 合并接单绑定当前 bot，命中环境修订也重新验证身份与仓库', () => {
  const team = fixture(), homes = installAll(team);
  const quick = extra => doctor({ ...team.options('frontend', homes.frontend), quick: true, intake: true, session: 'chat', ...extra });
  const first = quick();
  assert.equal(first.scope, 'frontend');
  assert.equal(first.environment.session.botRole, 'frontend');
  assert.equal(first.environment.roleConstraints.role, 'frontend');
  const again = { ifRevision: first.environmentRevision };
  team.calls.length = 0;
  assert.equal(quick(again).reused, true);
  assert.deepEqual(team.calls, [['bot', 'list'], ['repo', 'list']]);
  assert.throws(() => quick({ task: 'backend/orders' }), /责任端/);
  const task = 'frontend/orders';
  const architect = privateChat(team, 'architect');
  const claim = architect.call('dispatch', task, '--tier', 'fast', '--actor', architect.actor, '--return-to', 'origin', '--basis', 'approved');
  assert.equal(quick({ task, revision: claim.handoffRevision }).task.claimId, claim.claimId);
  const lean = quick({ task, revision: claim.handoffRevision, lean: true, guide: true });
  assert.equal(lean.task.next.args[0], 'start');
  assert.equal(quick({ task, lean: true, ifRevision: lean.environmentRevision }).reused, true);
  assert.equal(quick({ task, ifRevision: lean.environmentRevision }).reused, false);
  assert.throws(() => quick({ task, revision: 'wrong' }), /交接修订/);
  const { pendingRevision } = quick({ pending: true });
  assert.deepEqual(quick({ pending: true, ifPending: pendingRevision }).pendingDelta.added, []);
  team.bots.find(bot => bot.id === 'bot-frontend').paused = true;
  assert.throws(() => quick(again), /暂停/);
});

test('快速检查只验证当前 bot 的绑定和责任仓，不检查整套安装或替代团队就绪', () => {
  const team = fixture(), homes = installAll(team);
  const quick = (role, home = homes[role]) => doctor({ ...team.options(role, home), quick: true });
  team.calls.length = 0;
  unlinkSync(join(homes.backend, 'skills/matt-orca/role.md'));
  const result = quick('frontend');
  assert.equal(result.status, 'ready');
  assert.equal(result.scope, 'frontend');
  assert.deepEqual(Object.keys(result.repos), ['frontend']);
  assert.deepEqual(team.calls, [['bot', 'list'], ['repo', 'list']]);
  put(team.root, '.matt/sessions.json', { version: 1, roles: { backend: { model: '@missing' } } });
  assert.equal(quick('architect').scope, 'architect');
  assert.equal(quick('frontend').session.role, 'frontend');
  assert.throws(() => quick('backend'), /role.md/);
  assert.throws(() => quick('frontend', homes.architect), /home/);
  assert.throws(() => quick(undefined, team.root), /bot/);
  team.repos[0].id = 'replacement';
  assert.throws(() => quick('frontend'), /映射/);
  team.repos[0].id = 'repo-0';
  team.bots.find(bot => bot.id === 'bot-frontend').paused = true;
  assert.throws(() => quick('frontend'), /暂停/);
  put(homes.architect, markerPath, 'other');
  assert.throws(() => quick('architect'), /绑定/);
});

function roomFixture(context) {
  const team = fixture();
  const homes = installAll(team);
  const { root, bots } = team;
  const data = temp('orca-rooms-');
  const env = { ORCA_AGENT_SESSION_ID: process.env.ORCA_AGENT_SESSION_ID, ORCA_USER_DATA_PATH: process.env.ORCA_USER_DATA_PATH };
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const update = operation => {
    const database = new DatabaseSync(join(data, 'orchestration.db'));
    try { operation(database); } finally { database.close(); }
  };
  context.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  update(database => database.exec('CREATE TABLE bot_groups(id TEXT PRIMARY KEY, record TEXT); CREATE TABLE bot_group_messages(sequence INTEGER PRIMARY KEY, group_id TEXT, record TEXT)'));
  const members = thread => bots.map(bot => ({ botId: bot.id, sessionId: `bot-group-member-${thread}-${bot.id}` }));
  const group = { id: 'local-group', name: 'Tickets', hostId: 'local', members: members('main'), replyMode: { kind: 'bot', botId: 'bot-architect' },
    threads: ['first', 'other'].map(id => ({ id, members: members(id) })) };
  const save = () => update(database => database.prepare('INSERT OR REPLACE INTO bot_groups VALUES (?, ?)').run(group.id, JSON.stringify(group)));
  save();
  process.env.ORCA_USER_DATA_PATH = data;
  const enter = (role, thread = 'first') => {
    process.env.ORCA_AGENT_SESSION_ID = `bot-group-member-${thread}-bot-${role}`;
    return `orca_session_id:${process.env.ORCA_AGENT_SESSION_ID}`;
  };
  const origin = enter('architect');
  const post = (text, fields = {}) => {
    const turns = [group.threads[0].members.find(member => member.botId === 'bot-architect')];
    const message = { id: randomUUID(), groupId: group.id, threadId: 'first', author: { kind: 'owner' }, text, turns, ...fields };
    update(database => database.prepare('INSERT INTO bot_group_messages (group_id, record) VALUES (?, ?)').run(group.id, JSON.stringify(message)));
    return message.id;
  };
  const command = (name, ...args) => ['--no-warnings', `.matt/runtime/${name}.mjs`, ...args];
  const call = (...args) => JSON.parse(run(root, process.execPath, command('tasks', ...args)));
  const denied = (...args) => run(root, process.execPath, command('tasks', ...args), 1);
  const ux = (...args) => JSON.parse(run(root, process.execPath, command('ux-review', ...args)));
  return { team, root, homes, origin, enter, group, save, post, call, denied, ux };
}

test('Orca 项目群按实际角色和话题绑定，预览不写入，不接管私聊或其他项目成员', context => {
  const { team, root, homes, origin, enter, group, save, call, denied } = roomFixture(context);
  const intake = () => doctor({ ...team.options('architect', homes.architect), quick: true, intake: true, lean: true });
  assert.equal(intake().room.defaultArchitect, true);
  assert.deepEqual(groupPlan(team.options()).groups, [{ name: 'Tickets', bound: false, defaultArchitect: true, missing: [] }]);
  assert.equal(call('room', 'filters').status, 'preview');
  assert.ok(!existsSync(join(root, '.matt/private/orca-room.json')));
  const topic = call('room', 'filters', '--apply');
  assert.equal(topic.returnTo, origin);
  assert.equal(groupPlan(team.options()).groups[0].bound, true);
  assert.equal(intake().room.requirement, 'filters');
  assert.deepEqual(call('room', 'filters', '--apply'), topic);
  assert.match(denied('room', 'new', '--apply'), /其他需求/);
  enter('architect', 'other');
  assert.match(denied('room', 'filters', '--apply'), /另一话题/);
  assert.match(denied('approve', 'frontend/filters', '--basis', 'approved', '--return-to', origin), /原群聊/);
  enter('backend', 'main');
  assert.equal(call('room', 'direct', '--apply').reporter, 'backend');
  assert.throws(intake, /身份/);
  enter('architect');
  group.remoteMembers = [{ botId: 'foreign' }];
  save();
  assert.throws(intake, /本机 bot/);
  group.remoteMembers = [];
  group.members.push({ botId: 'unbound', sessionId: 'foreign' });
  group.threads[0].members.push({ botId: 'unbound', sessionId: 'foreign-1' });
  save();
  assert.throws(intake, /未绑定/);
  delete process.env.ORCA_AGENT_SESSION_ID;
  assert.equal(intake().room, undefined);
  assert.match(denied('approve', 'frontend/filters', '--basis', 'dm', '--return-to', 'private-chat'), /原群聊/);
  assert.match(denied('room', 'dm', '--apply'), /私聊/);
  assert.match(denied('approve', 'frontend/legacy', '--basis', 'dm', '--return-to', 'private-chat'), /无法核实身份/);
  privateChat(team, 'architect').call('approve', 'frontend/legacy', '--basis', 'dm', '--return-to', 'private-chat');
  group.members.pop();
  group.threads[0].members.pop();
  save();
  enter('architect', 'other');
  assert.match(denied('room', 'legacy', '--apply'), /原会话/);
});

test('Orca 群内评审和实现只定向派给同话题成员，按回执去重并由任意成员按需查账', context => {
  const { team, root, homes, origin, enter, group, call, denied, post } = roomFixture(context);
  const bodyFile = join(homes.architect, 'request.txt');
  put(homes.architect, 'request.txt', '调查筛选');
  const options = { ...team.options('architect', homes.architect), role: 'quality', request: 'filters/v1', subject: '筛选', bodyFile };
  const sent = [];
  const original = team.client.run;
  team.client.run = args => {
    if (args[0] !== 'orchestration') return original(args);
    sent.push(args);
    return { messageId: 'group-1' };
  };
  assert.throws(() => delegateReview(options), /首次接单/);
  call('room', 'filters', '--apply');
  assert.throws(() => delegateReview({ ...options, chat: 'new' }), /省略 --chat/);
  assert.deepEqual(delegateReview(options), delegateReview(options));
  assert.deepEqual(sent, [['orchestration', 'send', '--to', 'bot:bot-quality', '--type', 'question', '--subject', '筛选', '--body-file', bodyFile]]);
  enter('architect', 'other');
  assert.throws(() => delegateReview(options), /原群聊/);
  enter('architect');
  snapshot(team.frontend);
  const base = run(team.frontend, 'git', ['rev-parse', 'HEAD']).trim();
  put(root, 'spec/filters/task.md', 'UX: none 沿用现状');
  const key = 'frontend/filters';
  const dispatch = ['dispatch', key, '--basis', 'chat-1', '--tier', 'fast', '--actor', origin];
  assert.match(denied(...dispatch, '--return-to', 'dm'), /原群聊/);
  const claim = call(...dispatch, '--return-to', origin);
  const prepared = call('prepare', key, '--for', 'dispatch', '--host', 'orca', '--revision', claim.handoffRevision, '--checkout', team.frontend, '--base', base, '--scope', 'S1', '--tests', 'unit');
  assert.deepEqual(prepared.recipientArgs, ['--to', 'bot:bot-frontend', '--type', 'handoff']);
  const report = call('room', 'filters', '--report');
  assert.equal(report.summary.total, 1);
  assert.doesNotMatch(JSON.stringify(report), /chat-1|task.md|claimId/);
  assert.equal(call('room', 'filters', '--report', '--if-revision', report.revision).changed, false);
  const owner = enter('frontend');
  assert.deepEqual(call('room', 'filters', '--report'), report);
  call('begin', key, '--at', '2', '--actor', owner, '--claim-id', claim.claimId);
  const held = call('design-hold', key, '--at', '3', '--question', '筛选行为', '--option', '保留', '--option', '清除', '--revision', 'v1', '--recommendation', '保留', '--impact', '筛选框');
  const confirm = ['design-answer', key, '--at', '4', '--id', held.designDecision.id, '--revision', 'v1', '--via', 'orca'];
  post(`${held.designDecision.id} 保留`);
  assert.match(denied(...confirm), /待用户确认/);
  post(`${held.designDecision.id} 保留`, { turns: [group.threads[0].members.find(member => member.botId === 'bot-frontend')] });
  assert.equal(call(...confirm).status, 'accepted');
  assert.equal(call('room', 'filters', '--report', '--if-revision', report.revision).changed, true);
});

test('Orca 前端接单后 Architect 不能代派实现 worker', context => {
  const { team, root, origin, enter, call, denied } = roomFixture(context);
  snapshot(team.frontend);
  const base = run(team.frontend, 'git', ['rev-parse', 'HEAD']).trim();
  const key = 'frontend/filters';
  call('room', 'filters', '--apply');
  const claim = call('dispatch', key, '--basis', 'approved', '--tier', 'fast', '--actor', origin, '--return-to', origin);
  const prepare = ['prepare', key, '--for', 'worker', '--host', 'orca', '--revision', claim.handoffRevision,
    '--checkout', team.frontend, '--base', base, '--scope', 'S1', '--tests', 'unit'];
  const owner = enter('frontend');
  call('begin', key, '--at', '2', '--actor', owner, '--claim-id', claim.claimId);
  enter('architect');
  assert.match(denied(...prepare), /frontend/);
  assert.match(denied('context', key, '--view', 'worker'), /frontend/);
  assert.equal(call('context', key, '--host', 'orca').session, undefined);
  assert.equal(call('context', key, '--view', 'verify').status, 'accepted');
  enter('frontend', 'other');
  assert.match(denied(...prepare), /原群聊/);
  enter('frontend');
  assert.equal(call(...prepare).session.botRole, 'frontend');
});

test('Orca 私聊 Architect 只派给责任 Bot，不能代接、跨端开工或用旧命令冒名登记', () => {
  const team = fixture();
  installAll(team);
  const { root, frontend } = team;
  snapshot(frontend);
  const base = run(frontend, 'git', ['rev-parse', 'HEAD']).trim();
  const key = 'frontend/change';
  const architect = privateChat(team, 'architect');
  const claim = architect.call('dispatch', key, '--tier', 'fast', '--actor', architect.actor, '--return-to', architect.actor, '--basis', 'approved');
  assert.deepEqual(architect.call('intake', '--role', 'architect', '--host', 'orca').environment.session.workerArgs, []);
  const prepare = ['prepare', key, '--revision', claim.handoffRevision, '--checkout', frontend, '--base', base, '--scope', 'S1', '--tests', 'unit', '--for'];
  const dispatch = architect.call(...prepare, 'dispatch');
  assert.deepEqual(dispatch.recipientArgs, ['--to', 'bot:bot-frontend', '--type', 'handoff', '--chat', 'new', '--full', '--subject', 'change · 前端开发']);
  assert.equal(dispatch.session, undefined);
  const target = team.bots.find(bot => bot.id === 'bot-frontend');
  target.paused = true;
  assert.match(privateChat(team, 'architect').denied(...prepare, 'dispatch'), /暂停/);
  target.paused = false;
  privateChat(team, 'architect');
  const identity = ['--claim-id', claim.claimId, '--at', '2'];
  for (const command of ['begin', 'accept', 'start']) {
    assert.match(architect.denied(command, key, ...identity, '--actor', architect.actor), /仅 frontend/);
  }
  assert.match(architect.denied('intake', '--role', 'frontend', '--host', 'orca'), /仅 frontend/);
  assert.match(architect.deniedSession('frontend', '--host', 'orca', '--worktree-base'), /仅 frontend/);
  assert.match(architect.deniedSession('review', '--host', 'orca', '--repo', 'frontend'), /仅 frontend/);
  assert.match(architect.denied('e2e-prepare', key), /仅 quality/);
  assert.match(architect.denied('e2e-record', 'run'), /仅 quality/);
  assert.match(architect.denied('checkpoint', 'change', '--apply'), /仅 frontend 或 backend/);
  assert.match(architect.denied('issue', 'change', '--apply'), /仅 frontend 或 backend/);
  assert.match(run(root, process.execPath, ['.matt/runtime/tasks.mjs', 'start', key, ...identity, '--actor', architect.actor], 1), /无法核实身份/);
  architect.call('sent', key, ...identity, '--actor', architect.actor, '--evidence', 'msg');
  const begin = ['begin', key, '--claim-id', claim.claimId, '--at', '3', '--actor', 'orca_session_id:chat-frontend'];
  const before = get(root, '.matt/private/tasks.json');
  for (const role of ['backend', 'ux', 'quality', 'architect']) {
    const chat = privateChat(team, role);
    assert.match(chat.denied(...begin), /仅 frontend/);
    if (role !== 'architect') assert.match(chat.denied('dispatch', 'frontend/other', '--actor', chat.actor), /职责限制/);
  }
  assert.match(privateChat(team, 'unknown').denied(...begin), /唯一的 Orca Bot/);
  assert.equal(get(root, '.matt/private/tasks.json'), before);
  const owner = privateChat(team, 'frontend');
  assert.equal(owner.call(...begin).status, 'accepted');
  assert.equal(owner.call(...prepare, 'worker', '--host', 'orca').session.botRole, 'frontend');
  const other = privateChat(team, 'frontend', 'other');
  assert.match(other.denied(...prepare, 'worker'), /当前 Orca 会话/);
  const coordinator = privateChat(team, 'architect');
  assert.match(coordinator.denied(...prepare, 'worker'), /仅 frontend/);
  assert.match(coordinator.denied('begin', key, '--actor', owner.actor, '--receipt', 'missing'), /仅 frontend/);
  assert.match(coordinator.denied('transfer', key, '--actor', coordinator.actor), /仅 frontend/);
  const status = coordinator.call('context', key, '--host', 'orca', '--guide');
  assert.equal(status.session, undefined);
  assert.equal(status.next.action, 'wait-owner');
  assert.equal(status.next.args, undefined);
  const active = privateChat(team, 'frontend');
  active.call('begin', key, '--claim-id', claim.claimId, '--at', '4', '--actor', owner.actor, '--worker', 'worker', '--evidence', 'run');
  assert.equal(active.call(...prepare, 'review', '--input', base, '--host', 'orca').reviewers[0].botRole, 'frontend');
  const lead = privateChat(team, 'architect');
  assert.match(lead.denied(...prepare, 'review', '--input', base), /仅 frontend/);
  for (const command of ['progress', 'deliver', 'complete']) assert.match(lead.denied(command, key, '--actor', owner.actor), /仅 frontend/);
  const backend = privateChat(team, 'backend');
  const direct = backend.call('dispatch', 'backend/direct', '--actor', backend.actor, '--return-to', backend.actor, '--basis', 'repair', '--tier', 'fast', '--guide');
  assert.equal(direct.next.args[0], 'start');
  assert.equal(backend.call('context', direct.key, '--guide').next.args[0], 'start');
  assert.match(backend.denied('sent', direct.key, '--actor', backend.actor, '--at', '2', '--claim-id', direct.claimId, '--evidence', 'self'), /仅 architect/);
  assert.match(backend.denied('prepare', direct.key, '--for', 'dispatch', '--revision', direct.handoffRevision), /仅 architect/);
  assert.equal(backend.call('start', direct.key, '--actor', backend.actor, '--claim-id', direct.claimId, '--at', '2').status, 'working');
});

test('Architect 本地 PreToolUse 拦截直接派工和代建树，保留定向发信和用户原有配置', () => {
  for (const [agent, path] of [['codex', '.codex/hooks.json'], ['claude', '.claude/settings.local.json']]) {
    const team = fixture(), home = team.accept('architect');
    team.bots[0].agent = agent;
    const original = { matcher: 'Edit', hooks: [{ type: 'command', command: 'custom' }] };
    put(home, path, { hooks: { PreToolUse: [original] }, custom: true });
    const options = team.options('architect', home);
    assert.equal(buildPlan(options).bots[0].guard.status, 'pending');
    assert.equal(apply(options).bots[0].guard.status, 'configured');
    const settings = JSON.parse(get(home, path));
    assert.equal(settings.custom, true);
    assert.deepEqual(settings.hooks.PreToolUse[0], original);
    const guard = settings.hooks.PreToolUse[1];
    assert.match(guard.hooks[0].command, /matt-guard\.mjs/);
    const check = (command, status, tool = 'Bash') => {
      assert.match(tool, new RegExp(guard.matcher));
      const input = JSON.stringify({ tool_name: tool, tool_input: { command } });
      const result = spawnSync(guard.hooks[0].command, { cwd: home, input, encoding: 'utf8', shell: true, windowsHide: true });
      assert.equal(result.status, status, result.stderr);
      if (status) assert.match(result.stderr, /责任端 Bot/);
    };
    check('orca orchestration worker-start --spec implement --agent codex', 2);
    check('cd /tmp && orca-dev orchestration "worker-start" --terminal other', 2);
    check('orca orchestration dispatch --task 1', 2);
    check('orca orchestration send --to dispatch:worker --type question', 2);
    check('orca orchestration send --type dispatch --body implement', 2);
    check(`node -e "spawnSync('orca', ['orchestration', 'worker-start'])"`, 2);
    check('git worktree add ../ui', 2);
    check('orca worktree create --agent codex', 2, 'PowerShell');
    check(undefined, 2, 'Agent');
    check('orca orchestration send --to bot:bot-frontend --type question --body-file task.md', 0);
    check('orca orchestration dispatch-show --task 1', 0);
    check('node .matt/runtime/tasks.mjs dispatch frontend/change', 0);
    assert.deepEqual(apply(options).applied, []);
    assert.equal(doctor({ ...options, quick: true }).guard.status, 'configured');
    unlinkSync(join(home, path));
    assert.throws(() => doctor({ ...options, quick: true }), /拦截配置/);
    guard.hooks[0].timeout = 1;
    put(home, path, settings);
    assert.throws(() => buildPlan(options), /已有不同/);
  }
});

test('Orca 私聊事项只提问一次，核实原卡、原问题与本人选择，不接受代答或跨版本复用', () => {
  const team = fixture();
  installAll(team);
  const { root } = team;
  const { actor, ux, deniedUx } = privateChat(team, 'architect');
  const item = { uid: 'ticket', number: 9, version: 2, lastEventId: 'e2', status: 'in_progress', owner: { botId: 'bot-architect' }, chat: { id: 'chat-architect' } };
  const show = (...events) => put(root, 'item.json', { item, events });
  show();
  put(root, 'spec/booking/task.md', 'UX: choice frontend/booking\n');
  const choose = ['choose', 'booking', '--return-to', actor, '--item', '9'];
  const choice = ux(...choose);
  assert.equal(ux(...choose).id, choice.id);
  const args = JSON.parse(get(root, 'questions.jsonl'));
  assert.ok(!args.join(' ').includes(choice.id));
  assert.deepEqual(args.slice(0, 8), ['bot', 'item', 'set', '9', '--expected-version', '2', '--status', 'needs-you']);
  const ask = { context: args[9], questions: [{ prompt: args[11], options: [args[13], args[15]].map(label => ({ label })) }] };
  const question = { kind: 'commented', id: 'e3', actor: { kind: 'bot', botId: 'bot-architect', chatId: 'chat-architect' }, data: { ask } };
  const answer = { kind: 'commented', id: 'e4', actor: { kind: 'owner' }, data: { text: choice.options[0] } };
  const record = ['record-choice', 'booking', '--id', choice.id, '--via', 'orca'];
  show(answer, question, { ...answer, actor: { kind: 'bot' } });
  assert.match(deniedUx(...record), /待用户确认/);
  show(question, answer, { ...answer, id: 'e5', data: { text: choice.options[1] } });
  assert.match(deniedUx(...record), /不明确/);
  item.chat.id = 'other';
  show(question, answer);
  assert.match(deniedUx(...record), /原提问会话/);
  item.chat.id = 'chat-architect';
  put(root, 'item.json', { item, pages: { e2: { events: [question], nextCursor: 'e3' }, e3: { events: [answer] } } });
  assert.equal(ux(...record).mode, 'direct');
  assert.match(ux(...record).receipt.source, /ticket\/e4$/);
  put(root, 'spec/booking/task.md', 'UX: choice frontend/booking\n新范围\n');
  show(question, answer);
  const revised = ux(...choose);
  assert.match(deniedUx(...record), /规格/);
  assert.match(deniedUx('record-choice', 'booking', '--id', revised.id, '--via', 'orca'), /不一致/);
});

test('Orca 群内确认只认原话题本人发给接单者的答复，排除引用、自动消息、其他会话和失效回执', context => {
  const { root, origin, group, call, denied, post, ux } = roomFixture(context);
  call('room', 'booking', '--apply');
  put(root, 'spec/booking/shared.md', 'Coverage: v1\nSplit: v1\nUX: choice frontend/booking/T01\n');
  put(root, 'spec/booking/tasks.md', '## 拆分预案\n| 任务 ID | 任务名称 | 工作简介 | 涉及端 | 依赖 |\n|---|---|---|---|---|\n| T01 | 预约 | 完成预约 | 前端 | 无 |\n| T02 | 签到 | 完成签到 | 前端 | T01 |\n');
  const question = call('split', 'booking', '--return-to', origin);
  const answer = ['split', 'booking', '--id', question.id, '--via'];
  for (const fields of [{ threadId: 'other' }, { author: { kind: 'bot' } }, { fromReports: true }, { triggeredBy: {} },
    { fromItems: true }, { automationRun: {} }, { turns: [group.threads[0].members.find(member => member.botId === 'bot-frontend')] },
    { turns: group.threads[0].members.map(member => ({ ...member, revoked: true })) }]) post(question.reply, fields);
  assert.match(denied(...answer, 'orca'), /待用户确认/);
  assert.match(denied(...answer, 'desktop'), /原话题用户/);
  post(`@tickets-architect ${question.reply}`);
  assert.equal(call(...answer, 'orca').status, 'confirmed');
  const choice = ux('choose', 'booking', '--return-to', origin);
  const event = post(`${choice.id} ${choice.options[0]}`);
  const approved = ux('record-choice', 'booking', '--id', choice.id, '--via', 'orca');
  assert.equal(approved.receipt.source, `${origin}/${event}`);
});

test('群内 UX 负责人直接向用户送审，架构师不能代签或代预览', async context => {
  const { root, team, homes, origin, group, enter, post, call, ux } = roomFixture(context);
  call('room', 'booking', '--apply');
  put(root, 'spec/booking/shared.md', 'UX: choice frontend/booking\n');
  const choice = ux('choose', 'booking', '--return-to', origin);
  post(`${choice.id} 先看关键交互方案，再开工`);
  ux('record-choice', 'booking', '--id', choice.id, '--via', 'orca');
  const original = team.client.run;
  team.client.run = args => args[0] === 'orchestration' ? { messageId: 'design' } : original(args);
  const options = team.options('architect', homes.architect);
  put(root, 'request.txt', '制作方案');
  delegateReview({ ...options, role: 'design', requirement: 'booking', subject: '设计', bodyFile: join(root, 'request.txt') });
  put(root, 'spec/booking/ux/index.html', '<button>预约</button>');
  await assert.rejects(previewUx({ ...options, request: 'booking' }), /设计负责人/);
  const designer = enter('ux');
  const review = ux('prepare', 'booking', '--return-to', designer, '--revision', 'v1');
  const confirm = ['confirm', 'booking', '--id', review.id, '--via', 'orca'];
  post(`${review.id} 确认本版关键交互`);
  assert.match(run(root, process.execPath, ['.matt/runtime/ux-review.mjs', ...confirm], 1), /待用户确认/);
  const event = post(`${review.id} 确认本版关键交互`, { turns: group.threads[0].members.filter(member => member.botId === 'bot-ux') });
  assert.equal(ux(...confirm).receipt.source, `${designer}/${event}`);
  enter('architect');
  assert.equal(call('approve', 'frontend/booking', '--return-to', origin, '--basis', 'approved').ux.approvalId, review.id);
});

test('评审前委派从 Architect 向绑定的 bot 发一封 question，重复调用返回同一消息回执', () => {
  const f = fixture();
  f.config.bots.quality = 'requirements-team';
  put(f.root, configPath, f.config);
  const homes = installAll(f);
  const project = JSON.parse(get(homes.architect, 'skills/matt-orca/project.json'));
  assert.match(run(homes.architect, process.execPath, [project.installer, 'delegate-review', '--help']), /--to quality/);
  assert.match(get(homes.architect, 'skills/matt-orca/role.md'), /delegate-review/);
  const bodyFile = join(homes.architect, 'request.txt');
  put(homes.architect, 'request.txt', '请核对领取工单的业务用例。');
  const options = { ...f.options('architect', homes.architect), role: 'quality', request: 'claim/v1', subject: '领取工单', bodyFile };
  put(f.root, 'spec/claim/task.md', '# 工单管理\n');
  const sent = [];
  const list = f.client.run;
  f.client.run = (args, input) => {
    if (args[0] === 'bot') return list(args);
    sent.push(args);
    if (sent.length === 1) assert.equal(input, '领取工单\n请核对领取工单的业务用例。');
    return { message: { id: `msg-${sent.length}`, to_handle: 'orca_session_id:chat-quality' } };
  };
  const result = delegateReview(options);
  assert.equal(result.status, 'sent');
  assert.equal(result.messageId, 'msg-1');
  assert.deepEqual(delegateReview(options), result);
  assert.deepEqual(sent, [['orchestration', 'send', '--to', 'bot:bot-quality', '--chat', 'new', '--type', 'question', '--subject', '工单管理 · 用例设计与验收', '--body-file', '-', '--full']]);
  assert.throws(() => delegateReview({ ...options, subject: '另一封请求' }), /请求标识/);
  assert.throws(() => delegateReview({ ...options, request: '../cases' }), /需求 ID/);
  assert.throws(() => delegateReview({ ...options, role: 'architect' }), /自行调查/);
  assert.equal(sent.length, 1);
  assert.throws(() => delegateReview({ ...options, request: 'claim/v2', chat: 'other' }), /复用/);
  delegateReview({ ...options, request: 'claim/v2' });
  assert.equal(sent[1][5], 'chat-quality');
  assert.throws(() => delegateReview({ ...options, role: 'ux' }), /design/);
  assert.equal(sent.length, 2);
  assert.ok(!existsSync(join(f.root, '.matt/private/tasks.json')));
});

test('Orca 拆分未确认时只派调查，确认后原聊天建包、齐包才派 Quality', () => {
  const team = fixture();
  const homes = installAll(team);
  const requirement = 'booking';
  const dir = join(team.root, 'spec', requirement);
  const bodyFile = join(homes.architect, 'split.txt');
  put(homes.architect, 'split.txt', '请核对本版范围。');
  put(dir, 'shared.md', 'Coverage: v1\nSplit: v1\n');
  const preview = '## 拆分预案\n| 任务 ID | 任务名称 | 工作简介 | 涉及端 | 依赖 |\n|---|---|---|---|---|\n' +
    '| T01 | 预约 | 可完成预约 | 前后端 | 无 |\n| T03 | 签到 | 可完成签到 | 前端 | T01 |\n';
  put(dir, 'tasks.md', preview);
  const sent = [], list = team.client.run;
  team.client.run = args => {
    if (args[0] !== 'orchestration') return list(args);
    sent.push(args);
    return { message: { id: `msg-${sent.length}`, to_handle: 'orca_session_id:chat-quality' } };
  };
  const initial = { ...team.options('architect', homes.architect), role: 'quality', request: 'booking/v1', subject: '预约', bodyFile };
  const quality = { ...initial, requirement, request: 'booking/cases-v1', role: 'quality' };
  assert.throws(() => delegateReview({ ...initial, role: 'architect' }), /自行调查/);
  assert.throws(() => delegateReview(quality), /拆分预案/);
  assert.throws(() => delegateReview({ ...quality, requirement: undefined }), /拆分预案/);
  assert.equal(sent.length, 0);
  const chat = randomUUID(), profile = temp('split-orca-');
  const args = ['.matt/runtime/tasks.mjs', 'split', requirement];
  const question = JSON.parse(run(team.root, process.execPath, [...args, '--return-to', `codex:${chat}`]));
  put(profile, `sessions/2026/01/01/rollout-example-${chat}.jsonl`, [
    { type: 'session_meta', payload: { id: chat } },
    { type: 'event_msg', payload: { type: 'user_message', message: question.reply } },
  ].map(event => JSON.stringify(event)).join('\n'));
  execFileSync(process.execPath, [...args, '--id', question.id, '--via', 'codex'], { cwd: team.root, env: { ...process.env, CODEX_HOME: profile } });
  assert.throws(() => delegateReview(quality), /正式任务包/);
  put(dir, 'task1/task.md', '预约');
  put(dir, 'task3-签到/task.md', '签到');
  assert.equal(delegateReview(quality).messageId, 'msg-1');
  assert.equal(sent[0][3], 'bot:bot-quality');
  put(dir, 'tasks.md', preview.replace('可完成签到', '可撤销签到'));
  assert.throws(() => delegateReview({ ...quality, request: 'booking/cases-v2' }), /拆分预案/);
  assert.equal(sent.length, 1);
  assert.ok(!existsSync(join(team.root, '.matt/private/tasks.json')));
});

test('用户先选方案才委派设计；UX 暂停转前端，恢复只影响新单', () => {
  const f = fixture(), homes = installAll(f), profile = temp('design-choice-');
  put(f.backend, '.matt-docs.json', { version: 1, agentDocs: 'docs/agents', specs: 'specs' });
  put(f.backend, 'docs/agents/issue-tracker.md', '# Issues');
  put(f.backend, 'docs/agents/domain.md', '# Domain');
  apply(f.options());
  const bodyFile = join(homes.architect, 'design.txt');
  put(homes.architect, 'design.txt', '仅设计获准范围的关键交互，不改产品代码。');
  const list = f.client.run, sent = [];
  f.client.run = args => {
    if (args[0] !== 'orchestration') return list(args);
    sent.push(args);
    return { messageId: `msg-${sent.length}` };
  };
  const options = f.options('architect', homes.architect);
  const ux = f.bots.find(bot => bot.id === 'bot-ux');
  const create = (requirement, choice) => {
    put(f.backend, `specs/${requirement}/shared.md`, `UX: choice frontend/${requirement}/T1\n`);
    const chat = randomUUID();
    const entry = join(f.root, '.matt/runtime/ux-review.mjs');
    const question = JSON.parse(run(f.root, process.execPath, [entry, 'choose', requirement, '--return-to', `codex:${chat}`]));
    const mail = { ...options, role: 'design', requirement, subject: requirement, bodyFile };
    assert.throws(() => delegateReview(mail), /尚未选择/);
    if (!choice) return mail;
    put(profile, `sessions/2026/01/01/rollout-test-${chat}.jsonl`, [
      { type: 'session_meta', payload: { id: chat } },
      { type: 'event_msg', payload: { type: 'user_message', message: `${question.id} ${choice}` } }
    ].map(event => JSON.stringify(event)).join('\n'));
    execFileSync(process.execPath, [entry, 'record-choice', requirement, '--id', question.id, '--via', 'codex'], { cwd: f.root, env: { ...process.env, CODEX_HOME: profile } });
    return mail;
  };
  assert.throws(() => delegateReview(create('direct', '直接做，成品再看')), /尚未选择/);
  const old = create('old', '先看关键交互方案，再开工');
  const first = delegateReview(old);
  assert.equal(first.target, 'bot:tickets-ux');
  ux.paused = true;
  assert.equal(doctor(options).status, 'ready');
  assert.deepEqual(delegateReview(old), first);
  const fallback = create('fallback', '先看关键交互方案，再开工');
  const second = delegateReview(fallback);
  assert.equal(second.target, 'bot:tickets-frontend');
  ux.paused = false;
  assert.deepEqual(delegateReview(fallback), second);
  assert.equal(delegateReview(create('next', '先看关键交互方案，再开工')).target, 'bot:tickets-ux');
  assert.deepEqual(sent.map(args => args[3]), ['bot:bot-ux', 'bot:bot-frontend', 'bot:bot-ux']);
  assert.ok(sent.every(args => args[9].includes('仅方案')));
});

test('UX 预览只从 UX 会话定向当前工作区，以实际本地入口导航回执为准', async () => {
  const f = fixture(), home = f.accept('ux');
  apply(f.options('ux', home));
  const request = 'REQ-42', path = '规格 #1/' + request + '/ux/index.html';
  put(f.backend, path, '<a href="step.html">下一步</a>');
  const entry = realpathSync(join(f.backend, path)), url = pathToFileURL(entry).href;
  const browser = [], page = 'page-matt';
  const options = { ...f.options('ux', home), request, entryFor(root, id) {
    assert.equal(root, f.root); assert.equal(id, request); return entry;
  } };
  let tab = { browserPageId: page }, nav = { url };
  const commands = [{ command: 'tab create', flags: ['worktree', 'focus'] }, { command: 'goto', flags: ['page', 'url'] }];
  const list = f.client.run;
  f.client.run = args => {
    if (args[0] === 'bot') return list(args);
    if (args[0] === 'agent-context') return { commands };
    browser.push([...args]);
    if (args[0] === 'tab') return tab;
    if (args[0] === 'goto') { if (nav instanceof Error) throw nav; return nav; }
    assert.fail(`非预期调用：${args}`);
  };
  const open = ['tab', 'create', '--worktree', 'current', '--focus'];
  const goto = ['goto', '--page', page, '--url', url];
  assert.deepEqual(await previewUx(options), { status: 'opened', request, entry, url, browserPageId: page });
  assert.deepEqual(browser.splice(0), [open, goto]);
  assert.equal(existsSync(join(f.root, '.matt/private/tasks.json')), false);
  nav = { url: 'about:blank' };
  await assert.rejects(previewUx(options), /页面 page-matt.*导航回执/);
  assert.deepEqual(browser.splice(0), [open, goto]);
  nav = new Error('file navigation refused');
  await assert.rejects(previewUx(options), /未发布.*file navigation refused/);
  assert.deepEqual(browser.splice(0), [open, goto]);
  tab = {};
  await assert.rejects(previewUx(options), /缺少 browserPageId/);
  assert.deepEqual(browser.splice(0), [open]);
  commands[1].flags = ['url'];
  await assert.rejects(previewUx(options), /不支持 goto/);
  assert.deepEqual(browser, []);
  await assert.rejects(previewUx({ ...options, entryFor() { throw new Error('找不到本版 index.html'); } }), /找不到本版/);
  await assert.rejects(previewUx({ ...options, request: '' }), /--request/);
  await assert.rejects(previewUx({ ...options, cwd: f.root }), /bot home/);
  f.options();
  await assert.rejects(previewUx(options), /已绑定的活动 Bot/);
  assert.deepEqual(browser, []);
});

test('预览生产入口使用共享解析器和实际 specs，原型缺失或需求越界均不开页', async () => {
  const f = fixture(), home = f.accept('ux'), request = 'REQ-24';
  put(f.backend, '.matt-docs.json', { version: 1, agentDocs: 'policy', specs: 'design reviews' });
  const options = f.options('ux', home);
  apply(options);
  const list = f.client.run, opened = [];
  f.client.run = args => {
    if (args[0] === 'bot') return list(args);
    if (args[0] === 'agent-context') return { commands: [{ command: 'tab create', flags: ['worktree', 'focus'] }, { command: 'goto', flags: ['page', 'url'] }] };
    opened.push(args);
    if (args[0] === 'tab') return { browserPageId: 'local-preview' };
    if (args[0] === 'goto') return { url: args[args.indexOf('--url') + 1] };
    assert.fail(`非预期调用：${args}`);
  };
  const index = `design reviews/${request}/ux/index.html`;
  put(f.backend, index, '<button>查看详情</button>');
  const actual = realpathSync(join(f.backend, index));
  const result = await previewUx({ ...options, request });
  assert.equal(result.entry, actual);
  assert.equal(result.url, pathToFileURL(actual).href);
  assert.equal(opened.length, 2);
  unlinkSync(actual);
  await assert.rejects(previewUx({ ...options, request }));
  await assert.rejects(previewUx({ ...options, request: '../escaped' }));
  assert.equal(opened.length, 2);
});

test('评审前阻塞和不确定回执均不会触发 worker 或重复发送', () => {
  const f = fixture(), homes = installAll(f);
  put(f.root, 'request.txt', '需求原文');
  const options = { ...f.options('quality', homes.quality), role: 'quality', request: 'test', subject: '调查', bodyFile: join(f.root, 'request.txt') };
  assert.throws(() => delegateReview(options), /架构师/);
  Object.assign(options, f.options('architect', homes.architect));
  const target = f.bots.find(bot => bot.name === f.config.bots.quality);
  target.paused = true;
  assert.throws(() => delegateReview(options), /派发受阻/);
  target.paused = false;
  for (const role of ['architect', 'quality']) {
    const marker = get(homes[role], markerPath);
    unlinkSync(join(homes[role], markerPath));
    assert.throws(() => delegateReview(options), /身份标记/);
    put(homes[role], markerPath, { ...JSON.parse(marker), projectId: 'another-project' });
    assert.throws(() => delegateReview(options), /其他项目或角色/);
    put(homes[role], markerPath, marker);
  }
  assert.throws(() => delegateReview({ ...options, cwd: homes.quality }), /home/);
  assert.ok(!existsSync(join(f.root, '.matt/private/review-requests')));
  target.name = target.name.toUpperCase();
  const list = f.client.run, calls = [];
  f.client.run = args => {
    if (args[0] === 'bot') return list(args);
    calls.push(args.slice(0, 2));
    if (calls.length === 1) throw new Error('transport timeout request-42');
    return { dispatchId: 'worker-only' };
  };
  assert.throws(() => delegateReview(options), /request-42/);
  assert.throws(() => delegateReview(options), /待核对/);
  assert.throws(() => delegateReview({ ...options, request: 'second' }), /消息 ID/);
  assert.throws(() => delegateReview({ ...options, request: 'second' }), /待核对/);
  assert.deepEqual(calls, [['orchestration', 'send'], ['orchestration', 'send']]);
});

test('五个 bot 和 doctor 使用同一后端文档目录，规则缺失指出具体路径，规格可按需创建', () => {
  const f = fixture();
  put(f.backend, '.matt-docs.json', { version: 1, agentDocs: 'policy', specs: 'requirements' });
  put(f.backend, 'policy/issue-tracker.md', 'Project tracker');
  const homes = installAll(f);
  const pending = doctor(f.options());
  assert.equal(pending.status, 'pending');
  assert.ok(pending.pending.some(item => item.detail.includes(join(f.backend, 'policy', 'domain.md'))));
  put(f.backend, 'policy/domain.md', 'Project domain layout');
  const ready = doctor(f.options());
  assert.equal(ready.status, 'ready');
  assert.equal(ready.documents.specs, join(f.backend, 'requirements'));
  assert.deepEqual(ready.issueTracker, { enabled: false });
  const workflow = JSON.parse(get(f.root, '.matt/workflow.json'));
  workflow.issueTracker = { enabled: true, provider: 'github', repository: 'team/planning' };
  put(f.root, '.matt/workflow.json', workflow);
  const configured = doctor(f.options());
  assert.equal(configured.status, 'ready');
  assert.equal(configured.issueTracker.repository, 'team/planning');
  assert.match(get(homes.architect, 'skills/matt-orca/role.md'), /派单/);
  for (const [role, home] of Object.entries(homes)) {
    const project = JSON.parse(get(home, 'skills/matt-orca/project.json'));
    assert.deepEqual(project.documents, ready.documents);
    assert.match(get(home, 'skills/matt-orca/SKILL.md'), /读取本单角色约束/);
    const entry = join(project.workspaceRoot, '.matt/runtime/docs.mjs');
    const readRole = () => JSON.parse(run(home, process.execPath, [entry, '--role', project.role]));
    const path = join(ready.documents.agentDocs, 'roles', `${role}.md`);
    assert.deepEqual(readRole(), { role, path, revision: null, content: null });
    const content = `${role} 团队约定`;
    put(dirname(path), `${role}.md`, content);
    assert.deepEqual(readRole(), { role, path, revision: digest(content), content });
  }
  assert.ok(!existsSync(ready.documents.specs));
});

test('规格在共同父目录时，从后端接单也在父目录 docs/adr 写入 ADR', () => {
  const f = fixture();
  put(f.root, '.matt-docs.json', { version: 1, agentDocs: 'docs/agents', specs: 'spec' });
  const homes = installAll(f);
  const project = JSON.parse(get(homes.architect, 'skills/matt-orca/project.json'));
  const runtime = join(f.root, '.matt/runtime');
  const intake = JSON.parse(run(f.backend, process.execPath, [join(runtime, 'tasks.mjs'), 'intake', '--role', 'backend', '--lean']));
  const { specs, defaultAdr } = intake.environment.documents;
  assert.equal(specs, join(f.root, 'spec'));
  assert.equal(defaultAdr, join(f.root, 'docs/adr'));
  assert.equal(project.documents.defaultAdr, defaultAdr);
  assert.ok(!existsSync(defaultAdr));
  const target = join(defaultAdr, '0001-storage.md');
  put(f.root, 'draft.md', '# 存储决策\n');
  run(homes.architect, process.execPath, [join(runtime, 'adr.mjs'), 'record', target, join(f.root, 'draft.md')]);
  assert.equal(get(f.root, 'docs/adr/0001-storage.md'), '# 存储决策\n');
  assert.ok(!existsSync(join(f.backend, 'docs/adr')));
});

test('架构师直接核实授权后落盘 ADR，并从规格链接读回', () => {
  const f = fixture();
  put(f.backend, '.matt-docs.json', { version: 1, agentDocs: 'handbook/agents', specs: 'requirements' });
  put(f.backend, 'handbook/agents/domain.md', '本项目 ADR 位于后端的 architecture/decisions/。');
  const homes = installAll(f);
  const protocol = get(homes.architect, 'skills/matt-orca/references/protocol.md');
  assert.match(protocol, /增量消息不能代替实际回执、独立报告/);
  assert.match(get(homes.architect, 'skills/matt-orca/role.md'), /不汇总/);
  assert.match(protocol, /ADR 文件绝对路径/);
  assert.match(get(homes.architect, 'skills/matt-orca/role.md'), /确认后/);
  const project = JSON.parse(get(homes.architect, 'skills/matt-orca/project.json'));
  const shared = join(project.documents.specs, 'audit', 'shared.md');
  assert.equal(project.documents.defaultAdr, join(f.backend, 'docs/adr'));
  const target = join(f.backend, 'architecture/decisions/0001-event-log.md');
  const cli = join(project.workspaceRoot, '.matt/runtime/adr.mjs');
  const pathFromSpec = relative(dirname(shared), target).split(sep).join('/');
  put(dirname(shared), 'shared.md', '# 审计历史\n');
  assert.ok(!existsSync(dirname(target)));
  const decision = '# 保留不可变的领取事件\n\n采用追加事件保存领取历史。覆盖快照会丢失审计所需的历史归属。\n';
  const authorized = target;
  const record = () => execFileSync(process.execPath, [cli, 'record', authorized], { cwd: homes.architect, input: decision, encoding: 'utf8', windowsHide: true }).trim();
  assert.equal(record(), authorized);
  put(dirname(shared), 'shared.md', get(dirname(shared), 'shared.md') + `领取历史按 [ADR-0001](${pathFromSpec}) 追加记录。\n`);
  const link = get(dirname(shared), 'shared.md').match(/\[ADR-0001\]\(([^)]+)\)/)[1];
  const linked = resolve(dirname(shared), link);
  assert.equal(linked, authorized);
  assert.equal(run(homes.architect, process.execPath, [cli, 'read', linked]), decision);
  assert.equal(record(), authorized);
  put(homes.architect, 'other.md', '# 另一项决定\n');
  assert.match(run(homes.architect, process.execPath, [cli, 'record', target, join(homes.architect, 'other.md')], 1), /已有不同内容/);
  assert.equal(run(homes.architect, process.execPath, [cli, 'read', linked]), decision);
  assert.deepEqual(readdirSync(dirname(authorized)), ['0001-event-log.md']);
});

test('ADR 文件读写限制在映射项目内，空草案不会创建记录', () => {
  const f = fixture();
  const cli = join(f.root, '.matt/runtime/adr.mjs');
  const draft = join(f.root, 'draft.md');
  const outside = temp('adr-outside-');
  symlinkSync(outside, join(f.backend, 'elsewhere'), process.platform === 'win32' ? 'junction' : 'dir');
  put(f.root, 'draft.md', '# 独立决策\n');
  for (const invalid of [join(outside, '0001-test.md'), join(f.backend, 'elsewhere', '0001-test.md'), join(f.frontend, '.git', '0001-test.md')]) {
    assert.match(run(f.root, process.execPath, [cli, 'record', invalid, draft], 1), /路径|项目之外|链接/);
    assert.ok(!existsSync(invalid));
  }
  put(f.root, 'draft.md', '\n');
  const target = join(f.backend, 'docs/adr/0001-default.md');
  assert.match(run(f.root, process.execPath, [cli, 'record', target, draft], 1), /正文为空/);
  assert.ok(!existsSync(dirname(target)));
  assert.match(run(f.root, process.execPath, [cli, 'read', target], 1), /ENOENT/);
});

test('可选数据库绑定随角色登记、可重试并可撤下，连接信息不进入 Orca 或报告', () => {
  const f = fixture(), toolsByBot = new Map();
  const runOrca = f.client.run;
  f.client.run = args => {
    if (args[1] !== 'tools') return runOrca(args);
    const bot = args[args.indexOf('--bot') + 1];
    if (args[2] === 'add') {
      assert.ok(!toolsByBot.has(bot));
      assert.ok(!args.join(' ').includes('secret'));
      const tokens = Array.from(args[3].matchAll(/'([^']*)'/g), match => match[1]);
      toolsByBot.set(bot, { name: 'matt_db_schema', detail: tokens.join(' '), remote: false });
      return {};
    }
    if (args[2] === 'rm') { toolsByBot.delete(bot); return {}; }
    return { own: toolsByBot.has(bot) ? [toolsByBot.get(bot)] : [], inherited: [] };
  };
  const path = '.matt/private/database.json', runtime = '.matt/runtime/database-mcp';
  apply(f.options());
  const config = JSON.parse(get(f.root, path));
  assert.equal(config.connectionString, '');
  config.connectionString = 'postgresql://fixture:secret@localhost/project';
  put(f.root, path, config);
  // Exercise the role lifecycle offline, using a fixture in place of the dependency probe.
  put(f.root, runtime + '/server.mjs', '');
  put(f.root, runtime + '/node_modules/.matt-lock', digest(get(f.root, runtime + '/package-lock.json')));
  const databaseHomes = installAll(f);
  assert.deepEqual([...toolsByBot.keys()].sort(), [f.config.bots.backend]);
  const check = doctor(f.options());
  assert.equal(check.status, 'ready');
  assert.ok(!JSON.stringify(check).includes('secret'));
  const githubFile = '.github/db-changes.json';
  assert.equal(check.database.githubRegistry.enabled, false);
  put(f.backend, githubFile, { enabled: true, repositoryUrl: 'https://github.com/example/shared' });
  for (const role of ['backend']) {
    const skill = join(databaseHomes[role], 'skills/github-db-changes');
    assert.ok(existsSync(join(skill, 'references/connector.md')));
    const installed = JSON.parse(run(f.root, process.execPath, [join(skill, 'scripts/check.mjs'), 'config', f.backend]));
    assert.deepEqual(installed, doctor(f.options()).database.githubRegistry);
  }
  assert.deepEqual(doctor(f.options()).database.githubRegistry, check.database.githubRegistry);
  assert.ok(!get(f.root, statePath).includes('secret'));
  assert.deepEqual(apply(f.options()).applied, []);
  toolsByBot.set(f.config.bots.backend, { name: 'matt_db_schema', detail: 'user-configured', remote: false });
  assert.equal(apply(f.options()).status, 'conflict');
  toolsByBot.delete(f.config.bots.backend);
  apply(f.options());
  config.qualityTestConnectionString = 'postgresql://fixture:secret@localhost/test';
  config.connectionString = '';
  put(f.root, path, config);
  assert.equal(apply(f.options()).status, 'ready');
  assert.deepEqual([...toolsByBot.keys()], [f.config.bots.quality]);
  unlinkSync(join(f.root, path));
  apply(f.options());
  assert.equal(toolsByBot.size, 0);
  put(f.root, path, '{"version":1,"connectionString":"secret"}');
  assert.throws(() => doctor(f.options()), error => !error.message.includes('secret') && error.message.includes('connectionString'));
});

test('Backend 已安装的登记 helper 与 Orca plan、doctor 只使用 issueTracker 配置', () => {
  const team = fixture();
  const homes = installAll(team, ['backend']);
  const file = '.matt/workflow.json';
  const workflow = JSON.parse(get(team.root, file));
  const path = join(team.root, file);
  put(team.root, '.matt/private/db-changes.json', '{');
  const shared = { enabled: true, repositoryUrl: 'https://github.com/team/shared' };
  put(team.backend, '.github/db-changes.json', shared);
  const helper = (role, status = 0) => run(homes[role], process.execPath, ['skills/github-db-changes/scripts/check.mjs', 'config', team.backend], status);
  const check = expected => {
    assert.deepEqual(buildPlan(team.options()).database.githubRegistry, expected);
    assert.deepEqual(doctor(team.options()).database.githubRegistry, expected);
    for (const role of ['backend']) assert.deepEqual(JSON.parse(helper(role)), expected);
  };
  const issueTracker = { enabled: true, repository: 'personal/changes', dbChanges: { database: 'local-dev' } };
  put(team.root, file, { ...workflow, issueTracker });
  check({ path, enabled: true, repositoryUrl: 'https://github.com/personal/changes', database: 'local-dev' });
  put(team.root, file, { ...workflow, issueTracker: { ...issueTracker, dbChanges: { enabled: false } } });
  check({ path, enabled: false, repositoryUrl: null, database: null });
  put(team.root, file, { ...workflow, issueTracker: { ...issueTracker, dbChanges: shared } });
  assert.throws(() => buildPlan(team.options()), /issueTracker.dbChanges/);
  assert.throws(() => doctor(team.options()), /issueTracker.dbChanges/);
  for (const role of ['backend']) assert.ok(helper(role, 1).includes(path));
});

test('本机建表按同库业务实体识别不同表名，审批复用原登记', async () => {
  const f = fixture();
  put(f.root, '.matt/private/database.json', { version: 1, developmentWriteConnectionString: 'postgres://fixture@localhost/dev' });
  put(f.frontend, '.matt-docs.json', { version: 1, agentDocs: 'rules', specs: 'spec' });
  const plan = { requirement: 'shipping', objects: ['public.shipping_destinations'], entity: '订单收货地址快照', impact: '每个订单一条地址' };
  const registered = planDevelopmentChange(f.root, plan);
  const other = { ...plan, requirement: 'checkout', objects: ['public.order_addresses'] };
  assert.throws(() => planDevelopmentChange(f.root, other), /本机范围重叠：shipping/);
  assert.ok(planDevelopmentChange(f.root, { ...other, entity: '客户地址簿', impact: '每个客户可保存多条地址' }).id);
  put(f.frontend, 'spec/shipping/delivery.md', '# 交付');
  put(f.frontend, 'spec/shipping/delivery-sql/01.sql', 'CREATE TABLE public.shipping_destinations(order_id bigint PRIMARY KEY)');
  const approval = await confirmDevelopmentSql(f.root, { ...plan, file: '01.sql' }, review => review.entity === plan.entity);
  assert.equal(approval.status, '已批准');
  assert.equal(planDevelopmentChange(f.root, plan).id, registered.id);
});

test('开发库逐份审批绑定原始文件、项目位置和连接，重试及并发只执行一次', async () => {
  const f = fixture();
  const settings = '.matt/private/database.json';
  const config = { version: 1, developmentWriteConnectionString: 'postgres://fixture:secret@localhost/dev' };
  put(f.root, settings, config);
  put(f.frontend, '.matt-docs.json', { version: 1, agentDocs: 'rules', specs: '产品需求' });
  const args = { requirement: '预约/task1', file: '01-add.sql', impact: '增加预约字段' };
  const file = '产品需求/预约/task1/delivery-sql/01-add.sql';
  put(f.frontend, file, 'SELECT 1;\n');
  const request = (input = args, confirm = () => true) => confirmDevelopmentSql(f.root, input, confirm);
  await assert.rejects(request(), /delivery.md/);
  put(f.frontend, '产品需求/预约/task1/delivery.md', '# 交付');
  for (const input of [{ ...args, file: '../other.sql' }, { ...args, file: 'dot.sql:extra.sql' }, { ...args, requirement: '_templates' }, { ...args, requirement: '预约/..' }, { ...args, requirement: '预约/task1/sub' }]) {
    await assert.rejects(request(input), /文件名/);
  }
  let runs = 0;
  const execute = (id, fn = () => runs++) => applyDevelopmentSql(f.root, id, fn);
  await assert.rejects(execute('0'.repeat(64)), /缺少/);
  assert.deepEqual(await request(args, () => false), { status: '未批准' });
  assert.ok(!existsSync(join(f.root, '.matt/private/development-sql')));
  const { approvalId } = await request(args, review => {
    assert.equal(review.target, 'fixture@localhost:5432/dev');
    assert.equal(review.sql, 'SELECT 1;\n');
    assert.ok(!JSON.stringify(review).includes('secret'));
    return true;
  });
  put(f.frontend, file, 'SELECT 2;\n');
  await assert.rejects(execute(approvalId), /重新确认/);
  put(f.frontend, file, 'SELECT 1;\n');
  put(f.root, settings, { ...config, developmentWriteConnectionString: 'postgres://fixture:secret@localhost/dev2' });
  await assert.rejects(execute(approvalId), /重新确认/);
  put(f.root, settings, { version: 1 });
  await assert.rejects(execute(approvalId), /尚未启用/);
  put(f.root, settings, config);
  let finish;
  const first = execute(approvalId, (value, sql) => {
    assert.equal(value, config.developmentWriteConnectionString);
    assert.equal(sql, 'SELECT 1;\n');
    runs++;
    return new Promise(resolve => { finish = resolve; });
  });
  assert.match((await execute(approvalId)).status, /待核对/);
  finish();
  const success = await first;
  assert.equal(success.status, '执行成功');
  assert.deepEqual(await execute(approvalId), success);
  assert.equal(runs, 1);
  const second = await request();
  const grantPath = '.matt/private/development-sql/' + second.approvalId + '.json';
  const originalGrant = get(f.root, grantPath);
  put(f.root, grantPath, { ...JSON.parse(originalGrant), file: 'unapproved.sql' });
  await assert.rejects(execute(second.approvalId), /有效人工批准/);
  put(f.root, grantPath, originalGrant);
  const failed = await execute(second.approvalId, () => { throw Object.assign(new Error('secret'), { code: '42P01' }); });
  assert.equal(failed.sqlState, '42P01');
  assert.ok(!JSON.stringify(failed).includes('secret'));
  assert.deepEqual(await execute(second.approvalId), failed);
  assert.equal(runs, 1);
});

test('旧批准升级后须重审，已完成或执行中的历史回执继续可查', async () => {
  const f = fixture();
  const legacy = { requirement: 'old', approvedAt: '2026-01-01' };
  const id = createHash('sha256').update(JSON.stringify(legacy)).digest('hex');
  const file = `.matt/private/development-sql/${id}`;
  put(f.root, file + '.json', legacy);
  await assert.rejects(applyDevelopmentSql(f.root, id), /重新确认/);
  put(f.root, file + '.claimed', '');
  assert.match((await applyDevelopmentSql(f.root, id)).status, /待核对/);
  const receipt = { status: '执行成功', requirement: 'old' };
  put(f.root, file + '.execution.json', receipt);
  assert.deepEqual(await applyDevelopmentSql(f.root, id), receipt);
});

test('人工表单只接受本人显式勾选，取消、拒绝及客户端异常均不批准', async () => {
  const review = { path: 'spec/task/delivery-sql/01.sql', target: 'dev', sha256: '123', impact: 'create', sql: 'SELECT 1;' };
  const form = { getClientCapabilities: () => ({ elicitation: { form: {} } }) };
  for (const [answer, expected] of [
    [{ action: 'cancel' }, false], [{ action: 'decline' }, false], [{ action: 'accept', content: { approve: false } }, false],
    [{ action: 'accept' }, false], [{ action: 'accept', content: { approve: true } }, true],
  ]) {
    form.elicitInput = async request => {
      for (const value of Object.values(review)) assert.ok(request.message.includes(value));
      assert.equal(request.requestedSchema.properties.approve.default, false);
      return answer;
    };
    assert.equal(await confirmWithPerson(form, review), expected);
  }
  form.elicitInput = async () => { throw new Error('offline'); };
  await assert.rejects(confirmWithPerson(form, review), /offline/);
});

test('依赖返修换版后，旧派单和间接下游都需重新核对；仅追加会话或回执不影响版本', () => {
  const f = fixture(), entry = join(f.root, '.matt/runtime/tasks.mjs');
  const call = (...args) => JSON.parse(run(f.root, process.execPath, [entry, ...args]));
  const step = (command, task, ...args) => call(command, task.key, '--at', String(task.version), ...args);
  const batch = ['--basis', 'v1 approved', '--return-to', 'architect'];
  const actor = ['--actor', 'worker'];
  const start = approved => {
    const claim = step('claim', approved, ...actor);
    return step('start', claim, ...actor, '--claim-id', claim.claimId);
  };
  const deliver = task => step('deliver', task, ...actor, '--evidence', 'checked handoff');
  let first = deliver(start(call('approve', 'backend/feature/T01', ...batch)));
  const second = deliver(start(call('approve', 'frontend/feature/T02', ...batch, '--needs', first.key)));
  const third = step('claim', call('approve', 'frontend/feature/T03', ...batch, '--needs', second.key), ...actor);
  first = call('follow', first.key, '--return-to', 'direct-chat');
  assert.deepEqual(call('list', third.key)[0].developmentBlockedBy, []);
  const held = step('hold', first, '--evidence', 'fix required');
  assert.deepEqual(call('list', third.key)[0].developmentBlockedBy, [second.key]);
  deliver(start(step('approve', held, ...batch)));
  assert.match(run(f.root, process.execPath, [entry, 'start', third.key, '--at', String(third.version), ...actor, '--claim-id', third.claimId], 1), /开发依赖/);
  assert.deepEqual(call('list', second.key)[0].developmentBlockedBy, [first.key]);
});

test('plan 只读；apply 注册项目，bot 从各自 home 登记；重复执行和 doctor 无额外操作', () => {
  const f = fixture();
  const legacy = structuredClone(f.config);
  delete legacy.bots.architect;
  put(f.root, configPath, legacy);
  const before = readdirSync(join(f.root, '.matt'));
  const preview = buildPlan(f.options());
  assert.equal(preview.bots.length, 5);
  assert.equal(preview.config.bots.ux, f.config.bots.ux);
  assert.equal(preview.config.bots.architect, f.config.bots.architect);
  assert.deepEqual(JSON.parse(get(f.root, configPath)), legacy);
  assert.equal(preview.sessions.backend.model, null);
  assert.deepEqual(readdirSync(join(f.root, '.matt')), before);
  assert.ok(!existsSync(join(f.root, statePath)));
  assert.ok(!f.calls.some(args => args[1] === 'add' || args[1] === 'create'));
  const homes = installAll(f);
  assert.equal(f.calls.filter(args => args[1] === 'add').length, 2);
  assert.deepEqual(JSON.parse(get(f.root, configPath)), f.config);
  assert.ok(existsSync(join(homes.architect, 'skills/grilling/SKILL.md')));
  for (const role of ['frontend', 'backend', 'quality']) {
    assert.equal(existsSync(join(homes[role], 'skills/code-review/SKILL.md')), role !== 'quality');
  }
  for (const role of ['frontend', 'backend']) {
    const instructions = get(homes[role], 'skills/matt-orca/role.md');
    assert.match(instructions, /implementationMode.*worker.*begin.*主会话不写代码.*direct.*start.*auto/);
    assert.match(instructions, /优先使用 CodeGraph.*references\/dispatch\.md.*worker/);
    assert.match(instructions, /续接 worker.*instruction.*任务正文/);
  }
  assert.match(get(homes.architect, 'skills/matt-orca/role.md'), /environment\.session\.instruction.*CodeGraph.*不启动调查 worker/);
  assert.match(get(homes.architect, 'skills/matt-orca/role.md'), /check <需求ID> --draft --lean.*roleCounts.*收齐 Quality 用例/);
  assert.match(get(homes.architect, 'skills/matt-orca/role.md'), /不查找其他仓库.*不探测目录/);
  assert.match(get(homes.architect, 'skills/matt-orca/references/protocol.md'), /--draft --lean.*收齐用例后.*check <需求ID> --lean/);
  assert.match(get(homes.backend, 'skills/matt-orca/SKILL.md'), /CodeGraph.*session\.instruction.*reviewInstruction/);
  assert.ok(!existsSync(join(f.root, '.matt/private/orca-bootstrap.md')));
  assert.equal(f.calls.filter(args => args[1] === 'create').length, 4);
  assert.equal(doctor(f.options()).status, 'ready');
  const state = JSON.parse(get(f.root, statePath));
  for (const role of roles) {
    assert.equal(state.bots[role].home, realpathSync(homes[role]));
    assert.equal(get(homes[role], 'MEMORY.md'), 'User-owned memory.');
    assert.ok(get(homes[role], 'SOUL.md').startsWith(`User-owned soul for ${role}.`));
    const installed = JSON.parse(get(homes[role], 'skills/matt-orca/project.json'));
    assert.equal(installed.role, role);
    assert.equal(installed.workspaceRoot, f.root);
    assert.equal(installed.repos.frontend.selector, 'id:repo-0');
    assert.equal(installed.repos.backend.selector, 'id:repo-1');
  }
  const modified = statSync(join(f.root, statePath)).mtimeMs;
  const result = apply(f.options());
  assert.equal(result.status, 'ready'); assert.deepEqual(result.applied, []);
  assert.equal(statSync(join(f.root, statePath)).mtimeMs, modified);
  assert.equal(run(f.frontend, 'git', ['status', '--porcelain']), '?? README.md\n?? package.json\n');
  unlinkSync(join(f.root, '.agents/skills/matt-full-stack/references/review.md'));
  assert.equal(doctor(f.options()).status, 'pending');
});

test('没有配置 UX Bot 仍能安装和就绪，显式配置 UX 仍检查重名', () => {
  const f = fixture();
  const legacy = structuredClone(f.config);
  delete legacy.bots.ux;
  legacy.bots.architect = 'custom-architect';
  put(f.root, configPath, legacy);
  const next = configuration(f.root);
  assert.equal(next.change, null);
  assert.deepEqual(next.config, legacy);
  assert.deepEqual(JSON.parse(get(f.root, configPath)), legacy);
  f.config.bots.architect = legacy.bots.architect;
  installAll(f, roles.filter(role => role !== 'ux'));
  assert.equal(doctor(f.options()).status, 'ready');
  assert.equal(f.calls.filter(args => args[1] === 'create').length, 3);
  assert.ok(!doctor(f.options()).bots.some(bot => bot.role === 'ux'));
  legacy.bots.ux = legacy.bots.frontend;
  put(f.root, configPath, legacy);
  assert.throws(() => configuration(f.root), /不同名字/);
});

function cardSoul(name, purpose, does, reports) {
  return `# ${name}\n\n${purpose}\n\n## How I work\n\n- Does: ${does}\n- Reports: ${reports}\n\n## Never\n\n- Keep this rule.\n`;
}

test('新卡片只在首次登记执行 apply，落地后 SOUL 只保留简短定位和接单入口', () => {
  const project = fixture();
  const architect = project.accept('architect');
  unlinkSync(join(architect, 'SOUL.md'));
  apply(project.options('architect', architect));
  assert.ok(get(architect, 'SOUL.md').startsWith('需求架构师\n\n<!-- matt-orca:begin -->'));
  const name = project.config.bots.frontend;
  const offer = project.calls.find(args => args[1] === 'create' && args.includes(name));
  const field = flag => offer[offer.indexOf(flag) + 1];
  assert.equal(field('--purpose'), '前端开发');
  assert.match(field('--does'), /仅首次未登记.*apply --workspace.*日常接单.*doctor --quick --intake/);
  assert.ok(field('--does').includes(installerCommand(realpathSync(project.root))));
  const home = project.accept('frontend');
  const initial = cardSoul(name, field('--purpose'), field('--does'), field('--reports'));
  put(home, 'SOUL.md', initial);
  const preview = buildPlan(project.options('frontend', home));
  assert.ok(preview.changes.some(item => item.action === 'migrate-soul' && item.role === 'frontend'));
  assert.equal(get(home, 'SOUL.md'), initial);
  apply(project.options('frontend', home));
  const installed = get(home, 'SOUL.md');
  assert.ok(installed.startsWith(`# ${name}\n\n前端开发\n\n## Never\n\n- Keep this rule.\n<!-- matt-orca:begin -->`));
  assert.doesNotMatch(installed, /apply --workspace|## How I work/);
  assert.match(installed, /role\.md.*SKILL\.md.*doctor --quick --intake/);
  assert.deepEqual(apply(project.options()).applied, []);
});

test('旧 SOUL 仅迁移本项目生成段，受管区未变也能更新，保留自定义内容及身份', () => {
  const project = fixture(), homes = installAll(project);
  const state = JSON.parse(get(project.root, statePath));
  const root = realpathSync(project.root);
  const reports = '向主控交回安装、派单、测试与审查的实际证据及阻塞项。';
  const legacy = command => `先从你自己的 bot home 执行 ${command} 完成项目团队登记，再读取 skills/matt-orca/SKILL.md，报告就绪检查和缺项。`;
  const does = legacy(installerCommand(root));
  const managed = role => get(homes[role], 'SOUL.md').slice(get(homes[role], 'SOUL.md').indexOf('<!-- matt-orca:begin -->'));
  const previous = Object.fromEntries(roles.map(role => [role, managed(role)]));
  const customize = (role, prefix) => put(homes[role], 'SOUL.md', prefix + previous[role] + 'User notes.\n');
  const oldArchitect = '分析项目需求，调查前后端和旧系统，设计任务包与依赖，向 Matt 提交业务决定和变更影响。';
  const names = project.config.bots;
  customize('architect', cardSoul(names.architect, oldArchitect, does, reports).replaceAll('\n', '\r\n'));
  customize('frontend', cardSoul(names.frontend, '自定义前端', does, '自定义汇报'));
  const custom = cardSoul(names.quality, '自定义质检', does + ' 仅作参考。', reports);
  customize('quality', custom);
  const foreign = cardSoul(names.ux, '自定义原型', legacy(installerCommand(root + '-other')), reports);
  customize('ux', foreign);
  const path = 'skills/matt-orca/project.json';
  const binding = JSON.parse(get(homes.backend, path));
  binding.installer = join(root, "old kit's path", 'bin/matt-orca.mjs');
  put(homes.backend, path, binding);
  state.bots.backend.files[path] = digest(get(homes.backend, path));
  put(project.root, statePath, state);
  customize('backend', cardSoul(names.backend, orcaTeam.roles.backend.purpose, legacy(installerCommand(root, 'apply', binding.installer)), reports));
  const preview = doctor(project.options());
  assert.deepEqual(preview.changes.filter(change => change.action === 'migrate-soul').map(change => change.role).sort(), ['architect', 'backend', 'frontend']);
  assert.match(get(homes.architect, 'SOUL.md'), /旧系统/);
  const original = get(homes.frontend, 'SOUL.md');
  put(homes.frontend, 'SOUL.md', original.replace('## Matt 项目职责', '## Local change'));
  assert.equal(apply(project.options()).status, 'conflict');
  assert.match(get(homes.architect, 'SOUL.md'), /旧系统/);
  put(homes.frontend, 'SOUL.md', original);
  assert.equal(apply(project.options()).status, 'ready');
  assert.ok(get(homes.architect, 'SOUL.md').startsWith(`# ${names.architect}\r\n\r\n需求架构师\r\n\r\n## Never\r\n`));
  assert.ok(get(homes.frontend, 'SOUL.md').startsWith(`# ${names.frontend}\n\n自定义前端\n\n## How I work\n\n- Reports: 自定义汇报`));
  assert.ok(get(homes.backend, 'SOUL.md').startsWith(`# ${names.backend}\n\n后端开发\n\n## Never`));
  assert.equal(get(homes.quality, 'SOUL.md'), custom + previous.quality + 'User notes.\n');
  assert.equal(get(homes.ux, 'SOUL.md'), foreign + previous.ux + 'User notes.\n');
  for (const role of roles) {
    assert.ok(get(homes[role], 'SOUL.md').endsWith(previous[role] + 'User notes.\n'));
    assert.equal(get(homes[role], 'MEMORY.md'), 'User-owned memory.');
    assert.equal(JSON.parse(get(project.root, statePath)).bots[role].id, state.bots[role].id);
  }
  assert.deepEqual(apply(project.options()).applied, []);
});

test('接受创建卡片不等于已安装；同名远程 bot 不会被绑定，也不从名字猜 home', () => {
  const f = fixture();
  f.bots.push({ id: 'remote', name: f.config.bots.architect, agent: 'codex', server: { name: 'other', on: 'other' } });
  assert.equal(buildPlan(f.options()).bots[0].status, 'missing');
  const home = f.accept('architect');
  assert.equal(buildPlan(f.options()).bots[0].status, 'unbound');
  assert.throws(() => apply(f.options('architect', f.root)), /直接子目录/);
  const result = apply(f.options('architect', home));
  assert.equal(result.status, 'pending');
  assert.equal(result.bots.find(bot => bot.role === 'frontend').status, 'pending');
  apply(f.options('architect', home));
  assert.equal(f.calls.filter(args => args[1] === 'create').length, 4);
});

test('创建回执丢失先记录 unknown，重跑不再发同一张卡片', () => {
  const f = fixture(); const home = f.accept('architect'); f.failOffers();
  assert.throws(() => apply(f.options('architect', home)), /connection lost/);
  const record = JSON.parse(get(f.root, statePath));
  assert.equal(record.offers.frontend.status, 'unknown');
  assert.equal(doctor(f.options()).status, 'pending');
  assert.throws(() => apply(f.options('architect', home)), /connection lost/);
  const frontendOffers = f.calls.filter(args => args[1] === 'create' && args.includes('tickets-frontend'));
  assert.equal(frontendOffers.length, 1);
  assert.ok(!existsSync(join(f.root, '.matt/private/orca-install.lock')));
});

test('升级有本地冲突时整批停止；保留记忆和 SOUL 受管区外修改', () => {
  const f = fixture(), homes = installAll(f);
  const path = 'skills/matt-orca/role.md';
  const state = JSON.parse(get(f.root, statePath));
  const oldRole = '<!-- matt-orca:begin -->\n## Matt 项目职责\n\n调查前后端和旧系统\n<!-- matt-orca:end -->';
  put(homes.architect, 'SOUL.md', `User preference.\n${oldRole}\nUser notes.\n`);
  state.bots.architect.files['SOUL.md'] = digest(oldRole);
  put(homes.backend, path, 'older managed role');
  state.bots.backend.files[path] = digest('older managed role');
  put(f.root, statePath, state);
  put(homes.frontend, path, 'local customization');
  const conflicts = apply(f.options());
  assert.equal(conflicts.status, 'conflict');
  assert.deepEqual(conflicts.applied, []);
  assert.equal(conflicts.conflicts[0].proposed, get(source, 'templates/orca/roles/frontend.md'));
  assert.equal(get(homes.backend, path), 'older managed role');
  assert.equal(doctor(f.options()).status, 'conflict');
  put(homes.frontend, path, get(source, 'templates/orca/roles/frontend.md'));
  put(homes.backend, 'SOUL.md', get(homes.backend, 'SOUL.md') + '\nUser preference.\n');
  assert.equal(apply(f.options()).status, 'ready');
  assert.equal(get(homes.backend, path), get(source, 'templates/orca/roles/backend.md'));
  assert.ok(get(homes.backend, 'SOUL.md').endsWith('User preference.\n'));
  const soul = get(homes.architect, 'SOUL.md');
  assert.match(soul, /^User preference\.\n[\s\S]*本项目绑定.*用户明确授权[\s\S]*User notes\.\n$/);
  assert.doesNotMatch(soul, /调查前后端和旧系统/);
});

test('仍向 Quality 派审的旧运行器须先升级，已有 Quality 技能保留在受管清单之外', () => {
  const f = fixture(), homes = installAll(f);
  const path = 'skills/code-review/SKILL.md';
  const state = JSON.parse(get(f.root, statePath));
  for (const role of ['frontend', 'backend']) {
    unlinkSync(join(homes[role], path));
    delete state.bots[role].files[path];
  }
  put(homes.quality, path, 'locally customized old review skill');
  state.bots.quality.files[path] = digest('old review skill');
  put(f.root, statePath, state);
  const runtime = '.matt/runtime/sessions.mjs';
  const current = get(f.root, runtime);
  put(f.root, runtime, `console.log(JSON.stringify({standards:{botRole:'quality'},spec:{botRole:'quality'}}));`);
  assert.throws(() => apply(f.options()), /matt update/);
  put(f.root, runtime, `console.log(JSON.stringify({standards:{botRole:null},spec:{botRole:null}}));`);
  assert.throws(() => doctor(f.options()), /不支持 UX.*matt update/);
  put(f.root, runtime, current);
  assert.equal(apply(f.options()).status, 'ready');
  assert.ok(existsSync(join(homes.frontend, path)) && existsSync(join(homes.backend, path)));
  assert.equal(get(homes.quality, path), 'locally customized old review skill');
  assert.equal(JSON.parse(get(f.root, statePath)).bots.quality.files[path], undefined);
});

test('拒绝重建的同名 bot、外部 home、文件链接以及错误项目映射', () => {
  const f = fixture(), homes = installAll(f);
  f.bots[0].id = 'replacement';
  assert.throws(() => buildPlan(f.options()), /重建或改名/);
  f.bots[0].id = 'bot-architect';
  const state = JSON.parse(get(f.root, statePath));
  state.bots.frontend.home = f.frontend; put(f.root, statePath, state);
  assert.throws(() => apply(f.options()), /直接子目录/);
  state.bots.frontend.home = homes.frontend; put(f.root, statePath, state);
  put(homes.frontend, markerPath, '{}');
  assert.throws(() => apply(f.options()), /已绑定其他项目/);

  const g = fixture(), home = g.accept('architect');
  symlinkSync(g.frontend, join(home, 'skills'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => apply(g.options('architect', home)), /拒绝链接/);
  assert.equal(g.calls.filter(args => args[1] === 'add').length, 0);
  const h = fixture(); h.config.repos.frontend = 'id:wrong'; put(h.root, configPath, h.config);
  assert.throws(() => buildPlan(h.options()), /标识不存在/);
});

test('按风险合并审查会话，保留两轴、只读和模型或工作树不兼容时的双审', () => {
  const { root } = fixture();
  const entry = join(root, '.matt/runtime/sessions.mjs');
  const review = (...args) => JSON.parse(run(root, process.execPath, [entry, 'review', ...args])).reviewers;
  const orca = ['--host', 'orca', '--repo', 'frontend'];
  for (const tier of ['fast', 'standard']) {
    const reviewers = review('--tier', tier, ...orca);
    assert.equal(reviewers.length, 1);
    assert.deepEqual(reviewers[0].axes, ['standards', 'spec']);
    assert.equal(reviewers[0].botRole, 'frontend');
    assert.equal(reviewers[0].access, 'read-only');
  }
  assert.equal(review('--tier', 'standard', '--dual').length, 2);
  assert.equal(review('--tier', 'full').length, 2);
  assert.equal(review().length, 2);
  assert.match(run(root, process.execPath, [entry, 'review', '--tier', 'unknown'], 1), /tier/);
  put(root, '.matt/sessions.json', { version: 1, roles: { standards: { model: 'a' }, spec: { model: 'b' } } });
  assert.deepEqual(review('--tier', 'standard', ...orca).map(item => item.model), ['a', 'b']);
  put(root, '.matt/sessions.json', { version: 1, roles: { spec: { worktree: true } } });
  assert.deepEqual(review('--tier', 'fast').map(item => item.worktree), [false, true]);
});

test('Orca 模型优先级：派单 > 角色 > 接单 bot 默认，旧 inherit 不参与跨 bot 继承', () => {
  const f = fixture();
  const runtime = join(f.root, '.matt/runtime/sessions.mjs');
  const settings = { version: 1, roles: { frontend: { model: '@coding', worktree: true }, backend: {}, standards: { model: 'inherit' }, spec: { model: 'bot-default' } } };
  put(f.root, '.matt/sessions.json', settings);
  put(f.root, '.matt/private/models.json', { coding: 'coding-model', review: 'review-model' });
  const invoke = args => JSON.parse(run(f.root, process.execPath, [runtime, ...args, '--host', 'orca']));
  assert.deepEqual(invoke(['architect']).workerModelArgs, []);
  assert.deepEqual(invoke(['architect', '--model', '@review']).workerModelArgs, []);
  assert.equal(invoke(['frontend']).model, 'coding-model');
  assert.equal(invoke(['frontend']).modelSource, 'role');
  assert.equal(invoke(['frontend', '--model', '@review']).model, 'review-model');
  assert.equal(invoke(['frontend', '--model', '@review']).modelSource, 'dispatch');
  assert.equal(invoke(['frontend', '--model', 'bot-default']).model, null);
  assert.equal(invoke(['backend']).botRole, 'backend');
  const ux = invoke(['ux']);
  assert.deepEqual([ux.botRole, ux.repository, ux.access, ux.worktree, ux.workerModelArgs], ['ux', 'workspace', 'prototype', false, []]);
  assert.deepEqual(invoke(['ux', '--model', '@review']).workerModelArgs, ['--model', 'review-model']);
  assert.match(run(f.root, process.execPath, [runtime, 'ux'], 1), /用法/);
  const inventory = invoke([]);
  for (const axis of ['standards', 'spec']) {
    assert.equal(inventory[axis].botRole, null);
    assert.match(run(f.root, process.execPath, [runtime, axis, '--host', 'orca'], 1), /--repo/);
    for (const repo of ['frontend', 'backend']) {
      const review = invoke([axis, '--repo', repo]);
      assert.equal(review.botRole, repo);
      assert.equal(review.repository, repo);
      assert.equal(review.access, 'read-only');
      assert.equal(review.freshContext, true);
      assert.equal(review.modelSource, 'bot-default');
      assert.deepEqual(review.workerModelArgs, []);
    }
  }
  settings.roles.spec.model = '@review';
  put(f.root, '.matt/sessions.json', settings);
  assert.deepEqual(invoke(['spec', '--repo', 'frontend']).workerModelArgs, ['--model', 'review-model']);
  assert.equal(invoke(['spec', '--repo', 'backend', '--model', '@coding']).modelSource, 'dispatch');
  for (const args of [['spec', '--host', 'orca', '--repo', 'quality'], ['frontend', '--host', 'orca', '--repo', 'backend'], ['spec', '--repo', 'frontend']]) {
    assert.match(run(f.root, process.execPath, [runtime, ...args], 1), /--repo/);
  }
  assert.match(run(f.root, process.execPath, [runtime, 'backend', '--model', 'x'], 1), /仅用于/);
  assert.match(run(f.root, process.execPath, [runtime, '--host', 'orca', '--model', 'x'], 1), /已指定角色/);
  assert.match(run(f.root, process.execPath, [runtime, 'frontend', '--host', 'orca', '--model', '@missing'], 1), /映射/);
});

test('CLI 固定本机，用参数数组执行，保留引号与多行正文；错误不自动重试', () => {
  assert.equal(executable({}, 'linux'), 'orca-ide');
  assert.equal(executable({ ORCA_DEV_REPO_ROOT: '/dev' }, 'win32'), 'orca-dev');
  assert.equal(executable({ ORCA_CLI_COMMAND: 'exact-orca' }, 'linux'), 'exact-orca');
  const calls = [];
  const client = createClient({ command: 'orca.exe', env: { ORCA_ENVIRONMENT: 'remote', ORCA_PAIRING_CODE: 'private', ORCA_AGENT_SESSION_ID: 'session' }, spawn: (...args) => { calls.push(args); return { status: 0, stdout: '{"ok":true,"result":{"offered":true}}' }; } });
  const text = 'quote " and `literal`\nline two $(literal)';
  assert.equal(client.run(['bot', 'create', '--does', text]).offered, true);
  assert.equal(calls[0][1][3], text);
  assert.deepEqual(calls[0][1].slice(-3), ['--environment', 'local', '--json']);
  assert.equal(calls[0][2].shell, false);
  assert.equal(calls[0][2].env.ORCA_ENVIRONMENT, undefined);
  assert.equal(calls[0][2].env.ORCA_PAIRING_CODE, undefined);
  assert.equal(calls[0][2].env.ORCA_AGENT_SESSION_ID, 'session');
  const mail = ['orchestration', 'send', '--to', 'bot:design-team', '--type', 'question', '--chat', 'new', '--body-file', 'brief with spaces.md'];
  client.run(mail);
  assert.deepEqual(calls[1][1], [...mail, '--json']);
  assert.equal(calls[1][2].env.ORCA_ENVIRONMENT, undefined);
  let attempts = 0;
  const failing = createClient({ spawn: () => { attempts++; return { status: 1, stdout: '{"ok":false,"error":{"message":"runtime unavailable"}}' }; } });
  assert.throws(() => failing.run(['bot', 'create']), /未自动重试/);
  assert.equal(attempts, 1);
});

test('Orca 失败不丢失长错误尾部，进程输出不完整时明确提示核对', () => {
  const detail = 'trace '.repeat(900) + '最后的失败原因';
  for (const stdout of [detail, JSON.stringify({ ok: false, error: { message: detail } })]) {
    const client = createClient({ spawn: () => ({ status: 1, stdout }) });
    assert.throws(() => client.run(['bot', 'list']), /未自动重试.*最后的失败原因/);
  }
  const client = createClient({ spawn: () => ({ error: Object.assign(new Error('overflow'), { code: 'ENOBUFS' }) }) });
  assert.throws(() => client.run(['bot', 'list']), /输出不完整.*未自动重试/);
});
