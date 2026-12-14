import { realpathSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { version } from '../release.mjs';
import { digest, json, read } from './files.mjs';
import { botRoot, buildPlan, checkBotHome, configuration, loadState, projectRepos, report, samePath, workspaceSettings } from './plan.mjs';

function quickCheck({ root, client, cwd = process.cwd(), homes = botRoot() }) {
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
  const { home } = checkBotHome({ root, projectId: config.projectId, role, botId: caller.id, home: binding.home, homes, bound: true });
  if (!samePath(realpathSync(cwd), home)) throw new Error(`请从本 bot home ${home} 运行`);
  for (const file of ['project.json', 'SKILL.md', 'role.md', 'references/protocol.md']) {
    const path = `skills/matt-orca/${file}`;
    if (digest(read(home, path)) !== binding.files[path]) throw new Error(`${path} 缺失或已变化，请运行完整 doctor`);
  }
  const project = json(home, 'skills/matt-orca/project.json');
  const selected = ['frontend', 'backend'].includes(role) ? [role] : undefined;
  const repos = projectRepos(root, config, client.run(['repo', 'list']).repos, selected);
  const { documents, workflow, sessions } = workspaceSettings(root, role);
  if (project.role !== role || project.projectId !== config.projectId || project.workspaceRoot !== root ||
      !isDeepStrictEqual(project.documents, documents) || !isDeepStrictEqual(project.bots, config.bots) ||
      Object.entries(repos).some(([name, repo]) => !repo.selector || repo.selector !== project.repos[name].selector || !samePath(repo.checkout, project.repos[name].checkout))) {
    throw new Error('当前 bot 的项目、文档或仓库映射已变化，请运行完整 doctor');
  }
  for (const path of ['.matt/runtime/tasks.mjs', '.matt/runtime/task-flow.mjs', '.matt/runtime/task-spec.mjs', '.matt/runtime/task-coverage.mjs', '.matt/runtime/task-progress.mjs', '.matt/runtime/github-issues.mjs', '.matt/runtime/docs.mjs', '.agents/skills/matt-full-stack/SKILL.md', '.agents/skills/matt-full-stack/references/coverage.md', '.agents/skills/matt-full-stack/references/issues.md']) {
    if (!read(root, path)?.trim()) throw new Error(`缺少 ${path}，请运行完整 doctor`);
  }
  return { status: 'ready', scope: role, projectId: config.projectId, documents, repos, e2e: workflow.e2e.enabled,
    session: sessions, validation: '仅核对当前 bot 和项目映射，不代表团队、工具或业务就绪。' };
}

export function doctor(options) {
  if (options.quick) return quickCheck(options);
  const plan = buildPlan(options);
  return { ...report(plan), status: plan.conflicts.length ? 'conflict' : plan.pending.length || plan.changes.length ? 'pending' : 'ready', validation: '配置与受管文件检查；未启动 worker、未打开 UX 原型、未运行业务测试，实际执行状态由任务启动回执核实。' };
}
