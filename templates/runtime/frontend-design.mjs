import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export const impeccableVersion = '4.11.1';

function file(root, name) {
  const path = join(root, name);
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ? path : null;
}

function directory(root, name) {
  const path = join(root, name);
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ? path : null;
}

function hookUsesImpeccable(root) {
  const path = file(root, '.codex/hooks.json');
  if (!path) return false;
  try { return readFileSync(path, 'utf8').includes('impeccable'); } catch { return false; }
}

export function inspectImpeccable(root, frontendRepo) {
  const repo = typeof frontendRepo === 'string' && frontendRepo ? resolve(root, frontendRepo) : null;
  if (!repo || relative(resolve(root), repo).startsWith('..') || !existsSync(repo)) {
    return { status: 'unavailable', provider: 'none', root: null, skill: false, product: false, design: false, sidecar: false, hooks: false };
  }
  const skill = file(repo, '.agents/skills/impeccable/SKILL.md') ?? file(repo, '.agents/skills/impeccable/SKILL.src.md');
  const product = file(repo, 'PRODUCT.md') ?? file(repo, 'product.md');
  const design = file(repo, 'DESIGN.md') ?? file(repo, 'design.md');
  const sidecar = directory(repo, '.impeccable') && (file(repo, '.impeccable/design.json') || file(repo, '.impeccable/config.json'));
  const hooks = hookUsesImpeccable(repo);
  const configured = !!(skill || product || design || sidecar);
  return {
    status: configured ? (skill && product && design ? 'ready' : 'partial') : 'missing',
    provider: configured ? 'impeccable' : 'none', root: repo,
    skill: !!skill, product: !!product, design: !!design, sidecar: !!sidecar, hooks,
    paths: { skill, product, design, sidecar: sidecar ? join(repo, '.impeccable') : null },
  };
}
