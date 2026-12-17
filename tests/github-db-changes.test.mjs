import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { run as runRegistry } from '../skills/github-db-changes/scripts/check.mjs';
import { put, repo, temp } from './helpers.mjs';

const script = fileURLToPath(new URL('../skills/github-db-changes/scripts/check.mjs', import.meta.url));

const repositoryUrl = 'https://github.com/acme/shared';
const configPath = '.github/db-changes.json';
const privatePath = '.matt/private/db-changes.json';
const workflowPath = '.matt/workflow.json';

function registryFixture() {
  const project = repo(temp('task-issues-'), 'api', false);
  const fixture = { calls: [], issues: [], comments: [], labels: [], user: 1 };
  put(project, configPath, { enabled: true, repositoryUrl });
  const endpoint = 'repos/acme/shared';
  const gh = (args, input) => {
    assert.deepEqual(args.slice(0, 3), ['api', '--hostname', 'github.com']);
    const [option, method, path] = args.slice(3);
    if (option === endpoint) return JSON.stringify({ full_name: 'acme/shared', private: true, visibility: 'private', has_issues: true, ...fixture.projectInfo });
    fixture.calls.push({ args, input });
    if (option === 'user') return JSON.stringify({ id: fixture.user });
    if (option.startsWith(endpoint + '/issues/')) return JSON.stringify(fixture.issues.find(issue => option === `${endpoint}/issues/${issue.number}`));
    if (option === '--paginate' && method === '--slurp') {
      if (path === endpoint + '/issues?labels=db-change&state=all&sort=created&direction=asc&per_page=100') {
        const rows = fixture.issues.filter(issue => issue.labels.some(item => item.name === 'db-change'));
        if (rows.length && fixture.hideReads > 0) { fixture.hideReads--; return '[[]]'; }
        return JSON.stringify(rows.length ? rows.map(issue => [issue]) : [[]]);
      }
      if (path === endpoint + '/labels?per_page=100') return JSON.stringify([fixture.labels]);
      if (/\/issues\/\d+\/comments\?per_page=100$/.test(path)) return JSON.stringify([fixture.comments.filter(c => path === c.path + '?per_page=100')]);
    }
    if (option === '--method') {
      const data = JSON.parse(input);
      if (method === 'POST' && path === endpoint + '/labels') {
        fixture.labels.push(data);
        return JSON.stringify(data);
      }
      if (method === 'POST' && path === endpoint + '/issues') {
        const number = 10 + fixture.issues.length;
        const issue = { ...data, number, user: { id: fixture.user, login: `dev${fixture.user}` }, html_url: `${repositoryUrl}/issues/${number}`, state: 'open', labels: data.labels.map(name => ({ name })) };
        fixture.issues.push(issue);
        return JSON.stringify(issue);
      }
      if (method === 'PATCH' && path.startsWith(endpoint + '/issues/')) {
        return JSON.stringify(Object.assign(fixture.issues.find(row => String(row.number) === path.split('/').at(-1)), data));
      }
      if (method === 'POST' && path.endsWith('/comments')) {
        const comment = { ...data, user: { id: fixture.user }, path };
        fixture.comments.push(comment);
        return JSON.stringify(comment);
      }
    }
    throw new Error(`unexpected gh call ${args.join(' ')}`);
  };
  return Object.assign(fixture, {
    project, run: (...args) => runRegistry('github', [project, ...args], gh),
    record(name, data) { put(project, name, data); return join(project, name); },
  });
}

test('同仓登记跟随 issueTracker，子开关只能单独关闭，旧文件不能覆盖', () => {
  const project = repo(temp('shared-registry-'), 'api', false);
  const workspace = dirname(project);
  const tracker = { enabled: true, provider: 'github', repository: 'acme/shared' };
  const resolveConfig = () => runRegistry('config', [project]);
  put(workspace, privatePath, '{');
  put(project, configPath, { enabled: true, repositoryUrl: 'https://github.com/other/tasks' });
  put(workspace, workflowPath, {});
  assert.equal(resolveConfig().enabled, false);
  put(workspace, workflowPath, { issueTracker: tracker });
  assert.deepEqual(resolveConfig(), { enabled: true, repositoryUrl, database: 'development', path: join(workspace, workflowPath) });
  put(workspace, workflowPath, { issueTracker: { ...tracker, dbChanges: { database: 'vip' } } });
  assert.equal(resolveConfig().repositoryUrl, repositoryUrl);
  assert.equal(resolveConfig().database, 'vip');
  for (const enabled of [true, false]) {
    put(workspace, workflowPath, { issueTracker: { ...tracker, enabled, dbChanges: { enabled: !enabled } } });
    assert.equal(resolveConfig().enabled, false);
  }
  put(workspace, workflowPath, { issueTracker: tracker, dbChanges: { enabled: true, repositoryUrl } });
  assert.throws(resolveConfig, /issueTracker.dbChanges/);
  put(workspace, workflowPath, { issueTracker: tracker });
  put(workspace, '.matt/manifest.json', { version: '2.3.0' });
  assert.throws(resolveConfig, /升级/);
  unlinkSync(join(workspace, workflowPath));
  assert.throws(resolveConfig, /不能回退/);
});

test('off/missing and invalid or legacy enabled config never touch GitHub', () => {
  const f = registryFixture();
  const oldUrl = repositoryUrl + '/issues/17';
  for (const config of [{ enabled: false }, { enabled: false, issueUrl: oldUrl }]) {
    put(f.project, configPath, config);
    for (const action of ['register', 'status', 'finish', 'scan']) assert.equal(f.run(action).status, 'disabled');
  }
  const missing = repo(temp('no-registry-'), 'backend', false);
  assert.equal(runRegistry('github', [missing, 'register', 'none.json'], () => assert.fail()).status, 'disabled');
  for (const config of ['{', { enabled: true, issueUrl: oldUrl }, { enabled: true, repositoryUrl: oldUrl },
    { enabled: true }, { enabled: true, repositoryUrl, database: '' }, { enabled: 'true' }]) {
    put(f.project, configPath, config);
    assert.throws(() => f.run('scan', 'public.orders'), /db-changes\.json/);
  }
  assert.equal(f.calls.length, 0);
});

test('config、github 和 snapshot 每次重读 Matt 开关，独立 Skill 仅兼容仓内配置', () => {
  const fixture = registryFixture();
  const workspace = dirname(fixture.project);
  const nested = join(fixture.project, 'src');
  mkdirSync(nested);
  const config = () => runRegistry('config', [nested]);
  const legacy = { enabled: true, repositoryUrl: 'https://github.com/acme/team' };
  put(fixture.project, configPath, legacy);
  put(workspace, privatePath, { enabled: false });
  const issueTracker = { enabled: true, repository: 'Acme/Shared', dbChanges: { database: 'personal' } };
  put(workspace, workflowPath, { issueTracker });
  assert.deepEqual(config(), { path: join(workspace, workflowPath), enabled: true, repositoryUrl, database: 'personal' });
  fixture.projectInfo = { private: false };
  assert.throws(() => fixture.run('scan', 'public.orders'), /私有仓库/);
  fixture.projectInfo = {};
  assert.equal(fixture.run('scan', 'public.orders').database, 'personal');
  assert.ok(fixture.calls.length > 0);
  const snapshot = run([[]], 'snapshot', nested, 'scan', 'public.orders');
  assert.equal(snapshot.status, 0, snapshot.stderr);
  assert.equal(JSON.parse(snapshot.stdout).repositoryUrl, repositoryUrl);
  put(workspace, workflowPath, { issueTracker: { ...issueTracker, dbChanges: { enabled: false } } });
  const disabled = { path: join(workspace, workflowPath), enabled: false, repositoryUrl: null, database: null };
  assert.deepEqual(config(), disabled);
  const count = fixture.calls.length;
  assert.deepEqual(fixture.run('register', 'unused.json'), { status: 'disabled', ...disabled });
  assert.equal(fixture.calls.length, count);
  assert.equal(JSON.parse(run([], 'snapshot', nested, 'scan', 'public.orders').stdout).status, 'disabled');
  unlinkSync(join(workspace, workflowPath));
  assert.deepEqual(config(), { path: join(fixture.project, configPath), ...legacy, database: 'development' });
  unlinkSync(join(fixture.project, configPath));
  assert.deepEqual(config(), { ...disabled, path: join(fixture.project, configPath) });
});

test('错误的 Matt 配置不联网，不回退；有效配置忽略损坏的历史文件', () => {
  const fixture = registryFixture();
  const workspace = dirname(fixture.project);
  const path = join(workspace, workflowPath);
  const tracker = { enabled: true, repository: 'acme/shared' };
  for (const value of ['{', ...[null, [], false, { enabled: 'false' }, { database: ' ' }, { repositoryUrl }].map(dbChanges => ({ issueTracker: { ...tracker, dbChanges } }))]) {
    put(workspace, workflowPath, value);
    assert.throws(() => fixture.run('scan', 'public.orders'), error => error.message.includes(path));
  }
  put(fixture.project, configPath, '{');
  put(workspace, workflowPath, { issueTracker: tracker });
  assert.equal(runRegistry('config', [fixture.project]).database, 'development');
  unlinkSync(path);
  mkdirSync(path);
  assert.throws(() => fixture.run('scan', 'public.orders'), /普通 JSON 文件/);
  assert.equal(fixture.calls.length, 0);
});

test('a standalone checkout does not inherit a registry from higher ancestors', () => {
  const outer = temp('standalone-');
  const backend = repo(join(outer, 'projects'), 'api', false);
  put(outer, privatePath, { enabled: false });
  put(backend, configPath, { enabled: true, repositoryUrl });
  assert.equal(runRegistry('config', [backend]).repositoryUrl, repositoryUrl);
});

test('independent task issues, same-field proposals, ownership, revision, retry and closure', () => {
  const f = registryFixture();
  const objects = ['public.orders.external_ref'];
  const a = f.record('a.json', { task: 'ORD-1', objects, summary: 'varchar(32) → varchar(64)' });
  const b = f.record('b.json', { task: 'PAY-2', objects, summary: 'varchar(32) → varchar(128)' });
  assert.equal(f.run('scan', objects[0]).status, 'clear');
  assert.equal(f.run('register', a).claim.number, 10);
  f.user = 2;
  const second = f.run('register', b);
  assert.equal(second.status, 'waiting');
  assert.deepEqual(second.conflicts.map(row => row.summary), ['varchar(32) → varchar(64)']);
  assert.equal(f.run('register', b).claim.number, 11);
  assert.equal(f.issues.length, 2);
  assert.deepEqual(f.labels.map(l => l.name), ['db-change']);
  assert.equal(f.comments.length, 1);
  assert.match(f.comments[0].body, /#10/);
  assert.equal(f.run('status', '10').queuedBehind[0].url, repositoryUrl + '/issues/11');
  assert.throws(() => f.run('finish', '10', 'applied'), /dev1/);
  assert.throws(() => f.run('revise', '10', a), /原登记人/);
  f.user = 1;
  const agreed = f.record('agreed.json', { task: 'ORD-1', objects, summary: '双方同意 varchar(128)' });
  assert.equal(f.run('revise', '10', agreed).claim.number, 10);
  assert.equal(f.run('status', '11').conflicts[0].summary, '双方同意 varchar(128)');
  assert.equal(f.run('finish', '10', 'applied').status, 'closed');
  assert.equal(f.run('finish', '10', 'applied').status, 'closed');
  assert.throws(() => f.run('finish', '10', 'withdrawn'), /已结束/);
  assert.equal(f.run('register', agreed).status, 'released');
  const next = f.run('status', '11');
  assert.equal(next.status, 'first');
  assert.equal(next.history[0].result, 'applied');
  f.user = 2;
  assert.equal(f.run('finish', '11', 'reused').claim.result, 'reused');
});

test('aliased new tables, multi-table task, scoped history and distinct databases across pages', () => {
  const f = registryFixture();
  const entity = '每单地址快照';
  const first = f.record('a.json', { task: 'A', objects: ['public.orders', 'public.order_addresses'], entities: ['订单', entity], summary: '每个订单一条地址' });
  f.run('register', first);
  const scan = () => f.run('scan-create', entity, 'public.shipping_destinations');
  assert.equal(scan().conflicts[0].number, 10);
  assert.equal(f.run('scan-create', '另一种叫法', 'public.shipping_destinations').reviewCandidates[0].number, 10);
  put(f.project, configPath, { enabled: true, repositoryUrl, database: 'other-dev' });
  assert.equal(scan().status, 'clear');
  assert.equal(f.run('register', first).status, 'first');
  assert.throws(() => f.run('status', '10'), /别名/);
  put(f.project, configPath, { enabled: true, repositoryUrl });
  f.run('finish', '10', 'applied');
  assert.deepEqual(scan().reviewCandidates.map(row => row.number), [10]);
  const b = f.record('b.json', { task: 'B', objects: ['public.shipping_destinations'], entity, summary: '另一表名' });
  f.run('register', b);
  f.run('finish', '12', 'withdrawn');
  assert.deepEqual(scan().reviewCandidates.map(row => row.number), [10]);
});

test('REST snapshots ignore PRs and reject malformed, duplicate and manually closed issue records', () => {
  const f = registryFixture();
  const a = f.record('a.json', { task: 'A', objects: ['public.users'], summary: '测试' });
  f.run('register', a);
  const [issue] = f.issues;
  const snapshot = pages => run(pages, 'snapshot', f.project, 'status', '10');
  const pr = { pull_request: {}, labels: [{ name: 'db-change' }] };
  assert.equal(JSON.parse(snapshot([[pr], [issue]]).stdout).status, 'first');
  for (const pages of [[], [[issue], [issue]], [[{ ...issue, state: 'closed' }]], [[{ ...issue, body: '' }]], [[]]]) {
    assert.equal(snapshot(pages).status, 1);
  }
  f.issues.push({ ...issue, number: 11, html_url: repositoryUrl + '/issues/11' });
  assert.equal(f.run('status', '10').status, 'duplicate');
  assert.equal(f.run('status', '11').status, 'duplicate');
  f.run('finish', '11', 'withdrawn');
  assert.equal(f.run('register', a).claim.number, 10);
});

test('a newly created issue missing from the list is read again without repeating the write', () => {
  const f = registryFixture();
  const record = f.record('a.json', { task: 'A', objects: ['public.users'], summary: '测试' });
  f.hideReads = 2;
  assert.equal(f.run('register', record).status, 'first');
  assert.equal(f.issues.length, 1);
  const g = registryFixture();
  g.hideReads = 4;
  assert.throws(() => g.run('register', record), /issues\/10/);
  assert.equal(g.issues.length, 1);
});

// Original single-issue comment exports remain readable for migration.
function comment(id, author, record) {
  return { id, user: { id: author, login: `dev${author}` }, html_url: `https://example.com/#issuecomment-${id}`,
    body: `DB-CHANGE/1\n${JSON.stringify(record)}` };
}

function claim(id, author, ...objects) {
  return comment(id, author, { task: `TASK-${id}`, summary: '测试变更', objects });
}

function run(pages, ...args) {
  return spawnSync(process.execPath, [script, ...args], { input: JSON.stringify(pages), encoding: 'utf8' });
}

function check(pages, expected, ...args) {
  const { status, stdout, stderr } = run(pages, ...args);
  assert.equal(status, ['first', 'clear'].includes(expected) ? 0 : 2, stderr);
  const result = JSON.parse(stdout);
  assert.equal(result.status, expected);
  return result;
}

test('two open claims after concurrent empty scans use one order across API pages', () => {
  check([[]], 'clear', 'scan', 'public.orders');
  const a = claim(11, 1, 'public.orders');
  const b = claim(12, 2, 'public.orders');
  const pages = [[a], [b]];
  check(pages, 'first', 'status', '11');
  assert.equal(check(pages, 'waiting', 'status', '12').conflicts[0].url, a.html_url);
  pages.push([comment(13, 2, { release: 11, result: 'applied' })]);
  check(pages, 'waiting', 'status', '12');
  pages.push([comment(14, 1, { release: 11, result: 'applied' })]);
  check(pages, 'first', 'status', '12');
  check(pages, 'released', 'status', '11');
});

test('same account with two tasks, column, table, schema and database scope', () => {
  const pages = [[claim(11, 1, 'public.orders.status'), claim(12, 1, 'public.orders.status', 'public.orders.state')]];
  check(pages, 'waiting', 'status', '12');
  for (const scope of ['public.orders', 'public.*', '*', 'public.orders.status']) {
    check(pages, 'overlap', 'scan', scope);
  }
  for (const scope of ['public.orders.remark', 'other.orders.status', 'public.orders_log.status']) {
    check(pages, 'clear', 'scan', scope);
  }
  check([[claim(11, 1, 'public.orders')]], 'overlap', 'scan', 'public.orders.status');
});

test('both owners see the other proposed length before SQL approval', () => {
  const objects = ['public.orders.external_ref'];
  const a = comment(11, 1, { task: 'ORD', objects, summary: 'varchar(32) → varchar(64)' });
  const b = comment(12, 2, { task: 'PAY', objects, summary: 'varchar(32) → varchar(128)' });
  const pages = [[a], [b, claim(13, 3, 'public.orders.note')]];
  const first = check(pages, 'first', 'status', '11');
  assert.deepEqual(first.queuedBehind.map(row => [row.summary, row.url]), [['varchar(32) → varchar(128)', b.html_url]]);
  const second = check(pages, 'waiting', 'status', '12');
  assert.deepEqual(second.conflicts.map(row => [row.summary, row.url]), [['varchar(32) → varchar(64)', a.html_url]]);
  pages.push([comment(14, 2, { release: 12, result: 'withdrawn' })]);
  assert.deepEqual(check(pages, 'first', 'status', '11').queuedBehind, []);
});

test('unreadable ledger and missing own claim cannot produce a clear result', () => {
  const bad = claim(11, 1, 'public.orders');
  bad.body = 'DB-CHANGE/1\n{}';
  for (const pages of [[], { message: 'Not Found' }, [[bad]]]) {
    assert.equal(run(pages, 'scan', 'public.orders').status, 1);
  }
  assert.equal(run([[]], 'status', '11').status, 1);
});

test('different proposed table names for the same business entity share a queue', () => {
  const entity = '订单收货地址快照';
  const make = (id, table, meaning) => comment(id, id, { task: `T${id}`, summary: '每个订单一条地址', objects: [table], entity: meaning });
  const a = make(11, 'public.order_addresses', entity);
  const b = make(12, 'public.shipping_destinations', entity);
  const old = make(3, 'public.delivery_details', undefined);
  const other = make(5, 'public.customer_addresses', '客户地址簿');
  const pages = [[old, other], [a]];
  const scan = check(pages, 'overlap', 'scan-create', entity, 'public.shipping_destinations');
  assert.deepEqual(scan.conflicts.map(row => row.url), [a.html_url]);
  assert.deepEqual(scan.reviewCandidates.map(row => row.url), [old.html_url, other.html_url]);
  pages.push([b]);
  assert.equal(check(pages, 'first', 'status', '11').queuedBehind[0].url, b.html_url);
  assert.equal(check(pages, 'waiting', 'status', '12').conflicts[0].url, a.html_url);
  pages.push([comment(13, 11, { release: 11, result: 'applied' })]);
  const next = check(pages, 'first', 'status', '12');
  assert.ok(next.reviewCandidates.some(row => row.url === a.html_url && row.result === 'applied'));
});
