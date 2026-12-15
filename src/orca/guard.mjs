import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { source } from '../release.mjs';
import { encode, read } from './files.mjs';

export const guardScript = 'skills/matt-orca/matt-guard.mjs';

export function planArchitectGuard(home, agent, files, changes) {
  const path = agent === 'codex' ? '.codex/hooks.json' : agent === 'claude' ? '.claude/settings.local.json' : null;
  if (!path) return { agent, status: 'unsupported', detail: '当前工具无 Architect 命令拦截适配，仅工作流校验角色' };
  files[guardScript] = read(source, 'templates/orca/matt-guard.mjs');
  const old = read(home, path);
  const settings = old === null ? {} : JSON.parse(old.replace(/^\uFEFF/, ''));
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  if (!object(settings) || !object(settings.hooks ??= {}) || !Array.isArray(settings.hooks.PreToolUse ??= [])) {
    throw new Error(`请核对 Architect 的 ${path} 和 hooks.PreToolUse 配置`);
  }
  const groups = settings.hooks.PreToolUse;
  const script = join(home, guardScript);
  const quote = value => process.platform === 'win32' ? `"${value}"` : `'${value.replaceAll("'", "'\\''")}'`;
  const command = `node ${quote(script)}`;
  const matcher = '^(Bash|PowerShell|Agent|Task|spawn_agent|resume_agent|send_input|delegate_task)$';
  const group = { matcher, hooks: [{ type: 'command', command, timeout: 5 }] };
  const existing = groups.filter(item => item?.hooks?.some(hook => hook.command?.includes('matt-guard.mjs')));
  if (existing.length && (existing.length !== 1 || !isDeepStrictEqual(existing[0], group))) {
    throw new Error(`Architect 的 ${path} 已有不同的 matt-guard.mjs 配置，请核对后再安装`);
  }
  if (!existing.length) {
    groups.push(group);
    changes.push({ root: home, path, old, next: encode(settings), action: 'add-matt-guard', role: 'architect', mode: 0o600 });
  }
  return { agent, path: join(home, path), status: existing.length ? 'configured' : 'pending',
    detail: '仅检查配置，未验证宿主加载。请在 Architect 会话中检查 /hooks 并信任本项目的 PreToolUse 拦截。' };
}
