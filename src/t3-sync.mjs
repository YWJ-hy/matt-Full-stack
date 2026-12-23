import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { developerRoles, directories, matchProjects, projectConfig, registration, settings } from '../templates/runtime/t3-projects.mjs';
import { encode, json, read, write } from '../templates/runtime/workspace-files.mjs';

function worktreeHook(root, role, projectId, projects) {
  const target = { role, projectId };
  const path = join(root, '.matt', 'runtime', 'worktree-setup.mjs');
  if (/["`$%!\r\n]/.test(path)) return { ...target, status: 'manual' };
  const script = {
    id: 'matt-worktree-setup', name: 'Matt Worktree setup', icon: 'configure',
    command: `node "${path}" ${role}`, runOnWorktreeCreate: true, async: false,
  };
  if (!projectId) return { ...target, status: 'needs-project', script };
  const { scripts } = projects.find(project => project.id === projectId);
  if (!Array.isArray(scripts)) return { ...target, status: 'unverified', script };
  const existing = scripts.filter(item => item.id === script.id || item.command === script.command || item.runOnWorktreeCreate);
  if (!existing.length) return { ...target, status: 'available', script };
  const [hook] = existing;
  const ready = existing.length === 1 && hook.command === script.command && hook.runOnWorktreeCreate === true && !hook.async;
  return { ...target, status: ready ? 'ready' : 'conflict' };
}

export function planT3Sync(root, workspace, snapshot, apply) {
  if (snapshot?.complete !== true || !Array.isArray(snapshot.projects)) throw new Error('需要完整分页核实后的 T3 项目快照（complete: true）');
  const roots = directories(root, workspace);
  const ids = matchProjects(roots, snapshot.projects);
  const previous = read(root, settings);
  const saved = json(root, settings, null);
  if (saved && saved.version !== 1) throw new Error('无法识别已有 T3 映射，请先核对版本');
  const config = projectConfig(roots, ids, snapshot.cli ?? process.env.T3CODE_CLI_PATH ?? saved?.cli);
  config.node = process.execPath;
  const create = [];
  const registrations = [];
  const unchanged = [];
  for (const [role, workspaceRoot] of Object.entries(roots)) {
    if (!ids[role]) create.push({ title: basename(workspaceRoot), workspaceRoot, createWorkspaceRootIfMissing: false });
  }
  for (const role of ['architect', ...developerRoles]) {
    const projectId = ids[role];
    if (!projectId) continue;
    const expected = registration(config, role);
    if (!Object.hasOwn(snapshot.servers ?? {}, projectId)) throw new Error(`缺少 ${role} 项目级 MCP 回读，请先用 t3_mcp_servers_read 核对`);
    const projectServers = snapshot.servers[projectId];
    const actual = projectServers === null ? null : projectServers?.servers?.matt_collaboration ?? null;
    if (isDeepStrictEqual(actual, expected.server)) {
      unchanged.push(role);
      continue;
    }
    if (actual !== null && !(saved?.projects?.[role] === projectId && isDeepStrictEqual(actual, registration(saved, role).server))) {
      throw new Error(`${role} 有同名 matt_collaboration 配置冲突，停止同步，不覆盖`);
    }
    registrations.push(expected);
  }
  const mappingChanged = !isDeepStrictEqual(config, saved && { node: process.execPath, ...saved });
  const team = json(root, '.matt/private/t3-team.json', null);
  if (team && !team.revokedAt && (mappingChanged || registrations.length)) throw new Error('已有活动 T3 绑定，变更配置前请先停写并撤销绑定');
  if (create.length && apply) throw new Error('请先用 t3_project_create 注册预览中的缺失项目，再重新读取项目和 MCP');
  const status = create.length ? 'needs-projects' : registrations.length ? 'needs-registration' : mappingChanged && !apply ? 'needs-mapping' : 'ready';
  const worktreeHooks = developerRoles.map(role => worktreeHook(roots.architect, role, ids[role], snapshot.projects));
  const plan = { status, roots, projects: ids, create, registrations, unchanged, mappingChanged, worktreeHooks };
  return { plan, save() {
    if (status === 'ready' && mappingChanged && apply) write(root, settings, encode(config), previous, 0o600);
  } };
}
