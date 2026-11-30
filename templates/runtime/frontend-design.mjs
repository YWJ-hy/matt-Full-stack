import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

export const impeccableVersion = '4.11.1';

function file(root, name) {
  const path = join(root, name);
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ? path : null;
}

function directory(root, name) {
  const path = join(root, name);
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ? path : null;
}

function hookConfiguration(root) {
  const path = file(root, '.codex/hooks.json');
  if (!path) return false;
  try {
    const manifest = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    return Object.values(manifest.hooks ?? {}).some(groups => Array.isArray(groups) && groups.some(group =>
      group?.hooks?.some(hook => typeof hook.command === 'string' && /impeccable/i.test(hook.command))));
  } catch { return null; }
}

function treeDigest(root) {
  const hash = createHash('sha256');
  function visit(prefix) {
    for (const name of readdirSync(join(root, prefix)).sort()) {
      const relative = prefix ? `${prefix}/${name}` : name;
      const path = join(root, relative), stat = lstatSync(path);
      if (stat.isDirectory()) visit(relative);
      else if (stat.isFile()) hash.update(JSON.stringify([relative, createHash('sha256').update(readFileSync(path)).digest('hex')]));
      else throw new Error(`无法核对 skill 分发文件 ${path}`);
    }
  }
  try {
    visit('');
    return hash.digest('hex');
  } catch { return null; } // A partially readable distribution cannot satisfy a content lock.
}

export function inspectImpeccable(root, frontendRepo) {
  const directChild = typeof frontendRepo === 'string' && /^[^/\\:]+$/.test(frontendRepo) && !['.', '..'].includes(frontendRepo);
  const repo = directChild ? resolve(root, frontendRepo) : null;
  if (!repo || !lstatSync(repo, { throwIfNoEntry: false })?.isDirectory() || !existsSync(join(repo, '.git'))) {
    return { status: 'unavailable', provider: 'none', root: null, skill: false, product: false, design: false, sidecar: false, hooks: false };
  }
  return inspectCheckout(repo);
}

export function inspectCheckout(repo) {
  const skillDir = directory(repo, '.agents/skills/impeccable');
  const skill = skillDir && file(skillDir, 'SKILL.md');
  const launcher = skill && file(skillDir, `scripts/impeccable${process.platform === 'win32' ? '.cmd' : ''}`);
  const engineFile = skill && file(skillDir, 'scripts/VERSION');
  const versions = { installerCli: impeccableVersion, skill: skill && /^\s+version:\s*["']?([\w.+-]+)/m.exec(readFileSync(skill, 'utf8'))?.[1] || null,
    enginePin: engineFile && readFileSync(engineFile, 'utf8').trim(), skillDigest: skill && treeDigest(skillDir) };
  const find = (dir, name) => [name.toUpperCase(), name, name.toLowerCase()].map(stem => file(dir, `${stem}.md`)).find(Boolean) ?? null;
  const contextDir = [repo, join(repo, '.agents/context'), join(repo, 'docs')].find(dir => find(dir, 'Product') || find(dir, 'Design')) ?? repo;
  const product = find(contextDir, 'Product'), design = find(contextDir, 'Design');
  const sidecar = directory(repo, '.impeccable');
  const hooks = hookConfiguration(repo);
  const configured = !!(skillDir || product || design || sidecar || hooks !== false);
  return {
    status: configured ? (launcher && product && design ? 'ready' : 'partial') : 'missing',
    provider: configured ? 'impeccable' : 'none', root: repo,
    skill: !!skill, product: !!product, design: !!design, sidecar: !!sidecar, hooks,
    paths: { skill, launcher, product, design, sidecar }, versions, contextSource: 'static', hookExecution: 'unverified',
  };
}

export function requireDesign(config, state) {
  if (config.provider !== 'impeccable' || config.choiceSource !== 'explicit') throw new Error('需要明确选择 Impeccable，请核对来源并使用 --impeccable on|off');
  if (!state.paths?.launcher) throw new Error(`实际目录缺少 Impeccable skill 或启动器：${state.root}`);
  if (config.skillDigest && config.skillDigest !== state.versions.skillDigest) throw new Error('实际目录的 skillDigest 与项目锁不符');
}
