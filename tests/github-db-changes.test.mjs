import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';
import { run as runRegistry } from '../skills/github-db-changes/scripts/check.mjs';
import { put, repo, temp } from './helpers.mjs';

const script = fileURLToPath(new URL('../skills/github-db-changes/scripts/check.mjs', import.meta.url));

test('repo switch controls reads and writes and binds them to the configured issue', () => {
  const project = repo(temp('team-registry-'), 'api', false);
  put(project, 'src/feature.txt', 'fixture');
  const cwd = join(project, 'src');
  const file = '.github/db-changes.json';
  const issueUrl = 'https://github.com/acme/shared/issues/17';
  const calls = [];
  let state = 'open';
  const gh = args => {
    calls.push(args);
    if (args[0] === 'issue') return issueUrl + '#issuecomment-99';
    if (args.includes('--paginate')) return '[[]]';
    return JSON.stringify({ state, html_url: issueUrl });
  };
  const scan = () => runRegistry('github', [cwd, 'scan', 'public.orders'], gh);
  const post = () => runRegistry('github', [cwd, 'comment', 'claim.md'], gh);
  assert.equal(scan().status, 'disabled');
  put(project, file, { enabled: false, issueUrl });
  assert.equal(post().status, 'disabled');
  for (const invalid of ['{', { enabled: 'true', issueUrl }, { enabled: true }, { enabled: true, issueUrl: 'https://github.com/acme/shared' }]) {
    put(project, file, invalid);
    assert.throws(scan, /db-changes\.json/);
  }
  assert.deepEqual(calls, []);
  put(project, file, { enabled: true, issueUrl });
  assert.equal(scan().status, 'clear');
  assert.equal(post().commentUrl, issueUrl + '#issuecomment-99');
  assert.deepEqual(calls[0], ['api', '--hostname', 'github.com', 'repos/acme/shared/issues/17']);
  assert.deepEqual(calls[1].slice(-3), ['--paginate', '--slurp', 'repos/acme/shared/issues/17/comments?per_page=100']);
  assert.deepEqual(calls.at(-1), ['issue', 'comment', issueUrl, '--body-file', 'claim.md']);
  state = 'closed';
  assert.throws(post, /开放的登记 Issue/);
  assert.equal(calls.at(-1)[0], 'api');
});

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
