import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkoutInfo } from './review.mjs';
import { t3Packet } from './t3.mjs';
import { digest, encode, json, write } from './workspace-files.mjs';

export const workspace = resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const developerRoles = ['frontend', 'backend'];
export const teamGuide = join(workspace, '.agents/skills/matt-full-stack/references/t3-team.md');
export const settings = '.matt/private/t3-projects.json';

export function identifier(value, label) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,255}$/.test(value)) throw new Error(`请核对 ${label}`);
  return value;
}

export function directories(root = workspace, mapping) {
  const roots = { architect: realpathSync(root) };
  for (const role of developerRoles) roots[role] = checkoutInfo(role, undefined, undefined, root, mapping).checkout;
  if (new Set(Object.values(roots)).size !== 3) throw new Error('三个工程目录必须独立');
  return roots;
}

export function projectSettings() {
  const saved = json(workspace, settings);
  if (saved.version !== 1 || !isAbsolute(saved.cli)) throw new Error('请重新配置 T3 项目映射');
  const roots = directories();
  for (const [role, path] of Object.entries(roots)) {
    if (saved.roots[role] !== path) throw new Error('项目目录已变化，请重新配置 T3 项目映射');
    identifier(saved.projects[role], role);
  }
  if (new Set(Object.keys(roots).map(role => saved.projects[role])).size !== 3) throw new Error('需要三个不同的 T3 项目');
  return saved;
}

export function matchProjects(roots, list) {
  if (!Array.isArray(list)) throw new Error('需要 t3_project_list 的 projects 数组');
  const ids = {};
  for (const [role, path] of Object.entries(roots)) {
    const canonical = realpathSync.native(path);
    const matches = list.filter(item => {
      if (!item?.workspaceRoot || !isAbsolute(item.workspaceRoot) || item.archivedAt || item.deletedAt) return false;
      try { return realpathSync.native(item.workspaceRoot) === canonical; } catch { return false; }
    });
    if (matches.length > 1) throw new Error(`需要唯一的 ${role} 项目：${path}`);
    if (matches.length) ids[role] = identifier(matches[0].id, role);
  }
  if (new Set(Object.values(ids)).size !== Object.keys(ids).length) throw new Error('需要三个不同的 T3 项目');
  return ids;
}

export function projectConfig(roots, ids, cli) {
  if (!cli || !isAbsolute(cli)) throw new Error('需要 T3 CLI 绝对路径');
  if (!statSync(cli).isFile()) throw new Error('需要 T3 CLI 可执行文件');
  accessSync(cli, constants.X_OK);
  return { version: 1, roots, projects: ids, cli };
}

export function registration(config, role) {
  if (!['architect', ...developerRoles].includes(role)) throw new Error('未知协作角色');
  return { projectId: config.projects[role], name: 'matt_collaboration', server: { command: config.node ?? process.execPath,
    args: [join(config.roots.architect, '.matt/runtime/t3-mcp.mjs'), role === 'architect' ? 'team' : role, config.cli], enabled: true, env: {} } };
}

export function setupProjects({ projects, apply, cli = process.env.T3CODE_CLI_PATH }) {
  const roots = directories();
  if (!projects && !apply) return { roots, next: '请由 T3 安装会话执行 matt update --t3-sync，按 T3_CODE_SETUP.md 自动核对项目和 MCP' };
  if (!projects?.startsWith('.matt/private/')) throw new Error('需要 --projects .matt/private/<文件>');
  const input = json(workspace, projects);
  const ids = matchProjects(roots, input?.projects ?? input);
  if (Object.keys(ids).length !== 3) throw new Error('需要三个不同的 T3 项目');
  const config = projectConfig(roots, ids, cli);
  const registrations = ['architect', ...developerRoles].map(role => registration(config, role));
  if (apply) {
    const team = json(workspace, '.matt/private/t3-team.json', null);
    if (team && !team.revokedAt && team.mapping !== digest(encode(config))) throw new Error('已有活动团队，先停写并撤销绑定');
    write(workspace, settings, encode(config), undefined, 0o600);
  }
  return { ...config, applied: Boolean(apply), registrations };
}

export function teamApproval(basis) {
  const tags = basis?.split(/\s+/).filter(word => word.startsWith('t3-team:')) ?? [];
  if (tags.length > 1) throw new Error('只能指定一条 t3-team 授权消息');
  if (tags.length) return identifier(tags[0].slice('t3-team:'.length), 't3-team 授权消息 ID');
}

export function checkApproval(basis, approval) {
  identifier(approval, '授权消息 --approval');
  if (teamApproval(basis) !== approval) throw new Error('批准依据缺少匹配的 t3-team:<用户消息ID>，请核对授权');
}

export function threadPacket(root, prepared, approval) {
  const { key, session, checkout, basis, dispatcher, owner, revision, claimId } = prepared;
  const { role, resumeWorker, worktree } = session;
  if (worktree || resolve(root) !== workspace || owner !== dispatcher || owner !== process.env.T3CODE_THREAD_ID) {
    throw new Error('工程会话只支持架构师持单、本端项目根目录，不可代替独立工作树');
  }
  checkApproval(basis, approval);
  const { projects, roots } = projectSettings();
  if (checkout !== roots[role] || !resumeWorker && checkoutInfo(role).head !== prepared.base) throw new Error('请核对本端项目根目录与起点 HEAD');
  const packet = t3Packet(prepared);
  packet.task.instruction = '用 node 执行 read，核实 claimId 和同版输入。仅在团队明确授权后发起本端独立只读审查，不得转派实现。';
  const message = `你是 ${role} 工程会话，任务 ${key}，工作目录 ${checkout}。按 ${teamGuide} 的启动步骤，结合原提案和后续限制核实架构师 ${dispatcher} 的用户授权消息 ${approval}、本仓约定和同版交接，不重复索要授权。只读检查，报告实际目录、HEAD、MCP 可用性后结束本轮，绑定并收到开工通知前不得写代码。\n${JSON.stringify(packet.task)}`;
  const launch = resumeWorker ? { threadId: resumeWorker, message } : { projectId: projects[role], title: key, message,
    workspaceStrategy: { type: 'root' }, clientRequestId: `matt-${digest(JSON.stringify([claimId, revision, approval]))}` };
  const job = { ...packet.jobs[0], route: resumeWorker ? 't3_thread_send' : 't3_thread_launch', launch };
  return { ...packet, jobs: [job], approval, revision, guide: teamGuide };
}
