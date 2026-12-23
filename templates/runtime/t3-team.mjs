import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { teamTask, withLock } from './tasks.mjs';
import { isT3 } from './t3.mjs';
import { checkApproval, developerRoles, identifier, projectSettings, setupProjects, teamGuide, workspace } from './t3-projects.mjs';
import { caseInputs } from './t3-e2e.mjs';
import { sessionPlan } from './sessions.mjs';
import { taskDocuments } from './task-spec.mjs';
import { workflowEvent, workflowStatus } from './t3-acceptance.mjs';
import { digest, encode, json, write } from './workspace-files.mjs';

const binding = '.matt/private/t3-team.json';
const usage = `node .matt/runtime/t3-team.mjs
  setup [--projects .matt/private/projects.json [--cli <绝对路径>] [--apply]]
  quality --package <需求[/包]> --tier standard|full --proof .matt/private/design.json
  attach-quality --package <需求[/包]> --tier standard|full --thread <Quality线程ID> --proof .matt/private/design.json --approval <消息ID> [--apply]
  bind [--frontend <键> --frontend-revision <修订>] [--backend <键> --backend-revision <修订>] --proof .matt/private/approval.json [--reviews] [--environment <授权测试环境> [--repairs] [--max-repairs 2]] [--apply]
  status
  revoke --id <绑定ID> [--apply]`;

function requireT3() {
  if (!isT3(workspace)) throw new Error('仅限 T3 Code 工作区');
  return identifier(process.env.T3CODE_THREAD_ID, 'T3CODE_THREAD_ID');
}

function run(cli, args, input) {
  const command = ['thread', ...args, '--json'];
  const options = { input, encoding: 'utf8', windowsHide: true,
    timeout: 10000, maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] };
  try {
    if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(cli)) {
      if (/["%\r\n]/.test(cli) || command.some(value => !/^[a-zA-Z0-9._:-]+$/.test(value))) throw new Error('无效 T3 命令');
      return execFileSync(join(process.env.SystemRoot, 'System32', 'cmd.exe'),
        ['/d', '/v:off', '/s', '/c', `""${cli}" ${command.join(' ')}"`], { ...options, windowsVerbatimArguments: true });
    }
    return execFileSync(cli, command, options);
  } catch {
    throw new Error(input ? '投递结果不明，核对目标会话和本地消息记录，禁止盲重发' : '无法核实 T3 会话，检查本机 CLI、项目和会话');
  }
}

function inspect(config, role, threadId, count = 1) {
  identifier(threadId, role);
  const { thread, messages } = JSON.parse(run(config.cli, ['show', threadId, '--messages', String(count)]));
  const projectRole = role === 'quality' ? 'architect' : role;
  if (thread?.threadId !== threadId || thread.projectId !== config.projects[projectRole] || thread.archived || thread.parentThreadId ||
      thread.worktreePath || thread.settled || thread.pendingRequestCount !== 0) {
    throw new Error(`${role} 会话不属于指定工程根、不可用或正在等待用户答复`);
  }
  return messages;
}

function verifyProof(config, architect, path, bound) {
  if (!path?.startsWith('.matt/private/')) throw new Error('需要 --proof .matt/private/approval.json');
  const item = json(workspace, path);
  if (item?.sourceThreadId !== architect || item.createdBy !== 'user' || item.type !== 'user_message' ||
      item.status !== 'completed' || item.textTruncated !== false || typeof item.text !== 'string' || !item.text.trim() ||
      typeof item.runId !== 'string' || !item.runId.trim()) {
    throw new Error('需要 t3_thread_read 的完整用户授权消息，不能用代理转述');
  }
  const approval = { messageId: identifier(item.messageId, '授权消息 ID'), runId: item.runId, digest: digest(item.text) };
  if (bound && encode(bound) === encode(approval)) {
    inspect(config, 'architect', architect);
    return bound;
  }
  for (let count = 100; ; count *= 4) {
    const messages = inspect(config, 'architect', architect, count);
    if (!Array.isArray(messages)) break;
    const replies = messages.filter(message => message.role === 'user' && message.runId === item.runId);
    if (replies.some(message => typeof message.text === 'string' && digest(message.text) === approval.digest)) return approval;
    if (replies.length || messages.length < count) break;
  }
  throw new Error('无法核实批准原文：暂停操作，先用 t3_thread_read 回查原会话和消息来源，不要求用户重复回复');
}

function current() {
  const team = json(workspace, binding, null);
  if (team && team.version !== 1) throw new Error('无法识别 T3 团队记录');
  return team;
}

function member(role, key, revision, architect, approval) {
  const task = teamTask(key, revision);
  if (!task.key.startsWith(`${role}/`) || task.architect !== architect) throw new Error('请核对角色和原派单会话');
  checkApproval(task.basis, approval.messageId);
  return task;
}

function bind(options, architect) {
  const config = projectSettings();
  const saved = current();
  const previous = saved?.revokedAt ? null : saved;
  const mapping = digest(encode(config));
  if (previous && (previous.architect !== architect || previous.mapping !== mapping)) throw new Error('已绑定其他架构师或项目映射变化');
  const approval = verifyProof(config, architect, options.proof, previous?.approval);
  const quality = previous?.quality;
  if (quality) {
    inspect(config, 'quality', quality.worker);
    if (previous.qualityApproval.messageId === approval.messageId || previous.qualityApproval.runId === approval.runId) throw new Error('用例设计许可不能代替第二阶段用户授权');
    if (!previous.cases || previous.cases.revision !== designCases(previous).revision) throw new Error('用例尚未提交或已变化，请重新评审');
  }
  const members = {};
  const tasks = [];
  if (developerRoles.some(item => Boolean(options[item]) !== Boolean(options[`${item}-revision`]))) throw new Error('各端键和修订必须成对提供');
  for (const role of developerRoles.filter(item => options[item])) {
    const task = member(role, options[role], options[`${role}-revision`], architect, approval);
    const { key, revision, claimId, worker } = task;
    if (task.status !== 'working' && !previous?.members[role]) throw new Error('仅能绑定正在实施的工程任务');
    members[role] = { key, revision, claimId, worker };
    tasks.push(task);
    inspect(config, role, worker);
  }
  const ids = [architect, ...(quality ? [quality.worker] : []), ...tasks.map(task => task.worker)];
  if (!tasks.length || new Set(ids).size !== ids.length) throw new Error('至少需要一个工程端，各会话不能重复');
  const scope = tasks[0].key.split('/').slice(1).join('/');
  const { tier, e2e } = tasks[0];
  if (tasks.some(task => task.tier !== tier || task.key.split('/').slice(1).join('/') !== scope ||
      task.integration.some(key => key.split('/').slice(1).join('/') === scope && !tasks.some(other => other.key === key))) ||
      quality && (previous.scope !== scope || previous.tier !== tier)) throw new Error('需要同一需求包、同一档位的全部涉及端');
  if ((tier === 'full' || e2e.enabled) && !quality) throw new Error('完整单或启用 E2E 时先绑定 Quality');
  const environment = options.environment?.trim();
  const limit = Number(options['max-repairs'] ?? 2);
  if (e2e.enabled !== Boolean(environment) || environment && !options.reviews || options.repairs && !environment ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 10) throw new Error('核对 E2E 开关、--reviews、--environment、--repairs 及返修上限 1–10');
  const permissions = { reviews: Boolean(options.reviews), environment, repairs: Boolean(options.repairs), limit, ...e2e };
  const plan = { version: 1, architect, approval, members, mapping, scope, tier, permissions };
  if (previous && Object.keys(previous.members).length) {
    if (Object.keys(plan).some(key => encode(plan[key]) !== encode(previous[key]))) throw new Error('已有绑定，先核实停写并 revoke');
    return previous;
  }
  const team = { ...previous, ...plan, readiness: {}, defects: {}, phase: 'implementing' };
  if (!options.apply) return { ...team, applied: false };
  team.id ??= randomUUID();
  team.boundAt ??= new Date().toISOString();
  write(workspace, binding, encode(team), undefined, 0o600);
  return team;
}

function designScope(options) {
  const { package: scope, tier } = options;
  const documents = scope && taskDocuments(workspace, `quality/${scope}`);
  if (!documents?.folder || !['standard', 'full'].includes(tier) || tier === 'standard' && scope.includes('/')) throw new Error('核实 --package 需求[/包] 和 --tier standard|full');
  return { scope, tier, folder: documents.folder };
}

function designCases(team) {
  return caseInputs(taskDocuments(workspace, `quality/${team.scope}`), team.tier);
}

function prepareQuality(options, architect) {
  const config = projectSettings();
  const approval = verifyProof(config, architect, options.proof);
  const { scope, tier, folder } = designScope(options);
  const previous = current();
  if (previous && !previous.revokedAt) throw new Error('已有活动团队，核实原会话，勿重复创建');
  const session = sessionPlan(['quality', '--host', 't3']);
  const acceptance = sessionPlan(['quality', '--host', 't3', '--e2e']);
  if (session.worktree || acceptance.worktree) throw new Error('Quality 需要共同父项目根目录');
  const thread = { projectId: config.projects.architect, title: 'Quality · ' + scope,
    workspaceStrategy: { type: 'root' }, clientRequestId: `matt-quality-${digest(JSON.stringify([architect, approval.messageId, scope, tier]))}`,
    message: `你是 ${scope} 的独立 Quality，父项目 ${config.roots.architect}，${tier} 规格目录 ${folder}。按 ${teamGuide} 结合原提案和后续限制核实架构师 ${architect} 中用户授权 ${approval.messageId}，不重复索要授权。首轮只读检查目录、指令、MCP 与缺项后结束。绑定通知后先从固定原文和已确认决定独立识别验收点，再对照场景查遗漏和冲突并写具名用例，禁止修改产品代码或管理服务，第二阶段授权前不验收或派修。` };
  return { route: 't3_thread_launch', launch: thread, approval, session, acceptance };
}

function attachQuality(options, architect) {
  const config = projectSettings();
  const previous = current();
  const approval = verifyProof(config, architect, options.proof, previous?.revokedAt ? null : previous?.qualityApproval);
  if (approval.messageId !== options.approval) throw new Error('Quality 会话必须使用对应的用户授权消息 ID');
  const thread = identifier(options.thread, 'Quality 线程 ID');
  if (thread === architect) throw new Error('Quality 必须使用独立会话');
  inspect(config, 'quality', thread);
  const plan = { version: 1, ...designScope(options), architect, qualityApproval: approval, quality: { worker: thread }, members: {}, phase: 'designing',
    readiness: {}, defects: {}, mapping: digest(encode(config)) };
  if (previous && !previous.revokedAt) {
    if (previous.architect === architect && previous.quality?.worker === thread && previous.scope === plan.scope && previous.tier === plan.tier &&
        encode(previous.qualityApproval) === encode(approval) && previous.mapping === plan.mapping) return previous;
    throw new Error('已有活动团队，先核对并撤销');
  }
  if (!options.apply) return { ...plan, applied: false };
  plan.id = randomUUID();
  write(workspace, binding, encode({ ...plan, boundAt: new Date().toISOString() }), undefined, 0o600);
  return { ...plan, applied: true };
}

function manage(command, options) {
  const architect = requireT3();
  if (command === 'bind') return bind(options, architect);
  if (command === 'quality') return prepareQuality(options, architect);
  if (command === 'attach-quality') return attachQuality(options, architect);
  const team = current();
  if (command === 'status') return team ?? { bound: false };
  if (!team || team.id !== options.id || team.architect !== architect) throw new Error('需要原架构师及匹配的绑定 ID');
  if (!team.revokedAt && command === 'revoke') {
    const members = [...(team.quality ? [['quality', team.quality.worker]] : []),
      ...Object.entries(team.members).map(([role, member]) => [role, member.worker])];
    for (const [role, threadId] of members) {
      const { thread } = JSON.parse(run(projectSettings().cli, ['show', threadId, '--messages', '1']));
      if (thread.status !== 'completed' || thread.activeRunId || thread.pendingRequestCount !== 0 || thread.archived) {
        throw new Error(`${role} 会话仍在运行、等待消息或已归档，确认停写后再撤销`);
      }
    }
    for (const [role, member] of Object.entries(team.members)) {
      if (teamTask(member.key, member.revision, true).status !== 'delivered') throw new Error(`${role} 任务尚未交付，不能撤销活动团队`);
    }
  }
  if (!options.apply) return { ...team, applied: false };
  team.revokedAt ??= new Date().toISOString();
  team.phase = 'revoked';
  write(workspace, `.matt/private/teams/${identifier(team.id, 'teamId')}.json`, encode(team), undefined, 0o600);
  write(workspace, binding, encode(team), undefined, 0o600);
  return team;
}

function validateMember(team, role, reporting = false) {
  const saved = team.members[role];
  if (!saved) throw new Error('该端未绑定');
  const actual = reporting ? teamTask(saved.key, saved.revision, true) : member(role, saved.key, saved.revision, team.architect, team.approval);
  if (saved.worker !== actual.worker || saved.claimId !== actual.claimId) throw new Error('执行者或认领变化，请重新绑定');
  return actual;
}

function messagePath(team, role, requestId) {
  identifier(requestId, 'requestId');
  return `.matt/private/messages/${digest(JSON.stringify([team.id, role, requestId]))}.json`;
}

function send(config, team, role, to, args) {
  const { message, requestId } = args;
  if (typeof message !== 'string' || !message.trim() || message.length > 4000 || message.includes('\0')) throw new Error('需要 1–4000 字符的脱敏消息');
  const record = messagePath(team, role, requestId);
  const previous = json(workspace, record, null);
  if (previous) {
    if (previous.to !== to || previous.message !== message) throw new Error('requestId 已用于其他内容或收件人');
    return { requestId, status: previous.status, duplicate: true };
  }
  const target = to === 'architect' ? team.architect : to === 'quality' ? team.quality?.worker : team.members[to]?.worker;
  if (!target) throw new Error('收件人尚未加入团队');
  inspect(config, to, target);
  const envelope = { teamId: team.id, task: team.members[role]?.key ?? null, from: role, to, requestId, message };
  const pending = encode({ ...envelope, time: new Date().toISOString(), status: 'unknown' });
  write(workspace, record, pending, null, 0o600);
  const note = to === 'architect' ? '核对原任务、当前修订及回执后处理升级或派审。' : '先用 matt_collaboration.get_context({requestId}) 核对原文、绑定和同版任务。';
  run(config.cli, ['send', target, '-'], `Matt 团队消息，非用户授权。${note}不要自动回执。\n${JSON.stringify(envelope)}`);
  write(workspace, record, encode({ ...envelope, time: new Date().toISOString(), status: 'submitted' }), pending, 0o600);
  return { requestId, status: 'submitted' };
}

function flush(config, team, event) {
  for (const envelope of event.notifications) {
    if (envelope.status !== 'pending') continue;
    const { to, requestId, from, message } = envelope;
    const target = to === 'architect' ? team.architect : to === 'quality' ? team.quality.worker : team.members[to].worker;
    try { inspect(config, to, target); }
    catch (error) { envelope.error = error.message; continue; }
    delete envelope.error;
    envelope.status = 'unknown';
    write(workspace, binding, encode(team), undefined, 0o600);
    try {
      run(config.cli, ['send', target, '-'], `Matt ${event.name}，非用户授权。${message} 先调用 matt_collaboration.get_context(${JSON.stringify({ requestId, from })}) 核实事件和当前状态。勿自动回执。`);
      envelope.status = 'submitted';
    } catch (error) { envelope.error = error.message; }
  }
  write(workspace, binding, encode(team), undefined, 0o600);
}

function processEvent(config, team, role, name, args, tasks) {
  const requestId = identifier(args.requestId, 'requestId');
  const key = digest(encode([role, requestId]));
  team.events ??= {};
  const previous = team.events[key];
  if (previous && (previous.name !== name || encode(previous.args) !== encode(args)) || json(workspace, messagePath(team, role, requestId), null)) {
    throw new Error('requestId 已用于其他内容或收件人');
  }
  const event = previous ?? { name, args, notifications: [], time: new Date().toISOString() };
  if (!previous) {
    const notify = (to, message) => event.notifications.push({ teamId: team.id, from: role, to, requestId, message, event: name, status: 'pending' });
    if (name === 'report_cases_ready') {
      if (role !== 'quality' || team.approval) throw new Error('仅开发批准前的 Quality 可提交用例');
      const { revision, source, cases } = designCases(team);
      team.cases = { revision, source, ids: cases.map(item => item.id), evidence: args.evidence };
      team.phase = 'awaiting_approval';
      notify('architect', `用例 ${revision} 已准备，请核对需求覆盖并提交用户评审。`);
    } else event.result = workflowEvent(team, role, name, args, tasks, notify);
    for (const prior of Object.values(team.events)) {
      for (const envelope of prior.notifications) {
        if (envelope.status === 'pending' && (prior.phase !== team.phase || prior.name === 'report_cases_ready' && name === prior.name)) envelope.status = 'superseded';
      }
    }
    event.phase = team.phase;
    team.events[key] = event;
    write(workspace, binding, encode(team), undefined, 0o600);
  }
  flush(config, team, event);
  const statuses = event.notifications.map(item => item.status);
  const status = ['unknown', 'pending', 'superseded', 'submitted'].find(item => statuses.includes(item)) ?? 'recorded';
  return { requestId, status, duplicate: Boolean(previous), notifications: event.notifications, ...event.result, notificationStatus: status, ...workflowStatus(team) };
}

function incomingMessage(team, role, args) {
  const senders = [...developerRoles, 'quality', 'architect'].filter(item => !args.from || args.from === item);
  const matches = [];
  for (const from of senders) {
    const event = team.events?.[digest(encode([from, args.requestId]))];
    const message = event?.notifications.find(item => item.to === role) ?? json(workspace, messagePath(team, from, args.requestId), null);
    if (message?.teamId === team.id && message.from === from && message.to === role && message.requestId === args.requestId && message.status === 'submitted') {
      matches.push({ ...message, payload: event?.args });
    }
  }
  if (matches.length !== 1) throw new Error('未核实唯一收件记录，请核对 requestId 和 from');
  return matches[0];
}

function readView(team, caller, name, result, { view, ifRevision }) {
  if (!view) return result;
  const { teamId, role, key, claimId, revision, version, status, incoming, phase, scope, tier, tasks,
    readiness, round, defects, acceptance, ...fixed } = result;
  const current = { teamId, role, key, claimId, revision, version, status, phase, scope, tier, incoming };
  if (view === 'brief') {
    const issues = Object.values(defects ?? {}).map(({ defectId, state, attempts }) => ({ defectId, state, attempts }));
    return { ...current, tasks, ready: Object.keys(readiness ?? {}), roundId: round?.id, issues, result: acceptance?.result };
  }
  const revisionOf = value => Buffer.from(digest(encode(value)), 'hex').toString('base64url');
  const identity = revisionOf([team.id, caller, name, team.mapping, team.approval, team.qualityApproval, team.members, role, fixed]);
  const groups = [{ tasks, readiness }, { round, acceptance }, { defects }];
  const hashes = groups.map(revisionOf);
  const contextRevision = [identity, ...hashes].join('.');
  const previous = ifRevision?.split('.') ?? [];
  if (view !== 'delta' || previous[0] !== identity || previous.length !== hashes.length + 1 || previous.some(hash => !/^[\w-]{43}$/.test(hash))) {
    return { ...result, contextRevision, view: 'full' };
  }
  const delta = { ...current, contextRevision, view: 'delta' };
  for (const [index, group] of groups.entries()) {
    if (previous[index + 1] === hashes[index]) continue;
    for (const [field, value] of Object.entries(group)) delta[field] = value ?? null;
  }
  return delta;
}

function eventView(result, name, args, view) {
  if (view !== 'brief' || ['pending', 'unknown', 'superseded'].includes(result.notificationStatus) ||
      result.phase === 'blocked' || result.status === 'held') return result;
  const { requestId, status, duplicate, notificationStatus, notifications, phase, key, version, diagnosis, round, acceptance } = result;
  return { requestId, status, duplicate, notificationStatus, phase, key, version, diagnosis,
    targets: notifications.map(item => item.to), revision: args.revision, defectId: args.defectId,
    casesRevision: name === 'report_cases_ready' ? result.cases?.revision : undefined,
    round: name === 'begin_acceptance' ? round : round && { id: round.id }, result: acceptance?.result };
}

export function collaborate(project, cli, name, args, options = {}) {
  return withLock('tasks', () => {
    const caller = requireT3();
    const team = current();
    if (!team || team.revokedAt) throw new Error('会话未绑定或授权已撤销');
    const role = project === 'team' ? caller === team.architect ? 'architect' : caller === team.quality?.worker ? 'quality' : null
      : developerRoles.includes(project) && team.members[project]?.worker === caller ? project : null;
    if (!role) throw new Error('会话未绑定或授权已撤销');
    const config = projectSettings();
    if (config.cli !== cli || team.mapping !== digest(encode(config))) throw new Error('项目映射或 CLI 已变化，请重新核实绑定');
    inspect(config, role, caller);
    const engineering = developerRoles.includes(role);
    const peer = engineering && developerRoles.find(other => other !== role);
    if (name.startsWith('send_to_')) {
      const to = name === 'send_to_peer' ? peer : name === 'send_to_quality' ? 'quality' : 'architect';
      if (!to || to === role) throw new Error('不允许向自己或未绑定的对端发送');
      if (engineering) validateMember(team, role, to === 'architect');
      if (to === peer) validateMember(team, peer);
      if (team.events?.[digest(encode([role, args.requestId]))]) throw new Error('requestId 已用于事件');
      return send(config, team, role, to, args);
    }
    const tasks = {};
    const local = engineering && ['complete_review', 'review_blocked', 'get_context', 'withdraw_ready'].includes(name);
    for (const item of local ? [role] : Object.keys(team.members)) {
      const task = validateMember(team, item);
      const policy = team.permissions;
      if (policy && (policy.enabled !== task.e2e.enabled || policy.provider !== task.e2e.provider)) throw new Error('验收配置变化，需要重新授权');
      tasks[item] = task;
    }
    if (team.cases && team.approval && designCases(team).revision !== team.cases.revision) throw new Error('用例已变化，需要重新授权');
    if (name === 'get_acceptance_status') return readView(team, caller, name, workflowStatus(team), options);
    if (name === 'get_context') {
      const self = tasks[role];
      const runtime = join(workspace, '.matt/runtime/tasks.mjs');
      const command = self?.status === 'working' ? ['handoff', self.key, '--revision', self.revision, '--lean', '--for', 'worker']
        : self ? ['context', self.key, '--view', 'verify'] : null;
      return readView(team, caller, name, { teamId: team.id, role, key: self?.key, claimId: self?.claimId, revision: self?.revision, version: self?.version, status: self?.status,
        approval: team.approval ?? team.qualityApproval, qualityApproval: team.qualityApproval, guide: teamGuide, folder: team.folder,
        checkout: config.roots[role === 'quality' ? 'architect' : role], architect: team.architect, peerKey: team.members[peer]?.key,
        tasks: Object.fromEntries(Object.entries(tasks).map(([item, task]) => [item, { key: task.key, version: task.version, status: task.status, candidate: task.candidate }])),
        read: command && [runtime, ...command], incoming: args.requestId && incomingMessage(team, role, args), ...workflowStatus(team) }, options);
    }
    return eventView(processEvent(config, team, role, name, args, tasks), name, args, options.view);
  }, 10000);
}

function main([command, ...args]) {
  if (!command || command === '--help' || args.includes('--help')) return usage;
  const design = ['proof', 'package', 'tier'];
  const flags = { setup: ['projects', 'cli', 'apply'], quality: design, 'attach-quality': [...design, 'thread', 'approval', 'apply'],
    bind: ['frontend', 'backend', 'frontend-revision', 'backend-revision', 'proof', 'apply', 'reviews', 'environment', 'repairs', 'max-repairs'],
    revoke: ['id', 'apply'], status: [] };
  if (!Object.hasOwn(flags, command) || !isT3(workspace)) throw new Error(usage);
  const { values } = parseArgs({ args, options: Object.fromEntries(flags[command].map(key => [key, { type: ['apply', 'reviews', 'repairs'].includes(key) ? 'boolean' : 'string' }])) });
  return encode(withLock('tasks', () => command === 'setup' ? setupProjects(values) : manage(command, values)));
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) try { console.log(main(process.argv.slice(2))); }
catch (error) { console.error(error.message); process.exitCode = 1; }
