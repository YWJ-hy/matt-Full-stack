import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { source } from '../src/release.mjs';
import { issueSettings } from '../templates/runtime/workflow.mjs';
import { syncIssue } from '../templates/runtime/github-issues.mjs';
import { get, put, repo, run, snapshot, temp } from './helpers.mjs';

const repository = 'account/private-tasks';
const settings = { enabled: true, provider: 'github', repository };
const apply = { apply: true, repo: repository };

function summaryWorkspace() {
  const root = temp('issue-summary-');
  snapshot(repo(root, 'ui', true));
  snapshot(repo(root, 'api', false));
  run(root, process.execPath, [join(source, 'bin/matt.mjs'), 'init', '--apply', '--e2e', 'off']);
  const workflow = JSON.parse(get(root, '.matt/workflow.json'));
  workflow.issueTracker = { enabled: true, repository };
  put(root, '.matt/workflow.json', workflow);
  put(root, 'spec/example/task.md', '# 私有任务\nIssue-Title: VIP 管理\nIssue-Summary: 维护会员档案\nIssue-Type: improvement\nIssue-Feature: S1 | 查询会员\n');
  put(root, 'summary-remote.json', { labels: [], issues: [], comments: [], writes: 0 });
  const call = (...args) => JSON.parse(run(root, process.execPath, ['--import', new URL('./fixtures/summary-gh.mjs', import.meta.url).href, '.matt/runtime/tasks.mjs', ...args]));
  const remote = () => JSON.parse(get(root, 'summary-remote.json'));
  const change = updates => put(root, 'summary-remote.json', { ...remote(), ...updates });
  return { root, call, remote, change };
}

test('主动建单与私有交付存档，断线补传、评论去重、恢复、同仓改库双向引用', () => {
  const { root, call, remote, change } = summaryWorkspace();
  const key = 'backend/example';
  change({ offline: true });
  const dispatch = call('dispatch', key, '--tier', 'fast', '--actor', 'owner', '--return-to', 'room', '--basis', '私有批准');
  assert.equal(dispatch.issueSync.action, 'pending');
  assert.equal(remote().writes, 0);
  change({ offline: false });
  const start = call('start', key, '--at', '2', '--actor', 'developer', '--claim-id', dispatch.claimId, '--brief');
  assert.equal(start.issueSync.action, 'create', JSON.stringify(start.issueSync));
  const [issue] = remote().issues;
  assert.equal(issue.title, '【优化】VIP 管理');
  assert.match(issue.body, /维护会员档案[\s\S]*查询会员[\s\S]*后端/);
  assert.deepEqual(issue.labels.map(item => item.name), ['improvement', 'status:developing']);
  assert.equal(call('resume', '#11').requirement, 'example');
  const link = get(root, 'spec/example/delivery.md');
  assert.match(link, /^\[交付与验收 .*https:\/\/github.com\/account\/private-tasks\/issues\/11\)\n$/);
  issue.labels.push({ name: 'keep' });
  change({ lost: true, issues: [issue] });
  const update = call('progress', key, '--actor', 'developer', '--at', '3', '--evidence', '本机日志', '--issue-summary', '已完成会员查询');
  assert.equal(update.issueSync.action, 'pending');
  change({ lost: false });
  const saved = call('checkpoint', 'example', '--apply');
  assert.equal(saved.issueSync.action, 'unchanged', JSON.stringify(saved.issueSync));
  assert.equal(remote().comments.length, 1);
  assert.match(remote().comments[0].body, /已完成会员查询/);
  const db = { number: 19, html_url: `https://github.com/${repository}/issues/19`, labels: [{ name: 'db-change' }], user: { id: 23 }, state: 'open',
    body: 'DB-CHANGE/2\n\n```json\n{"database":"development","task":"example","objects":["public.vip"],"summary":"新增会员表"}\n```' };
  change({ issues: [...remote().issues, db] });
  put(root, '.matt/private/db-changes/example.json', { version: 1, task: 'example', id: 'a', state: 'planned', approval: 'approval', objects: ['public.vip'] });
  put(root, '.matt/private/notes.txt', 'Pending: P1 | - | 等待配置 | 环境恢复 | 联调\nIntegration: C1 | mock | 本机日志\nProvides: vip.query\n');
  const checkpoint = call('checkpoint', 'example', '--notes-file', 'notes.txt', '--apply');
  assert.equal(checkpoint.issueSync.action, 'update', JSON.stringify(checkpoint.issueSync));
  assert.match(remote().issues[0].body, /#19 · 等待人工审批/);
  assert.equal(remote().issues[1].body, db.body);
  assert.ok(remote().issues.every(item => item.labels.some(label => label.name === 'status:approval')));
  assert.ok(remote().issues[0].labels.some(label => label.name === 'keep'));
  assert.ok(remote().comments.some(item => item.number === 19 && item.body === '关联需求 #11'));
  assert.doesNotMatch(JSON.stringify(remote()), /本机日志|私有|等待配置/);
  assert.equal(call('resume', '#11').progress.pending[0].remaining, '等待配置');
  assert.equal(get(root, 'spec/example/delivery.md'), link);
  const count = remote().writes;
  call('checkpoint', 'example', '--apply');
  assert.equal(remote().writes, count);
});

test('单独关闭登记后仍同步需求，不外发本机改库进度', () => {
  const { root, call, remote } = summaryWorkspace();
  const workflow = JSON.parse(get(root, '.matt/workflow.json'));
  workflow.issueTracker.dbChanges = { enabled: false };
  put(root, '.matt/workflow.json', workflow);
  put(root, '.matt/private/db-changes/example.json', { version: 1, task: 'example', id: 'a', state: 'planned', approval: 'approval', objects: ['public.vip'] });
  assert.equal(call('checkpoint', 'example', '--apply').issueSync.action, 'create');
  assert.doesNotMatch(remote().issues[0].body, /数据库变更|开发库|等待人工审批/);
  assert.ok(existsSync(join(root, '.matt/private/db-changes/example.json')));
});

test('旧交付单先保留，核对修订后迁移并备份原文，结构化联调记录可续接', () => {
  const { root, call } = summaryWorkspace();
  const delivery = 'spec/example/delivery.md';
  put(root, delivery, '# 私有旧资料\nIntegration: C1 | mock | 仅本地\n');
  const result = call('checkpoint', 'example', '--apply');
  assert.equal(result.issueSync.migrationRequired, true, JSON.stringify(result.issueSync));
  const original = get(root, delivery);
  const preview = call('issue', 'example', '--compact');
  call('issue', 'example', '--compact', '--if-revision', preview.previewRevision, '--apply', '--repo', repository);
  assert.doesNotMatch(get(root, delivery), /私有旧资料|matt:progress/);
  const record = JSON.parse(get(root, '.matt/private/requirements.json')).records[0];
  assert.equal(get(root, record.tracking.archive), original);
  assert.equal(call('resume', '#11').progress.integration[0].result, 'mock');
  assert.equal(call('issue', 'example').action, 'unchanged');
});

test('遇到同步锁保留进度，后续事件合并补传，预览和跨仓切换不写远端', () => {
  const { root, call, remote } = summaryWorkspace();
  const key = 'backend/example';
  put(root, '.matt/private/requirements.lock', '999');
  const dispatch = call('dispatch', key, '--tier', 'fast', '--actor', 'owner', '--return-to', 'room', '--basis', '批准');
  assert.equal(dispatch.issueSync.action, 'pending');
  unlinkSync(join(root, '.matt/private/requirements.lock'));
  call('checkpoint', 'example');
  assert.equal(remote().writes, 0);
  call('start', key, '--at', '2', '--actor', 'developer', '--claim-id', dispatch.claimId);
  assert.equal(remote().issues.length, 1);
  assert.equal(remote().comments.length, 0);
  const before = remote().writes;
  const workflow = JSON.parse(get(root, '.matt/workflow.json'));
  workflow.issueTracker.repository = 'other/tasks';
  put(root, '.matt/workflow.json', workflow);
  const result = call('hold', key, '--at', '3', '--reason', 'blocked', '--evidence', '需要新接口', '--issue-summary', '等待上游');
  assert.equal(result.issueSync.action, 'pending');
  assert.match(result.issueSync.reason, /迁移/);
  assert.equal(remote().writes, before);
});

function fakeGitHub() {
  const project = { full_name: repository, private: true, visibility: 'private', has_issues: true };
  const issues = [], writes = [], links = [];
  const base = `repos/${repository}`;
  const request = (method, path, data, paged) => {
    if (path === 'user') return { id: 44 };
    if (path === base) return project;
    if (path === `${base}/labels?per_page=100`) return [['requirement', 'status:pending', 'status:blocked', 'status:done'].map(name => ({ name }))];
    assert.ok(path.startsWith(`${base}/issues`));
    if (method !== 'GET') writes.push({ method, path, data });
    if (path === `${base}/issues` && method === 'POST') {
      const number = issues.length + 1;
      const issue = { number, id: number + 300, state: 'open', repository_url: `https://api.github.com/${base}`, user: { id: 44 }, ...data };
      issues.push(issue);
      return issue;
    }
    if (path.startsWith(`${base}/issues?`)) {
      assert.ok(paged && path.includes('state=all'));
      return [[{ ...issues[0], pull_request: {}, number: 23 }], issues];
    }
    const number = Number(path.split('/')[4]);
    const issue = issues[number - 1];
    assert.ok(issue);
    if (method === 'PATCH') return Object.assign(issue, data);
    if (path.endsWith('/dependencies/blocked_by')) {
      links.push({ number, source: data.issue_id });
      return issues.find(item => item.id === data.issue_id);
    }
    if (path.includes('/dependencies/blocked_by?')) return [issues.filter(item => links.some(link => link.number === number && link.source === item.id))];
    if (path.includes('/dependencies/blocking?')) return [issues.filter(item => links.some(link => link.number === item.number && link.source === issue.id))];
    return issue;
  };
  const records = ['内部主题1', '内部主题2'].map((id, index) => ({ id, token: `${index}ee35c29-c200-440a-a1b2-ff723694dc78` }));
  const snapshot = { phase: '待派单', delivered: 0, passed: 0, total: 2, notRun: 0, pending: [], scenes: [], integration: [], waitingFor: [] };
  const sync = (item, options, progress = {}) => {
    const details = { title: '可外发标题', type: 'requirement', rows: [], features: [] };
    const result = syncIssue({ ...settings, progressComments: false }, item, records, { ...snapshot, ...progress }, { ...options, details }, request);
    if (result.binding) item.issue = result.binding;
    return result;
  };
  return { project, issues, writes, sync, source: records[0], target: records[1] };
}

test('工单集成默认关闭，安装预览不写入，升级保留配置，禁用不影响本地续做', () => {
  const root = temp('issue-settings-');
  repo(root, 'ui', true); repo(root, 'api', false);
  const install = (args, code) => run(root, process.execPath, [join(source, 'bin/matt.mjs'), ...args], code);
  const tasks = (args, code) => run(root, process.execPath, ['.matt/runtime/tasks.mjs', ...args], code);
  const plan = () => JSON.parse(run(root, process.execPath, ['.matt/runtime/run.mjs', 'plan']));
  install(['init', '--host', 'orca', '--apply']);
  assert.equal(plan().issueTracker, undefined);
  assert.match(tasks(['issue', 'internal'], 1), /未启用/);
  assert.ok(!existsSync(join(root, '.matt/private/requirements.json')));
  const enable = ['update', '--host', 'orca', '--github-issues', 'Account/Private-Tasks'];
  assert.match(install(enable), /仅配置，不联网/);
  assert.equal(plan().issueTracker, undefined);
  install([...enable, '--apply']);
  assert.deepEqual(plan().issueTracker, issueSettings(settings));
  assert.equal(plan().issueTracker.autoSync, true);
  assert.equal(plan().issueTracker.progressComments, true);
  assert.equal('syncMode' in plan().issueTracker, false);
  assert.match(install(['update', '--host', 'orca']), /changes=0/);
  assert.match(install(['update', '--github-issues', 'https://github.com/a/b', '--apply'], 1), /owner\/repo/);
  assert.deepEqual(plan().issueTracker, issueSettings(settings));
  const workflow = JSON.parse(get(root, '.matt/workflow.json'));
  workflow.issueTracker.autoSync = false;
  put(root, '.matt/workflow.json', workflow);
  put(root, 'spec/internal/task.md', '# 内部说明\nIssue-Title: 内部管理\nPending: P1 | - | 适配 | 真实接口 | 读回\n');
  tasks(['checkpoint', 'internal', '--apply']);
  assert.match(tasks(['issue', 'internal', '--apply', '--repo', 'wrong/project'], 1), /--repo/);
  const index = '.matt/private/requirements.json';
  const saved = JSON.parse(get(root, index));
  saved.records[0].issue = { repository, number: 42, id: 123 };
  put(root, index, saved);
  assert.equal(JSON.parse(tasks(['resume', '#42'])).requirement, 'internal');
  assert.equal(JSON.parse(tasks(['resume', '#42', '--brief'])).requirement, 'internal');
  assert.match(tasks(['resume', '#43'], 1), /唯一/);
  tasks(['approve', 'backend/internal', '--return-to', 'room', '--basis', '已确认']);
  assert.match(tasks(['issue', 'internal'], 1), /checkpoint/);
  install(['update', '--host', 'orca', '--github-issues', 'off', '--apply']);
  assert.deepEqual(plan().issueTracker, { enabled: false });
  assert.match(tasks(['resume', '#42'], 1), /未启用/);
  assert.match(tasks(['resume', '#42', '--brief'], 1), /未启用/);
  assert.equal(JSON.parse(tasks(['resume', 'internal'])).progress.pending[0].key, 'P1');
  assert.equal(get(root, index), JSON.stringify(saved, null, 2));
});

test('旧登记按原优先级一次迁移，保留关闭、别名和本机记录，分仓冲突不写入', () => {
  const { root, remote } = summaryWorkspace();
  const update = (args, code) => run(root, process.execPath, [join(source, 'bin/matt.mjs'), 'update', ...args], code);
  const path = '.matt/workflow.json';
  const workflow = JSON.parse(get(root, path));
  const manifest = '.matt/manifest.json';
  const old = { ...JSON.parse(get(root, manifest)), version: '2.3.0' };
  const personal = '.matt/private/db-changes.json';
  const shared = 'api/.github/db-changes.json';
  const local = '.matt/private/db-changes/vip.json';
  put(root, local, 'local');
  const migrate = (config, expected) => {
    put(root, manifest, old);
    put(root, path, config);
    const before = get(root, path);
    assert.match(update([]), /迁移 .*issueTracker.dbChanges/);
    assert.equal(get(root, path), before);
    update(['--apply']);
    const result = JSON.parse(get(root, path));
    assert.equal(result.dbChanges, undefined);
    assert.deepEqual(result.issueTracker.dbChanges, expected);
    assert.match(update([]), /changes=0/);
  };
  migrate(workflow, { enabled: false, database: 'development' });
  migrate({ ...workflow, dbChanges: { enabled: true, database: 'vip' } }, { enabled: true, database: 'vip' });
  put(root, shared, { enabled: true, repositoryUrl: `https://github.com/${repository}/`, database: 'team' });
  migrate(workflow, { enabled: true, database: 'team' });
  put(root, personal, { enabled: false });
  migrate({ ...workflow, dbChanges: { enabled: true } }, { enabled: false, database: 'development' });
  update(['--github-issues', 'off', '--apply']);
  update(['--github-issues', repository, '--apply']);
  assert.equal(JSON.parse(get(root, path)).issueTracker.dbChanges.enabled, false);
  put(root, personal, { enabled: true, repositoryUrl: 'https://github.com/other/registry' });
  put(root, manifest, old);
  put(root, path, workflow);
  assert.match(update(['--apply'], 1), /不自动换仓/);
  assert.deepEqual(JSON.parse(get(root, path)), workflow);
  assert.equal(get(root, local), 'local');
  assert.ok(existsSync(join(root, personal)) && existsSync(join(root, shared)));
  assert.equal(remote().writes, 0);
});

test('旧匿名配置（含省略模式）升级前须确认外发，旧摘要单保留手动选择', () => {
  const { root, remote } = summaryWorkspace();
  const install = (args, code) => run(root, process.execPath, [join(source, 'bin/matt.mjs'), 'update', '--apply', ...args], code);
  const path = '.matt/workflow.json';
  const manifest = JSON.parse(get(root, '.matt/manifest.json'));
  const workflow = JSON.parse(get(root, path));
  for (const mode of [{}, { syncMode: 'metadata-only', autoSync: false, progressComments: false }]) {
    put(root, '.matt/manifest.json', { ...manifest, version: '2.1.0' });
    put(root, path, { ...workflow, issueTracker: { ...settings, ...mode } });
    const before = get(root, path);
    assert.match(install([], 1), /确认允许外发/);
    assert.equal(get(root, path), before);
    install(['--github-issues', repository]);
    assert.deepEqual(JSON.parse(get(root, path)).issueTracker, issueSettings({ ...settings, dbChanges: { enabled: false } }));
  }
  put(root, path, { ...workflow, issueTracker: { ...settings, syncMode: 'summary' } });
  install([]);
  assert.deepEqual(JSON.parse(get(root, path)).issueTracker, { ...settings, autoSync: false, progressComments: false });
  assert.equal(remote().writes, 0);
});

test('缺少可外发标题时明确待同步，补齐后只创建一张主单', () => {
  const { root, call, remote } = summaryWorkspace();
  put(root, 'spec/example/task.md', '# 私有标题\n');
  const result = call('approve', 'backend/example', '--return-to', 'room', '--basis', '批准');
  assert.equal(result.issueSync.action, 'pending');
  assert.match(result.issueSync.reason, /Issue-Title/);
  assert.equal(remote().writes, 0);
  put(root, 'spec/example/task.md', '# 私有标题\nIssue-Title: 查询会员\n');
  assert.equal(call('checkpoint', 'example', '--apply').issueSync.action, 'create');
  assert.equal(remote().issues.length, 1);
});

test('只向指定私有仓发送业务摘要；预览、重试、分页查重、双向依赖和明确关单', () => {
  const { sync, source, target, writes, issues } = fakeGitHub();
  const blocked = { phase: '待解阻', waitingFor: [source.id], pending: [{ remaining: '内部合同', next: 'private-url' }], scenes: [{ scene: '商业细节' }] };
  assert.deepEqual(sync(target, {}, blocked).unlinkedRequirements, [source.id]);
  assert.deepEqual(writes, []);
  assert.equal(sync(source, apply).action, 'create');
  delete source.issue;
  assert.equal(sync(source, apply).action, 'unchanged');
  assert.deepEqual(sync(target, apply, blocked).addBlockedBy, [1]);
  assert.deepEqual(writes.at(-1).data, { issue_id: 301 });
  assert.equal(sync(target, apply, blocked).action, 'unchanged');
  assert.equal(writes.length, 3);
  assert.deepEqual(sync(source, {}).blocking, [2]);
  assert.doesNotMatch(JSON.stringify(writes), /内部|private-url|商业细节|https?:\/\//);
  const close = { ...apply, close: true };
  assert.throws(() => sync(target, close, blocked), /已验收/);
  const passed = { phase: '已验收', delivered: 2, passed: 2 };
  assert.throws(() => sync(target, close, passed), /上游/);
  assert.equal(sync(source, apply, passed).action, 'update');
  assert.equal(issues[0].state, 'open');
  assert.equal(sync(source, close, passed).action, 'close');
  assert.equal(issues[0].state, 'closed');
  assert.equal(sync(target, close, passed).action, 'close');
  assert.throws(() => sync(target, apply, blocked), /重开/);
});

test('拒绝未授权仓库、无效选项、重复候选、换仓串单与覆盖人工内容', () => {
  for (const invalid of [{ enabled: 'true' }, { repository: '../hidden' }, { repository: 'acme/..' }, { token: 'not allowed' },
    { autoClose: true }, { syncMode: 'full' }, { provider: 'unknown' }]) assert.throws(() => issueSettings({ ...settings, ...invalid }), /issueTracker/);
  const { sync, source, writes, issues, project } = fakeGitHub();
  assert.throws(() => sync(source, { apply: true }), /--repo/);
  project.private = false;
  assert.throws(() => sync(source, apply), /私有仓库/);
  assert.deepEqual(writes, []);
  project.private = true;
  sync(source, apply);
  source.issue.repository = 'another/repo';
  assert.throws(() => sync(source, apply), /迁移/);
  source.issue.repository = repository;
  issues[0].body += '\n人工说明';
  assert.throws(() => sync(source, apply), /正文/);
  issues[0].user.id = 99;
  assert.throws(() => sync(source, apply), /作者/);
  delete source.issue;
  issues.push({ ...issues[0], number: 2 });
  assert.throws(() => sync(source, apply), /多个候选/);
  assert.equal(writes.length, 1);
});

test('安装后通过模拟 gh 走通建单、绑定、换会话续接、同版验收与单独关单', () => {
  const root = temp('issue-lifecycle-');
  snapshot(repo(root, 'ui', true));
  snapshot(repo(root, 'api', false));
  run(root, process.execPath, [join(source, 'bin/matt.mjs'), 'init', '--apply', '--e2e', 'on', '--e2e-provider', 'orca', '--github-issues', repository]);
  const workflow = JSON.parse(get(root, '.matt/workflow.json'));
  put(root, '.matt/workflow.json', { ...workflow, issueTracker: { ...settings, autoSync: false, progressComments: false } });
  put(root, 'spec/example/task.md', '# 本地专用说明\nIssue-Title: 客户服务\n');
  put(root, 'mock-gh.mjs', `
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import { existsSync, readFileSync, writeFileSync } from 'node:fs';
    const original = childProcess.spawnSync;
    childProcess.spawnSync = (file, args, options) => {
      if (file !== 'gh') return original(file, args, options);
      const [command, hostFlag, host, methodFlag, method, path] = args;
      if ([command, hostFlag, host, methodFlag].join(' ') !== 'api --hostname github.com --method') throw new Error('unexpected gh call');
      const user = { id: 23 };
      const project = { full_name: '${repository}', private: true, visibility: 'private', has_issues: true };
      const base = 'repos/${repository}';
      const fileName = 'remote.json';
      const current = existsSync(fileName) ? JSON.parse(readFileSync(fileName, 'utf8')) : null;
      let result;
      if (method === 'GET') {
        if (path === 'user') result = user;
        else if (path === base) result = project;
        else if (path.startsWith(base + '/labels?')) result = [['requirement', 'status:pending', 'status:done'].map(name => ({ name }))];
        else if (args.includes('--paginate') && args.includes('--slurp')) result = [[]];
        else if (path === base + '/issues/88') result = current;
      } else {
        if (args.slice(-2).join(' ') !== '--input -' || /example|本地专用|保密/.test(options.input)) throw new Error('unexpected payload');
        if (method === 'POST' && current) throw new Error('duplicate issue');
        result = { user, id: 109, number: 88, state: 'open', repository_url: 'https://api.github.com/' + base, ...current, ...JSON.parse(options.input) };
        writeFileSync(fileName, JSON.stringify(result));
      }
      return { status: 0, stdout: JSON.stringify(result) };
    };
    syncBuiltinESMExports();
  `);
  const tasks = (...args) => run(root, process.execPath, ['--import', './mock-gh.mjs', '.matt/runtime/tasks.mjs', ...args]);
  const call = (...args) => JSON.parse(tasks(...args));
  const checkpoint = () => call('checkpoint', 'example', '--apply');
  const sync = (...args) => call('issue', 'example', '--apply', '--repo', repository, ...args);
  checkpoint();
  assert.equal(call('issue', 'example').action, 'create');
  assert.equal(existsSync(join(root, 'remote.json')), false);
  assert.equal(sync().number, 88);
  assert.equal(sync().action, 'unchanged');
  assert.equal(call('resume', '#88').requirement, 'example');
  const key = 'backend/example';
  const claim = call('dispatch', key, '--tier', 'fast', '--actor', 'matt', '--return-to', 'room', '--basis', '保密');
  call('start', key, '--at', '2', '--actor', 'developer', '--claim-id', claim.claimId);
  call('complete', key, '--at', '3', '--actor', 'developer', '--revision', '保密', '--tests', 'ok', '--standards', 'ok', '--spec', 'ok', '--reviewer', 'reviewer:standards,spec', '--evidence', '保密');
  const report = call('resume', '#88');
  assert.equal(report.steps[0].action, 'verify');
  call('verify', key, '--actor', 'matt', '--at', '4', '--candidate', report.tasks[0].candidate, '--result', 'passed', '--evidence', '保密');
  assert.equal(checkpoint().progress.phase, '已验收');
  assert.equal(sync().action, 'update');
  assert.equal(JSON.parse(get(root, 'remote.json')).state, 'open');
  assert.deepEqual(call('pending'), []);
  assert.equal(sync('--close').action, 'close');
  assert.equal(JSON.parse(get(root, 'remote.json')).state, 'closed');
});
