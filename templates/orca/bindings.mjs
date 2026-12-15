import { closeSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { digest, encode, json, read, safePath, write } from '../runtime/workspace-files.mjs';

export const configPath = '.matt/orca.json';
export const statePath = '.matt/private/orca-install.json';
export const markerPath = '.matt-orca.json';
export const team = json(import.meta.dirname, 'team.json');
export const roles = Object.keys(team.roles);
const requiredRoles = roles.filter(role => role !== 'ux');
export const botRoot = () => join(homedir(), '.orca', 'bots');
export const samePath = (first, second) => process.platform === 'win32' ? resolve(first).toLowerCase() === resolve(second).toLowerCase() : resolve(first) === resolve(second);

function object(value, name, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} 需要对象`);
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`${name} 不支持 ${key}`);
}

function defaults(root) {
  const prefix = basename(root).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16).replace(/-$/, '') || 'project';
  const projectId = `${prefix}-${digest(root).slice(0, 6)}`;
  return { version: 1, projectId, bots: Object.fromEntries(requiredRoles.map(role => [role, `${projectId}-${role}`])), repos: { frontend: null, backend: null } };
}

export function configuration(root) {
  const old = read(root, configPath);
  const config = old === null ? defaults(root) : JSON.parse(old.replace(/^\uFEFF/, ''));
  object(config, configPath, ['version', 'projectId', 'bots', 'repos', 'botSettings']);
  if (config.version !== 1 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config.projectId) || config.projectId.length > 24) throw new Error('orca.json 需要 version 1 和至多 24 字符的 projectId（小写字母、数字、连字符）');
  object(config.bots, 'bots', [...roles, 'matt']);
  if (config.botSettings !== undefined) object(config.botSettings, 'botSettings', [...roles, 'matt']);
  const legacy = Object.hasOwn(config.bots, 'matt') || Object.hasOwn(config.botSettings ?? {}, 'matt');
  delete config.bots.matt;
  delete config.botSettings?.matt;
  const missing = ['architect'].filter(role => !Object.hasOwn(config.bots, role));
  for (const role of missing) config.bots[role] = `${config.projectId}-${role}`;
  for (const role of [...requiredRoles, ...(Object.hasOwn(config.bots, 'ux') ? ['ux'] : [])]) if (typeof config.bots[role] !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config.bots[role]) || config.bots[role].length > 40) throw new Error(`bots.${role} 需要至多 40 字符的小写名字`);
  const names = Object.values(config.bots);
  if (new Set(names).size !== names.length) throw new Error('各角色的 bot 必须使用不同名字');
  object(config.repos, 'repos', ['frontend', 'backend']);
  for (const role of ['frontend', 'backend']) if (config.repos[role] !== null && (typeof config.repos[role] !== 'string' || !/^id:.+/.test(config.repos[role]))) throw new Error(`repos.${role} 需要 Orca id: 标识或 null（按路径发现）`);
  const change = old === null || legacy || missing.length > 0
    ? { root, path: configPath, old, next: encode(config), action: old === null ? 'seed' : 'update' }
    : null;
  return { config, change };
}

export function validateHome(home, homes) {
  if (typeof home !== 'string' || !samePath(dirname(resolve(home)), homes)) throw new Error('bot home 必须是本机 ~/.orca/bots 的直接子目录');
  if (lstatSync(homes).isSymbolicLink() || lstatSync(home).isSymbolicLink() || !lstatSync(home).isDirectory()) throw new Error('bot home 必须是实际目录，不能是链接');
  const actual = realpathSync(home);
  if (!samePath(dirname(actual), realpathSync(homes))) throw new Error('bot home 不在实际 bots 目录内');
  return actual;
}

export function checkBotHome({ root, projectId, role, botId, home, homes, bound }) {
  home = validateHome(home, homes);
  const identity = encode({ format: 1, workspaceRoot: root, projectId, role, botId });
  const marker = read(home, markerPath);
  if (marker !== null && digest(marker) !== digest(identity)) throw new Error(`${home} 已绑定其他项目或角色，请核对 ${markerPath}`);
  if (bound && marker === null) throw new Error(`${home} 缺少身份标记，请恢复绑定`);
  return { home, newMarker: marker === null ? identity : null };
}

export function loadState(root, config, version) {
  const state = json(root, statePath, { format: 1, toolkitVersion: version, workspaceRoot: root, projectId: config.projectId, bots: {}, offers: {} });
  if (state.format !== 1 || typeof state.toolkitVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(state.toolkitVersion) || typeof state.workspaceRoot !== 'string' || !samePath(state.workspaceRoot, root) || state.projectId !== config.projectId) throw new Error('安装状态与当前项目不符，请核对 orca-install.json');
  object(state.bots, 'state.bots', [...roles, 'matt']); object(state.offers, 'state.offers', [...roles, 'matt']);
  if (version.localeCompare(state.toolkitVersion, 'en', { numeric: true }) < 0) throw new Error('当前工具早于 bot 安装版本，请使用新版');
  for (const binding of Object.values(state.bots)) {
    if (!binding || typeof binding.id !== 'string' || typeof binding.home !== 'string' || !binding.files || typeof binding.files !== 'object' || Array.isArray(binding.files)) throw new Error('bot 绑定状态格式无效');
  }
  return state;
}

export function withOrcaLock(root, operation) {
  const lockPath = safePath(root, '.matt/private/orca-install.lock');
  mkdirSync(dirname(lockPath), { recursive: true });
  const lock = openSync(lockPath, 'wx');
  try {
    writeFileSync(lock, String(process.pid));
    return operation();
  } finally { closeSync(lock); unlinkSync(lockPath); }
}

export function stateWriter(root, state) {
  let previous = read(root, statePath);
  return () => {
    const next = encode(state);
    write(root, statePath, next, previous);
    previous = next;
  };
}
