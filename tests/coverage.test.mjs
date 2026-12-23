import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { source } from '../src/release.mjs';
import { encode } from '../templates/runtime/workspace-files.mjs';
import { caseInputs } from '../templates/runtime/t3-e2e.mjs';
import { applyDevelopmentSql, confirmDevelopmentSql } from '../templates/runtime/database-mcp/development.mjs';
import { get, put, repo, run, snapshot, temp } from './helpers.mjs';

const approval = ['--tier', 'full', '--return-to', 'chat', '--basis', 'approved batch'];
const dispatcher = ['--actor', 'matt'];
const reviews = ['--tests', 'tests passed', '--revision', 'patch', '--spec', 'scenarios', '--standards', 'rules',
  '--reviewer', 'first:standards', '--reviewer', 'second:spec', '--evidence', 'delivery'];

function fixture(...initOptions) {
  const root = temp('coverage-');
  const ui = repo(root, 'ui', true), api = repo(root, 'api', false);
  snapshot(ui);
  snapshot(api);
  put(api, '.matt-docs.json', { version: 1, specs: 'requirements', agentDocs: 'rules' });
  run(root, process.execPath, [join(source, 'bin/matt.mjs'), 'init', '--apply', '--e2e', 'off', ...initOptions]);
  const path = join(api, 'requirements', '排班');
  const entry = join(root, '.matt/runtime/tasks.mjs');
  const template = (name, content) => get(root, `.matt/spec-templates/${name}.md`)
    .replace('Coverage: v2', 'Coverage: v1').replace('Sources: pending\n', '')
    .replace(' | 原始依据 | 补充决定 |\n|---|---|---|---|---|---|', ' |\n|---|---|---|---|')
    .replace(' | 本端资料 | 本端实施说明 |\n|---|---|---|---|', ' | 本端实施说明 |\n|---|---|---|')
    .replace(' | 需求依据 | 角色、前置状态和数据 | 操作 | 预期结果 |\n|---|---|---|---|---|---|', ' | 角色、前置状态和数据 | 操作 | 预期结果 |\n|---|---|---|---|---|')
    .replace('Database: pending', 'Database: none 复用现有结构').replace(/^(\|[-|]+\|)\r?$/m, `$1\n${content}`);
  const call = (...args) => JSON.parse(run(ui, process.execPath, [entry, ...args]));
  const denied = (...args) => run(ui, process.execPath, [entry, ...args], 1);
  const shared = template('shared', '| S1 | 成员 | 领取 | 进入我的排班 |') + '\n沿用现有行为\n';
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

function databaseModel(root, code = 'root') {
  const overview = '| D1 | ' + code + ' | 修改 | roster | 保存领取时间 | 历史记录允许为空 |';
  const detail = '| F1 | D1 | claimed_at | 新增 | — | timestamp NULL | 领取时间 |';
  return get(root, '.matt/spec-templates/data-model.md')
    .replace(/^\|(?:---\|){6}\r?$/m, `$&\n${overview}`)
    .replace(/^\|(?:---\|){7}\r?$/m, `$&\n${detail}`);
}

test('混合基线：逐文件固定、历史还原、只读比对、稳定编号与快照校验', () => {
  const { root, path, shared, call, denied } = fixture();
  const ui = join(root, 'ui');
  const base = ['sources', '排班'];
  const input = [...base, '--input', 'ui/原型', '--input', '产品 规则.md'];
  const apply = preview => call(...input, '--apply', '--if-revision', preview.previewRevision);
  put(ui, '原型/index.html', '<img src="a.png">');
  put(ui, '原型/staged.md', 'A');
  put(ui, '原型/dirty.md', 'B');
  put(ui, '.gitignore', '原型/ignore.txt');
  snapshot(ui);
  put(ui, '原型/staged.md', 'staged');
  run(ui, 'git', ['add', '原型/staged.md']);
  put(ui, '原型/dirty.md', 'dirty');
  put(ui, '原型/ignore.txt', 'hidden');
  put(root, '产品 规则.md', 'original');
  const image = Buffer.from([0, 255, 16, 4]);
  writeFileSync(join(ui, '原型/a.png'), image);
  const preview = call(...input);
  assert.equal(existsSync(join(path, 'sources')), false);
  assert.deepEqual(preview.skipped, ['原型/ignore.txt']);
  assert.equal(preview.files.filter(file => file.kind === 'snapshot').length, 4);
  const html = preview.files.find(file => file.kind === 'git');
  assert.deepEqual(html.resources, [preview.files.find(file => file.name.endsWith('/a.png')).id]);
  assert.equal(html.path, '原型/index.html');
  assert.equal(html.repository, 'ui');
  assert.equal(html.commit, run(ui, 'git', ['rev-parse', 'HEAD']).trim());
  put(root, '产品 规则.md', 'changed');
  assert.match(denied(...input, '--apply', '--if-revision', preview.previewRevision), /预览/);
  const first = apply(call(...input));
  assert.equal(apply(call(...input)).reused, true);
  assert.equal(first.baseline, 'v1');
  assert.equal(get(path, 'sources/v1/manifest.json').includes(root), false);
  assert.equal(existsSync(join(path, 'sources/v1/snapshots/原型/index.html')), false);
  put(path, 'shared.md', `${shared}\n${first.marker}`);
  assert.equal(call(...base, '--check').verified, true);
  assert.equal(call(...base, '--diff').status, 'unchanged');
  put(ui, '原型/index.html', 'new');
  put(ui, '原型/00.md', 'added');
  snapshot(ui);
  assert.equal(call(...base, '--read', html.id).content, '<img src="a.png">');
  const bundle = call(...base, '--materialize', html.id);
  assert.deepEqual(readFileSync(join(bundle.folder, '原型/a.png')), image);
  assert.equal(existsSync(join(bundle.folder, '原型/dirty.md')), false);
  const dirty = first.files.find(file => file.name.endsWith('/dirty.md'));
  const extended = call(...base, '--materialize', html.id, '--materialize', dirty.id);
  assert.equal(get(extended.folder, '原型/dirty.md'), 'dirty');
  assert.equal(call(...base, '--diff').status, 'changed');
  const second = apply(call(...input));
  assert.equal(second.baseline, 'v2');
  assert.equal(call(...base, '--baseline', 'v2', '--read', html.id).content, 'new');
  assert.equal(call(...base).baseline, 'v1');
  unlinkSync(join(root, '产品 规则.md'));
  assert.equal(call(...base, '--check').verified, true);
  put(path, 'sources/v1/snapshots/产品 规则.md', 'tampered');
  assert.match(denied(...base, '--check'), /不符/);
  symlinkSync(join(ui, 'README.md'), join(ui, '原型/link.md'));
  assert.match(denied(...input), /链接/);
});

test('独立资料仓换机映射、缺失提交与未建仓文件分开处理', () => {
  const { root, path, call, denied } = fixture();
  const outside = repo(temp('library-'), 'products', false);
  put(outside, 'source.md', '已批准');
  snapshot(outside);
  const empty = repo(root, 'manual', false);
  put(empty, 'supplement.md', '补充');
  const args = ['sources', '排班', '--input', join(outside, 'source.md'), '--input', 'manual/supplement.md'];
  const preview = call(...args);
  const current = call(...args, '--apply', '--if-revision', preview.previewRevision);
  const item = current.files.find(entry => entry.kind === 'git');
  assert.equal(item.repository, '@products');
  assert.equal(current.files.find(entry => entry.name === 'supplement.md').kind, 'snapshot');
  assert.equal(get(path, 'sources/v1/manifest.json').includes(outside), false);
  put(path, 'shared.md', current.marker);
  const mapping = '.matt/private/source-repositories.json';
  put(root, mapping, { '@products': empty });
  assert.match(denied('sources', '排班', '--check'), /固定提交/);
  put(root, mapping, { '@products': outside });
  assert.equal(call('sources', '排班', '--read', item.id).content, '已批准');
  put(outside, 'other.md', '另一个需求');
  snapshot(outside);
  assert.equal(call('sources', '排班', '--diff').status, 'unchanged');
  assert.equal(call(...args).baseline, 'v1');
});

test('原型关联资源参与普通卡审批，不直接以最新工作树代替', () => {
  const { root, call } = fixture();
  const args = ['sources', 'demo', '--input', 'prototype'];
  const capture = () => call(...args, '--apply', '--if-revision', call(...args).previewRevision);
  put(root, 'prototype/index.html', '<link href="layout.css"><img src="missing.png">');
  put(root, 'prototype/layout.css', 'body { background: url(icon.png) }');
  put(root, 'prototype/icon.png', 'first');
  const first = capture();
  assert.equal(first.missing[0].target, 'missing.png');
  const html = first.files.find(item => item.name.endsWith('html'));
  const key = 'frontend/demo';
  const card = marker => put(root, 'api/requirements/demo/task.md', `${marker}\nSource: ${html.id} 原型\nRead: frontend ${html.id}\n` +
    '## 分端职责\n| 键 | 场景 |\n|---|---|\n| frontend/demo | S1 |');
  card(first.marker);
  const approved = call('approve', key, '--tier', 'standard', '--basis', 'approved', '--return-to', 'origin');
  assert.equal(approved.readiness.sources.sources.length, 3);
  assert.equal(call('finalize', 'demo').coverage, undefined);
  put(root, 'prototype/icon.png', 'second');
  assert.equal(call('context', key).next.action, 'claim');
  card(capture().marker);
  assert.equal(call('context', key).next.action, 'resolve-scope');
});

test('v2 分端同源：交接、契约、独立审查及新旧基线隔离', () => {
  const { root, path, call, denied, start } = fixture();
  const backend = 'backend/排班', frontend = 'frontend/排班';
  const inputs = ['sources', '排班', '--input', '材料'];
  const capture = () => call(...inputs, '--apply', '--if-revision', call(...inputs).previewRevision);
  put(root, '材料/api.yaml', 'operationId: claim');
  put(root, '材料/layout.md', '字段定义');
  put(root, '材料/rules.md', '服务约束');
  const first = capture();
  const shared = `${first.marker}\nCoverage: v2\nSplit: v1\nSource: R1 接口\nSource: R2 页面\nSource: R3 业务规则\n` +
    '## 用户场景\n| 场景 ID | 角色 | 操作 | 结果 | 原始依据 | 补充决定 |\n|---|---|---|---|---|---|\n| S1 | 成员 | 领取 | 可查 | R2 R3 | D1 |\n## 补充\n### D1：权限\n本人可见\n';
  const card = '| 接单端 | 场景 ID | 本端资料 | 本端实施说明 |\n|---|---|---|---|\n| frontend | S1 | R1 R2 §1 | 前端 |\n| backend | S1 | R1 R3 | 后端 |';
  const cases = '| 用例 ID | 场景 ID | 需求依据 | 角色、前置状态和数据 | 操作 | 预期结果 |\n|---|---|---|---|---|---|\n| C1 | S1 | D1 | 成员 | 查询 | 本人可见 |';
  put(path, 'shared.md', shared);
  put(path, 'task.md', card);
  put(path, 'acceptance.md', cases);
  put(path, 'frontend.md', 'S1 页面');
  put(path, 'backend.md', 'S1 服务');
  put(path, 'api.md', 'API-Revision: 1\nAPI-File: R1');
  const quality = () => caseInputs({ specs: join(root, 'api/requirements'), folder: path, files: { shared: join(path, 'shared.md') } }, 'full');
  const original = quality();
  assert.equal(original.cases[0].expected, '本人可见');
  put(path, 'shared.md', shared + '\n## 用户评审\n批准');
  assert.equal(quality().revision, original.revision);
  put(path, 'shared.md', shared);
  assert.deepEqual(call('check', '排班').issues, []);
  assert.deepEqual(call('audit', '排班').warnings, []);
  put(path, 'acceptance.md', cases.replace('D1', '—'));
  assert.match(denied('check', '排班'), /需求依据/);
  put(path, 'acceptance.md', cases.replace('D1', 'D9'));
  assert.match(denied('check', '排班'), /D9/);
  put(path, 'acceptance.md', cases);
  put(path, 'task.md', card.replace('R2', 'R9'));
  assert.match(denied('check', '排班', '--draft'), /R9/);
  put(path, 'task.md', card.replace('R1 R2 §1', 'R1'));
  assert.match(denied('check', '排班', '--draft'), /未分配给责任端：R2/);
  put(path, 'task.md', card.replace('R1 R2 §1', 'R2 §1'));
  assert.match(denied('check', '排班'), /API-File: R1/);
  put(path, 'task.md', card);
  const contract = start(backend).readiness.contract.digest;
  const confirm = key => call('progress', key, '--actor', key, '--at', '3', '--contract', contract, '--evidence', key === frontend ? 'S1 | 成员领取 | R1 的 claim 操作，按 D1 展示本人记录' : 'R1');
  confirm(backend);
  start(frontend);
  confirm(frontend);
  const packet = key => call('handoff', key, '--revision', call('handoff', key).handoffRevision, '--lean');
  const before = packet(backend);
  assert.deepEqual(before.readiness.sources.sources.map(item => item.id), ['R1', 'R3']);
  assert.deepEqual(packet(frontend).readiness.sources.sources.map(item => item.id), ['R1', 'R2']);
  assert.deepEqual(before.readiness.sources.decisions, ['D1']);
  const inspect = ['preflight', backend, '--revision', before.handoffRevision, '--claim-id', before.claimId, '--at', String(before.version)];
  const missing = JSON.parse(denied(...inspect, '--source', 'R1,R2', '--scene', 'S1,S1'));
  assert.match(missing.issues.join(';'), /重复.*--case 缺少：C1.*R3.*超出本端范围：R2.*D1.*--contract/);
  assert.deepEqual(missing.handoff.readiness.sources, before.readiness.sources);
  assert.equal(missing.handoff.handoffRevision, before.handoffRevision);
  const match = [...inspect, '--scene', 'S1', '--case', 'C1', '--decision', 'D1', '--source', 'R3,R1', '--contract', contract];
  assert.match(call(...match).checked, /不证明理解或授权/);
  assert.match(denied(...match, '--unresolved', '权限未决'), /未决约束/);
  assert.deepEqual(packet(backend), before);
  put(root, '材料/layout.md', '新版');
  assert.equal(call('resume', '排班', '--brief').sourceNotice.status, 'changed');
  const second = capture();
  assert.equal(packet(backend).handoffRevision, before.handoffRevision);
  put(path, 'shared.md', shared.replace(first.marker, second.marker));
  assert.notEqual(quality().revision, original.revision);
  assert.equal(call('context', frontend).next.action, 'resolve-scope');
  assert.equal(call('context', backend).next.action, 'complete');
  const complete = ['complete', backend, '--actor', backend, '--at', '4', ...reviews];
  assert.match(denied(...complete, '--handoff', before.handoffRevision), /交接修订已变化/);
  assert.match(denied('progress', backend, '--actor', backend, '--at', '4', '--stage', 'review', '--revision', 'old',
    '--blocker', 'R01', '--evidence', 'old report', '--handoff', before.handoffRevision), /交接修订已变化/);
  const current = packet(backend);
  put(path, 'sources/v2/snapshots/材料/rules.md', 'corrupt');
  assert.match(denied('handoff', backend), /不符/);
  put(path, 'sources/v2/snapshots/材料/rules.md', '服务约束');
  assert.equal(call(...complete, '--handoff', current.handoffRevision).status, 'delivered');
});

test('口述卡明确依据，正式决定变化需核实，依据阻塞不消耗返修轮次', () => {
  const { root, call, denied } = fixture();
  const key = 'backend/口述';
  const card = 'Sources: oral 用户确认状态限制\nRead: backend D1\n### D1：限制\n仅未完成可领';
  put(root, 'api/requirements/口述/task.md', card);
  const claim = call('dispatch', key, ...dispatcher, '--tier', 'fast', '--basis', 'owner', '--return-to', 'origin');
  assert.equal(claim.readiness.sources.baseline, 'oral');
  put(root, 'api/requirements/口述/task.md', card.replace('未完成', '已完成'));
  assert.match(denied('start', key, '--at', '2', '--actor', 'worker', '--claim-id', claim.claimId), /决定已变化/);
  const held = call('hold', key, '--at', '2', '--reason', 'blocked', '--evidence', '依据冲突');
  assert.equal(held.review, undefined);
  assert.equal(call('finalize', '口述').metrics.reworks, 0);
});

test('后端开工核对保留改库约束、完整映射、授权与版本，不写台账', () => {
  const { root, path, shared, pack, call, denied } = fixture();
  const key = 'backend/排班';
  pack(path);
  put(path, 'shared.md', shared.replace('Database: none 复用现有结构', 'Database: change'));
  put(path, 'data-model.md', databaseModel(root));
  const claim = call('dispatch', key, ...dispatcher, ...approval);
  const args = ['--revision', claim.handoffRevision];
  const intake = call('intake', key, ...args, '--lean');
  const worker = call('handoff', key, ...args, '--lean');
  assert.deepEqual(intake.task.briefing, worker.briefing);
  assert.deepEqual(worker.briefing.mustRead, ['roleConstraints', 'shared', 'data-model', 'task', 'backend', 'acceptance',
    'readiness.roleScenes', 'readiness.sceneCases', 'readiness.databaseChanges']);
  const precheck = ['preflight', key, ...args, '--scene', 'S1', '--case', 'C1'];
  assert.match(denied(...precheck, '--at', '2', '--claim-id', 'old'), /认领或版本/);
  const current = [...precheck, '--claim-id', claim.claimId, '--at', '2'];
  assert.match(denied(...current), /--change 缺少：D1/);
  assert.equal(call(...current, '--change', 'D1').version, 2);
  assert.equal(call('history', '排班').length, 2);
  call('start', key, '--actor', key, '--at', '2', '--claim-id', claim.claimId);
  assert.match(denied(...current, '--change', 'D1'), /认领或版本/);
  put(path, 'backend.md', '更改设计');
  assert.match(denied(...current), /修订已变化/);
});

test('改库设计先随开工评审，单字段修订后重新批准并单独确认 SQL', async () => {
  const { root, path, pack, shared, call, denied } = fixture();
  const key = 'backend/排班';
  pack(path);
  put(root, '.matt/private/database.json', { version: 1, developmentWriteConnectionString: 'postgres://fixture:secret@localhost/dev' });
  put(path, 'delivery.md', '# 交付');
  put(path, 'delivery-sql/01.sql', 'ALTER TABLE roster ADD COLUMN claimed_at timestamp;');
  const request = () => confirmDevelopmentSql(root, { requirement: '排班', file: '01.sql', impact: '保存领取时间', objects: ['public.roster.claimed_at'] }, () => true);
  assert.deepEqual(call('check', '排班').issues, []);
  await assert.rejects(request(), /未申报改库/);
  const mark = value => put(path, 'shared.md', shared.replace('Database: none 复用现有结构', `Database: ${value}`));
  mark('pending');
  assert.match(denied('check', '排班', '--draft'), /Database: change/);
  mark('change');
  assert.match(denied('check', '排班', '--draft'), /data-model.md/);
  assert.match(denied('approve', key, ...approval), /data-model.md/);
  const model = databaseModel(root);
  put(path, 'data-model.md', model.replace(/^\| F1 .*$/m, ''));
  assert.match(denied('check', '排班'), /明细 ID/);
  put(path, 'data-model.md', model.replace('F1 | D1', 'F1 | D2'));
  assert.match(denied('check', '排班'), /未知变更 ID/);
  put(path, 'data-model.md', model);
  assert.deepEqual(call('check', '排班', '--draft', '--lean').packages[0].databaseChanges, ['D1']);
  await assert.rejects(request(), /开工批准/);
  call('approve', key, ...approval);
  const first = await request();
  put(path, 'data-model.md', model.replace('timestamp NULL', 'timestamp(6) NULL'));
  assert.match(denied('claim', key, ...dispatcher, '--at', '1'), /改库清单/);
  await assert.rejects(request(), /开工批准/);
  call('hold', key, '--at', '1', '--evidence', '调整时间精度');
  call('approve', key, ...approval, '--at', '2');
  await assert.rejects(applyDevelopmentSql(root, first.approvalId, assert.fail), /重新确认 SQL/);
  const next = await request();
  let executed = false;
  await applyDevelopmentSql(root, next.approvalId, () => { executed = true; });
  assert.equal(executed, true);
});

test('旧版合并清单可按表和对象分组，保留同版批准且检查所有组', () => {
  const { root, path, pack, shared, call, denied } = fixture();
  const key = 'backend/排班';
  pack(path);
  put(path, 'shared.md', shared.replace('Database: none 复用现有结构', 'Database: change') + '\n[数据设计 v1 草案](data-model.md)\n');
  const model = databaseModel(root).replace(/^# .+$/m, '# 数据模型 v1（待评审）')
    .replace(/^(\| D1 .+)$/m, '$1\n| D2 | root | 新建 | roster_log | 每次领取一条流水 | 不回填 |');
  const header = model.match(/^\| 明细 ID .+\r?\n\|[-|]+/m)[0];
  const index = '| K1 | D1 | 领取索引 | 新增 | — | INDEX (claimed_at) | 按时间筛选 |';
  const log = '| F2 | D2 | roster_id | 新增 | — | int8 非空 | 排班编号 |';
  const save = suffix => put(path, 'data-model.md', model.replace(/^(\| F1 .+)$/m, `$1\n${suffix}`));
  save(`${index}\n${log}`);
  call('approve', key, ...approval);
  const grouped = `\n#### 索引与约束\n\n${header}\n${index}\n\n### D2 · 领取流水\n\n${header}\n${log}`;
  save(grouped);
  assert.deepEqual(call('check', '排班', '--draft').packages[0].databaseChanges, ['D1', 'D2']);
  const context = call('context', key);
  assert.equal(context.next.action, 'claim');
  assert.match(context.reviewInstruction, /data-model\.md.*D1、D2.*读回/);
  assert.deepEqual(call('audit', '排班').warnings.filter(item => item.code === 'stale-draft').map(item => item.file).sort(), ['data-model.md', 'shared.md']);
  for (const [invalid, error] of [
    [grouped.replace('F2 |', 'F1 |'), /重复或无效的明细 ID/],
    [grouped.replace('F2 | D2', 'F2 | D3'), /未知变更 ID/],
    [grouped.replace('F2 | D2', 'F2 | D1'), /D2 缺少字段/],
    [grouped.replace(log, ''), /表没有内容/],
    [grouped.replace('字段或对象', '对象'), /表列顺序/],
    [grouped.replace('---', '错误'), /表分隔行无效/],
    [`${grouped}\n${index.replace('K1', 'K2')}`, /混用不同变更 ID/],
    [`${grouped}\n\n| 变更 ID | 任务包 |`, /唯一的「变更 ID」表/],
  ]) {
    save(invalid);
    assert.match(denied('check', '排班'), error);
  }
  save(grouped.replace('int8 非空', 'int8 可空'));
  assert.equal(call('context', key).next.action, 'resolve-scope');
});

test('同一份改库清单按任务包绑定，修订不影响其他包的批准', () => {
  const { root, path, pack, shared, call, denied } = fixture();
  for (const name of ['task1-领取', 'task2-查询']) pack(join(path, name));
  put(path, 'shared.md', shared.replace('Split: v1', '').replace('Database: none 复用现有结构', 'Database: change'));
  put(path, 'data-model.md', databaseModel(root, 'T03'));
  assert.match(denied('check', '排班'), /责任任务包/);
  const model = databaseModel(root, 'T01');
  put(path, 'data-model.md', model);
  for (const code of ['T01', 'T02']) call('approve', `backend/排班/${code}`, ...approval);
  put(path, 'data-model.md', model.replace('历史记录允许为空', '历史记录需回填'));
  assert.equal(call('context', 'backend/排班/T01').next.action, 'resolve-scope');
  assert.equal(call('context', 'backend/排班/T02').next.action, 'claim');
});

function splitSession({ call }) {
  const origin = process.env.T3CODE_THREAD_ID || `codex:${process.env.CODEX_THREAD_ID || 'example'}`;
  const args = ['split', '排班', '--return-to', origin];
  const ask = () => call(...args);
  const confirm = (question, evidence = '就这么拆', count = question.count) =>
    [...args, '--id', question.id, '--confirm-count', String(count), '--evidence', evidence];
  const answer = (question, evidence) => call(...confirm(question, evidence));
  return { ask, answer, confirm };
}

const proposalRows = count => Array.from({ length: count }, (_, index) =>
  `| T${String(index + 1).padStart(2, '0')} | 排班 ${index + 1} | 成员可领取第 ${index + 1} 组排班 | 后端 | ${index ? 'T01' : '无'} |`).join('\n');

const splitFile = `.matt/private/task-splits/${createHash('sha256').update('排班').digest('hex')}.json`;

test('升级保留旧拆分回执，原 Codex 会话可在 T3 登记同版已有答复', () => {
  const { root, path, template, call } = fixture();
  put(path, 'tasks.md', template('tasks', proposalRows(2)));
  const { revision } = call('split', '排班');
  const codex = 'a1234567-1234-1234-1234-123456789abc';
  const decision = { id: 'abc12345', origin: `codex:${codex}`, revision };
  put(root, splitFile, encode({ ...decision, receipt: { answer: '按此方案继续', source: 'desktop/abc12345' } }));
  assert.equal(call('split', '排班').status, 'confirmed');
  put(root, splitFile, encode(decision));
  const pending = call('split', '排班');
  assert.equal(pending.status, 'pending');
  assert.equal(pending.origin, decision.origin);
  const result = spawnSync(process.execPath, ['.matt/runtime/tasks.mjs', 'split', '排班', '--return-to', pending.origin,
    '--id', pending.id, '--confirm-count', '2', '--evidence', '原会话用户消息 #8'], {
    cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, T3CODE_THREAD_ID: 't3-chat', CODEX_THREAD_ID: codex },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'confirmed');
});

test('多任务预审绑定用户、简介和依赖，确认后才可按编号与接单端建包派发', () => {
  const project = fixture();
  const { root, path, template, pack, call, denied, shared } = project;
  const { ask, answer, confirm } = splitSession(project);
  const key = 'backend/排班/T01';
  const draft = template('tasks', proposalRows(2));
  put(path, 'tasks.md', draft);
  const preview = call('split', '排班');
  assert.equal(preview.status, 'pending');
  assert.equal(preview.count, 2);
  assert.ok(preview.preview.includes(proposalRows(2)));
  assert.ok(!preview.preview.includes('执行计划'));
  assert.ok(!existsSync(join(root, '.matt/private/task-splits')));
  const question = ask();
  assert.deepEqual(ask(), question);
  assert.ok(!Object.hasOwn(question, 'reply'));
  assert.ok(!question.question.includes(question.id));
  assert.match(denied('split', '排班', '--return-to', 'another-chat'), /原用户会话/);
  assert.match(denied(...confirm(question, '  ')), /待用户确认/);
  assert.match(denied('split', '排班', '--id', question.id, '--via', 'desktop'), /--via/);
  const other = spawnSync(process.execPath, ['.matt/runtime/tasks.mjs', ...confirm(question)], {
    cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, T3CODE_THREAD_ID: 'other', CODEX_THREAD_ID: 'other' },
  });
  assert.equal(other.status, 1);
  assert.match(other.stderr, /原用户会话/);
  assert.equal(call('split', '排班').status, 'pending');
  assert.match(denied('check', '排班'), /拆分预案/);
  assert.match(denied('approve', key, ...approval), /拆分预案/);
  assert.match(denied('dispatch', key, ...dispatcher, ...approval), /拆分预案/);
  assert.deepEqual(call('list'), []);
  assert.ok(!existsSync(join(path, 'task1')));
  put(path, 'shared.md', shared.replace('Split: v1', ''));
  assert.match(denied('split', '排班'), /不能绕过/);
  put(path, 'shared.md', shared);
  const edited = draft.replace('第 1 组排班', '本周排班');
  put(path, 'tasks.md', edited);
  assert.match(denied(...confirm(question)), /已变化/);
  const next = ask();
  assert.notEqual(next.id, question.id);
  assert.match(denied(...confirm(question)), /已变化/);
  const confirmed = answer(next, '可以');
  assert.equal(confirmed.status, 'confirmed');
  assert.deepEqual(answer(next), confirmed);
  assert.deepEqual(JSON.parse(get(root, splitFile)).receipt, { source: 'conversation', count: 2, evidence: '可以' });
  assert.deepEqual(call('list'), []);
  pack(join(path, 'task1-成员'));
  assert.match(denied('check', '排班'), /正式任务包/);
  pack(join(path, 'task02'));
  put(path, 'tasks.md', edited + '\n确认后填写的执行计划\n');
  assert.equal(call('check', '排班').packages.length, 2);
  const card = get(path, 'task02/task.md');
  put(path, 'task02/task.md', card.replace('| backend |', '| frontend |'));
  assert.match(denied('check', '排班'), /接单端与已确认/);
  put(path, 'task02/task.md', card);
  assert.equal(call('approve', key, ...approval).status, 'approved');
  put(path, 'tasks.md', edited.replace('| 后端 | T01 |', '| 后端 | 无 |'));
  assert.match(denied('claim', key, '--at', '1', ...dispatcher), /拆分预案/);
  assert.equal(answer(ask()).status, 'confirmed');
  assert.equal(call('claim', key, '--at', '1', ...dispatcher).status, 'claimed');
});

test('一项不追加确认，已送审后合并为一项需重审，使用根任务并保留原开工审批', () => {
  const project = fixture();
  const { root, path, template, pack, call, denied } = project;
  const { ask, answer } = splitSession(project);
  assert.equal(ask().status, 'single');
  assert.ok(!existsSync(join(root, '.matt/private/task-splits')));
  const one = template('tasks', proposalRows(1));
  put(path, 'tasks.md', one);
  assert.equal(ask().status, 'single');
  put(path, 'tasks.md', template('tasks', proposalRows(2)));
  const prior = ask();
  put(path, 'tasks.md', one);
  const merged = ask();
  assert.equal(merged.count, 1);
  assert.notEqual(merged.id, prior.id);
  assert.equal(answer(merged).status, 'confirmed');
  pack(path);
  assert.deepEqual(call('check', '排班').packages[0].keys, ['backend/排班']);
  assert.match(denied('dispatch', 'backend/排班', ...dispatcher, '--tier', 'full'), /获批修订/);
  assert.equal(call('dispatch', 'backend/排班', ...dispatcher, ...approval).status, 'claimed');
});

test('五项软上限不截断；超过要解释，十项起要求分期建议和明确保留数量', () => {
  const project = fixture();
  const { path, template, denied, call } = project;
  const { ask, answer, confirm } = splitSession(project);
  const draft = (count, extra = '') => put(path, 'tasks.md', template('tasks', proposalRows(count) + extra));
  const reason = '\n\n保留理由：各组独立发布，需逐组验收。';
  draft(5);
  assert.equal(call('split', '排班').count, 5);
  draft(6);
  assert.match(denied('split', '排班'), /保留理由/);
  draft(6, reason);
  assert.equal(call('split', '排班').count, 6);
  draft(10, reason);
  assert.match(denied('split', '排班'), /分期建议/);
  draft(12, `${reason}\n分期建议：第一期前五组，其余下期。`);
  const question = ask();
  assert.equal(question.count, 12);
  assert.match(question.preview, /T12/);
  assert.match(question.question, /12 项都保留/);
  assert.match(denied(...confirm(question, '都保留', 11)), /任务数量/);
  assert.match(denied('split', '排班', '--return-to', question.origin, '--id', question.id, '--evidence', '都保留'), /任务数量/);
  assert.equal(answer(question, '这批都留着').status, 'confirmed');
});

test('派单直接交回同版引用，接单复核引用且失败不留下半条派单', () => {
  const { root, path, pack, call, denied } = fixture();
  const key = 'backend/排班';
  pack(path);
  const dispatch = ['dispatch', key, ...dispatcher, ...approval, '--brief'];
  put(root, '.matt/workflow.json', { e2e: { enabled: 'invalid' } });
  assert.match(denied(...dispatch), /e2e.enabled/);
  assert.deepEqual(call('list'), []);
  put(root, '.matt/workflow.json', { e2e: { enabled: false } });
  const claim = call(...dispatch);
  assert.equal(claim.handoffRevision, call('handoff', key).handoffRevision);
  const revision = ['--revision', claim.handoffRevision];
  assert.match(denied('intake', '--role', 'backend', ...revision), /任务键/);
  const args = ['intake', key, '--session', 'api', ...revision];
  const first = call(...args);
  assert.equal(first.task.handoffRevision, claim.handoffRevision);
  assert.equal(first.task.basis, 'approved batch');
  assert.equal(first.task.claimId, claim.claimId);
  assert.deepEqual(first.environment.roleConstraints, call('handoff', key, ...revision).roleConstraints);
  const again = [...args, '--if-revision', first.environmentRevision];
  call('sent', key, ...dispatcher, '--at', '2', '--claim-id', claim.claimId, '--evidence', 'sent');
  assert.equal(call(...again).task.version, 3);
  put(path, 'backend.md', 'S1 变更行为');
  assert.match(denied(...again), /交接修订/);
  call('hold', key, '--at', '3', '--evidence', 'rework');
  assert.match(denied(...args), /有效的认领/);
});

test('合并接单只复用同会话同角色同修订的环境，待办和任务保持实时', () => {
  const { root, call, denied } = fixture();
  const rolePath = 'api/rules/roles/backend.md';
  put(root, rolePath, 'v1');
  const args = ['intake', '--role', 'backend', '--session', 'chat-A', '--pending'];
  const first = call(...args);
  const { environment, environmentRevision } = first;
  assert.match(environmentRevision, /^[a-f0-9]{64}$/);
  assert.equal(environment.documents.specs, join(root, 'api/requirements'));
  assert.equal(environment.roleConstraints.content, 'v1');
  assert.deepEqual(environment.plan, JSON.parse(run(root, process.execPath, ['.matt/runtime/run.mjs', 'plan'])));
  assert.equal(environment.session.role, 'backend');
  assert.deepEqual(first.pending, []);
  const previous = ['--if-revision', environmentRevision];
  assert.match(denied('intake', '--role', 'backend', ...previous), /session/);
  assert.equal(call('intake', '--role', 'backend', '--session', 'chat-B', ...previous).reused, false);
  assert.equal(call('intake', '--role', 'architect', '--session', 'chat-A', ...previous).reused, false);
  const key = 'backend/lookup';
  const claim = call('dispatch', key, ...dispatcher, '--tier', 'fast', '--return-to', 'origin', '--basis', 'ok');
  const again = call(...args, ...previous);
  assert.equal(again.reused, true);
  assert.equal(again.environment, undefined);
  assert.deepEqual(again.pending, call('pending'));
  assert.equal(again.pending[0].id, 'lookup');
  put(root, rolePath, 'v2');
  assert.equal(call(...args, ...previous).environment.roleConstraints.content, 'v2');
  const active = call(...args, key);
  assert.equal(active.environment.roleConstraints.content, 'v1');
  assert.deepEqual(active.environment.reviewers, call('context', key).reviewers);
  assert.equal(active.task.next.action, 'confirm-dispatch');
  assert.match(denied('intake', key, '--role', 'frontend'), /责任端/);
  call('sent', key, ...dispatcher, '--at', '2', '--claim-id', claim.claimId, '--evidence', 'sent');
  const resume = [...args, key, '--if-revision', active.environmentRevision];
  const refreshed = call(...resume);
  assert.equal(refreshed.reused, true);
  assert.equal(refreshed.task.next.action, 'begin');
  assert.equal(refreshed.task.version, 3);
  const ref = call('handoff', key);
  put(root, '.matt/private/models.json', {});
  put(root, '.matt/sessions.json', { version: 1, roles: { spec: { model: '@second' } } });
  assert.equal(call('handoff', key, '--revision', ref.handoffRevision).roleConstraints.content, 'v1');
  assert.match(denied(...resume), /映射/);
  assert.match(denied('context', key), /映射/);
  put(root, '.matt/private/models.json', { second: 'other-model' });
  const dual = call(...resume);
  assert.equal(dual.reused, false);
  assert.deepEqual(dual.environment.reviewers.map(item => item.axes), [['standards'], ['spec']]);
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'midscene' } });
  assert.equal(call(...args, key, '--if-revision', dual.environmentRevision).environment.plan.enabled, true);
  put(root, '.matt/workflow.json', { e2e: { enabled: 'bad' } });
  assert.match(denied(...resume), /e2e.enabled/);
  assert.match(denied('handoff', key), /e2e.enabled/);
});

test('待办增量保留连续版本变化、增删和阻塞；换会话、旧修订或基线损坏返回全量', () => {
  const { path, root, call, denied } = fixture();
  const args = ['intake', '--role', 'architect', '--pending', '--session', 'chat-A'];
  const read = previous => call(...args, '--if-pending', previous.pendingRevision);
  const add = id => {
    put(join(path, '..', id), 'task.md', '沿用现有行为\n');
    call('dispatch', `backend/${id}`, ...dispatcher, '--tier', 'fast', '--return-to', 'chat', '--basis', 'ok');
  };
  add('old');
  add('active');
  const first = call(...args);
  assert.match(first.pendingRevision, /^[a-f0-9]{64}$/);
  assert.deepEqual(first.pending, call('pending'));
  assert.deepEqual(read(first).pendingDelta, { added: [], updated: [], removed: [] });
  call('follow', 'backend/active', '--return-to', 'other');
  add('new');
  call('cancel', 'backend/old', '--at', '2', '--evidence', 'never sent');
  call('checkpoint', 'old', '--apply');
  const next = read(first);
  assert.equal(next.pending, undefined);
  assert.deepEqual(next.pendingDelta.removed, ['old']);
  assert.deepEqual(next.pendingDelta.updated.map(item => item.id), ['active']);
  assert.deepEqual(next.pendingDelta.added.map(item => item.id), ['new']);
  const full = call('pending');
  assert.deepEqual(read(first).pending, full);
  assert.deepEqual(call(...args.slice(0, -1), 'chat-B', '--if-pending', next.pendingRevision).pending, full);
  const current = call(...args);
  put(root, '.matt/private/pending-architect.json', '{}');
  assert.deepEqual(read(current).pending, full);
  put(join(path, '..', 'new'), 'task.md', 'Pending: P1 | 上游 | 联调 | 真实版本 | 复验\n');
  call('checkpoint', 'new', '--apply');
  assert.deepEqual(read(current).pendingDelta.updated[0].waitingFor, ['上游']);
  assert.match(denied('intake', '--role', 'architect', '--if-pending', first.pendingRevision), /pending/);
});

test('只读筛选任务和历史，按本键版本取增量，不隐藏跨范围依赖', () => {
  const { root, call, denied } = fixture();
  const key = 'backend/orders/T01';
  const basis = ['--basis', 'S1', '--return-to', 'chat'];
  const claim = call('dispatch', key, ...approval, ...dispatcher, '--integration', 'frontend/other');
  call('start', key, '--actor', 'api', '--at', '2', '--claim-id', claim.claimId);
  call('progress', key, '--actor', 'api', '--at', '3', '--stage', 'test', '--evidence', 'suite');
  call('progress', key, '--actor', 'api', '--at', '4', '--stage', 'review', '--evidence', 'reports');
  call('approve', 'frontend/orders', ...basis);
  call('cancel', 'frontend/orders', '--at', '1', '--evidence', 'not started');
  call('approve', 'backend/orders-old', ...basis);
  const before = get(root, '.matt/private/tasks.json');
  assert.equal(call('list').length, 3);
  const rows = call('list', '--brief', '--requirement', 'orders', '--role', 'backend', '--active');
  assert.deepEqual(rows.map(row => row.key), [key]);
  assert.deepEqual(rows[0].integrationBlockedBy, ['frontend/other']);
  assert.deepEqual(call('list', '--status', 'canceled').map(row => row.key), ['frontend/orders']);
  assert.equal(call('list', '--active').length, 2);
  assert.equal(call('list', '--requirement', 'orders').length, 2);
  assert.equal(call('history', 'orders').length, 7);
  const events = call('history', 'orders', '--task', 'backend/orders/T001', '--since-version', '3');
  assert.deepEqual(events.map(event => event.version), [4, 5]);
  assert.deepEqual(call('history', 'orders', '--stage', 'review'), [events[1]]);
  assert.deepEqual(call('history', 'orders', '--since-version', '5'), []);
  assert.match(denied('history', 'orders', '--task', 'backend/orders-old'), /不属于/);
  assert.match(denied('history', 'orders', '--since-version', '2.5'), /since-version/);
  assert.match(denied('history', 'orders', '--stage', 'typo'), /stage/);
  assert.match(denied('list', '--role', 'qa'), /role/);
  assert.match(denied('list', '--status', 'typo'), /status/);
  assert.equal(get(root, '.matt/private/tasks.json'), before);
});

test('轻量和普通单只更新自动进度时保持交接修订，手改规格或受管块不能沿用', () => {
  const { path, call, denied } = fixture();
  for (const tier of ['fast', 'standard']) {
    const dir = join(path, '..', tier);
    const key = `frontend/${tier}`;
    const card = `沿用现有行为\nS1 保留原权限\n## 分端职责\n| 键 | 场景 |\n|---|---|\n| ${key} | S1 |\n`;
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

test('存档预览合并同版汇总，预览后任务或文档变化须重新确认', () => {
  const { path, pack, call, denied } = fixture();
  pack(path);
  const key = 'backend/排班';
  call('dispatch', key, ...dispatcher, ...approval);
  const preview = () => call('checkpoint', '排班', '--brief');
  const apply = revision => ['checkpoint', '排班', '--apply', '--brief', '--if-revision', revision];
  const first = preview();
  const report = call('finalize', '排班', '--brief');
  assert.deepEqual(first.tasks, report.tasks);
  assert.deepEqual(first.progress, report.progress);
  assert.match(first.previewRevision, /^[a-f0-9]{64}$/);
  assert.equal(first.previewRevision, preview().previewRevision);
  call('follow', key, '--return-to', 'other');
  assert.match(denied(...apply(first.previewRevision)), /预览/);
  assert.equal(existsSync(join(path, 'delivery.md')), false);
  const second = preview();
  put(path, 'backend.md', 'S1 更新实现约束');
  assert.match(denied(...apply(second.previewRevision)), /预览/);
  const edited = preview();
  put(path, 'delivery.md', '额外的交付证据');
  assert.match(denied(...apply(edited.previewRevision)), /预览/);
  assert.equal(get(path, 'delivery.md'), '额外的交付证据');
  const latest = preview();
  assert.equal(call(...apply(latest.previewRevision)).readBack, true);
  assert.ok(get(path, 'delivery.md').includes(latest.content));
  assert.match(denied('checkpoint', '排班', '--if-revision', latest.previewRevision), /apply/);
});

test('草案按场景与接单端表去重，正式检查缺验收用例时保留实际分配', () => {
  const { root, path, template, call, denied } = fixture();
  const scenes = Array.from({ length: 9 }, (_, index) => `S${index + 1}`);
  const rows = scenes.map(scene => `| ${scene} | 成员 | 领取 | 已领取 |`).join('\n');
  put(path, 'shared.md', template('shared', rows) + '\n## 调查线索\n| S8 | 历史参考 |\n沿用现有行为\n');
  put(path, 'task.md', template('task', `| frontend | ${scenes.join(' ')} | 前端 |\n| backend | S8 | 后端 |`));
  put(path, 'frontend.md', 'S1–S9\n\n## 调查线索\n| S8 | 页面行为 |');
  put(path, 'backend.md', 'S8');
  const report = JSON.parse(denied('check', '排班', '--lean'));
  assert.deepEqual(report.uncovered, []);
  assert.equal(report.issues.length, 1);
  assert.match(report.issues[0], /acceptance\.md/);
  assert.deepEqual(report.packages[0].roleScenes.frontend, scenes);
  const draft = call('check', '排班', '--draft', '--lean');
  assert.equal(draft.stage, 'draft');
  assert.equal(draft.totalScenes, 9);
  assert.deepEqual(draft.roleCounts, { frontend: 9, backend: 1 });
  assert.deepEqual(draft.packages[0].roleScenes, { frontend: scenes, backend: ['S8'] });
  assert.equal(draft.packages[0].sceneCases, undefined);
  assert.equal(draft.packages[0].scope, undefined);
  assert.equal(draft.coverageRevision, undefined);
  assert.match(denied('check', '排班', '--draft', '--session', 'matt'), /--draft/);
  assert.match(denied('dispatch', 'frontend/排班', ...approval, ...dispatcher), /acceptance\.md/);
  assert.equal(existsSync(join(root, '.matt/private/tasks.json')), false);
  put(path, 'acceptance.md', template('acceptance', '| C1 | S8 | 成员 | 领取 | 可见 |'));
  assert.deepEqual(call('check', '排班', '--draft', '--lean'), draft);
  const incomplete = JSON.parse(denied('check', '排班', '--session', 'matt'));
  assert.match(incomplete.issues[0], /缺少验收用例/);
  assert.deepEqual(incomplete.uncovered, []);
  assert.equal(incomplete.coverageRevision, undefined);
  put(path, 'acceptance.md', template('acceptance', `| C1 | ${scenes.join(' ')} | 成员 | 领取 | 可见 |`));
  assert.equal(call('check', '排班').packages[0].mapping.length, 9);
});

test('草案仍检查真实遗漏、分端文件、依赖和拆分确认', () => {
  const { path, shared, card, call, denied, template } = fixture();
  const check = ['check', '排班', '--draft'];
  put(path, 'task.md', card);
  const partial = JSON.parse(denied(...check));
  assert.match(partial.issues[0], /backend\.md/);
  assert.equal(partial.mappingIncomplete, true);
  assert.deepEqual(partial.uncovered, []);
  put(path, 'backend.md', 'S1');
  put(path, 'task.md', card + '\nDependency: backend integration roster\n');
  assert.match(denied(...check), /architecture\.md/);
  put(path, 'architecture.md', '| 能力 ID | 提供方 | 状态 | 版本与证据 |\n|---|---|---|---|\n| roster | 目录 | missing | 待补 |');
  assert.equal(call(...check).packages[0].inputs[0].ready, false);
  put(path, 'shared.md', shared.replace('进入我的排班 |', '进入我的排班 |\n| S2 | 主管 | 分配 | 已分配 |'));
  assert.deepEqual(JSON.parse(denied(...check)).uncovered, ['S2']);
  put(path, 'tasks.md', template('tasks', proposalRows(2)));
  assert.match(denied(...check), /拆分预案/);
});

test('旧完整单无需补拆分预审，仍检查所有场景、角色与用例，分包批准只约束本包', () => {
  const { root, path, shared, cases, pack, call, denied } = fixture();
  const key = 'backend/排班/T01';
  const first = join(path, 'task1-领取');
  pack(first);
  put(path, 'shared.md', shared.replace('Split: v1', '').replace('进入我的排班 |', '进入我的排班 |\n| S2 | 主管 | 分配 | 已分配 |'));
  assert.equal(call('split', '排班').status, 'legacy');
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

test('规格体检只读报告临时文件、旧草案、过程记录、重复段落和失效引用，不阻塞正常交接', () => {
  const { root, path, pack, call, start } = fixture();
  pack(path);
  put(path, 'design/api.yaml', 'schema');
  put(path, 'delivery-sql/01.sql', 'select 1;');
  put(path, 'api.md', 'API-Revision: v1\nAPI-File: design/api.yaml');
  put(path, 'delivery.md', '[SQL](delivery-sql/01.sql)\n');
  const paragraph = '同一业务事实只记录在原实施说明，其他文档按场景编号引用。'.repeat(3);
  put(path, 'backend.md', `# 后端草案\n${paragraph}\n`);
  assert.deepEqual(call('audit', '排班').warnings, []);
  start('backend/排班');
  const ledger = get(root, '.matt/private/tasks.json');
  put(path, 'quality-inquiry.md', '临时正文');
  put(path, 'delivery-sql/notes.md', '不应在此');
  const content = `## 0692e71 复审输入\n${paragraph}\n[缺失](missing.md)\n\`[示例](ignored.md)\`\n`;
  put(path, 'delivery.md', content);
  const { warnings } = call('audit', '排班');
  assert.deepEqual(warnings.map(item => item.code).sort(), ['duplicate-text', 'invalid-reference', 'process-log', 'stale-draft', 'unexpected-entry', 'unexpected-entry']);
  assert.equal(warnings.find(item => item.code === 'invalid-reference').line, 3);
  assert.deepEqual(call('check', '排班', '--lean').warnings, warnings);
  assert.deepEqual(call('checkpoint', '排班', '--brief').warnings, warnings);
  assert.equal(get(path, 'delivery.md'), content);
  assert.equal(get(path, 'quality-inquiry.md'), '临时正文');
  assert.equal(get(root, '.matt/private/tasks.json'), ledger);
  put(path, 'task1-领取/task.md', '[规则](../shared.md)');
  put(path, 'task1-领取/delivery-sql/02.sql', 'select 2;');
  put(path, 'task1-领取/quality-corrections.md', '修订指令');
  const extra = call('audit', '排班').warnings.filter(item => item.file.startsWith('task1-'));
  assert.deepEqual(extra.map(item => item.file), ['task1-领取/quality-corrections.md']);
});

test('审查和返修过程仅进私有历史，检查点不因过程变化追加交付里程碑', () => {
  const { path, pack, call, start } = fixture();
  const key = 'backend/排班';
  pack(path);
  start(key);
  const save = () => call('checkpoint', '排班', '--apply');
  save();
  call('progress', key, '--actor', key, '--at', '3', '--stage', 'review', '--revision', 'patch-a', '--blocker', 'R01', '--evidence', 'private-review');
  save();
  call('hold', key, '--at', '4', '--reason', 'rework', '--evidence', 'private-stop');
  save();
  assert.doesNotMatch(get(path, 'delivery.md'), /private-review|private-stop|patch-a|R01|^- \d{4}-/m);
  assert.match(JSON.stringify(call('history', '排班')), /private-review/);
});

test('同会话覆盖复核仍列出每个未就绪依赖，正文、引用或结构变化返回完整结果', () => {
  const { path, shared, card, pack, call, denied } = fixture();
  pack(path, card + '\nDependency: backend development roster contract\n');
  put(path, 'architecture.md', '| 能力 ID | 提供方 | 状态 | 版本与证据 |\n|---|---|---|---|\n| roster | 目录 | missing | 待补 |');
  put(path, 'api.md', 'API-Revision: 1\nAPI-File: design/orders.yaml\n');
  put(path, 'design/orders.yaml', 'v1');
  const check = ['check', '排班', '--session', 'first'];
  const first = call(...check);
  assert.deepEqual(first.packages, call('check', '排班').packages);
  assert.match(first.coverageRevision, /^[a-f0-9]{64}$/);
  const reuse = ['--if-revision', first.coverageRevision];
  const summary = call(...check, ...reuse);
  assert.equal(summary.brief, true);
  assert.equal(summary.totalScenes, 1);
  assert.equal(summary.assignedScenes, 1);
  assert.equal(summary.packages, undefined);
  assert.deepEqual(summary.blocked.map(input => [input.key, input.phase, input.status]),
    [['backend/排班', 'development', 'missing'], ['backend/排班', 'integration', 'missing']]);
  assert.deepEqual(call('check', '排班', '--session', 'other', ...reuse).packages, first.packages);
  assert.match(denied('check', '排班', ...reuse), /session/);
  for (const name of ['shared.md', 'backend.md', 'task.md', 'architecture.md', 'acceptance.md', 'api.md', 'design/orders.yaml']) {
    const original = get(path, name);
    put(path, name, original + '\n变更规则');
    assert.equal(call(...check, ...reuse).packages.length, 1, name);
    put(path, name, original);
  }
  put(path, 'shared.md', shared.replace('进入我的排班 |', '进入我的排班 |\n| S2 | 主管 | 分配 | 已分配 |'));
  const failed = JSON.parse(denied(...check, ...reuse));
  assert.deepEqual(failed.uncovered, ['S2']);
  assert.equal(failed.packages.length, 1);
  assert.ok(failed.issues.length);
});

test('契约附件待补时不复用覆盖结论，仍可存档阻塞；补齐后旧预览失效', () => {
  const { path, pack, call, denied } = fixture();
  pack(path);
  put(path, 'api.md', 'API-Revision: 1\nAPI-File: design/missing.yaml\n');
  put(path, 'delivery.md', 'Pending: P1 | - | 补附件 | 提供契约 | 核对契约\n');
  const report = call('check', '排班', '--session', 'matt');
  assert.match(report.reuseIssue, /missing.yaml/);
  assert.equal(report.coverageRevision, undefined);
  const preview = () => call('checkpoint', '排班', '--brief');
  const apply = revision => ['checkpoint', '排班', '--apply', '--brief', '--if-revision', revision];
  const draft = preview();
  assert.equal(draft.progress.phase, '待解阻');
  assert.match(draft.progress.snapshotIssues[0], /missing.yaml/);
  assert.equal(call(...apply(draft.previewRevision)).readBack, true);
  const saved = preview();
  put(path, 'design/missing.yaml', 'v1');
  assert.match(denied(...apply(saved.previewRevision)), /预览/);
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
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'midscene' } });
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

test('前端契约回执按本端场景逐项举证，未确认不能直接取 T3 派审指令', () => {
  const { path, template, pack, start, call, denied } = fixture('--host', 't3');
  const backend = 'backend/排班', frontend = 'frontend/排班';
  put(path, 'shared.md', template('shared', '| S1 | 成员 | 领取 | 领取成功 |\n| S2 | 成员 | 切换页签 | 展示详情 |\n| S3 | 系统 | 留痕 | 记录操作 |'));
  pack(path, template('task', '| backend | S1 S3 | 后端 |\n| frontend | S1 S2 | 前端 |'));
  put(path, 'acceptance.md', template('acceptance', '| C1 | S1 S2 S3 | 成员 | 领取并切换页签 | 可见且有记录 |'));
  put(path, 'frontend.md', 'S1 领取，S2 切换页签');
  put(path, 'api.md', 'API-Revision: v1\nPOST /claim 返回 shiftId 和详情');
  const contract = start(backend).readiness.contract.digest;
  call('progress', backend, '--actor', backend, '--at', '3', '--contract', contract, '--evidence', 'api.md v1');
  start(frontend);
  const { next } = call('context', frontend, '--brief', '--guide');
  assert.match(next.hint, /编码前.*页面操作.*依据.*S1、S2/);
  assert.deepEqual(next.requires, ['evidence']);
  const review = ['handoff', frontend, '--revision', call('handoff', frontend).handoffRevision, '--for', 'review'];
  const confirm = [...next.args, '--evidence'];
  const claim = 'S1 | 领取 | POST /claim 返回 shiftId，可定位排班';
  const tabs = 'S2 | 切换页签 | 本地展示已返回的详情，无额外请求';
  assert.match(denied(...confirm, '接口已确认'), /场景ID.*页面操作.*依据/);
  assert.match(denied(...confirm, 'S1 | 领取 | —'), /接口字段或行为依据/);
  assert.match(denied(...confirm, claim), /缺少.*S2/);
  assert.match(denied(...confirm, `${claim}\n${claim}`), /重复.*S1/);
  assert.match(denied(...confirm, `${claim}\n${tabs}\nS3 | 留痕 | 后端记录`), /非本端场景.*S3/);
  assert.match(denied(...review), /progress --contract/);
  const evidence = `${tabs}\r\n${claim}`;
  const intake = ['intake', frontend, '--revision', review[3], '--lean', '--session', 'engineer', '--delta'];
  const first = call(...intake);
  assert.equal(first.task.readiness.contract.current, false);
  call(...confirm, evidence);
  const refreshed = call(...intake, '--if-revision', first.environmentRevision, '--if-task', first.taskRevision);
  assert.equal(refreshed.taskReused, true);
  assert.equal(refreshed.task.lastReceipt.evidence, evidence);
  assert.deepEqual({ ...first.task.readiness, ...refreshed.task.readiness }, call(...intake).task.readiness);
  assert.equal(call('context', frontend).readiness.contract.current, true);
  assert.equal(call('history', '排班', '--task', frontend).at(-1).evidence, evidence);
  assert.match(call(...review).instruction, /Spec.*独立核实页面交互/);
});

test('同包双端按当前契约及本地引用交接，禁止漏确认或沿用过期摘要', () => {
  const { path, card, pack, call, denied, start } = fixture();
  const backend = 'backend/排班', frontend = 'frontend/排班';
  pack(path, card.replace('| backend |', '| frontend | S1 | [前端](frontend.md) |\n| backend |'));
  put(path, 'frontend.md', 'S1 领取');
  const context = key => call('context', key);
  const send = (key, version, hash) => ['progress', key, '--actor', key, '--at', String(version), '--contract', hash, '--evidence',
    key === frontend ? `S1 | 成员领取 | design/api.yaml 定义 ${version === 3 ? 'claim' : 'claimSeat'} 操作` : 'design/api.yaml'];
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
  assert.match(denied(...send(frontend, 4, next).slice(0, -1), 'checked'), /页面操作/);
  call(...send(frontend, 4, next));
  call(...complete(backend, 5));
  call(...complete(frontend, 5));
  assert.equal(context(backend).next.action, 'verify');
  put(path, 'api.md', 'API-Revision: v2\nAPI-File: design/api.yaml');
  assert.match(context(frontend).integrationIssue, /契约已失效/);
  for (const key of [frontend, backend]) assert.equal(context(key).next.action, 'resolve-scope');
});

function publishedPair() {
  const setup = fixture();
  const { path, card, pack, call, start } = setup;
  const backend = 'backend/排班', frontend = 'frontend/排班';
  pack(path, card.replace('| backend |', '| frontend | S1 | [前端](frontend.md) |\n| backend |'));
  put(path, 'frontend.md', 'S1 领取');
  put(path, 'api.md', 'API-Revision: v1\nPOST /claim');
  const contract = start(backend).readiness.contract.digest;
  call('progress', backend, '--actor', backend, '--at', '3', '--contract', contract, '--evidence', 'api.md');
  return { ...setup, backend, frontend, contract };
}

test('架构师预先批准接口契约后，前端可不等后端实现完成并行开工', () => {
  const { path, card, pack, call, start } = fixture();
  const backend = 'backend/排班', frontend = 'frontend/排班';
  pack(path, card.replace('| backend |', '| frontend | S1 | [前端](frontend.md) |\n| backend |'));
  put(path, 'frontend.md', 'S1 领取');
  put(path, 'api.md', 'API-Approved: yes\nAPI-Revision: v1\nPOST /claim');
  const backendTask = start(backend);
  assert.equal(backendTask.readiness.contract.approved, true);
  assert.equal(backendTask.readiness.contract.published, true);
  const frontendClaim = call('dispatch', frontend, ...approval, ...dispatcher);
  const frontendTask = call('start', frontend, '--actor', frontend, '--at', String(frontendClaim.version), '--claim-id', frontendClaim.claimId);
  assert.equal(frontendTask.status, 'working');
  assert.equal(call('context', frontend).next.action, 'confirm-contract');
});

test('后端审查三轮暂停不阻塞同版前端开工、复审和交付，组合验收仍等双端交付', () => {
  const { root, call, denied, backend, frontend, contract } = publishedPair();
  const block = (key, version) => call('progress', key, '--actor', key, '--at', String(version), '--stage', 'review',
    '--revision', `patch-${version}`, '--blocker', 'R01', '--evidence', 'review report');
  block(backend, 4);
  block(backend, 5);
  assert.equal(block(backend, 6).status, 'held');
  const claim = call('dispatch', frontend, ...approval, ...dispatcher);
  call('start', frontend, '--actor', frontend, '--at', '2', '--claim-id', claim.claimId);
  const checkout = join(root, 'ui');
  const base = run(checkout, 'git', ['rev-parse', 'HEAD']).trim();
  const prepare = ['prepare', frontend, '--for', 'review', '--revision', claim.handoffRevision, '--checkout', checkout,
    '--base', base, '--scope', 'S1', '--tests', 'UI', '--input', 'patch'];
  assert.match(denied(...prepare), /progress --contract/);
  call('progress', frontend, '--actor', frontend, '--at', '3', '--contract', contract, '--evidence', 'S1 | 领取 | POST /claim 提交领取');
  block(frontend, 4);
  assert.deepEqual(call(...prepare).review.blockers, ['R01']);
  const delivered = call('complete', frontend, '--actor', frontend, '--at', '5', ...reviews, '--resolved', 'R01');
  assert.equal(delivered.next.action, 'wait-integration');
  const state = call('context', frontend);
  assert.deepEqual(state.integrationBlockedBy, [backend]);
  assert.match(denied('verify', frontend, ...dispatcher, '--at', '6', '--candidate', state.candidate, '--result', 'passed', '--evidence', 'UI'), /依赖未就绪/);
  const resumed = call('dispatch', backend, ...approval, ...dispatcher, '--at', '7', '--review-extension', 'user approved');
  assert.equal(call('context', frontend).readiness.contract.current, true);
  call('start', backend, '--actor', backend, '--at', '9', '--claim-id', resumed.claimId);
  call('complete', backend, '--actor', backend, '--at', '10', ...reviews, '--resolved', 'R01');
  assert.equal(call('context', frontend).next.action, 'verify');
});

test('普通返修保留契约，仅后端可按原摘要撤回，重新批准不能代替重新发布', () => {
  const { root, call, denied, start, backend, frontend, contract } = publishedPair();
  assert.match(run(root, process.execPath, ['.matt/runtime/tasks.mjs', 'hold', '--help']), /--withdraw-contract .*摘要/);
  start(frontend);
  call('progress', frontend, '--actor', frontend, '--at', '3', '--contract', contract, '--evidence', 'S1 | 领取 | POST /claim 提交领取');
  const hold = ['--at', '4', '--reason', 'rework', '--evidence', 'review'];
  assert.match(denied('hold', frontend, ...hold, '--withdraw-contract', contract), /仅可撤回后端/);
  assert.match(denied('hold', backend, ...hold, '--withdraw-contract', 'wrong'), /契约摘要/);
  call('hold', backend, ...hold);
  assert.equal(call('context', frontend).next.action, 'complete');
  call('hold', backend, '--at', '5', '--withdraw-contract', contract, '--evidence', 'API needs redesign');
  assert.match(denied('handoff', frontend), /等待后端/);
  const claim = call('dispatch', backend, ...approval, ...dispatcher, '--at', '6');
  call('start', backend, '--actor', backend, '--at', '8', '--claim-id', claim.claimId);
  assert.match(denied('complete', frontend, '--actor', frontend, '--at', '4', ...reviews), /等待 Backend/);
  call('progress', backend, '--actor', backend, '--at', '9', '--contract', contract, '--evidence', 'API restored');
  assert.equal(call('context', frontend).next.action, 'complete');
  call('cancel', backend, '--at', '10', '--evidence', 'stopped');
  assert.equal(call('context', frontend).next.action, 'wait-contract');
});

test('批准范围变化即使契约正文未变也必须重新发布', () => {
  const { path, cases, call, denied, backend, frontend } = publishedPair();
  call('hold', backend, '--at', '4', '--evidence', 'new scope');
  put(path, 'acceptance.md', cases.replace('可见', '仅本人可见'));
  const claim = call('dispatch', backend, ...approval, ...dispatcher, '--at', '5');
  const active = call('start', backend, '--actor', backend, '--at', '7', '--claim-id', claim.claimId);
  assert.equal(active.next.action, 'publish-contract');
  assert.match(denied('dispatch', frontend, ...approval, ...dispatcher), /等待 Backend/);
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

test('阶段存档后按同事提供的能力查找待办，核实后分批接入，真实联调前禁止验收', () => {
  const { root, path, card, pack, call, denied } = fixture();
  const key = 'backend/排班';
  pack(path, card + '\nDependency: backend integration roster\nDependency: backend integration audit\n');
  const update = (roster, audit) => put(path, 'architecture.md', `| 能力 ID | 提供方 | 状态 | 版本与证据 |\n|---|---|---|---|\n| roster | 名册组 | ${roster} | 接口 v2 |\n| audit | 轨迹组 | ${audit} | 审计 v1 |`);
  update('reported', 'missing');
  const first = `Pending: D01 | 名册 | 领取人替身 | 名册 v2 可用 | 对接名单 | ${key} | roster | connect | C1`;
  const second = `Pending: D02 | - | 记录轨迹 | 审计可写 | 开发审计 | ${key} | audit | develop | C1`;
  const notes = (...lines) => put(path, 'delivery.md', lines.join('\n') + '\n' + (get(path, 'delivery.md').match(/<!-- matt:progress [\s\S]*?<!-- \/matt:progress -->/)?.[0] ?? ''));
  put(path, 'delivery.md', `${first}\n${second}\n`);
  const dispatch = ['dispatch', key, ...approval, ...dispatcher, '--scope', '领取流程，入口关闭', '--defer', 'D01'];
  assert.match(denied(...dispatch, '--defer', 'other'), /延期事项/);
  const claim = call(...dispatch, '--defer', 'D02');
  const start = (actor, claim) => call('start', key, '--at', String(claim.version), '--actor', actor, '--claim-id', claim.claimId);
  start('dev', claim);
  const review = call('context', key, '--view', 'review');
  assert.equal(review.stagePlan.deferred.length, 2);
  assert.match(review.reviewInstruction, /获批.*延期/);
  const complete = (actor, at) => call('complete', key, '--actor', actor, '--at', at, ...reviews.map(value => value === 'patch' ? `patch-${at}` : value));
  const park = (actor, at) => call('park', key, '--actor', actor, '--at', at, '--source', 'api feature branch', '--limits', '入口关闭、未写库', '--evidence', 'stopped');
  assert.equal(complete('dev', '3').next.action, 'park');
  assert.match(denied('dispatch', 'backend/downstream', ...approval, ...dispatcher, '--needs', key), /开发依赖/);
  park('dev', '4');
  const takeover = (actor, at, item) => ['takeover', key, '--actor', actor, '--at', at, '--return-to', 'new-chat', '--basis', 'user approved', '--evidence', 'confirmed contract and checkout', '--item', item];
  assert.match(denied(...takeover('new', '5', 'D01')), /checkpoint/);
  const checkpoint = () => call('checkpoint', '排班', '--apply', '--if-revision', call('checkpoint', '排班').previewRevision);
  assert.equal(checkpoint().progress.phase, '阶段交付，待外部依赖接入');
  const ledger = get(root, '.matt/private/tasks.json');
  notes(second);
  assert.match(denied(...takeover('new', '5', 'D01')), /延期事项 D01/);
  assert.match(call('discover', '--query', '名册')[0].pending[0].issue, /记录缺失/);
  notes(first, second);
  const found = call('discover', '--query', '名册组');
  assert.equal(found[0].pending[0].key, 'D01');
  assert.equal(found[0].inputs[0].status, 'reported');
  assert.equal(call('resume', '排班', '--brief').tasks[0].parked.revision, 'patch-3');
  assert.match(denied(...takeover('new', '5', 'D01')), /可对接版本/);
  assert.equal(get(root, '.matt/private/tasks.json'), ledger);
  update('ready', 'missing');
  const resumed = call(...takeover('new', '5', 'D01'));
  assert.deepEqual(resumed.stagePlan.deferred.map(item => item.key), ['D02']);
  assert.equal(resumed.stagePlan.number, 2);
  start('new', call('claim', key, '--at', '6', '--actor', 'new'));
  assert.equal(call('finalize', '排班').progress.phase, '外部依赖接入中');
  assert.match(denied('complete', key, '--actor', 'new', '--at', '8', ...reviews.map(value => value === 'patch' ? 'patch-3' : value)), /新候选/);
  notes(second);
  complete('new', '8');
  park('new', '9');
  checkpoint();
  update('verified', 'verified');
  call(...takeover('last', '10', 'D02'));
  start('last', call('claim', key, '--at', '11', '--actor', 'last'));
  complete('last', '13');
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'midscene' } });
  const verify = ['verify', key, '--actor', 'last', '--at', '14', '--result', 'passed', '--candidate', call('context', key).candidate, '--evidence', 'real'];
  assert.match(denied(...verify), /Pending/);
  notes('Integration: C1 | mock | 替身');
  assert.match(denied(...verify), /真实联调/);
  notes();
  assert.match(denied(...verify), /缺少 C1/);
  notes('Integration: C1 | real | 真实版本通过');
  call(...verify);
  const report = call('finalize', '排班');
  assert.equal(report.metrics.reworks, 0);
  assert.equal(report.progress.phase, '已验收');
  notes();
  assert.equal(call('finalize', '排班').progress.phase, '待真实联调');
});

test('等待期间契约换版后只允许新会话接手核对，不按旧批准开工', () => {
  const { path, call, denied, backend } = publishedPair();
  put(path, 'delivery.md', 'Pending: P01 | - | 真实联调 | 目录已部署 | 读回 C1\n');
  call('complete', backend, '--actor', backend, '--at', '4', ...reviews);
  call('park', backend, '--actor', backend, '--at', '5', '--source', 'api branch', '--limits', 'off', '--evidence', 'stopped');
  call('checkpoint', '排班', '--apply');
  put(path, 'api.md', 'API-Revision: v2\nPOST /claimSeat');
  const take = ['takeover', backend, '--actor', 'new', '--at', '6', '--return-to', 'new', '--basis', 'approved', '--evidence', 'v2'];
  assert.match(denied(...take, '--item', 'P01'), /范围或契约/);
  const held = call(...take);
  assert.equal(held.status, 'held');
  assert.equal(held.owner, 'new');
  assert.match(denied('claim', backend, '--actor', 'new', '--at', '7'), /暂停/);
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
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'midscene' } });
  assert.equal(call('resume', '排班').steps[0].action, 'verify');
  assert.deepEqual(call('finalize', '名册').progress.reminders, []);
  put(path, 'delivery.md', saved.replace('<!-- /matt:progress -->', ''));
  assert.match(denied('checkpoint', '排班', '--apply'), /标记/);
  assert.match(call('finalize', '排班').progress.issue, /标记/);
});
