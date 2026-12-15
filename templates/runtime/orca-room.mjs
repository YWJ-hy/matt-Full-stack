import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { validDirectoryId } from './task-spec.mjs';
import { digest, encode, json, read, write } from './workspace-files.mjs';

const registry = '.matt/private/orca-room.json';
const seatPrefix = 'bot-group-member-';
const address = session => `orca_session_id:${session}`;
export const isRoomAddress = value => typeof value === 'string' && value.startsWith(address(seatPrefix));

function store(query) {
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite) throw new Error('群聊核验需要 Node 22.13+ 或启用 --experimental-sqlite');
  const base = process.platform === 'win32' ? process.env.APPDATA : process.platform === 'darwin'
    ? join(homedir(), 'Library/Application Support') : process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  const folder = process.env.ORCA_USER_DATA_PATH || join(base, 'Orca');
  let database;
  try {
    database = new sqlite.DatabaseSync(join(folder, 'orchestration.db'), { readOnly: true });
    return query(database);
  } catch (error) {
    if (error.code?.startsWith('ERR_SQLITE') || error instanceof SyntaxError) throw new Error('无法只读核实本机 Orca 群聊，请核对版本和数据目录，回原话题重试');
    throw error;
  } finally { database?.close(); }
}

function roomSeat(session) {
  const records = store(database => database.prepare('SELECT record FROM bot_groups WHERE instr(record, ?) > 0').all(session));
  const matches = [];
  for (const { record } of records) {
    const group = JSON.parse(record);
    for (const thread of [group, ...(group.threads ?? [])]) {
      if (thread.members.some(member => member.sessionId === session)) matches.push({ group, thread });
    }
  }
  if (matches.length !== 1) throw new Error('找不到唯一的当前 Orca 群聊话题，请在原话题核对成员');
  return matches[0];
}

export function projectGroups(root, projectId, memberIds) {
  const architect = memberIds.architect;
  if (!architect) return [];
  const bound = json(root, registry, null);
  const records = store(database => database.prepare('SELECT record FROM bot_groups WHERE instr(record, ?) > 0').all(architect));
  const matches = [];
  for (const { record } of records) {
    const group = JSON.parse(record);
    const ids = group.members.map(member => member.botId);
    if (group.hostId !== 'local' || group.remoteMembers?.length || !ids.includes(architect) || ids.some(id => !Object.values(memberIds).includes(id))) continue;
    matches.push({ name: group.name, bound: bound?.projectId === projectId && bound.groupId === group.id,
      defaultArchitect: group.replyMode?.kind === 'bot' && group.replyMode.botId === architect,
      missing: Object.keys(memberIds).filter(role => !ids.includes(memberIds[role])) });
  }
  return matches;
}

function roomIndex(root, projectId, groupId) {
  const index = json(root, registry, { version: 1, projectId, groupId, topics: [] });
  if (index.version !== 1 || index.projectId !== projectId || index.groupId !== groupId || !Array.isArray(index.topics)) {
    throw new Error('当前群与本项目已绑定的 Orca 群不符，请回原项目群');
  }
  return index;
}

export function currentRoom(root, expectedRole) {
  const session = process.env.ORCA_AGENT_SESSION_ID;
  if (!session?.startsWith(seatPrefix)) return;
  const { group, thread } = roomSeat(session);
  const config = json(root, '.matt/orca.json');
  const state = json(root, '.matt/private/orca-install.json');
  const { projectId } = config;
  if (!projectId || projectId !== state.projectId || resolve(state.workspaceRoot) !== resolve(root) ||
      group.hostId !== 'local' || !group.id || group.remoteMembers?.length) throw new Error('群聊只支持本项目已登记的本机 bot');
  const members = {};
  let role;
  for (const member of thread.members) {
    const found = Object.keys(config.bots).find(name => name !== 'matt' && state.bots[name]?.id === member.botId);
    if (!member.botId || !member.sessionId?.startsWith(seatPrefix) || !found || members[found] || !group.members.some(entry => entry.botId === member.botId)) {
      throw new Error('群内存在未绑定或重复成员，请核对项目 bot');
    }
    members[found] = { botId: member.botId, session: address(member.sessionId) };
    if (member.sessionId === session) role = found;
  }
  if (!members.architect || !role || (expectedRole && expectedRole !== role) || group.members.length !== thread.members.length ||
      (thread !== group && !thread.id) || new Set(thread.members.map(item => item.sessionId)).size !== thread.members.length) {
    throw new Error('请核对项目群的 Architect、当前 bot 身份和话题成员');
  }
  const groupId = group.id;
  const threadId = thread === group ? null : thread.id;
  const index = roomIndex(root, projectId, groupId);
  const topic = index.topics.find(item => item.threadId === threadId);
  if (topic && topic.reporter !== 'matt' && members[topic.reporter]?.session !== topic.returnTo) throw new Error('原话题的接单会话已变化，请核对原绑定');
  const defaultArchitect = group.replyMode?.kind === 'bot' && group.replyMode.botId === members.architect.botId;
  return { projectId, groupId, threadId, role, actor: address(session), members, defaultArchitect, ...topic,
    ...(topic?.reporter === 'matt' && { reporter: 'architect', returnTo: members.architect.session, previousOrigin: topic.returnTo }) };
}

export function requireRoom(root, requirement, origin, role) {
  const room = currentRoom(root, role);
  if (!room) {
    if (isRoomAddress(origin) || json(root, registry, null)?.topics.some(item => item.requirement === requirement)) {
      throw new Error('请在已绑定的 Orca 原群聊话题操作');
    }
    return;
  }
  if (!room.requirement || room.requirement !== requirement || (origin !== undefined && origin !== room.returnTo && origin !== room.previousOrigin)) {
    throw new Error('请回本需求的原群聊话题，首次接单用 tasks.mjs room <需求ID> --apply 绑定');
  }
  return room;
}

export function bindRoom(root, requirement, tasks, apply) {
  if (!validDirectoryId(requirement)) throw new Error('需要单段需求 ID');
  const room = currentRoom(root);
  if (!room) throw new Error('请从 Orca 项目群当前话题的 bot 会话运行，不能用私聊或 worker 代绑');
  const { projectId, groupId, threadId, actor, role } = room;
  const index = roomIndex(root, projectId, groupId);
  if (room.requirement && room.requirement !== requirement) throw new Error('本话题已有其他需求，请新建群聊话题');
  if (room.requirement) return { ...room, status: 'bound' };
  if (index.topics.some(item => item.requirement === requirement)) throw new Error('该需求已绑定另一话题，请回原话题续接');
  const hash = digest(requirement);
  if (tasks.some(task => task.key.split('/')[1] === requirement) ||
      [`task-splits/${hash}`, `ux-review/${hash}`, `ux-review/${hash}-choice`].some(file => read(root, `.matt/private/${file}.json`) !== null)) {
    throw new Error('已有任务或确认记录，请沿用原会话，不自动迁移到群聊');
  }
  if (!['architect', 'frontend', 'backend'].includes(role)) throw new Error('仅架构师或直收实现端能绑定需求话题');
  const topic = { requirement, threadId, reporter: role, returnTo: actor };
  if (apply) {
    const previous = read(root, registry);
    if (previous !== null && previous !== encode(index)) throw new Error('群聊登记已变化，请重新核对');
    index.topics.push(topic);
    write(root, registry, encode(index), previous, 0o600);
  }
  return { ...room, ...topic, status: apply ? 'bound' : 'preview' };
}

export function roomAnswer(root, decision, select) {
  const room = requireRoom(root, decision.requirement);
  if (room.actor !== decision.origin) throw new Error('请由原话题提问会话核实答复');
  const name = json(root, '.matt/orca.json').bots[room.role];
  const rows = store(database => database.prepare(`SELECT record FROM bot_group_messages
    WHERE group_id = ? AND coalesce(json_extract(record, '$.threadId'), '') = ?
    AND json_extract(record, '$.author.kind') = 'owner' ORDER BY sequence DESC LIMIT 100`).all(room.groupId, room.threadId ?? ''));
  for (const { record } of rows) {
    const message = JSON.parse(record);
    if (!message.id || message.author?.kind !== 'owner' || message.groupId !== room.groupId || (message.threadId ?? null) !== room.threadId ||
        message.fromItems || message.fromReports || message.mailFollowUp || message.automationRun || message.triggeredBy || message.requester ||
        !message.turns?.some(turn => address(turn.sessionId) === room.actor && turn.botId === room.members[room.role].botId && !turn.revoked)) continue;
    const text = message.text.trim().replace(new RegExp(`^@${name}\\s+`, 'i'), '');
    const answer = select(decision, text, message.id);
    if (answer) return { answer, source: `${room.actor}/${message.id}` };
  }
}

export function roomProgress(room, report, previous) {
  const { phase, total, delivered, passed, notRun, pending, missing } = report.progress;
  const { requirement, returnTo } = room;
  const summary = { phase, total, delivered, passed, notRun, pending: pending.length, missing: missing.length };
  const revision = digest(JSON.stringify([returnTo, requirement, summary, report.tasks.map(task => [task.key, task.version, task.acceptance])]));
  return { requirement, returnTo, revision, changed: previous !== revision, summary: previous === revision ? undefined : summary };
}
