import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { source } from '../src/release.mjs';
import { get, put, repo, run, snapshot, temp } from './helpers.mjs';
import { caseInputs } from '../templates/runtime/t3-e2e.mjs';
import { taskDocuments } from '../templates/runtime/task-spec.mjs';

function fixture() {
  const root = temp('t3-');
  const ui = repo(root, 'ui', true);
  snapshot(ui);
  snapshot(repo(root, 'api', false));
  const base = run(ui, 'git', ['rev-parse', 'HEAD']).trim();
  const install = (args, status) => run(root, process.execPath, [join(source, 'bin/matt.mjs'), ...args], status);
  const invoke = (file, args, status) => run(root, process.execPath, [`.matt/runtime/${file}.mjs`, ...args], status);
  const call = (...args) => JSON.parse(invoke('tasks', args));
  const denied = (...args) => invoke('tasks', args, 1);
  const key = 'frontend/filters';
  const claim = (tier = 'fast') => call('dispatch', key, '--actor', 'main', '--basis', 'approved', '--tier', tier, '--return-to', 'main', '--brief', '--guide');
  const prepare = state => ['prepare', key, '--revision', state.handoffRevision, '--checkout', ui, '--base', base, '--scope', 'filters', '--tests', 'suite', '--for'];
  return { root, ui, base, install, invoke, call, denied, key, claim, prepare };
}

const init = ['init', '--host', 't3'];
const owner = ['--actor', 'main', '--brief'];
const evidence = ['--revision', 'patch', '--tests', 'suite', '--spec', 'S1', '--standards', 'ok', '--evidence', 'tested'];

test('T3 安装同步：预览、缺失项目、分端回读、失败续跑、升级去重和冲突保护', () => {
  const { root, ui, install } = fixture();
  const api = join(root, 'api');
  const mapping = '.matt/private/t3-projects.json';
  const input = { complete: true, cli: process.execPath, projects: [{ id: 'parent', workspaceRoot: root }], servers: { parent: null } };
  function sync(args, status = 0) {
    const result = spawnSync(process.execPath, [join(source, 'bin/matt.mjs'), ...args, '--t3-sync'],
      { cwd: root, encoding: 'utf8', input: JSON.stringify(input) });
    assert.equal(result.status, status, result.stderr + result.stdout);
    if (status) return result.stderr;
    return JSON.parse(result.stdout.match(/^t3-sync=(.+)$/m)[1]);
  }
  assert.match(install(init), /t3-sync=pending/);
  assert.match(sync(['init', '--host', 'generic'], 1), /仅用于 T3/);
  input.complete = false;
  assert.match(sync(init, 1), /完整分页/);
  input.complete = true;
  const preview = sync(init);
  assert.equal(preview.status, 'needs-projects');
  assert.deepEqual(preview.worktreeHooks.map(hook => [hook.role, hook.status]), [['frontend', 'needs-project'], ['backend', 'needs-project']]);
  assert.deepEqual(preview.create, [ui, api].map(workspaceRoot => ({ title: workspaceRoot === ui ? 'ui' : 'api', workspaceRoot, createWorkspaceRootIfMissing: false })));
  assert.equal(existsSync(join(root, '.matt')), false);
  assert.match(sync([...init, '--apply'], 1), /t3_project_create/);
  input.projects.push({ id: 'front', workspaceRoot: ui }, { id: 'back', workspaceRoot: api });
  assert.match(sync(init, 1), /缺少 frontend/);
  input.servers = { parent: { servers: {} }, front: { servers: {} }, back: { servers: {} } };
  input.projects.push({ id: 'another', workspaceRoot: ui });
  assert.match(sync(init, 1), /唯一/);
  input.projects.pop();
  const setup = sync([...init, '--apply']);
  assert.equal(setup.status, 'needs-registration');
  assert.ok(setup.worktreeHooks.every(hook => hook.status === 'unverified'));
  const entry = join(root, '.matt/runtime/worktree-setup.mjs');
  assert.ok(existsSync(entry));
  const [, front, back] = input.projects;
  if (process.platform === 'win32') front.workspaceRoot = ui.replace(/^[A-Z]:/, drive => drive.toLowerCase());
  front.scripts = [{ id: 'start', command: 'private-start', runOnWorktreeCreate: false }];
  back.scripts = [];
  const hooks = sync(['update']).worktreeHooks;
  assert.deepEqual(hooks.map(hook => [hook.projectId, hook.status, hook.script.command]), [
    ['front', 'available', `node "${entry}" frontend`], ['back', 'available', `node "${entry}" backend`],
  ]);
  assert.ok(hooks.every(hook => hook.script.runOnWorktreeCreate && hook.script.async === false));
  assert.ok(!JSON.stringify(hooks).includes('private-start'));
  front.scripts.push(hooks[0].script);
  back.scripts.push({ id: 'existing', runOnWorktreeCreate: true });
  assert.deepEqual(sync(['update']).worktreeHooks.map(hook => hook.status), ['ready', 'conflict']);
  back.scripts = [{ ...hooks[1].script, command: 'custom', runOnWorktreeCreate: false }];
  assert.equal(sync(['update']).worktreeHooks[1].status, 'conflict');
  back.scripts = [hooks[1].script];
  assert.deepEqual(setup.registrations.map(item => item.projectId), ['parent', 'front', 'back']);
  assert.equal(existsSync(join(root, mapping)), false);
  input.servers.parent = { servers: { matt_collaboration: setup.registrations[0].server } };
  const update = ['update', '--apply'];
  assert.deepEqual(sync(update).registrations, [setup.registrations[1], setup.registrations[2]]);
  assert.equal(existsSync(join(root, mapping)), false);
  input.servers.front = { servers: { matt_collaboration: setup.registrations[1].server } };
  input.servers.back = { servers: { matt_collaboration: setup.registrations[2].server } };
  assert.equal(sync(['update']).status, 'needs-mapping');
  assert.equal(sync(update).status, 'ready');
  const saved = get(root, mapping);
  assert.deepEqual(JSON.parse(saved).projects, { architect: 'parent', frontend: 'front', backend: 'back' });
  const again = sync(update);
  assert.ok(again.worktreeHooks.every(hook => hook.status === 'ready' && !hook.script));
  assert.equal(again.mappingChanged, false);
  assert.deepEqual(again.registrations, []);
  assert.deepEqual(again.unchanged, ['architect', 'frontend', 'backend']);
  const parentServer = input.servers.parent;
  input.servers.parent = null;
  assert.deepEqual(sync(['update']).registrations, [setup.registrations[0]]);
  input.servers.parent = parentServer;
  input.servers.front = { servers: { matt_collaboration: { command: 'custom' } } };
  assert.match(sync(update, 1), /同名.*不覆盖/);
  assert.equal(get(root, mapping), saved);
  input.servers.front = { servers: { matt_collaboration: setup.registrations[1].server } };
  const legacy = JSON.parse(saved);
  delete legacy.node;
  put(root, mapping, legacy);
  put(root, '.matt/private/t3-team.json', { id: 'active' });
  assert.equal(sync(update).mappingChanged, false);
  assert.deepEqual(JSON.parse(get(root, mapping)), legacy);
  put(root, '.matt/private/t3-team.json', { id: 'active', revokedAt: '2026-12-20' });
  put(root, mapping, saved);
  input.projects[1].id = 'replacement';
  input.servers.replacement = null;
  assert.deepEqual(sync(update).registrations.map(item => item.projectId), ['replacement']);
  put(root, '.matt/private/t3-team.json', { id: 'active' });
  assert.match(sync(update, 1), /撤销绑定/);
  assert.equal(get(root, mapping), saved);
});

test('E2E 用例修订只跟踪解析后的用例，不跟随评审和交付备注', () => {
  const { root } = fixture();
  run(root, process.execPath, [join(source, 'bin/matt.mjs'), ...init, '--apply']);
  const template = get(source, 'templates/spec/standard.md');
  put(root, 'spec/filters/task.md', template.replace('|---|---|---|\n', '|---|---|---|\n| S1 | 测试者查询 T-01 | 只显示一条 |\n'));
  const documents = taskDocuments(root, 'quality/filters');
  const original = caseInputs(documents, 'standard');
  const notes = get(root, 'spec/filters/task.md') + '\n## 用户评审\n批准本版\n\n## 交付记录\n版本 v1\n';
  put(root, 'spec/filters/task.md', notes);
  const withNotes = caseInputs(documents, 'standard');
  assert.equal(withNotes.revision, original.revision);
  assert.deepEqual(withNotes.cases, original.cases);
  put(root, 'spec/filters/task.md', notes.replace('只显示一条', '刷新后仍只显示一条'));
  assert.notEqual(caseInputs(documents, 'standard').revision, original.revision);
});

test('双端工程会话：四角色分阶段授权、独立审查、组合验收、诊断返修、回归及撤权', async () => {
  const { root, ui, install } = fixture();
  install([...init, '--e2e', 'on', '--apply']);
  const roots = { architect: root, frontend: ui, backend: join(root, 'api') };
  const threads = { architect: 'main', quality: 'quality-thread', frontend: 'ui-thread', backend: 'api-thread' };
  const projects = '.matt/private/projects.json';
  const proof = '.matt/private/approval.json';
  const approval = { sourceThreadId: 'main', messageId: 'msg', runId: 'decision', createdBy: 'user', type: 'user_message',
    status: 'completed', textTruncated: false, text: '行，按这个方案开工吧' };
  put(root, projects, Object.entries(roots).map(([id, workspaceRoot]) => ({ id, workspaceRoot })));
  put(root, 'fake-t3.mjs', `
    import { appendFileSync, readFileSync } from 'node:fs';
    import { basename } from 'node:path';
    if (basename(process.argv[1]) === 'thread') {
      const [command, threadId, flag] = process.argv.slice(2);
      const projects = { main: 'architect', 'quality-thread': 'architect', 'ui-thread': 'frontend', 'api-thread': 'backend' };
      const projectId = projects[threadId];
      if (!projectId || !process.argv.includes('--json') || process.argv.includes('--wait')) process.exit(1);
      const faults = JSON.parse(readFileSync(new URL('faults.json', import.meta.url)));
      if (command === 'show' && flag === '--messages') {
        const thread = { threadId, projectId, parentThreadId: null, worktreePath: null, archived: false, settled: false,
          pendingRequestCount: 0, status: 'completed', activeRunId: null, ...faults[threadId] };
        const messages = JSON.parse(readFileSync(new URL('messages.json', import.meta.url))).slice(-Number(process.argv[5]));
        console.log(JSON.stringify({ thread, messages }));
      } else if (command === 'send' && flag === '-') {
        const body = readFileSync(0, 'utf8');
        appendFileSync(new URL('sent.jsonl', import.meta.url), JSON.stringify({threadId, body}) + '\\n');
        if (faults.timeout) process.exit(1);
        console.log('{}');
      } else process.exit(1);
      process.exit(0);
    }
  `);
  put(root, 'faults.json', {});
  put(root, 'messages.json', [{ role: 'user', runId: 'decision', text: approval.text }]);
  const environment = thread => ({ ...process.env, T3CODE_THREAD_ID: thread, NODE_OPTIONS: `--import=${pathToFileURL(join(root, 'fake-t3.mjs'))}` });
  function execute(args, cwd = root, thread = 'main', input, status = 0) {
    const result = spawnSync(process.execPath, args, { cwd, input, env: environment(thread), encoding: 'utf8' });
    assert.equal(result.status, status, `${args.join(' ')}: ${result.stderr} ${result.stdout}`);
    return status ? result.stderr : result.stdout;
  }
  const cli = (file, args, status = 0) => {
    const output = execute([`.matt/runtime/${file}.mjs`, ...args], root, 'main', undefined, status);
    return status ? output : JSON.parse(output);
  };
  const team = (args, status) => cli('t3-team', args, status);
  const task = (args, status) => cli('tasks', args, status);
  const observe = (args, status = 0) => execute(['.matt/runtime/tasks.mjs', 'e2e-record', ...args], root, threads.quality, undefined, status);
  const launcher = process.platform === 'win32' ? join(root, 'T3 Code', 't3.cmd') : process.execPath;
  if (process.platform === 'win32') put(root, 'T3 Code/t3.cmd', `@echo off\r\n"${process.execPath}" %*\r\n`);
  const setup = ['setup', '--projects', projects, '--cli', launcher];
  assert.equal(team(setup).applied, false);
  assert.equal(existsSync(join(root, '.matt/private/t3-projects.json')), false);
  const { registrations } = team([...setup, '--apply']);
  assert.deepEqual(registrations.map(item => item.projectId), ['architect', 'frontend', 'backend']);
  const spec = 'spec/filters/task.md';
  const card = get(source, 'templates/spec/standard.md').split('## 分端职责')[0].trimEnd() +
    '\n| S1 | 查询 | 出现结果 |\n沿用现有行为\n## 分端职责\n| 任务键 | 场景 |\n|---|---|\n| frontend/filters | S1 |\n| backend/filters | S1 |\n';
  put(root, spec, card);
  const qualityApproval = { ...approval, messageId: 'quality-msg', runId: 'quality-decision', text: '可以' };
  put(root, proof, qualityApproval);
  const later = Array.from({ length: 110 }, () => ({ role: 'assistant', text: '进度' }));
  const designMessages = [{ role: 'assistant', text: '为 filters 创建独立 Quality 会话并设计用例，不执行 E2E，可以吗？' },
    { role: 'user', runId: 'quality-decision', text: qualityApproval.text }];
  put(root, 'messages.json', [...designMessages, ...later]);
  const design = ['--package', 'filters', '--tier', 'standard', '--proof', proof];
  assert.equal(team(['quality', ...design]).launch.projectId, 'architect');
  const attach = ['attach-quality', ...design, '--approval', 'quality-msg', '--thread'];
  assert.match(team([...attach, 'main'], 1), /独立会话/);
  assert.equal(team([...attach, threads.quality]).applied, false);
  const designId = team([...attach, threads.quality, '--apply']).id;
  put(root, 'messages.json', []);
  assert.equal(team([...attach, threads.quality, '--apply']).id, designId);
  put(root, 'messages.json', [...designMessages, { role: 'assistant', text: 'filters 用例通过后启动前后端工程会话，授权独立审查、团队通信、staging E2E、诊断和返修，可以吗？' },
    { role: 'user', runId: 'decision', text: approval.text }, ...later]);
  assert.match(team(['bind', '--proof', proof], 1), /第二阶段/);
  assert.match(mcp('quality', 'begin_acceptance', { requestId: 'early', round: 'none', environment: 'staging', deployment: 'none', evidence: 'none' }), /尚未授权/);
  const useCases = success('quality', 'report_cases_ready', { requestId: 'cases', evidence: 'S1' });
  assert.equal(useCases.status, 'submitted');
  assert.deepEqual(team(['status']).cases.ids, ['S1']);
  assert.equal(mcp('architect', 'get_context', { requestId: 'cases' }).incoming.event, 'report_cases_ready');
  put(root, proof, approval);
  const bind = ['bind', '--proof', proof, '--environment', 'staging', '--reviews', '--repairs'];
  for (const role of ['frontend', 'backend']) {
    const key = `${role}/filters`;
    const state = task(['dispatch', key, ...owner, '--tier', 'standard', '--basis', 'R2 t3-team:msg', '--return-to', 'main', '--guide']);
    assert.equal(state.next.action, 'begin');
    assert.match(task(['start', ...state.next.args.slice(1), '--actor', 'main'], 1), /必须委派/);
    const accepted = task([...state.next.args, '--actor', 'main']);
    const base = run(roots[role], 'git', ['rev-parse', 'HEAD']).trim();
    const prepare = ['prepare', key, '--revision', state.handoffRevision, '--checkout', roots[role], '--base', base, '--scope', 'S1', '--tests', 'suite', '--for'];
    assert.match(task([...prepare, 'worker'], 1), /--for thread/);
    assert.match(task([...prepare, 'thread', '--approval', 'wrong'], 1), /批准依据/);
    const packet = task([...prepare, 'thread', '--approval', 'msg']);
    const [job] = packet.jobs;
    assert.equal(job.route, 't3_thread_launch');
    assert.equal(job.launch.projectId, role);
    assert.equal(job.launch.workspaceStrategy.type, 'root');
    assert.match(job.launch.message, /只读检查/);
    assert.equal(packet.task.checkout, roots[role]);
    task(['begin', key, ...owner, '--at', String(accepted.version), '--claim-id', state.claimId, '--worker', threads[role], '--evidence', 'started']);
    bind.push(`--${role}`, key, `--${role}-revision`, state.handoffRevision);
    assert.notEqual(task([...prepare, 'review', '--input', 'patch']).jobs[0].route, 't3_thread_launch');
  }
  put(root, proof, { ...approval, createdBy: 'agent' });
  assert.match(team(bind, 1), /代理转述/);
  put(root, proof, { ...approval, sourceThreadId: 'other' });
  assert.match(team(bind, 1), /完整用户授权消息/);
  put(root, proof, { ...approval, textTruncated: true });
  assert.match(team(bind, 1), /完整用户授权消息/);
  put(root, proof, { ...approval, text: 'not approved' });
  assert.match(team(bind, 1), /核实批准原文.*不要求用户重复回复/);
  put(root, proof, approval);
  assert.equal(team(bind).applied, false);
  assert.equal(team(['status']).quality.worker, threads.quality);
  const { id } = team([...bind, '--apply']);
  assert.equal(id, designId);
  put(root, 'messages.json', []);
  assert.match(team([...bind, '--max-repairs', '5', '--apply'], 1), /已有绑定/);
  put(root, proof, { ...approval, text: '可以做更多' });
  assert.match(team(bind, 1), /核实批准原文/);
  put(root, proof, approval);
  put(root, 'faults.json', { main: { archived: true } });
  assert.match(team(bind, 1), /不可用/);
  put(root, 'faults.json', {});
  const full = success('backend', 'get_context', { view: 'full' });
  const delta = { view: 'delta', ifRevision: full.contextRevision };
  const unchanged = success('backend', 'get_context', delta);
  assert.equal(unchanged.view, 'delta');
  assert.equal(unchanged.read, undefined);
  assert.equal(unchanged.claimId, full.claimId);
  assert.ok(JSON.stringify(unchanged).length < JSON.stringify(full).length);
  assert.equal(success('frontend', 'get_context', delta).view, 'full');
  assert.equal(success('backend', 'get_acceptance_status', delta).view, 'full');
  assert.equal(success('backend', 'get_context', { view: 'delta', ifRevision: 'lost' }).view, 'full');
  assert.equal(success('backend', 'get_context', { view: 'brief' }).contextRevision, undefined);
  assert.match(mcp('backend', 'get_context', { view: 'bad' }), /有效/);
  assert.match(mcp('backend', 'report_ready', { requestId: 'bad', version: 4, revision: 'r1', view: 'delta' }), /有效/);
  assert.equal(team([...bind, '--apply']).id, id);
  await Promise.all(registrations.map(async ({ projectId, server }) => {
    const pending = promisify(execFile)(server.command, server.args, { cwd: roots[projectId], env: environment(threads[projectId]) });
    pending.child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_context' } }) + '\n');
    const { result } = JSON.parse((await pending).stdout);
    assert.equal(result.isError, undefined, result.content[0].text);
    assert.equal(JSON.parse(result.content[0].text).role, projectId);
  }));
  function mcp(role, name, args = {}, thread = threads[role]) {
    const project = role === 'quality' ? 'architect' : role;
    const { server } = registrations.find(item => item.projectId === project);
    const input = ['initialize', 'tools/list', 'tools/call'].map((method, index) => JSON.stringify({ jsonrpc: '2.0', id: index + 1,
      method, params: { name, arguments: args } })).join('\n') + '\n';
    const [init, list, response] = execute(server.args, roots[project], thread, input).trim().split('\n').map(line => JSON.parse(line).result);
    assert.equal(init.serverInfo.name, 'matt_collaboration');
    assert.ok(list.tools.some(tool => tool.name === name));
    const text = response.content[0].text;
    return response.isError ? text : JSON.parse(text);
  }
  function success(...args) {
    const output = mcp(...args);
    assert.notEqual(typeof output, 'string', `${args[1]}: ${output}`);
    return output;
  }
  assert.equal(mcp('quality', 'get_context').role, 'quality');
  assert.match(mcp('architect', 'get_context', {}, 'not-bound'), /未绑定/);
  assert.match(mcp('frontend', 'report_ready', { requestId: 'not-ready', version: 4, revision: 'r1' }), /已交付版本/);
  const ping = { requestId: 'ping', message: 'S1 查询空结果？' };
  assert.match(mcp('frontend', 'get_context', {}, 'elsewhere'), /未绑定/);
  assert.match(mcp('frontend', 'send_to_peer', { ...ping, threadId: 'main' }), /自选目标/);
  put(root, 'faults.json', { 'api-thread': { projectId: 'frontend' } });
  assert.match(mcp('frontend', 'send_to_peer', ping), /不可用/);
  put(root, 'faults.json', { 'api-thread': { pendingRequestCount: 1 } });
  assert.match(mcp('frontend', 'send_to_peer', ping), /等待用户/);
  put(root, 'faults.json', {});
  assert.equal(mcp('frontend', 'send_to_peer', ping).status, 'submitted');
  assert.equal(mcp('frontend', 'send_to_peer', ping).duplicate, true);
  assert.match(mcp('frontend', 'send_to_peer', { ...ping, message: 'changed' }), /已用于/);
  const recovered = mcp('backend', 'get_context', { requestId: 'ping' });
  assert.deepEqual(success('backend', 'get_context', { ...delta, requestId: 'ping', from: 'frontend' }).incoming, recovered.incoming);
  assert.equal(recovered.teamId, id);
  assert.equal(recovered.incoming.message, ping.message);
  assert.equal(JSON.parse(execute(recovered.read, roots.backend, threads.backend)).claimId, recovered.claimId);
  put(root, 'faults.json', { main: { archived: true } });
  assert.equal(mcp('backend', 'send_to_peer', { requestId: 'ack', message: '[]' }).status, 'submitted');
  assert.equal(mcp('frontend', 'get_context', { requestId: 'ack' }).incoming.message, '[]');
  put(root, 'faults.json', { timeout: true });
  const retry = { requestId: 'timeout', message: '验证' };
  assert.match(mcp('frontend', 'send_to_peer', retry), /不明/);
  assert.equal(mcp('frontend', 'send_to_peer', retry).status, 'unknown');
  put(root, 'faults.json', {});
  put(root, spec, card.replace('出现结果', '修订后结果'));
  assert.match(mcp('frontend', 'send_to_peer', ping), /修订已变化/);
  assert.equal(mcp('frontend', 'send_to_architect', { requestId: 'blocked', message: '规格已变' }).status, 'submitted');
  put(root, spec, card);
  const revisions = {};
  function review(role, version, label, reviewer = `review-${label}:standards,spec`, testResult = 'passed') {
    const base = run(roots[role], 'git', ['rev-parse', 'HEAD']).trim();
    put(roots[role], 'feature.txt', label);
    const { revision, files } = cli('review', ['prepare', role, '--checkout', roots[role], '--base', base, '--file', 'feature.txt']);
    revisions[label] = revision;
    const evidence = `.matt/reports/${label}/reviews.json`;
    const tests = role === 'backend' ? '禁写测试代码，按授权用 HTTP 请求与读回核对 S1' : 'suite';
    put(root, evidence, { key: `${role}/filters`, revision, patch: { base, files }, tests, testResult,
      reviews: [{ reviewer, result: 'passed', revision, receipt: 'host-review' }] });
    return mcp(role, 'complete_review', { requestId: `review-${revision}`, evidence, version, revision, tests,
      reviewers: [reviewer], standards: 'checked', spec: 'S1' });
  }
  const ready = (version, label) => ({ requestId: `ready-${label}`, revision: revisions[label] ?? label, version,
    service: `https://${label}.test`, serviceVersion: revisions[label] ?? label });
  assert.match(review('backend', 4, 'self', 'api-thread:standards,spec'), /独立/);
  assert.match(review('backend', 4, 'missing', undefined, 'unverified'), /缺少同版测试/);
  assert.equal(review('frontend', 4, 'ui1').status, 'delivered');
  put(ui, 'feature.txt', 'changed after review');
  assert.match(mcp('frontend', 'report_ready', ready(5, 'ui1')), /复审/);
  put(ui, 'feature.txt', 'ui1');
  const briefReady = success('frontend', 'report_ready', { ...ready(5, 'ui1'), view: 'brief' });
  assert.equal(briefReady.status, 'recorded');
  assert.equal(briefReady.readiness, undefined);
  assert.equal(success('frontend', 'report_ready', ready(5, 'ui1')).duplicate, true);
  const changed = success('backend', 'get_context', delta);
  assert.equal(changed.view, 'delta');
  assert.equal(changed.readiness.frontend.revision, revisions.ui1);
  assert.equal(changed.defects, undefined);
  assert.match(mcp('frontend', 'report_ready', ready(5, 'wrong')), /同版/);
  assert.equal(review('backend', 4, 'api1').status, 'delivered');
  put(root, 'faults.json', { 'quality-thread': { pendingRequestCount: 1 } });
  const pendingReady = success('backend', 'report_ready', { ...ready(5, 'api1'), view: 'brief' });
  assert.equal(pendingReady.status, 'pending');
  assert.ok(pendingReady.notifications[0].error);
  put(root, 'faults.json', {});
  const first = success('backend', 'report_ready', ready(5, 'api1'));
  assert.equal(first.status, 'submitted');
  assert.equal(success('backend', 'report_ready', { ...ready(5, 'api1'), requestId: 'other' }).status, 'recorded');
  assert.equal(success('quality', 'get_context', { requestId: 'ready-api1' }).incoming.from, 'backend');
  const begin = round => ({ requestId: `begin-${round}`, round, environment: 'staging', deployment: 'deployed versions', evidence: 'service-check' });
  const initial = success('quality', 'begin_acceptance', { ...begin(first.round.id), view: 'brief' });
  const accepting = success('quality', 'get_acceptance_status', { view: 'full' });
  assert.match(mcp('quality', 'begin_acceptance', { ...begin(first.round.id), requestId: 'again' }), /轮次/);
  assert.match(mcp('quality', 'report_acceptance', { requestId: 'false', result: 'passed', round: first.round.id, evidence: 'fake' }), /必须通过/);
  const failedRun = initial.round.batches[0].run;
  const failure = [failedRun, '--id', 'S1', '--result', 'failed', '--observed', 'empty'];
  assert.match(task(['e2e-record', ...failure], 1), /当前团队 Quality/);
  observe(failure);
  const defect = success('quality', 'report_defect', { requestId: 'failure', round: first.round.id, run: failedRun, caseId: 'S1',
    defectId: 'BUG-1', steps: '查询', expected: '出现结果', evidence: 'snapshot' });
  assert.equal(defect.diagnosis.access, 'read-only');
  assert.match(observe(failure, 1), /活跃批次/);
  const assign = { requestId: 'assign', defectId: 'BUG-1', target: 'backend', diagnostician: 'diagnosis-1', diagnosis: '保存接口未写入字段', evidence: 'report' };
  assert.match(mcp('quality', 'assign_fix', { ...assign, diagnostician: threads.quality }), /独立/);
  assert.equal(success('quality', 'assign_fix', assign).phase, 'rework');
  const rework = success('quality', 'get_acceptance_status', { view: 'delta', ifRevision: accepting.contextRevision });
  assert.equal(rework.round, null);
  assert.equal(rework.defects['BUG-1'].state, 'fixing');
  assert.equal(rework.readiness.backend, undefined);
  const accept = { requestId: 'accept', version: 5, defectId: 'BUG-1', evidence: 'confirmed' };
  assert.match(mcp('frontend', 'accept_fix', accept), /返修授权/);
  assert.equal(success('backend', 'accept_fix', accept).status, 'working');
  assert.equal(review('backend', 6, 'api2').status, 'delivered');
  const retryReady = success('backend', 'report_fix_ready', { ...ready(7, 'api2'), defectId: 'BUG-1' });
  assert.equal(retryReady.readiness.frontend.revision, revisions.ui1);
  assert.notEqual(retryReady.round.id, first.round.id);
  const service = success('quality', 'service_blocked', { requestId: 'offline', round: retryReady.round.id, serviceRole: 'frontend', reason: 'offline' });
  assert.equal(service.phase, 'awaiting_ready');
  assert.equal(service.readiness.frontend, undefined);
  const restoredCalls = await Promise.all(['restored', 'restored-duplicate'].map(async requestId => {
    const { server } = registrations.find(item => item.projectId === 'frontend');
    const pending = promisify(execFile)(server.command, server.args, { cwd: ui, env: environment(threads.frontend) });
    pending.child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'report_ready', arguments: { ...ready(5, 'ui1'), requestId } } }) + '\n');
    const { result } = JSON.parse((await pending).stdout);
    assert.equal(result.isError, undefined, result.content[0].text);
    return JSON.parse(result.content[0].text);
  }));
  const [restored, duplicate] = restoredCalls;
  assert.equal(restored.round.id, duplicate.round.id);
  assert.deepEqual(restoredCalls.map(item => item.notificationStatus).sort(), ['recorded', 'submitted']);
  assert.match(mcp('quality', 'begin_acceptance', begin(retryReady.round.id)), /轮次/);
  const retest = success('quality', 'begin_acceptance', begin(restored.round.id));
  assert.deepEqual(retest.round.regression, { priority: [{ defectId: 'BUG-1', caseId: 'S1', targets: ['backend'] }], requireAllCases: true });
  for (const batch of retest.round.batches) {
    put(root, `.matt/reports/${batch.run}/observed.txt`, 'fixture');
    observe([batch.run, '--id', 'S1', '--result', 'passed', '--real', '--observed', 'found', '--evidence', 'observed.txt']);
  }
  const premature = retest.round.batches[0];
  assert.match(task(['verify', premature.key, '--at', '5', ...owner, '--result', 'passed', '--run', premature.run,
    '--candidate', premature.candidate, '--evidence', premature.report], 1), /绑定 Quality/);
  const result = success('quality', 'report_acceptance', { requestId: 'final', round: retest.round.id, result: 'passed', evidence: 'reports' });
  assert.equal(result.defects['BUG-1'].state, 'closed');
  let finalVerify;
  for (const batch of result.acceptance.reports) {
    const version = task(['context', batch.key, '--view', 'verify']).version;
    finalVerify = task(['verify', batch.key, '--at', String(version), ...owner, '--result', 'passed', '--run', batch.run, '--candidate', batch.candidate, '--evidence', batch.report]);
  }
  assert.equal(finalVerify.teamRevocation.phase, 'revoked');
  assert.match(team(bind, 1), /核实批准原文/);
  assert.equal(JSON.parse(get(root, `.matt/private/teams/${id}.json`)).defects['BUG-1'].state, 'closed');
  assert.deepEqual(get(root, 'sent.jsonl').trim().split('\n').map(line => JSON.parse(line).threadId),
    ['main', 'api-thread', 'ui-thread', 'api-thread', 'main', 'quality-thread', 'api-thread', 'quality-thread', 'ui-thread', 'quality-thread', 'main']);
  assert.match(mcp('backend', 'send_to_architect', ping), /已撤销/);
  assert.equal(JSON.parse(get(root, `.matt/private/teams/${id}.json`)).defects['BUG-1'].state, 'closed');
  install(['update', '--e2e', 'off', '--apply']);
  const single = 'frontend/filter-label';
  put(root, 'spec/filter-label/task.md', card.replace('| backend/filters | S1 |\n', '').replace('frontend/filters', single));
  const newApproval = { ...approval, messageId: 'second', runId: 'second-decision', text: '新单仅前端，授权该工程会话及独立审查，不验收' };
  put(root, 'messages.json', [{ role: 'user', runId: newApproval.runId, text: newApproval.text }]);
  put(root, proof, newApproval);
  const singleState = task(['dispatch', single, ...owner, '--tier', 'standard', '--basis', 'R1 t3-team:second', '--return-to', 'main', '--guide']);
  task([...singleState.next.args, '--actor', 'main']);
  task(['begin', single, ...owner, '--at', '3', '--claim-id', singleState.claimId, '--worker', threads.frontend, '--evidence', 'started']);
  const solo = team(['bind', '--frontend', single, '--frontend-revision', singleState.handoffRevision, '--proof', proof, '--apply']);
  assert.notEqual(solo.id, id);
  assert.match(mcp('quality', 'get_context'), /未绑定/);
  assert.match(mcp('frontend', 'send_to_peer', ping), /未绑定/);
  task(['complete', single, '--at', '4', ...owner, ...evidence, '--reviewer', 'reviewer:standards,spec']);
  const noE2e = success('frontend', 'report_ready', { requestId: 'done', version: 5, revision: 'patch' });
  assert.equal(noE2e.acceptance.result, 'not-run');
  assert.equal(noE2e.notifications[0].to, 'architect');
});

test('T3 预览、安装与无参数升级：主会话精简接单，配置按端合并并隔离', () => {
  const { root, ui, install, invoke, call } = fixture();
  assert.match(install(init), /e2e.enabled=false.*provider=t3/);
  assert.equal(existsSync(join(root, '.matt')), false);
  install([...init, '--apply']);
  assert.match(get(root, 'AGENTS.md'), /references\/t3.md/);
  assert.match(get(root, 'AGENTS.md'), /先预判风险.*摘要确认与实施授权分开/);
  const guide = name => get(root, `.agents/skills/matt-full-stack/references/${name}.md`);
  assert.match(guide('tasks'), /T3 轻量只问歧义.*普通先查证.*关键未知或高风险立即转完整访谈/);
  assert.match(guide('t3'), /普通单端由主会话直接开发.*每仓仍须独立审查/);
  assert.match(guide('t3'), /完整单（即使关闭 E2E）.*独立 Quality/);
  assert.match(get(root, 'AGENTS.md'), /明确调用 `\$matt-full-stack`.*未启用时不运行 `intake`.*新任务不继承[\s\S]*tasks\.mjs intake/);
  assert.match(get(root, '.agents/skills/matt-full-stack/agents/openai.yaml'), /allow_implicit_invocation: false/);
  assert.match(get(root, '.matt/T3_CODE_SETUP.md'), /--host t3/);
  assert.equal(existsSync(join(root, '.matt/sync-orca-models.cmd')), false);
  assert.equal(existsSync(join(root, '.matt/runtime/package.json')), false);
  assert.equal(run(ui, 'git', ['status', '--porcelain']), '');
  assert.match(install(['update']), /changes=0/);
  const result = call('intake', '--role', 'architect', '--pending', '--lean');
  assert.equal(result.environment.session.route, 'parent');
  assert.equal(result.environment.session.instruction, undefined);
  assert.equal(result.environment.session.boundary, undefined);
  for (const role of ['frontend', 'backend']) {
    const { session } = call('intake', '--role', role, '--lean').environment;
    assert.match(session.boundary, /不代做依赖功能/);
    assert.equal(session.boundary.includes('页面操作'), role === 'frontend');
    assert.equal(session.instruction, undefined);
  }
  assert.equal(result.environment.plan.provider, 't3');
  assert.match(invoke('sessions', ['--host', 'orca'], 1), /宿主/);
  const plan = (...args) => JSON.parse(invoke('sessions', args));
  const review = ['review', '--repo', 'frontend', '--tier', 'standard'];
  assert.equal(plan(...review).reviewers.length, 1);
  assert.equal(plan('review', '--repo', 'backend', '--tier', 'full').reviewers.length, 2);
  const roles = { frontend: { worktree: true, reviewers: { spec: { agent: 'claude', model: '@other', effort: 'low' } } } };
  put(root, '.matt/t3-sessions.json', { version: 1, roles });
  put(root, '.matt/private/models.json', { other: 'model-id' });
  assert.match(install(['update', '--apply']), /changes=0/);
  const session = plan('frontend', '--worktree-base');
  assert.equal(session.worktreeBase.checkout, ui);
  assert.equal(session.route, 'delegate_task');
  assert.equal(session.isolation, 'worktree');
  const { reviewers } = plan(...review);
  assert.equal(reviewers.length, 2);
  assert.equal(reviewers[1].model, 'model-id');
  assert.equal(reviewers[1].effort, 'low');
  assert.equal(reviewers[1].route, 'delegate_task');
  assert.equal(plan('backend').implementationMode, 'auto');
});

test('T3 完整单只升级 Spec，按端覆盖并保留显式派审参数', () => {
  const { root, install, invoke } = fixture();
  install([...init, '--apply']);
  const roles = {
    spec: { full: { model: '@reasoning', effort: 'high' } },
    backend: { model: 'coding', reviewers: { spec: { model: 'normal', full: { agent: 'codex', model: 'backend-review' } } } },
  };
  put(root, '.matt/t3-sessions.json', { version: 1, roles });
  const review = (repo, tier, ...args) => JSON.parse(invoke('sessions', ['review', '--repo', repo, '--tier', tier, ...args])).reviewers;
  assert.equal(review('frontend', 'fast').length, 1);
  assert.equal(review('backend', 'standard')[1].model, 'normal');
  assert.match(invoke('sessions', ['review', '--repo', 'frontend', '--tier', 'full'], 1), /models.json/);
  put(root, '.matt/private/models.json', { reasoning: 'strong' });
  assert.deepEqual(review('frontend', 'full').map(item => item.model), ['inherit', 'strong']);
  const [standards, spec] = review('backend', 'full');
  assert.equal(standards.model, 'inherit');
  assert.equal(spec.model, 'backend-review');
  assert.equal(spec.effort, 'high');
  assert.equal(spec.route, 'delegate_task');
  assert.equal(review('backend', 'full', '--model', 'manual')[1].model, 'manual');
  assert.equal(JSON.parse(invoke('sessions', ['backend'])).model, 'coding');
});

test('升级移除已退役角色并保留自定义设置备份', () => {
  const { root, install, invoke, denied } = fixture();
  install([...init, '--apply']);
  const sessions = JSON.parse(get(root, '.matt/t3-sessions.json'));
  assert.equal(Object.hasOwn(sessions.roles, 'ux'), false);
  sessions.roles.ux = { model: 'legacy-model' };
  sessions.roles.frontend = { implementationMode: 'worker' };
  put(root, '.matt/t3-sessions.json', sessions);
  const preview = install(['update']);
  const backup = preview.match(/backup (\.matt\/private\/retired-roles\/[a-f0-9]+\.json)/)?.[1];
  assert.ok(backup);
  assert.equal(existsSync(join(root, backup)), false);
  assert.deepEqual(JSON.parse(get(root, '.matt/t3-sessions.json')), sessions);
  assert.match(preview, /remove-retired-role \.matt\/t3-sessions\.json/);
  install(['update', '--apply']);
  const updated = JSON.parse(get(root, '.matt/t3-sessions.json'));
  assert.equal(Object.hasOwn(updated.roles, 'ux'), false);
  assert.equal(updated.roles.frontend.implementationMode, 'worker');
  assert.deepEqual(JSON.parse(get(root, backup)), sessions);
  if (process.platform !== 'win32') assert.equal(statSync(join(root, backup)).mode & 0o077, 0);
  assert.match(install(['update']), /changes=0/);
  assert.deepEqual(Object.keys(JSON.parse(invoke('sessions', []))).sort(), ['architect', 'backend', 'frontend', 'quality', 'spec', 'standards']);
  assert.match(invoke('sessions', ['ux'], 1), /用法/);
  assert.match(denied('intake', '--role', 'ux'), /role/);
  assert.doesNotMatch(invoke('tasks', ['--help']), /design-hold|design-answer/);
  const splitHelp = invoke('tasks', ['split', '--help']);
  assert.match(splitHelp, /--confirm-count.*--evidence/);
  assert.doesNotMatch(splitHelp, /--via|desktop/);
});

test('迁出 Orca 保留登记和配置，旧绑定不阻塞 T3，同仓串行，未停写不切回', () => {
  const { root, install, key, claim, call, denied } = fixture();
  install(['init', '--e2e', 'off', '--apply']);
  put(root, '.matt/workflow.json', { e2e: { enabled: true, provider: 'orca' } });
  const previous = get(root, '.matt/sessions.json');
  put(root, '.matt/private/orca-install.json', { format: 1, bots: {} });
  put(root, '.matt/private/orca-room.json', { topics: [{ requirement: 'filters' }] });
  assert.match(install(['update', '--host', 'orca'], 1), /--host/);
  const update = ['update', '--host', 't3'];
  assert.match(install(update), /切换宿主/);
  assert.equal(JSON.parse(get(root, '.matt/workflow.json')).e2e.provider, 'orca');
  install([...update, '--apply']);
  assert.deepEqual(JSON.parse(get(root, '.matt/workflow.json')).e2e, { enabled: false, provider: 't3' });
  assert.equal(get(root, '.matt/sessions.json'), previous);
  assert.equal(JSON.parse(get(root, '.matt/private/orca-install.json')).format, 1);
  assert.match(install(['update']), /changes=0/);
  const state = claim();
  assert.equal(state.next.action, 'start');
  call(...state.next.args, '--actor', 'main');
  const other = call('dispatch', 'frontend/other', ...owner, '--tier', 'fast', '--basis', 'ok', '--return-to', 'main', '--guide');
  assert.match(denied(...other.next.args, '--actor', 'main'), /共享 checkout/);
  assert.match(install(['update', '--host', 'generic', '--apply'], 1), /在途任务/);
  assert.equal(JSON.parse(get(root, '.matt/manifest.json')).host, 't3');
});

test('切换宿主保留 Midscene 与历史，切回不覆盖自定义角色', () => {
  const { root, install, claim, key, call } = fixture();
  install([...init, '--e2e-provider', 'midscene', '--apply']);
  const state = claim();
  call('cancel', key, '--at', String(state.version), '--evidence', '未启动');
  const history = call('history', 'filters');
  const path = '.matt/t3-sessions.json';
  put(root, path, { version: 1, roles: { backend: { implementationMode: 'direct' } } });
  const custom = get(root, path);
  const switchTo = host => install(['update', '--host', host, '--apply']);
  assert.match(switchTo('generic'), /provider=midscene/);
  assert.equal(JSON.parse(get(root, '.matt/sessions.json')).roles.backend.worktree, false);
  assert.match(switchTo('t3'), /provider=midscene/);
  assert.equal(get(root, path), custom);
  assert.deepEqual(call('history', 'filters'), history);
  assert.match(install(['update']), /changes=0/);
});

test('阶段指南逐段保留公共规则、职责、修复和撤销，目录结构变化时回退全文', () => {
  const { root, install, invoke, denied } = fixture();
  install([...init, '--apply']);
  const rules = stage => invoke('tasks', ['rules', stage]);
  const directory = '.agents/skills/matt-full-stack/references';
  const path = `${directory}/dispatch.md`;
  const original = get(root, path);
  const [common, roles] = original.split('## 前端角色段');
  const [frontend, rest] = roles.split('## 后端角色段');
  const [backend, repair] = rest.split('## 失败修复段');
  assert.equal(rules('frontend').trimEnd(), `${common}## 前端角色段${frontend}## 失败修复段${repair}`.trimEnd());
  assert.equal(rules('backend').trimEnd(), `${common}## 后端角色段${backend}## 失败修复段${repair}`.trimEnd());
  assert.equal(rules('intake').trimEnd(), get(root, `${directory}/tasks.md`).split('## 接收已有设计')[0].trimEnd());
  for (const stage of ['design', 'team']) {
    const text = rules(stage);
    assert.match(text, /通用规则[\s\S]*中断与撤销/);
    assert.equal(text.includes('阶段一：独立设计'), stage === 'design');
    assert.equal(text.includes('阶段二：派单与放手'), stage === 'team');
  }
  assert.match(denied('rules', '../secret'), /rules --help/);
  put(root, path, `${original}\n## 其他约束\n保留整份规则`);
  assert.equal(rules('frontend').trimEnd(), get(root, path));
  put(root, path, '');
  assert.match(denied('rules', 'backend'), /缺少指南/);
});

test('同会话任务增量复用只省略未变材料，交接、状态和角色仍实时核实', () => {
  const { root, install, call, denied, key, claim } = fixture();
  install([...init, '--apply']);
  put(root, 'spec/filters/task.md', '沿用现有行为\n修改筛选文案');
  const state = claim();
  call(...state.next.args, '--actor', 'main');
  const common = [key, '--revision', state.handoffRevision, '--lean'];
  const args = [...common, '--session', 'main'];
  const first = call('intake', ...args);
  const again = ['intake', ...args, '--if-revision', first.environmentRevision, '--if-task', first.taskRevision];
  assert.equal(call(...again).taskReused, true);
  assert.equal(call(...again).task.documents, undefined);
  const worker = call('handoff', ...args, '--for', 'worker');
  const review = call('handoff', ...args, '--for', 'review');
  const independent = call('handoff', ...args, '--for', 'review', '--if-task', review.taskRevision);
  assert.equal(independent.taskReused, false);
  assert.deepEqual(independent.documents, review.documents);
  const repeat = ['--if-task', worker.taskRevision, '--for', 'worker'];
  assert.match(denied('handoff', ...common, ...repeat), /--session/);
  assert.equal(call('handoff', ...common, '--session', 'other', ...repeat).taskReused, false);
  assert.equal(call('handoff', ...args, '--for', 'review', '--if-task', worker.taskRevision).taskReused, false);
  const reused = call('handoff', ...args, ...repeat);
  assert.equal(reused.taskReused, true);
  assert.equal(reused.instruction, undefined);
  assert.match(denied('handoff', key, '--refresh'), /--revision/);
  assert.match(denied('intake', key, '--refresh'), /--revision/);
  assert.deepEqual(call('handoff', ...args, ...repeat, '--refresh'), worker);
  assert.equal(reused.claimId, state.claimId);
  assert.equal(reused.version, 3);
  call('progress', key, ...owner, '--stage', 'review', '--revision', 'v1', '--blocker', 'R01', '--at', '3', '--evidence', 'report');
  assert.equal(call('handoff', ...args, ...repeat).review.blockers[0], 'R01');
  assert.equal(call(...again).taskReused, false);
  put(root, 'spec/filters/task.md', '不同版本');
  assert.match(denied('handoff', ...args, ...repeat), /修订已变化/);
  assert.match(denied(...again), /修订已变化/);
});

test('增量接单保留实时证据，模型、审查轮次、会话或格式变化后重新取全量', () => {
  const { root, install, call, denied, key, claim } = fixture();
  install([...init, '--apply']);
  put(root, 'spec/filters/task.md', '沿用现有行为\n修改筛选文案');
  put(root, 'docs/agents/roles/frontend.md', '必须复验原交互');
  const state = claim();
  const start = ['start', key, '--actor', 'main', '--at', '2', '--claim-id', state.claimId, '--ack'];
  assert.match(denied(...start, '--brief'), /--ack/);
  assert.equal(call(...start).next.action, 'complete');
  const args = ['intake', key, '--revision', state.handoffRevision, '--lean'];
  assert.match(denied(...args, '--delta'), /--session/);
  const read = [...args, '--delta', '--session', 'main'];
  const first = call(...read);
  const plain = call(...args, '--session', 'main');
  const { relativeTo, ...paths } = first.environment.documents;
  for (const name of ['specs', 'agentDocs', 'defaultAdr', 'fallbackTemplates']) {
    assert.equal(join(relativeTo, paths[name]), plain.environment.documents[name]);
  }
  assert.deepEqual(first.task, plain.task);
  const reuse = ['--if-revision', first.environmentRevision, '--if-task', first.taskRevision];
  const progress = ['progress', key, '--actor', 'main', '--ack'];
  assert.equal(call(...progress, '--at', '3', '--stage', 'test', '--evidence', 'suite').version, 4);
  const latest = call(...read, ...reuse);
  assert.equal(latest.taskReused, true);
  assert.equal(latest.task.lastReceipt.evidence, 'suite');
  assert.equal(latest.task.version, 4);
  assert.equal(latest.task.documents, undefined);
  const renewed = call(...read, ...reuse, '--refresh');
  assert.equal(renewed.reused, false);
  assert.equal(renewed.taskReused, false);
  assert.deepEqual(renewed.task.documents, first.task.documents);
  const pending = call(...read, '--pending');
  const fallback = call(...read, '--pending', '--if-pending', pending.pendingRevision, '--if-revision', first.environmentRevision, '--if-task', '0'.repeat(64));
  assert.deepEqual(fallback.pending, pending.pending);
  assert.deepEqual(fallback.environment, first.environment);
  assert.equal(fallback.taskReused, false);
  assert.equal(call(...args, '--session', 'main', ...reuse).taskReused, false);
  assert.equal(call(...args, '--delta', '--session', 'other', ...reuse).reused, false);
  put(root, '.matt/t3-sessions.json', { version: 1, roles: { spec: { model: 'senior', effort: 'high' } } });
  const switched = call(...read, ...reuse);
  assert.equal(switched.taskReused, false);
  assert.equal(switched.environment.roleConstraints.content, '必须复验原交互');
  assert.equal(switched.environment.reviewers.length, 2);
  assert.equal(switched.environment.reviewers[1].model, 'senior');
  const blocked = call(...progress, '--at', '4', '--stage', 'review', '--revision', 'v1', '--blocker', 'R01', '--evidence', 'report');
  assert.deepEqual(blocked.review.blockers, ['R01']);
  const retry = call(...read, '--if-revision', switched.environmentRevision, '--if-task', switched.taskRevision);
  assert.equal(retry.reused, false);
  assert.equal(retry.task.review.round, 1);
  assert.match(denied('complete', key, '--actor', 'main', '--at', '5', ...evidence, '--reviewer', 'one:standards,spec', '--ack'), /独立 reviewer/);
  put(root, 'spec/filters/task.md', '变更授权');
  assert.match(denied(...read, ...reuse), /修订已变化/);
  assert.match(denied(...read, ...reuse, '--refresh'), /修订已变化/);
});

test('本端源码定位按仓、场景和干净 HEAD 校验，换版、私有路径或有改动时回退独立调查', () => {
  const { root, ui, install, call, denied, key, claim, prepare } = fixture();
  install([...init, '--apply']);
  const session = { frontend: { model: 'mid' }, spec: { model: 'senior', effort: 'high' } };
  put(root, '.matt/t3-sessions.json', { version: 1, roles: session });
  put(ui, 'src/filters.js', 'export function filter() {}');
  snapshot(ui);
  const sha = run(ui, 'git', ['rev-parse', 'HEAD']).trim();
  const card = get(root, 'spec/_templates/standard.md')
    .replace('|---|---|---|', '|---|---|---|\n| S1 | 操作 | 结果 |')
    .replace('|---|---|---|---|', '|---|---|---|---|\n| frontend/filters | S1 | 过滤 | 读取 |');
  const location = `CodeRef: frontend | S1 | ${sha} | src/filters.js | filter`;
  const write = line => put(root, 'spec/filters/task.md', `${card}\n沿用现有行为\n${line}\nCodeRef: backend | S1 | ${sha} | private.js | privateFn`);
  write(`${location}\n${location.replace('S1', 'S2')}`);
  const state = claim('standard');
  call(...state.next.args, '--actor', 'main');
  const packet = call(...prepare(state), 'worker');
  const handoff = (...args) => call(...packet.task.read.slice(1), ...args);
  const worker = handoff('--session', 'engineer');
  assert.equal(packet.jobs[0].model, 'mid');
  assert.deepEqual(worker.briefing.scenes, ['S1']);
  assert.deepEqual(worker.briefing.codeRefs, { sha, refs: [{ scene: 'S1', path: 'src/filters.js', symbol: 'filter' }], relocate: true });
  assert.equal(handoff('--checkout', join(root, 'api')).briefing.codeRefs.relocate, true);
  const args = ['preflight', key, '--revision', state.handoffRevision, '--claim-id', state.claimId, '--at', '3'];
  assert.match(denied(...args, '--scene', 'S2'), /缺少：S1/);
  assert.equal(call(...args, '--scene', 'S1').version, 3);
  call('begin', key, '--claim-id', state.claimId, '--at', '3', ...owner, '--worker', 'worker', '--evidence', 'receipt');
  const review = call(...prepare(state), 'review', '--input', 'patch');
  assert.equal(review.jobs[1].model, 'senior');
  assert.deepEqual(call(...review.task.read.slice(1)).briefing, worker.briefing);
  const current = handoff('--session', 'engineer');
  put(ui, 'src/filters.js', 'local changes');
  const dirty = handoff('--session', 'engineer', '--if-task', current.taskRevision);
  assert.equal(dirty.taskReused, false);
  assert.deepEqual(dirty.briefing.codeRefs, { relocate: true });
  snapshot(ui);
  assert.deepEqual(handoff().briefing.codeRefs, { relocate: true });
  const head = run(ui, 'git', ['rev-parse', 'HEAD']).trim();
  for (const path of ['../api/README.md', '.git/config', '.env', 'missing.js']) {
    write(location.replace(sha, head).replace('src/filters.js', path));
    const revision = call('handoff', key).handoffRevision;
    assert.deepEqual(call('handoff', key, '--revision', revision).briefing.codeRefs, { relocate: true });
  }
});

test('旧普通卡只有自然语言时只提示人工核实，不发出覆盖通过结论', () => {
  const { root, install, call, denied, key, claim } = fixture();
  install([...init, '--apply']);
  put(root, 'spec/filters/task.md', '沿用现有行为\n## 分端职责\n| 键 | 场景 |\n|---|---|\n| frontend/filters | S1 查询 |');
  const state = claim('standard');
  const result = JSON.parse(denied('preflight', key, '--at', '2', '--claim-id', state.claimId, '--revision', state.handoffRevision));
  assert.equal(result.checked, undefined);
  assert.match(result.handoff.briefing.manual, /原交接/);
  assert.equal(call('history', 'filters').length, 2);
});

test('存档短回执仅能确认同版预览，不跳过读回和过期检查', () => {
  const { root, install, call, denied } = fixture();
  install([...init, '--apply']);
  put(root, 'spec/filters/task.md', '沿用现有行为\n修改筛选文案');
  const save = ['checkpoint', 'filters', '--apply', '--ack'];
  assert.match(denied(...save), /--if-revision/);
  const preview = call('checkpoint', 'filters', '--brief');
  const confirmed = [...save, '--if-revision', preview.previewRevision];
  const receipt = call(...confirmed);
  assert.equal(receipt.readBack, true);
  assert.equal(receipt.phase, preview.progress.phase);
  assert.equal(receipt.progress, undefined);
  assert.match(denied(...confirmed), /预览已变化/);
});

test('委派只传同版交接、登记真实回执、独立派审并拦截自审和过期修订', () => {
  const { root, install, call, denied, key, claim, prepare } = fixture();
  install([...init, '--apply']);
  put(root, '.matt/t3-sessions.json', { version: 1, roles: { frontend: { implementationMode: 'worker' } } });
  put(root, 'spec/filters/task.md', '沿用现有行为\n修改筛选文案');
  const state = claim();
  assert.equal(state.next.action, 'begin');
  const identity = ['--claim-id', state.claimId, ...owner];
  assert.match(denied('start', key, '--at', '2', ...identity), /必须委派/);
  call(...state.next.args, '--actor', 'main');
  const packet = call(...prepare(state), 'worker');
  assert.equal(packet.jobs[0].route, 'native');
  assert.equal(packet.task.claimId, state.claimId);
  const worker = JSON.parse(run(root, process.execPath, packet.task.read));
  assert.equal(worker.handoffRevision, state.handoffRevision);
  assert.doesNotMatch(JSON.stringify(packet), /CodeGraph/);
  assert.match(worker.instruction, /CodeGraph/);
  assert.match(worker.instruction, /任务边界.*不代做依赖功能/);
  assert.match(worker.instruction, /编码前.*页面操作.*直接与 Backend 协商.*架构师/);
  assert.match(worker.instruction, /最小完整实现.*契约.*测试/);
  assert.match(worker.instruction, /工程约定优先.*不强制 TDD.*未验证/);
  const begin = ['begin', key, '--at', '3', ...identity, '--evidence', 'receipt', '--worker'];
  assert.match(denied(...begin, 'main'), /独立/);
  call(...begin, 'worker-1');
  const resumed = call(...prepare(state), 'worker');
  assert.equal(resumed.jobs[0].resumeWorker, 'worker-1');
  assert.match(JSON.parse(run(root, process.execPath, resumed.task.read)).instruction, /不代做依赖功能/);
  const review = call(...prepare(state), 'review', '--input', 'patch');
  assert.deepEqual(review.jobs[0].axes, ['standards', 'spec']);
  assert.equal(review.jobs[0].access, 'read-only');
  const reviewInstruction = JSON.parse(run(root, process.execPath, review.task.read)).instruction;
  assert.match(reviewInstruction, /只读/);
  assert.match(reviewInstruction, /仅 Standards.*最小完整实现.*不阻塞/);
  assert.match(reviewInstruction, /本端测试策略.*证据.*未用 TDD.*不阻塞/);
  const complete = ['complete', key, '--at', '4', ...owner, ...evidence, '--reviewer'];
  assert.match(denied(...complete, 'worker-1:standards,spec'), /独立/);
  put(root, 'spec/filters/task.md', '沿用现有行为\n变更内容');
  assert.match(denied(...prepare(state), 'review', '--input', 'patch'), /修订已变化/);
  put(root, 'spec/filters/task.md', '沿用现有行为\n修改筛选文案');
  assert.equal(call(...complete, 'review-1:standards,spec').status, 'delivered');
});

test('T3 复审同基线补丁只比较返修文件，报告缺失、配置或输入变化退回全审', () => {
  const { root, ui, base, install, invoke, call, denied, key, claim, prepare } = fixture();
  install([...init, '--apply']);
  put(root, 'spec/filters/task.md', '沿用现有行为\n修改筛选文案');
  const state = claim();
  call(...state.next.args, '--actor', 'main');
  const patch = () => JSON.parse(invoke('review', ['prepare', 'frontend', '--checkout', ui, '--base', base, '--file', 'README.md', '--file', 'new.txt']));
  const review = (revision, ...options) => call(...prepare(state), 'review', '--input', revision, ...options).task.reviewScope;
  put(ui, 'README.md', 'unchanged after first review');
  put(ui, 'new.txt', 'before\n');
  const first = patch();
  const initial = review(first.revision);
  assert.equal(initial.patch, first.patch);
  assert.equal(initial.mode, 'full');
  const path = '.matt/reports/round-1/review.json';
  const report = { key, revision: first.revision, blockers: ['R01'], basis: initial.basis, evidence: 'test receipt' };
  put(root, path, report);
  const block = (version, revision) => call('progress', key, ...owner, '--at', String(version), '--stage', 'review', '--revision', revision, '--blocker', 'R01', '--evidence', path);
  block(3, first.revision);
  put(ui, 'new.txt', 'after\n');
  const second = patch();
  const status = () => run(ui, 'git', ['status', '--porcelain']);
  const before = status();
  const scope = review(second.revision);
  assert.equal(scope.mode, 'incremental', scope.reason);
  assert.equal(scope.round, 2);
  assert.deepEqual(scope.blockers, ['R01']);
  assert.deepEqual(scope.changedFiles, ['new.txt']);
  const diff = run(root, process.execPath, scope.diff);
  assert.match(diff, /-before\n\+after/);
  assert.doesNotMatch(diff, /README/);
  assert.equal(status(), before);
  assert.equal(review(second.revision, '--dual').mode, 'full');
  assert.equal(review('legacy patch').mode, 'full');
  assert.equal(review(second.revision, '--target-branch', 'frontend=missing').mode, 'full');
  put(root, path, { ...report, blockers: [] });
  assert.equal(review(second.revision).mode, 'full');
  put(root, path, report);
  put(root, `.matt/private/reviews/${first.sha256}.patch`, 'tampered');
  assert.equal(review(second.revision).mode, 'full');
  assert.match(run(root, process.execPath, scope.diff, 1), /摘要不符/);
  block(4, second.revision);
  assert.equal(block(5, 'v3').status, 'held');
  assert.match(denied(...prepare(state), 'review', '--input', 'v4'), /有效的认领/);
});

test('T3 提交复审比较连续提交，不把无关提交当作同版返修', () => {
  const { root, ui, base, install, invoke } = fixture();
  install([...init, '--apply']);
  const head = () => run(ui, 'git', ['rev-parse', 'HEAD']).trim();
  put(ui, 'first.txt', 'first');
  snapshot(ui);
  const previous = head();
  put(ui, 'second.txt', 'second');
  snapshot(ui);
  const diff = ['diff', 'frontend', '--checkout', ui, '--base', base, '--previous', previous, '--revision'];
  const result = invoke('review', [...diff, head()]);
  assert.equal(result, run(ui, 'git', ['diff', '--binary', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', previous, head(), '--']));
  assert.match(result, /second.txt/);
  assert.doesNotMatch(result, /first.txt/);
  assert.match(invoke('review', [...diff, base], 1), /merge-base/);
});

test('T3 实施与 Spec 派审沿用同一份分端交接，不另派原始资料', () => {
  const { root, install, call, denied, key, claim, prepare } = fixture();
  install([...init, '--apply']);
  put(root, '.matt/t3-sessions.json', { version: 1, roles: { frontend: { implementationMode: 'worker' } } });
  put(root, '资料/01.md', '筛选条件');
  put(root, '资料/02.md', '后台任务');
  const inputs = ['sources', 'filters', '--input', '资料'];
  const baseline = call(...inputs, '--apply', '--if-revision', call(...inputs).previewRevision);
  put(root, 'spec/filters/task.md', `${baseline.marker}\nSource: R1 筛选\nSource: R2 后台\nRead: frontend R1 §2\n沿用现有行为`);
  const state = claim();
  const identity = ['--claim-id', state.claimId, ...owner];
  call('begin', key, '--at', '2', ...identity);
  const handoff = packet => JSON.parse(run(root, process.execPath, packet.task.read));
  const worker = handoff(call(...prepare(state), 'worker'));
  call('begin', key, '--at', '3', ...identity, '--worker', 'worker-1', '--evidence', 'receipt');
  const review = handoff(call(...prepare(state), 'review', '--input', 'patch'));
  assert.equal(review.handoffRevision, worker.handoffRevision);
  assert.deepEqual(review.roleConstraints, worker.roleConstraints);
  assert.deepEqual(review.documents, worker.documents);
  assert.deepEqual(review.readiness.sources, worker.readiness.sources);
  assert.deepEqual(review.readiness.sources.sources.map(file => file.id), ['R1']);
  assert.match(review.instruction, /不另审全局覆盖/);
  const complete = ['complete', key, '--at', '4', ...owner, ...evidence, '--reviewer', 'review-1:standards,spec'];
  assert.match(denied(...complete), /--handoff/);
  assert.equal(call(...complete, '--handoff', review.handoffRevision).status, 'delivered');
});

test('T3 主会话直接开发并按真实候选分批验收，不调用 Midscene 或跳过证据', () => {
  const { root, install, invoke, call, denied, key, claim } = fixture();
  install([...init, '--e2e', 'on', '--apply']);
  assert.match(invoke('run', ['test'], 1), /T3 Code/);
  const card = '沿用现有行为\n## 分端职责\n| 任务键 | 场景 |\n|---|---|\n| frontend/filters | S1 |\n';
  put(root, 'spec/filters/task.md', get(source, 'templates/spec/standard.md').split('## 分端职责')[0].trimEnd() + '\n| C1 | 查询 | 出现结果 |\n' + card);
  const state = claim('standard');
  call(...state.next.args, '--actor', 'main');
  call('complete', key, '--at', '3', ...owner, ...evidence, '--reviewer', 'review-1:standards,spec');
  const { candidate } = call('context', key, '--view', 'verify');
  const batch = call('e2e-prepare', key, '--candidate', candidate, '--deployment', 'ui + api');
  assert.equal(batch.mode, 'direct');
  assert.equal(batch.provider, 't3');
  assert.equal(call(...batch.read).cases[0].id, 'C1');
  const verify = ['verify', key, '--at', '4', ...owner, '--candidate', candidate, '--result', 'passed', '--evidence', batch.report];
  assert.match(denied(...verify), /--run/);
  assert.match(denied(...verify, '--run', batch.run), /批次不符/);
  put(root, `.matt/reports/${batch.run}/result.txt`, 'fixture');
  call('e2e-record', batch.run, '--id', 'C1', '--observed', 'fixture', '--result', 'passed', '--real', '--evidence', 'result.txt');
  call(...verify, '--run', batch.run);
  assert.equal(call('context', key, '--view', 'verify').acceptance, 'passed');
});
