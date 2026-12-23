import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { systemEnv } from './system-env.mjs';
import { json, safePath } from './workspace-files.mjs';
import { prepareIndex, taskTree } from './worktree-codegraph.mjs';

function run(tree, command, ...args) {
  const env = systemEnv();
  for (const key of ['JAVA_HOME', 'MAVEN_HOME', 'M2_HOME', 'COREPACK_HOME', 'PNPM_HOME']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const options = { cwd: tree, env, windowsHide: true, stdio: ['ignore', 2, 2] };
  if (process.platform === 'win32') {
    env.NoDefaultCurrentDirectoryInExePath = '1';
    execFileSync(join(process.env.SystemRoot, 'System32', 'cmd.exe'), ['/d', '/c', command, ...args], options);
  } else execFileSync(command, args, options);
}

function prepareDependencies(tree) {
  const has = name => existsSync(safePath(tree, name));
  if (has('pom.xml')) {
    run(tree, 'java', '-version');
    run(tree, 'mvn', '--version');
    return 'maven-checked';
  }
  if (!has('package.json')) return 'skipped-unsupported';
  const locks = { npm: ['package-lock.json', 'npm-shrinkwrap.json'], yarn: ['yarn.lock'], pnpm: ['pnpm-lock.yaml'], bun: ['bun.lock', 'bun.lockb'] };
  const managers = Object.keys(locks).filter(manager => locks[manager].some(has));
  if (!managers.length) return 'skipped-no-lock';
  const [manager] = managers;
  const declared = json(tree, 'package.json').packageManager;
  if (managers.length !== 1 || (declared && !declared.startsWith(`${manager}@`))) {
    throw new Error('包管理器与锁文件不唯一或不匹配，请按仓库约定手动准备依赖');
  }
  if (manager === 'bun') return 'skipped-unsupported';
  safePath(tree, 'node_modules', { directory: true });
  if (manager === 'npm') run(tree, 'npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund');
  if (manager === 'pnpm') run(tree, 'pnpm', 'install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile');
  if (manager === 'yarn') {
    if (has('.yarnrc.yml') || (declared && !declared.startsWith('yarn@1.'))) run(tree, 'yarn', 'install', '--immutable', '--mode=skip-build');
    else run(tree, 'yarn', 'install', '--frozen-lockfile', '--ignore-scripts', '--non-interactive');
  }
  return `${manager}-installed`;
}

if (process.argv.includes('--help')) console.log('worktree-setup.mjs <frontend|backend>：仅在新建任务工作树根目录准备依赖和 CodeGraph 索引。');
else try {
  if (process.argv.length !== 3) throw new Error('用法：worktree-setup.mjs <frontend|backend>');
  const role = process.argv[2];
  const checkout = taskTree(role);
  const dependencies = prepareDependencies(checkout.tree);
  const codegraph = prepareIndex(checkout);
  console.log(JSON.stringify({ role, checkout: checkout.tree, dependencies, codegraph }));
} catch (error) { console.error(`Worktree setup：${error.message}`); process.exitCode = 1; }
