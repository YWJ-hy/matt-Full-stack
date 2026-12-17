import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { issueAssets, source, version, workflowGuides } from '../release.mjs';
import { readRegistryConfig } from '../../skills/github-db-changes/scripts/config.mjs';
import { skillSources } from '../matt-skills.mjs';
import { systemEnv } from '../../templates/runtime/system-env.mjs';
import { documentLocations } from '../../templates/runtime/docs.mjs';
import { issueSettings, parseWorkflow, savedFrontendDesign, savedProvider } from '../../templates/runtime/workflow.mjs';
import { inspectImpeccable } from '../../templates/runtime/frontend-design.mjs';
import { launchArgs } from '../../templates/runtime/launch.mjs';
import { projectGroups } from '../../templates/runtime/orca-room.mjs';
import { digest, encode, json, read } from './files.mjs';
import { planSoul } from './soul.mjs';
import { planArchitectGuard } from './guard.mjs';
import { inventory } from './cli.mjs';
import { botSettings, planLaunches } from '../../templates/orca/launch.mjs';
import { botRoot, checkBotHome, configuration, loadState as readState, markerPath, roles, samePath, team, validateHome } from '../../templates/orca/bindings.mjs';
import { planDatabase } from './database.mjs';

export { botRoot, checkBotHome, configuration, markerPath, roles, samePath, team, validateHome };
export { configPath, statePath } from '../../templates/orca/bindings.mjs';
export const loadState = (root, config) => readState(root, config, version);

export function botSession({ root, client, homes = botRoot(), cwd = process.cwd() }) {
  const { config } = configuration(root);
  const { bots: bindings } = loadState(root, config);
  const { bots } = client.run(['bot', 'list']);
  const local = bots.filter(bot => !bot.server);
  const callers = local.filter(bot => bot.self);
  const caller = callers[0];
  const role = roles.find(name => config.bots[name] === caller?.name.toLowerCase());
  const binding = bindings[role];
  if (callers.length !== 1 || !binding || caller.id !== binding.id || caller.paused || (binding.agent && caller.agent !== binding.agent) ||
      local.filter(bot => bot.name.toLowerCase() === config.bots[role]).length !== 1) {
    throw new Error('操作受阻，请从本项目已绑定的活动 Bot 会话执行');
  }
  const checked = checkBotHome({ root, projectId: config.projectId, role, botId: binding.id, home: binding.home, homes, bound: true });
  if (!samePath(realpathSync(cwd), checked.home)) throw new Error(`操作受阻，请从 ${role} 的 bot home ${checked.home} 执行`);
  return { config, bindings, local, role };
}

export function projectRepos(root, config, listed, selected = ['frontend', 'backend']) {
  const workspace = json(root, '.matt/workspace.json');
  const result = {};
  for (const role of selected) {
    const name = workspace[role]?.repo;
    if (typeof name !== 'string' || !name || /[\\/]/.test(name) || ['.', '..'].includes(name)) throw new Error(`请核对 workspace.json 的 ${role}.repo`);
    const checkout = realpathSync(join(root, name));
    const gitRoot = execFileSync('git', ['--no-optional-locks', 'rev-parse', '--show-toplevel'], { cwd: checkout, env: systemEnv(), encoding: 'utf8', windowsHide: true }).trim();
    if (!samePath(dirname(checkout), root) || !samePath(gitRoot, checkout)) throw new Error(`${role} 必须是父目录的直接 Git 子仓`);
    const selector = config.repos[role];
    const matches = listed.filter(repo => selector ? `id:${repo.id}` === selector : typeof repo.path === 'string' && samePath(repo.path, checkout));
    if (matches.length > 1) throw new Error(`${role} 匹配多个 Orca 项目，请在 orca.json 指定 id:`);
    const repo = matches[0];
    if (selector && !repo) throw new Error(`${role} 的 Orca 项目标识不存在：${selector}`);
    if (repo && (typeof repo.id !== 'string' || typeof repo.path !== 'string' || !samePath(repo.path, checkout) || (repo.kind && repo.kind !== 'git'))) throw new Error(`${role} 的 Orca 项目与实际仓库不符`);
    result[role] = { checkout, selector: repo ? `id:${repo.id}` : null };
  }
  if (result.frontend && result.backend && samePath(result.frontend.checkout, result.backend.checkout)) throw new Error('前后端必须是两个独立仓库');
  return result;
}

export function installerCommand(root, operation = 'apply', installer = join(source, 'bin/matt-orca.mjs')) {
  const quote = text => process.platform === 'win32' ? `'${text.replaceAll("'", "''")}'` : `'${text.replaceAll("'", "'\\''")}'`;
  return `node ${quote(installer)} ${operation} --workspace ${quote(root)}`;
}

function registrationCommands(root, home, saved) {
  const commands = [installerCommand(root)];
  const path = 'skills/matt-orca/project.json';
  const previous = saved && read(home, path);
  if (previous && digest(previous) === saved.files[path]) {
    const binding = JSON.parse(previous);
    if (binding.workspaceRoot === root && typeof binding.installer === 'string') {
      const command = installerCommand(root, 'apply', binding.installer);
      if (command !== commands[0]) commands.push(command);
    }
  }
  return commands;
}

export function groupPlan({ root, client, homes = botRoot() }) {
  root = realpathSync(root);
  const { config } = configuration(root);
  const { projectId } = config;
  const state = loadState(root, config);
  const local = client.run(['bot', 'list']).bots.filter(bot => !bot.server);
  const ids = {};
  const members = Object.entries(config.bots).map(([role, name]) => {
    const bound = state.bots[role];
    const bot = local.find(item => item.id === bound?.id && item.name.toLowerCase() === name);
    if (!bot) return { role, name, status: 'unbound' };
    checkBotHome({ root, projectId, role, botId: bot.id, home: bound.home, homes, bound: true });
    ids[role] = bot.id;
    return { role, name, status: bot.paused ? 'paused' : 'bound' };
  });
  return { projectId, members, replies: config.bots.architect, groups: projectGroups(root, projectId, ids) };
}

export function bootstrap(root, config, architect) {
  const choices = launchArgs(architect ?? {}).join(' ');
  return `团队 ${config.projectId}：先在 Orca 创建或复用名为 ${config.bots.architect} 的架构师 bot。${choices ? `创建时选择：${choices}。` : ''}\n在它的会话中发送：请从你自己的 bot home 执行以下安装命令，按回执完成团队安装与目录登记，安装后报告待处理项。\n${installerCommand(root)}\n其他 bot 接受创建后，也从各自 home 执行同一命令。已有绑定后可从普通终端升级。\n`;
}

function desiredFiles(root, config, role, repos, documents) {
  const purpose = team.roles[role].purpose;
  const files = {
    'SOUL.md': `## Matt 项目职责\n\n${purpose}\n\n具体职责以本段和 skills/matt-orca/role.md 为准。已登记，日常接单先读 skills/matt-orca/SKILL.md，按指引在本 bot home 运行一次 doctor --quick --intake。项目绑定见该 skill 的 project.json，模型规则以该 skill 为准。`,
    'skills/matt-orca/SKILL.md': read(source, 'templates/orca/SKILL.md'),
    'skills/matt-orca/role.md': read(source, `templates/orca/roles/${role}.md`),
    'skills/matt-orca/references/protocol.md': read(source, 'templates/orca/protocol.md'),
    'skills/matt-orca/project.json': encode({ version: 1, role, projectId: config.projectId, workspaceRoot: root, installer: join(source, 'bin/matt-orca.mjs'), bots: config.bots, repos, documents }),
  };
  if (role === 'backend') {
    for (const resource of ['SKILL.md', 'references/connector.md', 'scripts/check.mjs', 'scripts/config.mjs', 'scripts/issues.mjs', 'scripts/scopes.mjs']) {
      const path = `skills/github-db-changes/${resource}`;
      files[path] = read(source, path);
    }
  }
  for (const skill of team.roles[role].skills) {
    const entry = Object.entries(skillSources).find(([path]) => path.endsWith(`/${skill}`));
    if (!entry) throw new Error(`没有随包 skill：${skill}`);
    for (const resource of entry[1]) files[`skills/${skill}/${resource}`] = read(source, `vendor/mattpocock/${skill}/${resource}`);
  }
  return files;
}

export function workspaceSettings(root, role, { resolveSessions = true } = {}) {
  const layout = documentLocations(root, json(root, '.matt/workspace.json'));
  if (layout.status === 'ambiguous') throw new Error('存在多份文档路径配置，请用 matt docs 核对候选，按已确认的位置选择 --owner');
  const documents = { agentDocs: layout.agentDocs, specs: layout.specs, defaultAdr: layout.defaultAdr, fallbackTemplates: layout.fallbackTemplates, source: layout.source };
  const workflow = parseWorkflow(read(root, '.matt/workflow.json') ?? '');
  const runtime = join(root, '.matt/runtime/sessions.mjs');
  if (!existsSync(runtime)) throw new Error('请先用 matt init 初始化消费工作区');
  if (!resolveSessions) return { documents, workflow, layout };
  let sessions;
  try { sessions = JSON.parse(execFileSync(process.execPath, [runtime, '--host', 'orca', ...(role ? [role] : [])], { cwd: root, encoding: 'utf8', env: systemEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })); }
  catch (error) { throw new Error(`无法解析 Orca 派单配置，请运行 matt update 并核对 sessions.json：${error.stderr?.toString().trim() || error.message}`); }
  return { documents, workflow, sessions, layout };
}

export function buildPlan({ root, client, cwd = process.cwd(), homes = botRoot() }) {
  root = realpathSync(root);
  if (samePath(root, source)) throw new Error('请选择已初始化的消费工作区父目录，不是工具包仓库');
  const { config, change: configChange } = configuration(root);
  const settings = botSettings(root, config);
  const state = loadState(root, config);
  const { documents, workflow, sessions, layout } = workspaceSettings(root);
  const { e2e } = workflow;
  if (['standards', 'spec'].some(axis => sessions[axis]?.botRole !== null)) throw new Error('请先运行 matt update --host orca --apply 更新父目录运行器，以支持按责任仓派审');
  if (sessions.ux?.botRole !== 'ux' || sessions.ux?.access !== 'prototype') throw new Error('父目录运行器不支持 UX 原型角色，请先运行 matt update --host orca --apply');
  if (sessions.matt || !Array.isArray(sessions.architect?.workerArgs) || sessions.architect.workerArgs.length || !read(root, '.matt/runtime/orca-access.mjs')) {
    throw new Error('父目录运行器缺少 Orca 角色限制，请先运行 matt update --host orca --apply');
  }
  const listing = inventory(client);
  const repos = projectRepos(root, config, listing.repos);
  const impeccable = inspectImpeccable(root, repos.frontend.checkout ? relativeRepo(root, repos.frontend.checkout) : null);
  const pending = [], changes = [], conflicts = [], bots = [];
  if (state.bots.matt || state.offers.matt) pending.push({ kind: 'retire', detail: 'apply 将注销旧 Matt 绑定和创建回执，不删除宿主聊天或目录。请停用旧 Bot、移出项目群，将 Replies 改为架构师。' });
  const conventions = read(root, 'CLAUDE.md') ?? read(root, 'AGENTS.md') ?? '';
  if (layout.source) {
    for (const name of ['issue-tracker.md', 'domain.md']) {
      if (!existsSync(documents.agentDocs) || !read(documents.agentDocs, name)?.trim()) pending.push({ kind: 'conventions', detail: `缺少共享约定：${join(documents.agentDocs, name)}；请核对分支和已选路径` });
    }
  } else if (!/^## Agent skills\s*$/m.test(conventions)) pending.push({ kind: 'conventions', detail: '父目录尚未登记 Agent skills 共享约定，请按 AI_SETUP.md 完成环境接入' });
  for (const path of ['.matt/AI_SETUP.md', '.matt/runtime/tasks.mjs', '.matt/runtime/task-cli.mjs', '.matt/runtime/task-prepare.mjs', '.matt/runtime/task-stages.mjs', '.matt/runtime/spec-audit.mjs', '.matt/runtime/task-e2e.mjs', '.matt/runtime/orca-room.mjs', '.matt/runtime/orca-access.mjs', '.matt/runtime/orca-chat.mjs', '.matt/orca/cli.mjs', '.matt/runtime/review.mjs',
    '.matt/runtime/task-flow.mjs', '.matt/runtime/task-spec.mjs', '.matt/runtime/task-split.mjs', '.matt/runtime/task-coverage.mjs', '.matt/runtime/task-progress.mjs', ...Object.keys(issueAssets), '.matt/runtime/task-store.mjs', '.matt/runtime/design-answer.mjs', '.matt/runtime/ux-review.mjs', '.matt/runtime/design.mjs', '.matt/runtime/frontend-design.mjs', '.matt/runtime/workspace-files.mjs', '.matt/runtime/docs.mjs', '.matt/runtime/adr.mjs', '.matt/runtime/worktree-codegraph.mjs', '.agents/skills/matt-full-stack/SKILL.md', ...workflowGuides]) {
    if (!read(root, path)?.trim()) pending.push({ kind: 'workspace-assets', detail: `父层工作流文件缺失或为空：${path}；请用 matt update 修复` });
  }
  for (const [role, repo] of Object.entries(repos)) if (!repo.selector) pending.push({ kind: 'repo', role, detail: `apply 将注册 ${repo.checkout}` });
  if (configChange) changes.push(configChange);
  const selfBots = listing.bots.filter(bot => bot.self);
  if (selfBots.length > 1) throw new Error('Orca 返回多个调用者 bot，无法登记');
  const caller = selfBots[0];
  let callerRole = null;
  for (const role of roles) {
    const name = config.bots[role];
    if (!name) continue;
    const matches = listing.bots.filter(bot => bot.name.toLowerCase() === name.toLowerCase());
    if (matches.length > 1) throw new Error(`本机有多个同名 bot：${name}`);
    const bot = matches[0];
    const saved = state.bots[role];
    if (saved && (!bot || saved.id !== bot.id)) throw new Error(`${name} 已删除、重建或改名；请核对安装绑定，不能自动接管另一个 bot`);
    if (!bot) {
      const offer = state.offers[role];
      if (offer && (offer.name !== name || !['pending', 'unknown'].includes(offer.status))) throw new Error(`${role} 创建回执与配置不符，请核对安装状态`);
      const status = offer?.status ?? 'missing';
      bots.push({ role, name, status });
      pending.push({ kind: 'bot', role, detail: status === 'missing' ? `待创建 ${name}` : `${name} 创建卡片${status === 'unknown' ? '结果不明，请在 Orca 核对，脚本不会重发' : '待接受；拒绝后需明确清除此角色的 offer 记录才会重新提出'}` });
      continue;
    }
    let home = saved?.home;
    if (caller?.id === bot.id) {
      callerRole = role;
      if (!home) home = validateHome(realpathSync(cwd), homes);
      else if (!samePath(realpathSync(cwd), home)) throw new Error(`请从 ${home} 执行本 bot 的登记/升级`);
    }
    if (!home) {
      bots.push({ role, name, id: bot.id, agent: bot.agent, status: 'unbound' });
      pending.push({ kind: 'binding', role, detail: `在 ${name} 的会话中从自己的 home 运行 apply` });
      continue;
    }
    const checked = checkBotHome({ root, projectId: config.projectId, role, botId: bot.id, home, homes, bound: !!saved });
    home = checked.home;
    if (checked.newMarker) changes.push({ root: home, path: markerPath, old: null, next: checked.newMarker, action: 'bind', role });
    const files = desiredFiles(root, config, role, repos, documents), hashes = {};
    const guard = role === 'architect' ? planArchitectGuard(home, bot.agent, files, changes) : undefined;
    for (const [path, content] of Object.entries(files)) {
      const old = read(home, path);
      const section = path === 'SOUL.md'
        ? planSoul(old, content, { role, name, ...team.roles[role], commands: registrationCommands(root, home, saved) })
        : { current: old, fresh: content, next: content };
      const local = digest(section.current), upstream = digest(section.fresh);
      hashes[path] = upstream;
      if (local === upstream && !section.migrated) continue;
      const action = section.migrated ? 'migrate-soul' : old === null ? 'create' : 'update';
      if (local === upstream || section.current === null || local === saved?.files[path]) changes.push({ root: home, path, old, next: section.next, action, role });
      else conflicts.push({ role, path: join(home, path), scope: path === 'SOUL.md' ? 'section' : 'file', expected: upstream, local, base: saved?.files[path] ?? null, proposed: section.fresh });
    }
    bots.push({ role, name, id: bot.id, agent: bot.agent, home, status: bot.paused ? 'paused' : 'bound', files: hashes, guard });
    if (saved?.agent !== bot.agent || digest(encode(saved.files)) !== digest(encode(hashes))) pending.push({ kind: 'registration', role, detail: `${name} 需要 apply 登记当前工具和文件版本` });
    if (bot.paused && role !== 'ux') pending.push({ kind: 'paused', role, detail: `${name} 在 Orca 中已暂停` });
  }
  planLaunches({ bots, settings, state, commands: listing.commands, sessions, pending, client });
  const database = planDatabase(root, bots, state, client, changes, conflicts, pending);
  database.githubRegistry = readRegistryConfig(repos.backend.checkout);
  return { root, config, database, state, documents, issueTracker: issueSettings(workflow.issueTracker), e2e: e2e.enabled, e2eProvider: savedProvider(e2e) ?? null, frontendDesign: savedFrontendDesign(workflow.frontendDesign), impeccable, repos, sessions, callerRole, bots, changes, conflicts, pending, bootstrap: bootstrap(root, config, settings.architect) };
}

function relativeRepo(root, checkout) {
  const value = relative(root, checkout);
  return value && !value.startsWith('..') ? value : null;
}

export function report(plan) {
  return { workspaceRoot: plan.root, projectId: plan.config.projectId, database: plan.database, documents: plan.documents, issueTracker: plan.issueTracker, e2e: plan.e2e, e2eProvider: plan.e2eProvider, frontendDesign: plan.frontendDesign, impeccable: plan.impeccable, config: plan.config, repos: plan.repos, sessions: plan.sessions, callerRole: plan.callerRole, bots: plan.bots.map(({ files, ...bot }) => bot), changes: plan.changes.map(({ root, path, action, role }) => ({ path: join(root, path), action, ...(role ? { role } : {}) })), conflicts: plan.conflicts, pending: plan.pending, bootstrap: plan.bootstrap };
}
