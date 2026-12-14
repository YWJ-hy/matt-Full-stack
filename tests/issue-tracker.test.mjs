import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { source } from '../src/release.mjs';
import { issueSettings } from '../templates/runtime/workflow.mjs';
import { syncIssue } from '../templates/runtime/github-issues.mjs';
import { get, put, repo, run, snapshot, temp } from './helpers.mjs';

const repository = 'account/private-tasks';
const settings = { enabled: true, provider: 'github', repository };
const apply = { apply: true, repo: repository };

function fakeGitHub() {
  const project = { full_name: repository, private: true, visibility: 'private', has_issues: true };
  const issues = [], writes = [], links = [];
  const base = `repos/${repository}`;
  const request = (method, path, data, paged) => {
    if (path === 'user') return { id: 44 };
    if (path === base) return project;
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
  const snapshot = { phase: '待派单', delivered: 0, passed: 0, total: 2, notRun: 0, pending: [], scenes: [], waitingFor: [] };
  const sync = (item, options, progress = {}) => {
    const result = syncIssue(settings, item, records, { ...snapshot, ...progress }, options, request);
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
  assert.match(install(['update', '--host', 'orca']), /changes=0/);
  assert.match(install(['update', '--github-issues', 'https://github.com/a/b', '--apply'], 1), /owner\/repo/);
  assert.deepEqual(plan().issueTracker, issueSettings(settings));
  put(root, 'spec/internal/task.md', '# 内部说明\n');
  tasks(['checkpoint', 'internal', '--apply']);
  assert.match(tasks(['issue', 'internal', '--apply', '--repo', 'wrong/project'], 1), /--repo/);
  const index = '.matt/private/requirements.json';
  const saved = JSON.parse(get(root, index));
  saved.records[0].issue = { repository, number: 42, id: 123 };
  put(root, index, saved);
  assert.equal(JSON.parse(tasks(['resume', '#42'])).requirement, 'internal');
  assert.equal(JSON.parse(tasks(['resume', '#42', '--brief'])).requirement, 'internal');
  assert.match(tasks(['resume', '#43'], 1), /唯一/);
  put(root, 'spec/internal/task.md', get(root, 'spec/internal/task.md') + '\nPending: P1 | - | 适配 | 真实接口 | 读回\n');
  assert.match(tasks(['issue', 'internal'], 1), /checkpoint/);
  install(['update', '--host', 'orca', '--github-issues', 'off', '--apply']);
  assert.deepEqual(plan().issueTracker, { enabled: false });
  assert.match(tasks(['resume', '#42'], 1), /未启用/);
  assert.match(tasks(['resume', '#42', '--brief'], 1), /未启用/);
  assert.equal(JSON.parse(tasks(['resume', 'internal'])).progress.pending[0].key, 'P1');
  assert.equal(get(root, index), JSON.stringify(saved, null, 2));
});

test('只向指定私有仓发送固定元数据；预览、重试、分页查重、双向依赖和明确关单', () => {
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
  put(root, 'spec/example/task.md', '# 本地专用说明\n');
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
