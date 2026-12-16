import { checkLaunch, launchArgs, launchKeys, resolveModel } from '../runtime/launch.mjs';
import { json } from '../runtime/workspace-files.mjs';

export function botSettings(root, config) {
  const settings = {};
  let aliases;
  for (const [role, choices] of Object.entries(config.botSettings ?? {})) {
    const label = `botSettings.${role}`;
    if (!Object.hasOwn(config.bots, role)) throw new Error(`${label} 没有对应的 bots.${role}`);
    if (!choices || typeof choices !== 'object' || Array.isArray(choices) || Object.keys(choices).some(key => !launchKeys.includes(key))) {
      throw new Error(`${label} 仅允许 agent、model、effort`);
    }
    checkLaunch(choices, label);
    const resolved = { ...choices };
    if (choices.model) {
      if (['inherit', 'bot-default'].includes(choices.model)) throw new Error(`${label} 请省略 model 以保留 Orca 默认模型`);
      resolved.model = resolveModel(choices.model, label, () => aliases ??= json(root, '.matt/private/models.json'));
    }
    settings[role] = resolved;
  }
  return settings;
}

function requireFlags(commands, command, keys) {
  const flags = commands.find(entry => entry.command === command)?.flags ?? [];
  for (const key of keys) if (!flags.includes(key)) throw new Error(`当前 Orca 不支持 ${command} --${key}，请先更新 Orca`);
}

export function planLaunches({ bots, settings, state, commands, sessions, pending, client, resync = false }) {
  const agents = new Set();
  for (const bot of bots) {
    const desired = settings[bot.role];
    const saved = state.bots[bot.role];
    const previous = saved?.agent === bot.agent ? saved?.synced : undefined;
    if (previous) {
      bot.lastSynced = previous;
      const unmanaged = Object.keys(previous).filter(key => !desired?.[key]);
      if (unmanaged.length) pending.push({ kind: 'bot-unmanage', role: bot.role, detail: `apply 将停止管理 ${bot.name} 的 ${unmanaged.join('、')}，不重置 Orca 设置` });
    }
    if (!desired) continue;
    bot.settings = desired;
    if (desired.agent && bot.agent && desired.agent !== bot.agent) {
      pending.push({ kind: 'bot-agent', role: bot.role, detail: `${bot.name} 已使用 ${bot.agent}，配置为 ${desired.agent}。工具仅在创建时指定，不自动重建或同步该 bot 的模型和推理强度，请核对配置` });
      continue;
    }
    if (desired.agent) agents.add(desired.agent);
    if (bot.status === 'missing' && bot.role !== 'architect') requireFlags(commands, 'bot create', Object.keys(desired));
    if (!bot.home) continue;
    const managed = ['model', 'effort'].filter(key => desired[key] !== undefined);
    if (!managed.length || (!resync && managed.every(key => previous?.[key] === desired[key]))) continue;
    requireFlags(commands, 'bot set', ['bot', ...managed]);
    bot.sync = Object.fromEntries(managed.map(key => [key, desired[key]]));
    pending.push({ kind: 'bot-settings', role: bot.role, detail: `apply 将同步 ${bot.name} 的 ${launchArgs(bot.sync).join(' ')}` });
  }
  for (const session of Object.values(sessions)) {
    for (const target of [session, ...Object.values(session.reviewers ?? {}), ...(session.e2e ? [session.e2e] : [])]) {
      if (target.agentSource === 'role') agents.add(target.agent);
      if (target.agentSource === 'role' || target.effort || target.mode === 'worker') {
        requireFlags(commands, 'orchestration worker-start', launchKeys.filter(key => target[key]));
      }
    }
  }
  if (!agents.size) return;
  if (!commands.some(entry => entry.command === 'agent installed')) throw new Error('当前 Orca 无法检查 agent installed，请先更新 Orca');
  const installed = client.run(['agent', 'installed']).agents;
  if (!Array.isArray(installed)) throw new Error('无法识别 Orca 已安装工具清单');
  const missing = [...agents].filter(id => !installed.some(agent => agent.id === id));
  if (missing.length) throw new Error(`本机 Orca 未检测到工具：${missing.join('、')}，请核对 orca agent installed`);
}

export function unmanageSettings(binding, settings) {
  if (!binding.synced) return;
  for (const key of ['model', 'effort']) if (!settings?.[key]) delete binding.synced[key];
  if (!Object.keys(binding.synced).length) delete binding.synced;
}

export function syncBot(bot, client, binding) {
  const { bot: updated } = client.run(['bot', 'set', '--bot', bot.id, ...launchArgs(bot.sync)]);
  if (updated?.id !== bot.id || updated.agent !== bot.agent || updated.name?.toLowerCase() !== bot.name ||
      (bot.sync.model && updated.launch?.model !== bot.sync.model) ||
      (bot.sync.effort && updated.launch?.options?.effort !== bot.sync.effort)) {
    throw new Error(`${bot.name} 的 bot set 回执与身份或设置不符，请在 Orca 核实；未自动重试`);
  }
  binding.synced = { ...binding.synced, ...bot.sync };
  return { model: updated.launch.model, effort: updated.launch.options?.effort };
}
