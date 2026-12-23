import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { systemEnv } from './system-env.mjs';
import { json, safePath } from './workspace-files.mjs';

const workspace = realpathSync.native(fileURLToPath(new URL('../../', import.meta.url)));
const tree = realpathSync.native(process.cwd());
const env = systemEnv();
const options = { env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] };

function gitPath(cwd, flag) {
  return realpathSync.native(execFileSync('git', ['rev-parse', '--path-format=absolute', flag], { ...options, cwd }).trimEnd());
}

function codegraph(...args) {
  // Only fixed tokens reach cmd. The task path is passed as cwd, including on Windows.
  if (process.platform === 'win32') {
    return execFileSync(join(process.env.SystemRoot, 'System32', 'cmd.exe'), ['/d', '/c', 'codegraph', ...args], {
      ...options, cwd: tree, env: { ...env, NoDefaultCurrentDirectoryInExePath: '1' },
    });
  }
  return execFileSync('codegraph', args, { ...options, cwd: tree });
}

export function taskTree(role) {
  if (!['frontend', 'backend'].includes(role)) throw new Error('请指定 frontend 或 backend');
  const repo = json(workspace, '.matt/workspace.json')[role]?.repo;
  if (typeof repo !== 'string' || !repo || /[\\/:]/.test(repo) || ['.', '..'].includes(repo)) throw new Error(`请核对 ${role}.repo`);
  const origin = join(workspace, repo);
  if (!lstatSync(join(tree, '.git'), { throwIfNoEntry: false })?.isFile() ||
      gitPath(origin, '--show-toplevel') !== origin || gitPath(tree, '--show-toplevel') !== tree ||
      tree === origin || gitPath(tree, '--git-common-dir') !== gitPath(origin, '--git-common-dir')) {
    throw new Error(`请从 ${role} 对应的独立工作树根目录运行`);
  }

  return { origin, tree };
}

export function prepareIndex({ origin }) {
  const dataDir = process.env.CODEGRAPH_DIR || '.codegraph';
  if (/[\\/:]/.test(dataDir) || ['.', '..', '.git'].includes(dataDir.toLowerCase())) throw new Error('请核对 CODEGRAPH_DIR 本地目录名');
  const enabled = [origin, tree].some(root => existsSync(join(root, dataDir)) || existsSync(join(root, '.codegraph')) || existsSync(join(root, 'codegraph.json')));
  if (!enabled) return 'skipped';
  for (const key of ['CODEGRAPH_DIR', 'CODEGRAPH_TELEMETRY', 'DO_NOT_TRACK', 'CODEGRAPH_NO_DAEMON']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  const indexPath = safePath(tree, dataDir, { directory: true });
  for (const name of ['codegraph.db', 'codegraph.db-wal', 'codegraph.db-shm', '.gitignore']) {
    const file = safePath(tree, `${dataDir}/${name}`);
    if ((lstatSync(file, { throwIfNoEntry: false })?.nlink ?? 0) > 1) throw new Error(`请核对工作树共享的索引文件 ${file}`);
  }
  function status() {
    const s = JSON.parse(codegraph('status', '--json', '.'));
    if (resolve(s.projectPath) !== tree || resolve(s.indexPath) !== indexPath || s.worktreeMismatch || typeof s.initialized !== 'boolean') {
      throw new Error('CodeGraph 返回的索引与当前工作树不符');
    }
    return s;
  }
  const before = status();
  let action = 'reused';
  if (!before.initialized) {
    // CodeGraph 1.6.0 normally leaves its own .gitignore untracked. Keep task-only data local.
    const ignore = join(indexPath, '.gitignore');
    if (!existsSync(ignore)) {
      mkdirSync(indexPath, { recursive: true });
      try { writeFileSync(ignore, '*\n', { flag: 'wx' }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    codegraph('init', '--yes', '.');
    action = 'initialized';
  } else if (!before.pendingChanges || Object.values(before.pendingChanges).some(count => count > 0)) {
    codegraph('sync', '.');
    action = 'synced';
  }
  const after = action === 'reused' ? before : status();
  if (!after.initialized || (after.index?.state && after.index.state !== 'complete') ||
      Object.values(after.pendingChanges ?? {}).some(count => count > 0)) throw new Error('工作树索引尚未就绪，请核对 CodeGraph 状态');
  return action;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--help')) console.log('worktree-codegraph.mjs <frontend|backend>：从本端任务工作树根目录运行，返回索引检查和初始化回执。');
  else try {
    if (process.argv.length !== 3) throw new Error('用法：worktree-codegraph.mjs <frontend|backend>');
    console.log(JSON.stringify({ checkout: tree, codegraph: prepareIndex(taskTree(process.argv[2])) }));
  } catch (error) { console.error(`CodeGraph：${error.message}`); process.exitCode = 1; }
}
