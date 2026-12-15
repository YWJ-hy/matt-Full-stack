import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { inspectCheckout, inspectImpeccable, requireDesign } from './frontend-design.mjs';
import { systemEnv } from './system-env.mjs';
import { json, safePath } from './workspace-files.mjs';
import { parseWorkflow, savedFrontendDesign, workflowPath } from './workflow.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const options = { env: systemEnv(), encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 };

function git(cwd, args, input) {
  const result = spawnSync('git', ['-c', 'core.hooksPath=', ...args], { ...options, cwd, input });
  if (result.status !== 0) throw new Error(result.error?.message || result.stderr.trim() || 'Git 命令失败');
  return result.stdout.trim();
}

function launch(launcher, cwd, args) {
  let result;
  if (process.platform === 'win32') {
    const tokens = [launcher, ...args];
    if (tokens.some(token => /["%\r\n]/.test(token))) throw new Error('当前 Windows 启动器无法原样传递此路径');
    // Each argument stays quoted through the .cmd launcher's %* forwarding.
    const line = '"' + tokens.map(token => `"${token}"`).join(' ') + '"';
    result = spawnSync(join(process.env.SystemRoot, 'System32/cmd.exe'), ['/d','/v:off','/s','/c',line], { ...options, cwd, windowsVerbatimArguments: true });
  } else result = spawnSync(launcher, args, { ...options, cwd });
  if (result.error || result.status === null) throw new Error(result.error?.message || 'Impeccable 启动失败');
  return result;
}

function within(rootDir, candidate) {
  const local = relative(rootDir, candidate);
  if (local === '..' || local.startsWith('..' + sep) || isAbsolute(local)) throw new Error(`目标在指定目录之外 ${candidate}`);
  return candidate;
}

function checkedTarget(cwd, value) {
  if (!value || /^[-:]/.test(value) || value.includes('://')) throw new Error('需要前端目录内的本地目标');
  const target = within(cwd, resolve(cwd, value));
  let parent = target;
  while (!existsSync(parent) && parent !== cwd) parent = dirname(parent);
  within(cwd, realpathSync(parent));
  return relative(cwd, target) ? `.${sep}${relative(cwd, target)}` : '.';
}

function context(cwd, state, sha, target) {
  const local = checkedTarget(cwd, target);
  if (git(cwd, ['rev-parse', 'HEAD']) !== sha) throw new Error('实际工作树 HEAD 与本单起始 SHA 不符');
  const response = launch(state.paths.launcher, cwd, ['context', '--target', local]);
  if (response.status !== 0) throw new Error(`context 失败 ${response.stderr.trim()}`);
  const block = [...response.stdout.matchAll(/^RESOLVED_CONTEXT:\r?\n(\{[\s\S]*?^\})/gm)].at(-1);
  if (!block) throw new Error('context 未返回 RESOLVED_CONTEXT，需核对当前 skill');
  const resolved = JSON.parse(block[1]);
  if (realpathSync(resolve(cwd, resolved.repoRoot)) !== cwd) throw new Error('context 返回了另一工作树');
  for (const field of ['projectRoot', 'productPath', 'designPath', 'surfaceBriefPath']) {
    if (resolved[field]) resolved[field] = within(cwd, realpathSync(resolve(cwd, resolved[field])));
  }
  return { checkout: cwd, sha, target: local, resolved, versions: state.versions, context: response.stdout };
}

function review(workspace, state, sha, args) {
  let patch, patchSha256 = null;
  if (args.patch !== undefined || args['patch-sha256'] !== undefined) {
    if (!args.patch || !args['patch-sha256']) throw new Error('补丁模式需要补丁路径及已核对的 SHA-256');
    patch = readFileSync(resolve(args.patch));
    patchSha256 = sha256(patch);
    if (patchSha256 !== args['patch-sha256'] || !patch.length) throw new Error('补丁摘要不符或补丁为空');
  }
  const reports = safePath(root, '.matt/reports', { directory: true });
  mkdirSync(reports, { recursive: true });
  const dir = mkdtempSync(join(reports, 'design-'));
  const cwd = join(dir, 'candidate');
  try {
    git(dir, ['clone', '--quiet', '--no-checkout', '--local', '--', workspace, cwd]);
    git(cwd, ['-c','advice.detachedHead=false','checkout','--quiet','--detach',sha]);
    if (patch) git(cwd, ['apply', '--index', '--whitespace=nowarn', '-'], patch);
    const targets = args.target.map(value => checkedTarget(cwd, value));
    for (const target of targets) if (!existsSync(resolve(cwd, target))) throw new Error(`候选版本缺少目标 ${target}`);
    const response = launch(state.paths.launcher, cwd, ['detect', '--json', ...targets]);
    if (![0, 2].includes(response.status)) throw new Error(`detect 退出 ${response.status} ${response.stderr.trim()}`);
    if (!Array.isArray(JSON.parse(response.stdout))) throw new Error('detect 报告格式不符');
    const report = join(dir, 'detect.json');
    const evidence = { status: response.status === 2 ? 'findings' : 'clean', exitCode: response.status, sha, patchSha256, targets,
      versions: state.versions, config: Object.fromEntries(['.impeccable/config.json','.impeccable/config.local.json'].map(path =>
        [path, existsSync(join(cwd,path)) ? sha256(readFileSync(join(cwd,path))) : null])), report };
    writeFileSync(report, response.stdout);
    writeFileSync(join(dir,'evidence.json'), JSON.stringify(evidence,null,2));
    return evidence;
  } finally {
    if (existsSync(cwd) && dirname(realpathSync(cwd)) === realpathSync(dir) && dirname(realpathSync(dir)) === realpathSync(reports)) rmSync(cwd, { recursive: true, force: true });
  }
}

const [command, ...argv] = process.argv.slice(2);
if (process.argv.includes('--help')) console.log('design.mjs context|review --sha <完整SHA> --target <仓内路径> [--checkout 根目录]：context 必传 checkout 且只传一个目标；review 可重复 --target，补丁用基线 SHA 加 --patch <绝对路径> --patch-sha256 <摘要>。');
else try {
  const { values } = parseArgs({ args: argv, options: { checkout: { type: 'string' }, sha: { type: 'string' }, target: { type: 'string', multiple: true },
    patch: { type: 'string' }, 'patch-sha256': { type: 'string' } } });
  if (!['context', 'review'].includes(command)) throw new Error('design.mjs context|review --sha <完整SHA> --target <项目内路径>');
  const config = savedFrontendDesign(parseWorkflow(readFileSync(safePath(root,workflowPath),'utf8')).frontendDesign);
  if (command === 'review' && (config.provider === 'none' || config.detect === 'off')) console.log(JSON.stringify({status:'skipped',scope:'Frontend review',reason: config.provider === 'none' ? 'provider:none' : 'detect:off'}));
  else {
    const main = inspectImpeccable(root,json(root,'.matt/workspace.json').frontend?.repo);
    if (!main.root || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(values.sha) || !values.target?.length) throw new Error('需要前端仓、完整 SHA 和目标路径');
    if (command === 'context' && (!values.checkout || values.target.length !== 1 || values.patch || values['patch-sha256'])) throw new Error('context 需要 --checkout 和单一目标');
    const cwd = realpathSync(values.checkout ?? main.root);
    const common = path => realpathSync(git(path,['rev-parse','--path-format=absolute','--git-common-dir']));
    if (realpathSync(git(cwd,['rev-parse','--show-toplevel'])) !== cwd || common(cwd) !== common(main.root)) throw new Error('checkout 不属于前端仓或不是工作树根目录');
    const state = inspectCheckout(cwd);
    requireDesign(config,state);
    const probe = launch(state.paths.launcher, cwd, ['engine-probe']);
    state.versions.engine = /^impeccable-engine (\S+)$/.exec(probe.stdout.trim())?.[1];
    if (probe.status !== 0 || !state.versions.engine || (state.versions.enginePin && state.versions.engine !== state.versions.enginePin)) throw new Error('实际 engine 与启动器版本不符或不可用');
    const result = command === 'context' ? context(cwd,state,values.sha,values.target[0]) : review(cwd,state,values.sha,values);
    console.log(JSON.stringify(result));
    process.exitCode = result.exitCode ?? 0;
  }
} catch (error) {
  console.error(`${command === 'review' ? '未扫描' : '上下文待核对'}：${error.message}`);
  process.exitCode = 1;
}
