// Pass a PostgreSQL bin directory. This test runs its own temporary loopback cluster.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { put } from './helpers.mjs';

const source = fileURLToPath(new URL('../templates/runtime/database-mcp/', import.meta.url));
const require = createRequire(join(source, 'server.mjs'));
const { Client } = require('@modelcontextprotocol/sdk/client');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { ElicitRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { Client: PgClient } = require('pg');
const bin = process.argv[2] ? resolve(process.argv[2]) : '';
const work = mkdtempSync(join(tmpdir(), 'matt-pg-'));
const db = join(work, 'db');
const log = join(work, 'pg.log');
const root = join(work, 'workspace');
const clients = [];
let started = false;
let admin;
async function role(name, approve = true) {
  const client = new Client({ name: `test-${name}`, version: '1' }, { capabilities: { elicitation: { form: {} } } });
  client.setRequestHandler(ElicitRequestSchema, async req => {
    assert.match(req.params.message, /public\.book/);
    return { action: 'accept', content: { approve } };
  });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(source, 'server.mjs'), root, name] }));
  clients.push(client);
  return async (name, args) => {
    const reply = await client.callTool({ name, arguments: args });
    const text = reply.content[0].text;
    if (reply.isError) throw new Error(text);
    return JSON.parse(text);
  };
}
try {
  const listener = createServer();
  await new Promise((ok, bad) => listener.once('error', bad).listen(0, '127.0.0.1', ok));
  const port = listener.address().port;
  await new Promise(ok => listener.close(ok));
  const password = randomBytes(16).toString('hex');
  const connection = `127.0.0.1:${port}/postgres`;
  put(root, '.matt/workspace.json', {});
  put(root, '.matt-docs.json', { version: 1, agentDocs: 'docs/agents', specs: 'spec' });
  put(root, '.matt/private/database.json', { version: 1, developmentWriteConnectionString: `postgres://app_worker:${password}@${connection}` });
  const [matt, backend, decline] = await Promise.all([role('matt'), role('backend'), role('matt', false)]);
  const task = { requirement: 'book', objects: ['public.book'], impact: '登记一本书' };
  const script = 'INSERT INTO public.book VALUES (7);';
  const request = { ...task, file: '01.sql' };
  put(root, 'spec/book/delivery.md', '# 交付');
  put(root, 'spec/book/delivery-sql/01.sql', script);

  // No database server exists yet. Registration, conflicts, refusals and approvals are local.
  const planned = await backend('plan_dev_change', task);
  await assert.rejects(matt('plan_dev_change', { ...task, requirement: 'other', objects: ['public.book.id'] }), /book/);
  assert.equal((await backend('list_dev_changes', {}))[0].id, planned.id);
  assert.equal((await decline('confirm_dev_sql', request)).status, '未批准');
  const first = await matt('confirm_dev_sql', request);
  assert.equal(first.status, '已批准');
  await backend('finish_dev_change', { task: task.requirement, id: planned.id, result: 'withdrawn', evidence: '撤回后重新排期' });
  await assert.rejects(backend('apply_dev_sql', { approvalId: first.approvalId }), /登记/);
  const approval = await matt('confirm_dev_sql', request);
  assert.equal(approval.status, '已批准');

  const pw = join(work, 'pw');
  writeFileSync(pw, password, { mode: 0o600 });
  execFileSync(join(bin, 'initdb'), ['-D', db, '-U', 'tester', '--pwfile', pw, '--auth=scram-sha-256', '--no-locale', '--encoding=UTF8']);
  appendFileSync(join(db, 'postgresql.conf'), "\nlog_statement = 'all'\nlog_line_prefix = '%u|'\n");
  execFileSync(join(bin, 'pg_ctl'), ['-D', db, '-l', log, '-o', `-p ${port} -h 127.0.0.1 -k ''`, '-w', 'start']);
  started = true;
  admin = new PgClient({ connectionString: `postgres://tester:${password}@${connection}` });
  await admin.connect();
  await admin.query(`CREATE ROLE app_worker LOGIN PASSWORD '${password}'`);
  await admin.query('CREATE TABLE public.book(id int PRIMARY KEY); GRANT INSERT ON public.book TO app_worker');
  const receipt = await backend('apply_dev_sql', { approvalId: approval.approvalId });
  assert.equal(receipt.status, '执行成功');
  assert.deepEqual(await backend('apply_dev_sql', { approvalId: approval.approvalId }), receipt);
  assert.deepEqual((await admin.query('SELECT id FROM public.book')).rows, [{ id: 7 }]);
  const statements = () => readFileSync(log, 'utf8').split('\n')
    .filter(line => /^app_worker\|LOG:\s+(statement:|execute )/.test(line))
    .map(line => line.replace(/^app_worker\|LOG:\s+statement: /, ''));
  assert.deepEqual(statements(), [script]);

  // A database error holds the local scope until a person records a verified outcome.
  const duplicate = await matt('confirm_dev_sql', request);
  await assert.rejects(backend('apply_dev_sql', { approvalId: duplicate.approvalId }), /23505/);
  await assert.rejects(matt('plan_dev_change', { ...task, requirement: 'other' }), /book/);
  const [failed] = await backend('list_dev_changes', {});
  assert.equal(failed.state, 'uncertain');
  await backend('finish_dev_change', { task: failed.task, id: failed.id, result: 'withdrawn', evidence: '重复键，已核对原记录' });
  await backend('plan_dev_change', { ...task, requirement: 'other' });
  await assert.rejects(backend('apply_dev_sql', { approvalId: duplicate.approvalId }), /withdrawn/);
  assert.deepEqual(statements(), [script, script]);
  console.log('PostgreSQL', (await admin.query('SHOW server_version')).rows[0].server_version, '离线审批和获批 SQL 原文执行验证通过');
} finally {
  await Promise.allSettled(clients.map(client => client.close()));
  await admin?.end().catch(() => {});
  if (started) execFileSync(join(bin, 'pg_ctl'), ['-D', db, '-m', 'fast', '-w', 'stop']);
  rmSync(work, { recursive: true, force: true });
}
