import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('../skills/github-db-changes/scripts/check.mjs', import.meta.url));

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

test('unreadable ledger and missing own claim cannot produce a clear result', () => {
  const bad = claim(11, 1, 'public.orders');
  bad.body = 'DB-CHANGE/1\n{}';
  for (const pages of [[], { message: 'Not Found' }, [[bad]]]) {
    assert.equal(run(pages, 'scan', 'public.orders').status, 1);
  }
  assert.equal(run([[]], 'status', '11').status, 1);
});
