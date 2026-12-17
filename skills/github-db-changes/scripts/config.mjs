import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const configFile = '.github/db-changes.json';
const workflowFile = '.matt/workflow.json';

export function databaseAlias(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value)) {
    throw new Error('database 需要 1–64 位小写字母、数字、点、下划线或短横线组成的开发库别名');
  }
  return value;
}

export function repositoryRoot(cwd = process.cwd()) {
  return execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', windowsHide: true }).trimEnd();
}

export function issueSettings(value) {
  if (value === undefined) return { enabled: false };
  const fields = ['enabled', 'provider', 'repository', 'autoClose', 'checkDependenciesOnDelivery', 'autoSync', 'progressComments', 'dbChanges'];
  if (typeof value?.enabled !== 'boolean' || Object.keys(value).some(key => !fields.includes(key))) {
    throw new Error('issueTracker 需要布尔 enabled，仅接受工单配置字段，不能保存凭据');
  }
  const { enabled, provider = 'github', repository, autoClose = false, checkDependenciesOnDelivery = true } = value;
  const { autoSync = true, progressComments = true, dbChanges = {} } = value;
  if (provider !== 'github' || autoClose !== false || ![autoSync, progressComments, checkDependenciesOnDelivery].every(flag => typeof flag === 'boolean')) {
    throw new Error('请核对 issueTracker 的 github、布尔开关及 autoClose: false');
  }
  if (enabled || repository !== undefined) {
    if (typeof repository !== 'string' || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i.test(repository) || /\.git$/i.test(repository)) {
      throw new Error('issueTracker 请明确指定 github 和独立工单仓 owner/repo，不接受地址、凭据或 .git 后缀');
    }
  }
  if (!dbChanges || typeof dbChanges !== 'object' || Array.isArray(dbChanges) ||
      Object.keys(dbChanges).some(key => !['enabled', 'database'].includes(key)) ||
      dbChanges.enabled !== undefined && typeof dbChanges.enabled !== 'boolean') {
    throw new Error('issueTracker.dbChanges 只接受布尔 enabled 和 database，仓库复用 issueTracker.repository');
  }
  const database = databaseAlias(dbChanges.database === undefined ? 'development' : dbChanges.database);
  return enabled ? { enabled, provider, repository: repository.toLowerCase(), checkDependenciesOnDelivery, autoClose, autoSync, progressComments,
    dbChanges: { enabled: dbChanges.enabled ?? true, database } } : { enabled: false };
}

export function readRegistryConfig(root) {
  const backend = resolve(root);
  const workspace = dirname(backend);
  const path = join(workspace, workflowFile);
  const workflow = readConfigAt(workspace, workflowFile);
  const manifest = readConfigAt(workspace, '.matt/manifest.json');
  if (manifest !== undefined && (workflow === undefined || !/^\d+\.\d+\.\d+$/.test(manifest?.version) || manifest.version.localeCompare('2.4.0', 'en', { numeric: true }) < 0)) {
    throw new Error(`请先恢复或升级 ${path}，不能回退到独立登记配置`);
  }
  if (workflow === undefined) return standaloneConfig(readConfigAt(backend, configFile), join(backend, configFile));
  if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow) || workflow.dbChanges !== undefined) {
    throw new Error(`请核对 ${path}，旧 dbChanges 须先升级到 issueTracker.dbChanges`);
  }
  let tracker;
  try { tracker = issueSettings(workflow.issueTracker); }
  catch (error) { throw new Error(`${path}：${error.message}`); }
  if (!tracker.dbChanges?.enabled) return disabled(path);
  return { path, enabled: true, repositoryUrl: `https://github.com/${tracker.repository}`, database: tracker.dbChanges.database };
}

function disabled(path) {
  return { path, enabled: false, repositoryUrl: null, database: null };
}

export function readConfigAt(root, relativePath) {
  const path = join(root, relativePath);
  let directory = root;
  for (const part of relativePath.split('/').slice(0, -1)) {
    directory = join(directory, part);
    const dir = lstatSync(directory, { throwIfNoEntry: false });
    if (!dir) return undefined;
    if (!dir.isDirectory()) throw new Error(`请核对 ${path} 所在目录 ${directory}，需要实际目录`);
  }
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file) return undefined;
  if (!file.isFile()) throw new Error(`${path} 需要普通 JSON 文件`);
  try { return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); }
  catch { throw new Error(`无法读取 ${path}，请核对 JSON 配置`); }
}

export function standaloneConfig(config, path) {
  if (config === undefined) return disabled(path);
  if (typeof config?.enabled !== 'boolean') throw new Error(`${path} 需要布尔字段 enabled`);
  if (!config.enabled) return disabled(path);
  if (Object.hasOwn(config, 'issueUrl')) {
    throw new Error(`${path} 的 issueUrl 属于旧版单 Issue 登记。请先核对原 Issue 的活动任务和建表历史，再将 issueUrl 替换为 repositoryUrl 仓库地址`);
  }
  if (Object.keys(config).some(key => !['enabled', 'repositoryUrl', 'database'].includes(key))) throw new Error(`请核对 ${path} 的配置字段`);
  const match = typeof config.repositoryUrl === 'string' && /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)\/?$/i.exec(config.repositoryUrl.trim());
  if (!match || ['.', '..'].includes(match[2]) || match[2].endsWith('.git')) throw new Error(`${path} 需要仓库主页 repositoryUrl，例如 https://github.com/OWNER/REPO`);
  try {
    const database = databaseAlias(config.database === undefined ? 'development' : config.database);
    return { path, enabled: true, repositoryUrl: `https://github.com/${match[1]}/${match[2]}`, database };
  } catch (error) { throw new Error(`${path}：${error.message}`); }
}
