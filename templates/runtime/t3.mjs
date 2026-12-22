import { resolveModel } from './launch.mjs';
import { json } from './workspace-files.mjs';

export function isT3(root) {
  const active = json(root, '.matt/manifest.json', {}).host === 't3';
  if (active && process.env.ORCA_AGENT_SESSION_ID) throw new Error('本工作区已切换到 T3 Code，不可从旧 Orca 会话继续派单');
  return active;
}

export function resolveHost(root, requested) {
  if (requested !== undefined && requested !== 't3') throw new Error('--host 仅支持 t3；通用宿主省略该参数');
  const active = isT3(root);
  if (requested && active !== (requested === 't3')) throw new Error('宿主与已安装配置不符，请先预览 matt update --host ' + requested);
  return active ? 't3' : requested;
}

export function t3Session(result, settings, override, values, loadAliases, implementationMode) {
  const { role, worktree } = result;
  const access = { architect: 'specification', quality: 'verification' }[role];
  const choices = { ...settings, ...override, ...values };
  const model = resolveModel(choices.model ?? 'inherit', role, loadAliases);
  if (model === 'bot-default') throw new Error('T3 Code 使用 inherit，不读取 Bot 模型');
  const { agent, effort } = choices;
  const custom = agent || model !== 'inherit' || effort;
  const implementation = !access && result.access === 'implementation';
  let mode = role === 'architect' || role === 'quality' && !custom && !worktree ? 'direct' : 'worker';
  if (implementation) mode = implementationMode ?? settings.implementationMode ?? 'auto';
  if (mode === 'auto' && (custom || worktree)) mode = 'worker';
  if (mode === 'direct' && (custom || worktree)) throw new Error(`${role} 主会话直接执行不可切换模型或另建工作树，请核对 T3 角色配置`);
  return { ...(access && { repository: 'workspace', access }), ...(implementation && { implementationMode: mode }),
    host: 't3', agent, model, effort, mode, freshContext: mode === 'worker',
    route: mode !== 'worker' ? 'parent' : agent || worktree ? 'delegate_task' : 'native',
    isolation: worktree ? 'worktree' : 'shared' };
}

export function t3Packet(prepared) {
  const { key, claimId, read, checkout, base, scope, tests, input, session, reviewers } = prepared;
  const jobs = (reviewers ?? [session]).map(plan => {
    const { role, axes, access, agent, model, effort, route, isolation, resumeWorker } = plan;
    return { role, axes, access, route, isolation, agent, model, effort, resumeWorker };
  });
  const task = { read: [...read, '--for', reviewers ? 'review' : 'worker'], claimId, checkout, base, scope, tests, input, reviewScope: prepared.reviewScope,
    instruction: 'node 执行 read，核实 claimId 和同版输入，按 instruction 做本单，不再委派。' };
  return { host: 't3', key, jobs, task };
}
