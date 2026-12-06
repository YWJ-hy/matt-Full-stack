import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const configFile = '.github/db-changes.json';

export function repositoryRoot(cwd = process.cwd()) {
  return execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', windowsHide: true }).trimEnd();
}

// The installer passes its mapped backend checkout. Standalone callers resolve the working repo.
export function readRegistryConfig(root) {
  const path = join(root, configFile);
  const dir = lstatSync(join(root, '.github'), { throwIfNoEntry: false });
  if (dir && !dir.isDirectory()) throw new Error(`请核对 ${path} 所在目录`);
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file) return { path, enabled: false, issueUrl: null };
  if (!file.isFile()) throw new Error(`${path} 需要普通 JSON 文件`);
  let config;
  try { config = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); }
  catch { throw new Error(`无法读取 ${path}，请核对 JSON 配置`); }
  if (typeof config?.enabled !== 'boolean' || Object.keys(config).some(key => !['enabled', 'issueUrl'].includes(key))) {
    throw new Error(`${path} 需要布尔字段 enabled，可同时配置 issueUrl`);
  }
  if (!config.enabled) return { path, enabled: false, issueUrl: null };
  const match = typeof config.issueUrl === 'string' && /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)\/issues\/([1-9]\d*)\/?$/i.exec(config.issueUrl.trim());
  if (!match || ['.', '..'].includes(match[2])) throw new Error(`${path} 已启用，issueUrl 需要完整的 https://github.com/OWNER/REPO/issues/编号`);
  const [, owner, repo, number] = match;
  return { path, enabled: true, issueUrl: `https://github.com/${owner}/${repo}/issues/${number}` };
}
