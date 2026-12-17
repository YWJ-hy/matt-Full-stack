import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { issueAssets, version } from '../release.mjs';
import { systemEnv } from '../../templates/runtime/system-env.mjs';
import { currentRoom } from '../../templates/runtime/orca-room.mjs';
import { digest, json, read } from './files.mjs';
import { guardScript, planArchitectGuard } from './guard.mjs';
import { botRoot, buildPlan, checkBotHome, configuration, loadState, projectRepos, report, samePath, workspaceSettings } from './plan.mjs';

function readIntake(root, role, { task, session, ifRevision, pending, ifPending, revision, lean, guide }) {
  const args = [join(root, '.matt/runtime/tasks.mjs'), 'intake', '--role', role, '--host', 'orca'];
  if (session !== undefined) args.push(`--session=${session}`);
  if (ifRevision !== undefined) args.push(`--if-revision=${ifRevision}`);
  if (revision !== undefined) args.push(`--revision=${revision}`);
  if (pending) args.push('--pending');
  if (lean) args.push('--lean');
  if (guide) args.push('--guide');
  if (ifPending !== undefined) args.push(`--if-pending=${ifPending}`);
  if (task !== undefined) args.push('--', task);
  try {
    const output = execFileSync(process.execPath, args, { cwd: root, encoding: 'utf8', env: systemEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    return JSON.parse(output);
  } catch (error) { throw new Error(`合并接单失败：${error.stderr?.toString().trim() || error.message}`); }
}

function quickCheck({ root, client, cwd = process.cwd(), homes = botRoot(), intake, ...options }) {
  root = realpathSync(root);
  const { config } = configuration(root);
  const state = loadState(root, config);
  if (state.toolkitVersion !== version || json(root, '.matt/manifest.json').version !== version) throw new Error('安装版本不一致，请先升级并运行完整 doctor');
  const local = client.run(['bot', 'list']).bots.filter(bot => !bot.server);
  const callers = local.filter(bot => bot.self);
  const caller = callers[0];
  const role = Object.keys(config.bots).find(name => config.bots[name] === caller?.name?.toLowerCase());
  const binding = state.bots[role];
  if (callers.length !== 1 || !binding || binding.id !== caller.id || local.filter(bot => bot.name.toLowerCase() === config.bots[role]).length !== 1) {
    throw new Error('请从已登记的本项目 bot 运行快速检查；登记异常请运行完整 doctor');
  }
  if (caller.paused) throw new Error('当前 bot 已暂停');
  if (binding.agent && binding.agent !== caller.agent) throw new Error('当前 bot 工具已变化，请运行完整 doctor 并核对后重新 apply');
  const { home } = checkBotHome({ root, projectId: config.projectId, role, botId: caller.id, home: binding.home, homes, bound: true });
  if (!samePath(realpathSync(cwd), home)) throw new Error(`请从本 bot home ${home} 运行`);
  const guard = role === 'architect' ? planArchitectGuard(home, caller.agent, {}, []) : undefined;
  if (guard?.status === 'pending' || (guard?.status === 'configured' && digest(read(home, guardScript)) !== binding.files[guardScript])) {
    throw new Error('Architect 命令拦截配置或脚本缺失或已变化，请运行完整 doctor');
  }
  for (const file of ['project.json', 'SKILL.md', 'role.md', 'references/protocol.md']) {
    const path = `skills/matt-orca/${file}`;
    if (digest(read(home, path)) !== binding.files[path]) throw new Error(`${path} 缺失或已变化，请运行完整 doctor`);
  }
  const project = json(home, 'skills/matt-orca/project.json');
  const selected = ['frontend', 'backend'].includes(role) ? [role] : undefined;
  const repos = projectRepos(root, config, client.run(['repo', 'list']).repos, selected);
  const { documents, workflow, sessions } = workspaceSettings(root, role, { resolveSessions: !intake });
  if (project.role !== role || project.projectId !== config.projectId || project.workspaceRoot !== root ||
      !isDeepStrictEqual(project.documents, documents) || !isDeepStrictEqual(project.bots, config.bots) ||
      Object.entries(repos).some(([name, repo]) => !repo.selector || repo.selector !== project.repos[name].selector || !samePath(repo.checkout, project.repos[name].checkout))) {
    throw new Error('当前 bot 的项目、文档或仓库映射已变化，请运行完整 doctor');
  }
  for (const path of ['.matt/runtime/tasks.mjs', '.matt/runtime/task-flow.mjs', '.matt/runtime/task-stages.mjs', '.matt/runtime/spec-audit.mjs', '.matt/runtime/task-spec.mjs', '.matt/runtime/task-coverage.mjs', '.matt/runtime/task-progress.mjs', ...Object.keys(issueAssets), '.matt/runtime/docs.mjs', '.agents/skills/matt-full-stack/SKILL.md', '.agents/skills/matt-full-stack/references/coverage.md', '.agents/skills/matt-full-stack/references/issues.md']) {
    if (!read(root, path)?.trim()) throw new Error(`缺少 ${path}，请运行完整 doctor`);
  }
  const checked = { status: 'ready', scope: role, projectId: config.projectId, repos, guard,
    validation: '仅核对当前 bot 和项目映射，不代表团队、工具或业务就绪。' };
  if (process.env.ORCA_AGENT_SESSION_ID) checked.actor = `orca_session_id:${process.env.ORCA_AGENT_SESSION_ID}`;
  const room = currentRoom(root, role);
  if (room) {
    if (options.task !== undefined && options.task.split('/')[1] !== room.requirement) throw new Error('任务不属于当前群聊话题');
    if (options.session !== undefined && options.session !== room.actor) throw new Error('请使用当前群聊话题成员的会话标识');
    options.session = room.actor;
    checked.room = room;
  }
  if (intake) return { ...checked, ...readIntake(root, role, options) };
  return { ...checked, documents, e2e: workflow.e2e.enabled, session: sessions };
}

export function doctor(options) {
  if (options.quick) return quickCheck(options);
  const plan = buildPlan(options);
  return { ...report(plan), status: plan.conflicts.length ? 'conflict' : plan.pending.length || plan.changes.length ? 'pending' : 'ready', validation: '配置与受管文件检查；bot 模型按上次同步回执核对，并非实时查询。未启动 worker、未打开 UX 原型、未运行业务测试，实际执行状态由任务启动回执核实。' };
}
