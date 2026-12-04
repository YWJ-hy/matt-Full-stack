import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { source } from '../src/release.mjs';
import { get, put, repo, run, temp } from './helpers.mjs';

function workspace() {
  const root = temp('ux-gate-'), profile = temp('ux-profile-'), chat = randomUUID();
  repo(root, 'ui', true); const api = repo(root, 'api', false);
  put(api, '.matt-docs.json', { version: 1, specs: 'specs', agentDocs: 'docs/agents' });
  run(root, process.execPath, [join(source, 'bin/matt.mjs'), 'init', '--e2e', 'off', '--impeccable', 'off', '--apply']);
  const cli = (file, args, code = 0) => {
    const result = spawnSync(process.execPath, [join(root, '.matt/runtime', file + '.mjs'), ...args], { cwd: root, env: { ...process.env, CODEX_HOME: profile }, encoding: 'utf8' });
    assert.equal(result.status, code, `${args}: ${result.stderr || result.stdout}`);
    return code ? result.stderr : JSON.parse(result.stdout);
  };
  const reply = (...messages) => put(profile, `sessions/2026/01/01/rollout-test-${chat}.jsonl`, [
    { type: 'session_meta', payload: { id: chat } }, ...messages.map(message => ({ type: 'event_msg', payload: { type: 'user_message', message } }))
  ].map(o => JSON.stringify(o)).join('\n'));
  const origin = `codex:${chat}`;
  return { root, api, cli, reply, prepare: (id, code) => cli('ux-review', ['prepare', id, '--return-to', origin], code),
    confirm: (id, ask, code) => cli('ux-review', ['confirm', id, '--id', ask.id, '--via', 'codex'], code),
    approve: (key, code, extra = []) => cli('tasks', ['approve', key, '--return-to', origin, '--basis', '批准业务场景', ...extra], code) };
}

test('整版原型是跨端开工门槛，局部反馈和旧修订不能解锁；不需要 Git、后端或 Impeccable', () => {
  const { root, api, cli, prepare, confirm, approve, reply } = workspace();
  const id = '退回申请', path = 'specs/' + id, key1 = `frontend/${id}/T1`, key2 = `backend/${id}/T2`;
  put(api, path + '/shared.md', '# 申请\nUX: required ux-v1\n');
  const asset = path + '/ux/assets/detail.html';
  put(api, path + '/ux/index.html', '<a href="assets/detail.html">申请详情</a>');
  put(api, asset, '<button>确认</button>');
  const q = prepare(id); assert.equal(prepare(id).id, q.id);
  reply(`${q.id} T1 没问题`);
  assert.match(confirm(id, q, 1), /待用户确认/);
  for (const key of [key1, key2]) assert.match(approve(key, 1), /整版 UX/);
  assert.equal(existsSync(join(root, '.matt/private/tasks.json')), false);
  reply(`${q.id} 确认整版原型`); confirm(id, q);
  assert.match(get(api, path + '/shared.md'), new RegExp(`UX-Approved: ux-v1 ${q.digest}`));
  for (const key of [key1, key2]) assert.equal(approve(key).ux.digest, q.digest);
  const claim = cli('tasks', ['claim', key1, '--at', '1', '--actor', 'matt']);
  put(api, asset, '<button>确认撤回</button>');
  assert.match(cli('tasks', ['claim', key2, '--at', '1', '--actor', 'matt'], 1), /已变化/);
  assert.match(cli('tasks', ['start', key1, '--at', '2', '--actor', 'frontend', '--claim-id', claim.claimId], 1), /已变化/);
  assert.match(prepare(id, 1), /更新.*修订/);
  put(api, path + '/shared.md', '# 申请\nUX: required ux-v2\n');
  const v2 = prepare(id); assert.notEqual(v2.id, q.id); assert.notEqual(v2.digest, q.digest);
  assert.match(confirm(id, v2, 1), /待用户确认/);
  reply(`${v2.id} 确认整版原型`); confirm(id, v2);
  assert.match(cli('tasks', ['accept', key1, '--at', '2', '--actor', 'frontend', '--claim-id', claim.claimId], 1), /hold/);
  cli('tasks', ['hold', key1, '--at', '2', '--evidence', '原型换版']);
  assert.equal(approve(key1, 0, ['--at', '3']).ux.revision, 'ux-v2');
  put(api, path + '/shared.md', 'UX: none 不适用');
  assert.match(approve(`frontend/${id}/T3`, 1), /不能按免审/);
});

test('既有免 UX 分批与轻量故障不需原型；完整需求不能漏填架构师判定', () => {
  const { api, approve } = workspace();
  assert.equal(approve('frontend/fix-button').ux, undefined);
  put(api, 'specs/query/shared.md', '# 接口性能\n');
  assert.match(approve('backend/query/T1', 1), /请架构师/);
  put(api, 'specs/query/shared.md', '# 接口性能\nUX: none 只优化查询性能\n');
  assert.equal(approve('backend/query/T1').ux, undefined);
  assert.equal(existsSync(join(api, 'specs/query/ux')), false);
});

test('本地定稿可按场景派单，局部交互待确认时转入整版评审', () => {
  const { api, approve, prepare } = workspace();
  const id = '工单转派', spec = `specs/${id}`, key = `frontend/${id}/转派`;
  const design = 'design/transfer-v4.md';
  put(api, `${spec}/${design}`, 'S1 选择新负责人，保存后刷新仍显示新负责人。');
  const basis = `S1 [交互稿 v4](${design})\n`;
  put(api, `${spec}/shared.md`, basis + 'UX: none 用户指定按 v4 实施，S1 的操作和反馈均已定稿\n');
  assert.equal(approve(key).ux, undefined);
  assert.equal(existsSync(join(api, spec, 'ux')), false);

  // 新增的 S2 有未决状态；进入评审后，原定稿和旧的免审理由都不能解锁它。
  const next = `backend/${id}/清空`;
  put(api, `${spec}/shared.md`, basis + 'S2 清空后按钮状态待确认\nUX: required v5\n');
  assert.match(approve(next, 1), /尚未经用户确认/);
  put(api, `${spec}/ux/index.html`, '<button>清空负责人</button>');
  put(api, `${spec}/shared.md`, basis + 'UX: none 用户曾确认 v4\n');
  assert.match(approve(next, 1), /不能按免审/);
  put(api, `${spec}/shared.md`, basis + 'UX: required v5\n');
  assert.equal(prepare(id).revision, 'v5');
  assert.equal(get(api, `${spec}/${design}`), 'S1 选择新负责人，保存后刷新仍显示新负责人。');
});

test('原型入口和所有资源必须是实际规格内的文件', () => {
  const { api, prepare } = workspace();
  put(api, 'specs/demo/shared.md', 'UX: required r1');
  assert.match(prepare('../demo', 1), /单段/);
  assert.match(prepare('demo', 1), /缺少 UX 原型/);
  put(api, 'specs/demo/ux/index.html', '<button>模拟弹窗</button>');
  if (process.platform !== 'win32') {
    const link = join(api, 'specs/demo/ux/external.css');
    symlinkSync(join(api, 'README.md'), link);
    assert.match(prepare('demo', 1), /拒绝链接/); unlinkSync(link);
  }
  assert.match(prepare('demo').digest, /^[a-f0-9]{64}$/);
});
