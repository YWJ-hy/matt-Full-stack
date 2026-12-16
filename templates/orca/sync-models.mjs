import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { launchArgs } from '../runtime/launch.mjs';
import { sessionPlan } from '../runtime/sessions.mjs';
import { json, read } from '../runtime/workspace-files.mjs';
import { botRoot, checkBotHome, configuration, loadState, statePath, stateWriter, withOrcaLock } from './bindings.mjs';
import { createClient, localBots } from './cli.mjs';
import { botSettings, planLaunches, syncBot, unmanageSettings } from './launch.mjs';

const root = realpathSync(join(import.meta.dirname, '../..'));

function synchronize(client, homes, apply, log) {
  const { config, change } = configuration(root);
  if (change || !read(root, statePath)) throw new Error('请先用 matt-orca.mjs apply 完成当前项目的 Bot 登记');
  const state = loadState(root, config, json(root, '.matt/manifest.json').version);
  const save = stateWriter(root, state);
  const settings = botSettings(root, config);
  const targets = Object.keys(config.bots).filter(role => settings[role] || state.bots[role]?.synced);
  const local = targets.length ? localBots(client) : [];
  const bots = targets.map(role => {
    const name = config.bots[role];
    const binding = state.bots[role];
    const matches = local.filter(bot => bot.name.toLowerCase() === name);
    if (!binding || matches.length !== 1 || matches[0].id !== binding.id || matches[0].agent !== binding.agent) {
      throw new Error(`${name} 的本机身份或工具与登记不符，请先用 matt-orca.mjs doctor 核对绑定`);
    }
    checkBotHome({ root, projectId: config.projectId, role, botId: binding.id, home: binding.home, homes, bound: true });
    return { role, name, id: binding.id, agent: binding.agent, home: binding.home };
  });
  const projected = structuredClone(state.bots);
  for (const { role } of bots) {
    const { model, effort } = settings[role] ?? {};
    projected[role].synced = { model, effort };
  }
  const sessions = sessionPlan(['--host', 'orca'], { botBindings: projected });
  if (bots.length) {
    const { commands } = client.run(['agent-context']);
    if (!Array.isArray(commands)) throw new Error('无法读取 Orca 命令能力，请更新 Orca');
    const pending = [];
    planLaunches({ bots, settings, state, commands, sessions, pending, client, resync: true });
    const mismatch = pending.find(item => item.kind === 'bot-agent');
    if (mismatch) throw new Error(mismatch.detail);
  }
  let updated = 0;
  for (const bot of bots) {
    const binding = state.bots[bot.role];
    const removed = Object.keys(binding.synced ?? {}).filter(key => !bot.settings?.[key]);
    if (!bot.sync && !removed.length) continue;
    const details = launchArgs(bot.sync ?? {});
    if (removed.length) details.push(`停止管理 ${removed.join('、')}（保留 Orca 原值）`);
    log(`${bot.name} · ${details.join(' ')}`);
    if (apply) {
      unmanageSettings(binding, bot.settings);
      const receipt = bot.sync && syncBot(bot, client, binding);
      save();
      log(receipt ? `  已核实 · ${launchArgs(receipt).join(' ')}` : '  已停止管理，未修改 Orca');
    }
    updated++;
  }
  log(updated ? `${apply ? '同步完成' : '预览完成'}，涉及 ${updated} 个 Bot。` : '无需同步，没有受管的 Bot 模型或推理强度。');
  log('Worker 和 Reviewer 在新派发时读取 sessions.json，现有会话保持不变。');
}

export function syncModels({ client = createClient(), homes = botRoot(), apply = false, log = console.log } = {}) {
  log(`Orca 模型${apply ? '同步' : '预览（只读）'} · ${root}`);
  const run = () => synchronize(client, homes, apply, log);
  if (apply) return withOrcaLock(root, run);
  return run();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: { apply: { type: 'boolean' }, help: { type: 'boolean' } } });
    if (values.help) console.log('node .matt/orca/sync-models.mjs [--apply] 默认只读预览，加 --apply 每次重新下发已登记 Bot 显式配置的模型和推理强度并核对回执。');
    else syncModels(values);
  } catch (error) {
    console.error('操作中止。', error.code === 'EEXIST' ? 'Orca 安装或同步正在进行，请稍后再试。' : error.message);
    process.exitCode = 1;
  }
}
