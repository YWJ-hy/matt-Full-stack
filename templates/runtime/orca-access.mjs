import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createClient, localBots } from '../orca/cli.mjs';
import { currentRoom } from './orca-room.mjs';
import { botRoute, chatTitle } from './orca-chat.mjs';
import { digest, encode, json, safePath, write } from './workspace-files.mjs';

export function orcaCaller(root, { room = currentRoom(root), preview = false } = {}) {
  if (room) return room;
  const session = process.env.ORCA_AGENT_SESSION_ID;
  if (!session && preview) return;
  const state = json(root, '.matt/private/orca-install.json', null);
  if (!state && (!session || !json(root, '.matt/orca.json', null))) return;
  if (!session || !state) throw new Error('请从本项目已登记的 Orca Bot 会话操作，无法核实身份时停止派单和开工');
  const config = json(root, '.matt/orca.json');
  if (state.format !== 1 || !config.projectId || state.projectId !== config.projectId || resolve(state.workspaceRoot) !== resolve(root)) {
    throw new Error('Orca 安装状态与本项目不符，请核对绑定');
  }
  const local = localBots(createClient());
  function bound(role) {
    const binding = state.bots[role];
    const matches = local.filter(bot => bot.name.toLowerCase() === config.bots[role]);
    const bot = matches[0];
    if (!binding || matches.length !== 1 || !bot.id || bot.id !== binding.id || bot.paused || (binding.agent && bot.agent !== binding.agent)) {
      throw new Error(`请核对本项目 ${role} Bot 的身份、工具和暂停状态`);
    }
    const marker = json(binding.home, '.matt-orca.json');
    if (marker.format !== 1 || marker.botId !== bot.id || marker.role !== role || marker.projectId !== state.projectId || resolve(marker.workspaceRoot) !== resolve(root)) {
      throw new Error(`${role} Bot 身份标记与项目绑定不符`);
    }
    return bot;
  }
  const callers = local.filter(bot => bot.self);
  const roles = Object.keys(config.bots).filter(role => role !== 'matt' && state.bots[role]?.id === callers[0]?.id);
  if (callers.length !== 1 || roles.length !== 1 || bound(roles[0]) !== callers[0]) {
    throw new Error('无法核实本项目唯一的 Orca Bot 身份，请运行 doctor');
  }
  return { role: roles[0], actor: `orca_session_id:${session}`, bound };
}

export function requireRole(caller, ...roles) {
  if (caller && !roles.includes(caller.role)) {
    throw new Error(`Orca 职责限制：当前为 ${caller.role}，仅 ${roles.join(' 或 ')} Bot 可执行。请定向交接；流程异常时停下报告，不得代建树或启动 worker`);
  }
}

export function notifyBot(root, caller, role, subject, body, revision, requirement, owner) {
  const name = `.matt/private/orca-events/${digest(JSON.stringify([role, revision]))}.json`;
  const path = safePath(root, name);
  const target = caller.members ? caller.members[role]?.botId : caller.bound(role).id;
  if (!target) throw new Error(`当前话题缺少 ${role} Bot`);
  const route = !caller.members ? botRoute(root, requirement, target) : null;
  function existing() {
    const previous = json(root, name, null);
    if (!previous) return null;
    if (previous.status === 'sent' && previous.target === target && previous.messageId) return previous;
    throw new Error(`原通知送达不明或接收人已变化，请核对 ${name}，不重复发送`);
  }
  const previous = existing();
  if (previous) return previous;
  const chat = route?.resolve(owner);
  if (chat === 'new') {
    body = `${subject}：${body}`;
    subject = chatTitle(root, requirement, role);
  }
  const pending = { role, target, status: 'unknown' };
  const before = encode(pending);
  mkdirSync(dirname(path), { recursive: true });
  try { writeFileSync(path, before, { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return existing();
  }
  const args = ['orchestration', 'send', '--to', `bot:${target}`, '--type', 'handoff', ...(chat ? ['--chat', chat] : []), '--subject', subject, '--body', body];
  const result = route ? route.send(args, chat) : createClient().run(args);
  if (typeof result.messageId !== 'string' || !result.messageId.trim()) throw new Error(`通知缺少消息 ID，请核对 ${name}`);
  const sent = { ...pending, status: 'sent', messageId: result.messageId, ...(result.chatId && { chatId: result.chatId }) };
  write(root, name, encode(sent), before, 0o600);
  return sent;
}

export function requireDesigner(root, id, role, choiceId) {
  const design = json(root, `.matt/private/review-requests/design-${digest(id)}.json`, null);
  const binding = json(root, '.matt/private/orca-install.json').bots[role];
  const assigned = design && design.botId === binding?.id && (design.status === 'local' && role === 'frontend' || design.status === 'sent' && design.messageId);
  if (!['ux', 'frontend'].includes(role) || !binding || (design ? !assigned || choiceId && choiceId !== design.request : role !== 'ux' || choiceId)) {
    throw new Error('请由本版已委派的设计负责人操作');
  }
}

export function checkTaskRole(caller, command, role, actor, e2e) {
  if (!caller) return;
  if (command === 'verify') requireRole(caller, e2e ? 'quality' : role);
  else if (['sent', 'receipt'].includes(command)) requireRole(caller, 'architect');
  else if (['approve', 'dispatch', 'claim', 'hold', 'cancel'].includes(command)) requireRole(caller, 'architect', role);
  else requireRole(caller, role);
  if (actor !== undefined && actor !== caller.actor &&
      (caller.members || actor !== process.env.ORCA_AGENT_SESSION_ID)) {
    throw new Error(`请使用当前 Orca 会话的 --actor ${caller.actor}`);
  }
}
