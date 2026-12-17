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
  return { root, api, cli, reply, origin, prepare: (id, code) => cli('ux-review', ['prepare', id, '--return-to', origin], code),
    confirm: (id, ask, code) => cli('ux-review', ['confirm', id, '--id', ask.id, '--via', 'codex'], code),
    approve: (key, code, extra = []) => cli('tasks', ['approve', key, '--return-to', origin, '--basis', '批准业务场景', ...extra], code) };
}

test('新功能待确认时禁止选稿与派单，重新打开访谈也不能沿用原选择', () => {
  const { api, origin, cli, approve, reply } = workspace();
  const choose = ['choose', 'schedule', '--return-to', origin];
  const shared = 'specs/schedule/shared.md';
  const scope = 'UX: choice frontend/schedule\n';
  put(api, shared, 'Interview: pending\n' + scope);
  assert.match(cli('ux-review', choose, 1), /需求访谈/);
  put(api, shared, 'Interview: confirmed\n' + scope);
  const choice = cli('ux-review', choose);
  reply(`${choice.id} 直接做，成品再看`);
  cli('ux-review', ['record-choice', 'schedule', '--id', choice.id, '--via', 'codex']);
  put(api, shared, 'Interview: pending\n' + scope);
  assert.match(approve('frontend/schedule', 1), /需求访谈/);
  put(api, 'specs/small/task.md', 'Interview: pending\nUX: none 后端功能');
  assert.match(approve('backend/small', 1), /需求访谈/);
  put(api, 'specs/small/task.md', 'Interview: confirmed\nUX: none 后端功能');
  assert.equal(approve('backend/small').ux, undefined);
});

test('复杂页面可以按用户选择直接做；待决业务任务和规格改版不能靠旧选择放行', () => {
  const { api, origin, cli, approve, reply } = workspace();
  const id = 'batch', key = `frontend/${id}/T1`, blocked = `frontend/${id}/T2`, independent = `backend/${id}/T3`;
  put(api, `specs/${id}/shared.md`, `# 批量审批\nUX: choice ${key}\nBlocked-Task: ${blocked}\n`);
  put(api, `specs/${id}/api.md`, 'v1 批量提交可部分成功');
  assert.match(approve(key, 1), /选择/);
  assert.match(approve(`frontend/${id}/T01`, 1), /选择/);
  assert.match(approve(`frontend/${id}/T002`, 1), /未决业务/);
  assert.equal(approve(independent).status, 'approved');
  assert.match(approve(blocked, 1), /未决业务/);
  const question = cli('ux-review', ['choose', id, '--return-to', origin]);
  assert.deepEqual(question.tasks, [key]);
  assert.deepEqual(question.options, ['直接做，成品再看', '先看关键交互方案，再开工']);
  const record = ['record-choice', id, '--id', question.id, '--via', 'codex'];
  assert.match(cli('ux-review', record, 1), /待用户确认/);
  reply(`${question.id} 直接做，成品再看`);
  assert.equal(cli('ux-review', record).mode, 'direct');
  assert.equal(approve(`frontend/${id}/T01`).ux.mode, 'direct');
  assert.equal(existsSync(join(api, `specs/${id}/ux`)), false);
  assert.equal(cli('ux-review', ['choose', id, '--return-to', origin]).id, question.id);
  put(api, `specs/${id}/api.md`, 'v2 接口地址改为 /batch，仍支持部分成功');
  assert.equal(cli('ux-review', ['choose', id, '--return-to', origin]).id, question.id);
  put(api, `specs/${id}/T1/frontend.md`, 'v2 批量提交业务改为必须全部成功');
  assert.match(cli('tasks', ['claim', key, '--at', '1', '--actor', 'matt'], 1), /选择/);
});

test('选择只绑定本批任务和公共规则，补评审、交付记录或改其他包不重问', () => {
  const { api, origin, cli, reply, approve } = workspace();
  const id = 'filters', key = `frontend/${id}/T01`, base = `specs/${id}`;
  const shared = `UX: choice ${key}\n## 业务规则\n按处理人筛选\n`;
  put(api, `${base}/shared.md`, shared);
  put(api, `${base}/task1-list/frontend.md`, '按姓名筛选');
  put(api, `${base}/T02/backend.md`, '导出');
  const choice = cli('ux-review', ['choose', id, '--return-to', origin]);
  reply(`${choice.id} 直接做，成品再看`);
  cli('ux-review', ['record-choice', id, '--id', choice.id, '--via', 'codex']);
  put(api, `${base}/shared.md`, `${shared}\n## 用户评审\n批准 T01，v1\n`);
  put(api, `${base}/T02/backend.md`, '导出规则更新');
  put(api, `${base}/task2-export/design/chart.svg`, 'new');
  put(api, `${base}/delivery.md`, '交付进展');
  assert.equal(approve(key).ux.choiceId, choice.id);
  const claim = ['claim', key, '--at', '1', '--actor', 'matt'];
  put(api, `${base}/shared.md`, `${shared}\n## 用户评审\n批准 T01\n## 范围外\n停用人员`);
  assert.match(cli('tasks', claim, 1), /选择/);
  put(api, `${base}/shared.md`, shared);
  put(api, `${base}/task1-list/frontend.md`, '按部门筛选');
  assert.match(cli('tasks', claim, 1), /选择/);
});

test('普通单从根任务卡核验交互和阻塞，交付记录不影响开工选择', () => {
  const { api, origin, cli, reply, approve } = workspace();
  const id = 'card', key = `frontend/${id}`, path = `specs/${id}/task.md`;
  const card = `UX: choice ${key}\nBlocked-Task: backend/${id}\n## 业务规则\n显示姓名`;
  put(api, path, `UX: choice ${key}/T1`);
  assert.match(approve(key, 1, ['--tier', 'standard']), /不分包/);
  put(api, path, card);
  assert.match(approve(key, 1), /选择/);
  assert.match(approve(`backend/${id}`, 1), /未决业务/);
  const choice = cli('ux-review', ['choose', id, '--return-to', origin]);
  reply(`${choice.id} 直接做，成品再看`);
  cli('ux-review', ['record-choice', id, '--id', choice.id, '--via', 'codex']);
  put(api, path, `${card}\n## 交付记录\n已准备接口`);
  assert.equal(approve(key).ux.choiceId, choice.id);
  put(api, path, card.replace('姓名', '昵称'));
  assert.match(cli('tasks', ['claim', key, '--at', '1', '--actor', 'matt'], 1), /选择/);
});

test('选择先看方案，只阻塞列出的任务；同版方案确认后才能开工，文件改动使确认过期', () => {
  const { api, origin, cli, approve, confirm, reply } = workspace();
  const id = 'withdraw', key = `frontend/${id}/T1`, independent = `backend/${id}/T2`;
  put(api, `specs/${id}/shared.md`, `# 撤回申请\nUX: choice ${key}\n`);
  put(api, `specs/${id}/ux/index.html`, '<button>撤回</button>');
  const prepare = code => cli('ux-review', ['prepare', id, '--return-to', origin, '--revision', 'ux-v1'], code);
  assert.match(prepare(1), /尚未选择/);
  const choice = cli('ux-review', ['choose', id, '--return-to', origin]);
  reply(`${choice.id} 先看关键交互方案，再开工`);
  assert.equal(cli('ux-review', ['record-choice', id, '--id', choice.id, '--via', 'codex']).mode, 'review');
  assert.equal(approve(independent).status, 'approved');
  assert.match(approve(key, 1), /尚未经用户确认/);
  const preview = prepare();
  assert.deepEqual(preview.tasks, [key]);
  reply(`${preview.id} 确认本版关键交互`);
  confirm(id, preview);
  assert.equal(approve(key).ux.approvalId, preview.id);
  put(api, `specs/${id}/ux/index.html`, '<button>立即撤回</button>');
  assert.match(cli('tasks', ['claim', key, '--at', '1', '--actor', 'matt'], 1), /原型文件已变化/);
});

test('登记原会话里已经明确的选择，不要求用户再回复一次', () => {
  const { api, origin, cli, approve, reply } = workspace();
  const id = 'list', key = `frontend/${id}/T1`, quote = '按现有风格直接做，成品再看';
  put(api, `specs/${id}/shared.md`, `UX: choice ${key}\n`);
  reply(quote);
  const choice = cli('ux-review', ['choose', id, '--return-to', origin]);
  const record = ['record-choice', id, '--id', choice.id, '--via', 'codex', '--event', 'L2'];
  assert.match(cli('ux-review', [...record, '--quote', '先给我看方案'], 1), /待用户确认/);
  assert.equal(cli('ux-review', [...record, '--quote', quote]).receipt.answer, quote);
  assert.equal(approve(key).ux.mode, 'direct');
  put(api, `specs/${id}/shared.md`, `UX: choice ${key}\n扩大业务范围\n`);
  const revised = cli('ux-review', ['choose', id, '--return-to', origin]);
  assert.match(cli('ux-review', ['record-choice', id, '--id', revised.id, '--via', 'codex', '--event', 'L2', '--quote', quote], 1), /本版/);
});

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
