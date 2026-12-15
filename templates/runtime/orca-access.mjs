import { resolve } from 'node:path';
import { createClient, localBots } from '../orca/cli.mjs';
import { currentRoom } from './orca-room.mjs';
import { json } from './workspace-files.mjs';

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
  const roles = Object.keys(config.bots).filter(role => state.bots[role]?.id === callers[0]?.id);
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

export function checkTaskRole(caller, command, role, actor) {
  if (!caller) return;
  if (['begin', 'accept', 'start', 'progress', 'complete', 'deliver', 'transfer'].includes(command)) requireRole(caller, role);
  else requireRole(caller, 'matt', role);
  if (actor !== undefined && actor !== caller.actor &&
      (caller.members || actor !== process.env.ORCA_AGENT_SESSION_ID)) {
    throw new Error(`请使用当前 Orca 会话的 --actor ${caller.actor}`);
  }
}
