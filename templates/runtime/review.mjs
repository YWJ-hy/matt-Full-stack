import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { systemEnv } from './system-env.mjs';
import { encode, json, safePath, write } from './workspace-files.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const usage = {
  prepare: '--checkout <本端根目录> --base <起始SHA> --file <仓内文件，可重复> [--head <仅审提交时的SHA>] → patch、sha256、files、revision',
  check: '--checkout <本端根目录> --base <起始SHA> --file <仓内文件，可重复> [--head <待审SHA>] --revision <prepare 返回的 revision>；复核原补丁和当前输入，不代替审查',
  diff: '--checkout <本端根目录> --base <起始SHA> --previous <上轮版本> --revision <本轮版本>；比较同基线两份固定补丁或两次提交',
  worktree: '--checkout <任务树> --base <预期HEAD> --target <最终目标分支> [--branch <任务分支>]，核对隔离、分支和版本',
  merge: '--target <本地目标分支> --head <候选SHA> [--base <预期目标SHA>]，预检冲突；不 fetch、不合并，冲突退出 2',
};

function run(cwd, args, { input, env, statuses = [0] } = {}) {
  const result = spawnSync('git', ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.splitIndex=false', ...args], {
    cwd, input, env: { ...systemEnv(), ...env }, windowsHide: true, maxBuffer: 128 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (!statuses.includes(result.status)) throw new Error(result.stderr.toString().trim() || `git ${args[0]} 失败：${result.status}`);
  return result;
}

const git = (cwd, ...args) => run(cwd, args).stdout.toString().trimEnd();
const gitPath = (cwd, ...flags) => realpathSync(git(cwd, 'rev-parse', '--path-format=absolute', ...flags));

function commit(cwd, sha) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha) || git(cwd, 'rev-parse', '--verify', '--end-of-options', `${sha}^{commit}`) !== sha) {
    throw new Error('需要本仓完整提交 SHA');
  }
  return sha;
}

function branchHead(cwd, branch) {
  if (!branch) throw new Error('需要 --target 本地目标分支');
  const ref = `refs/heads/${branch}`;
  git(cwd, 'check-ref-format', ref);
  return git(cwd, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`);
}

export function checkoutInfo(role, checkout, base, workspace = root, mapping = json(workspace, '.matt/workspace.json')) {
  if (!['frontend', 'backend'].includes(role)) throw new Error('责任端使用 frontend 或 backend');
  const repo = mapping[role]?.repo;
  if (!repo || /[\\/:]/.test(repo) || ['.', '..'].includes(repo)) throw new Error(`请核对 ${role}.repo`);
  const origin = realpathSync(join(workspace, repo));
  const cwd = realpathSync(checkout ?? origin);
  if (dirname(origin) !== realpathSync(workspace) || gitPath(origin, '--show-toplevel') !== origin || gitPath(cwd, '--show-toplevel') !== cwd ||
      gitPath(origin, '--git-common-dir') !== gitPath(cwd, '--git-common-dir')) throw new Error('checkout 必须是本端仓库或其工作树根目录');
  return { checkout: cwd, isolated: cwd !== origin, branch: git(cwd, 'branch', '--show-current'), head: git(cwd, 'rev-parse', '--verify', 'HEAD'),
    ...(base !== undefined && { base: commit(cwd, base) }) };
}

function temporary(operation) {
  const parent = safePath(root, '.matt/private', { directory: true });
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(join(parent, 'git-check-'));
  try { return operation(dir); }
  finally {
    if (dirname(realpathSync(dir)) !== realpathSync(parent)) throw new Error('临时检查目录已变化，请手动核对');
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

function mergeCheck({ checkout, base }, { head, target }) {
  const candidate = commit(checkout, head);
  const targetSha = branchHead(checkout, target);
  if (base && base !== targetSha) throw new Error('合并目标已前移，请重新核对候选和验收依据');
  const upstream = git(checkout, 'for-each-ref', '--format=%(upstream)', `refs/heads/${target}`);
  const upstreamSha = upstream ? git(checkout, 'rev-parse', '--verify', '--end-of-options', `${upstream}^{commit}`) : null;
  const objects = gitPath(checkout, '--git-path', 'objects');
  if (objects.includes(delimiter)) throw new Error('对象库目录含路径分隔符，请使用隔离试合并');
  const result = temporary(dir => run(checkout, ['merge-tree', '--write-tree', '--name-only', '--no-messages', targetSha, candidate], {
    env: { GIT_OBJECT_DIRECTORY: dir, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects }, statuses: [0, 1],
  }));
  if (result.status === 1) process.exitCode = 2;
  return { target, targetSha, upstream, upstreamSha, candidate, conflicts: result.status === 1, files: result.stdout.toString().trimEnd().split('\n').slice(1) };
}

function checkedFiles(cwd, names) {
  if (!names?.length || new Set(names).size !== names.length) throw new Error('请逐个传 --file，不能重复');
  for (const name of names) {
    if (/[\\:\x00-\x1f]/.test(name) || /(^|\/)(?:\.git|\.matt|node_modules|\.ssh|\.env(?:\..*)?|id_rsa|id_ed25519|.*\.(?:pem|key|pfx|p12))($|\/)/i.test(name)) {
      throw new Error(`不接受私有、生成或无效路径：${name}`);
    }
    safePath(cwd, name);
  }
  return [...names].sort();
}

export function sourceLocations(role, checkout, isolated, refs) {
  const info = checkoutInfo(role, checkout);
  if (Boolean(isolated) !== info.isolated || git(info.checkout, 'status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none')) return [];
  const paths = [...new Set(refs.map(ref => ref.path))];
  checkedFiles(info.checkout, paths);
  const tracked = new Set(git(info.checkout, 'ls-files', '-z', '--', ...paths).split('\0'));
  return refs.filter(ref => ref.sha === info.head && tracked.has(ref.path) && existsSync(join(info.checkout, ref.path)));
}

export function checkCandidate(role, revision, patch) {
  const info = checkoutInfo(role, undefined, patch?.base);
  if (patch) {
    if (!Array.isArray(patch.files)) throw new Error('需要完整固定补丁清单');
    patchInput(info, { file: patch.files, revision }, true);
  } else if (info.head !== revision || git(info.checkout, 'status', '--porcelain', '--untracked-files=all')) {
    throw new Error('提交版本不符或存在未提交改动，请核对本端 HEAD 或固定补丁');
  }
}

function patchInput({ checkout, base, head }, options, check) {
  if (!base) throw new Error('需要 --base 起始 SHA');
  const files = checkedFiles(checkout, options.file);
  const commits = options.head === undefined ? [base] : [base, commit(checkout, options.head)];
  const diff = ['--binary', '--no-ext-diff', '--no-textconv', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/'];
  const parts = [run(checkout, ['diff', ...diff, ...commits, '--', ...files]).stdout];
  if (options.head === undefined) {
    const untracked = git(checkout, 'ls-files', '-z', '--others', '--exclude-standard', '--', ...files);
    for (const name of untracked.split('\0').filter(Boolean)) {
      if (!files.includes(name)) throw new Error('请逐项核实新增文件');
      parts.push(run(checkout, ['diff', '--no-index', ...diff, '--', '/dev/null', name], { statuses: [1] }).stdout);
    }
  }
  const input = Buffer.concat(parts);
  if (!input.length) throw new Error('指定范围没有可审差异');
  const stats = run(checkout, ['apply', '--numstat', '-z'], { input }).stdout.toString().split('\0').filter(Boolean);
  const changed = stats.map(line => line.split('\t')[2]).sort();
  if (JSON.stringify(files) !== JSON.stringify(changed)) throw new Error(`补丁与清单不一致，请核对新增、删除、重命名和忽略项：${changed.join('、')}`);
  temporary(dir => {
    const env = { GIT_INDEX_FILE: join(dir, 'index') };
    run(checkout, ['read-tree', base], { env });
    run(checkout, ['apply', '--cached', '--check'], { env, input });
  });
  const sha256 = createHash('sha256').update(input).digest('hex');
  const receipt = { checkout, base, head: options.head ?? head, mode: options.head ? 'commit' : 'working-tree', files, sha256 };
  const revision = createHash('sha256').update(JSON.stringify(receipt)).digest('hex');
  const patch = safePath(root, `.matt/private/reviews/${sha256}.patch`);
  if (check && (options.revision !== revision || !existsSync(patch))) throw new Error('原补丁缺失或审查输入已变化，需要重新准备并复审');
  if (!check && !existsSync(patch)) {
    mkdirSync(dirname(patch), { recursive: true, mode: 0o700 });
    writeFileSync(patch, input, { flag: 'wx', mode: 0o600 });
  }
  if (!readFileSync(patch).equals(input)) throw new Error('私有补丁与摘要不符，请核对原文件');
  if (!check) {
    const path = `.matt/private/reviews/${revision}.json`;
    if (!existsSync(safePath(root, path))) write(root, path, encode(receipt), null, 0o600);
    if (JSON.stringify(json(root, path)) !== JSON.stringify(receipt)) throw new Error('私有补丁回执与修订不符');
  }
  return { ...receipt, patch, revision };
}

export function fixedPatch(info, revision) {
  if (!/^[a-f0-9]{64}$/.test(revision)) return null;
  const receipt = json(root, `.matt/private/reviews/${revision}.json`, null);
  if (!receipt) return null;
  if (createHash('sha256').update(JSON.stringify(receipt)).digest('hex') !== revision ||
      receipt.checkout !== info.checkout || receipt.base !== info.base || !/^[a-f0-9]{64}$/.test(receipt.sha256)) {
    throw new Error('补丁回执、仓库或基线变化');
  }
  const patch = safePath(root, `.matt/private/reviews/${receipt.sha256}.patch`);
  const input = readFileSync(patch);
  if (createHash('sha256').update(input).digest('hex') !== receipt.sha256) throw new Error('补丁摘要不符');
  return { input, receipt, patch };
}

export function reviewDiff(info, previous, revision, namesOnly = true) {
  const { checkout, base } = info;
  if (!base || ![previous, revision].every(value => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value))) throw new Error('需要固定版本');
  const before = fixedPatch(info, previous);
  const after = fixedPatch(info, revision);
  const compare = (left, right, env) => {
    const format = namesOnly ? ['--name-only', '-z'] : ['--binary', '--src-prefix=a/', '--dst-prefix=b/'];
    const output = run(checkout, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=none', ...format, left, right, '--'], { env }).stdout;
    if (!output.length) throw new Error('没有可核实的返修差异');
    if (!namesOnly) return output;
    return { changedFiles: checkedFiles(checkout, output.toString().split('\0').filter(Boolean)), patch: after?.patch, previousPatch: before?.patch };
  };
  if (!before && !after) {
    run(checkout, ['merge-base', '--is-ancestor', base, commit(checkout, previous)]);
    run(checkout, ['merge-base', '--is-ancestor', previous, commit(checkout, revision)]);
    return compare(previous, revision);
  }
  if (!before || !after || before.receipt.mode !== after.receipt.mode) throw new Error('两轮审查输入类型不同或缺少回执');
  const objects = gitPath(checkout, '--git-path', 'objects');
  if (objects.includes(delimiter)) throw new Error('对象库目录含路径分隔符');
  return temporary(dir => {
    const env = { GIT_INDEX_FILE: join(dir, 'index'), GIT_OBJECT_DIRECTORY: dir, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects };
    const tree = input => {
      run(checkout, ['read-tree', base], { env });
      run(checkout, ['apply', '--cached', '--whitespace=nowarn'], { env, input });
      return run(checkout, ['write-tree'], { env }).stdout.toString().trim();
    };
    return compare(tree(before.input), tree(after.input), env);
  });
}

function main([command, role, ...args]) {
  if (command === '--help') return `review.mjs ${Object.keys(usage).join('|')} --help`;
  if (!Object.hasOwn(usage, command)) throw new Error('请选择 prepare|check|diff|worktree|merge');
  if (role === '--help' || args.includes('--help')) return `review.mjs ${command} <frontend|backend> ${usage[command]}`;
  const names = command === 'diff' ? ['checkout', 'base', 'previous', 'revision'] :
    command === 'merge' ? ['target', 'head', 'base'] : command === 'worktree' ? ['checkout', 'base', 'target', 'branch'] :
    ['checkout', 'base', 'file', 'head', ...command === 'check' ? ['revision'] : []];
  const { values } = parseArgs({ args, options: Object.fromEntries(names.map(name => [name, { type: 'string', multiple: name === 'file' }])) });
  if (command !== 'merge' && !values.checkout) throw new Error('请指定 --checkout 本端实际根目录');
  const info = checkoutInfo(role, values.checkout, values.base);
  if (command === 'diff') return reviewDiff(info, values.previous, values.revision, false);
  if (command === 'merge') return mergeCheck(info, values);
  if (command === 'worktree') {
    const targetSha = branchHead(info.checkout, values.target);
    if (!info.isolated || !info.branch || info.branch === values.target || info.head !== info.base || (values.branch && info.branch !== values.branch)) {
      throw new Error('隔离工作树、分支或 HEAD 不符，请核对宿主建树回执');
    }
    return { ...info, target: values.target, targetSha, dirty: Boolean(git(info.checkout, 'status', '--porcelain')) };
  }
  return patchInput(info, values, command === 'check');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = main(process.argv.slice(2));
    if (Buffer.isBuffer(result)) process.stdout.write(result);
    else console.log(typeof result === 'string' ? result : JSON.stringify(result));
  } catch (error) { console.error(`${error.message}\n参数：review.mjs ${process.argv[2] ?? ''} --help`); process.exitCode = 1; }
}
