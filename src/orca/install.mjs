import { version } from '../release.mjs';
import { launchArgs } from '../../templates/runtime/launch.mjs';
import { write } from './files.mjs';
import { buildPlan, installerCommand, report, team } from './plan.mjs';
import { offerInstructions, offerReports } from './soul.mjs';
import { stateWriter, withOrcaLock } from '../../templates/orca/bindings.mjs';
import { syncBot, unmanageSettings } from '../../templates/orca/launch.mjs';
import { installDatabaseDependencies, syncDatabaseBinding } from './database.mjs';

export function apply(options) {
  // Validate destinations and all conflicts before registering projects or proposing bots.
  let plan = buildPlan(options);
  if (plan.conflicts.length) return { ...report(plan), status: 'conflict', applied: [] };
  return withOrcaLock(plan.root, () => {
    const applied = [];
    plan = buildPlan(options);
    if (plan.conflicts.length) return { ...report(plan), status: 'conflict', applied };
    for (const [role, repo] of Object.entries(plan.repos)) {
      if (repo.selector) continue;
      options.client.run(['repo', 'add', '--path', repo.checkout]);
      applied.push({ action: 'register-repo', role, path: repo.checkout });
    }
    // Read the registered identities back; an accepted command alone isn't a binding.
    if (applied.length) {
      plan = buildPlan(options);
      if (Object.values(plan.repos).some(repo => !repo.selector)) throw new Error('注册后仍无法核对 Orca 项目，保留现场，未重复注册');
      if (plan.conflicts.length) return { ...report(plan), status: 'conflict', applied };
    }
    for (const change of plan.changes) {
      write(change.root, change.path, change.next, change.old, change.mode);
      applied.push({ action: change.action, role: change.role, path: change.path });
    }
    const state = structuredClone(plan.state);
    if (state.bots.matt || state.offers.matt) applied.push({ action: 'retire', role: 'matt' });
    delete state.bots.matt;
    delete state.offers.matt;
    state.toolkitVersion = version;
    for (const bot of plan.bots) {
      if (!bot.home) continue;
      const binding = state.bots[bot.role] ??= {};
      if (binding.agent !== bot.agent) delete binding.synced;
      Object.assign(binding, { id: bot.id, home: bot.home, files: bot.files, agent: bot.agent });
      unmanageSettings(binding, bot.settings);
      delete state.offers[bot.role];
    }
    const save = stateWriter(plan.root, state);
    save();
    for (const bot of plan.bots.filter(bot => bot.sync)) {
      syncBot(bot, options.client, state.bots[bot.role]);
      save();
      applied.push({ action: 'bot-set', role: bot.role, name: bot.name, settings: bot.sync });
    }
    if (plan.database.installDependencies) {
      installDatabaseDependencies(plan.root);
      applied.push({ action: 'install-dependencies', path: '.matt/runtime/database-mcp' });
    }
    for (const binding of plan.database.bindings) {
      syncDatabaseBinding(plan.root, binding, options.client);
      if (plan.database.enabledRoles.includes(binding.role)) state.bots[binding.role].databaseTool = true;
      else delete state.bots[binding.role].databaseTool;
      save();
      if (['add', 'remove'].includes(binding.action)) applied.push({ action: binding.action, name: 'matt_db_schema', role: binding.role });
    }

    if (plan.callerRole === 'architect') {
      for (const bot of plan.bots.filter(bot => bot.status === 'missing' && bot.role !== 'architect')) {
        const purpose = team.roles[bot.role].title;
        const does = offerInstructions(installerCommand(plan.root));
        // Persist before the external call. A lost reply must never cause another offer.
        state.offers[bot.role] = { name: bot.name, status: 'unknown' };
        save();
        const receipt = options.client.run(['bot', 'create', '--offer', '--name', bot.name, '--purpose', purpose, '--does', does, '--reports', offerReports, ...launchArgs(bot.settings ?? {})]);
        if (receipt.offered !== true) throw new Error(`${bot.name} 的创建卡片未得到明确回执，请在 Orca 核对；未自动重试`);
        state.offers[bot.role] = { name: bot.name, status: 'pending' };
        save();
        applied.push({ action: 'offer', role: bot.role, name: bot.name });
      }
    }
    const final = buildPlan(options);
    const result = report(final);
    return { ...result, status: final.conflicts.length ? 'conflict' : final.pending.length || final.changes.length ? 'pending' : 'ready', applied };
  });
}
