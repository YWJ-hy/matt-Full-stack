import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const configFile = '.github/db-changes.json';

export function databaseAlias(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value)) {
    throw new Error('database 需要 1–64 位小写字母、数字、点、下划线或短横线组成的开发库别名');
  }
  return value;
}

export function repositoryRoot(cwd = process.cwd()) {
  return execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', windowsHide: true }).trimEnd();
}

// The installer passes its mapped backend checkout. Standalone callers resolve the working repo.
export function readRegistryConfig(root) {
  const path = join(root, configFile);
  const dir = lstatSync(join(root, '.github'), { throwIfNoEntry: false });
  if (dir && !dir.isDirectory()) throw new Error(`请核对 ${path} 所在目录`);
  const file = lstatSync(path, { throwIfNoEntry: false });
  const disabled = { path, enabled: false, repositoryUrl: null, database: null };
  if (!file) return disabled;
  if (!file.isFile()) throw new Error(`${path} 需要普通 JSON 文件`);
  let config;
  try { config = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); }
  catch { throw new Error(`无法读取 ${path}，请核对 JSON 配置`); }
  if (typeof config?.enabled !== 'boolean') throw new Error(`${path} 需要布尔字段 enabled`);
  if (!config.enabled) return disabled;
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
