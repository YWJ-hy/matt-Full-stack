import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { systemEnv } from './system-env.mjs';
import { checkLaunch, launchKeys, resolveModel } from './launch.mjs';
import { isT3, resolveHost, t3Session } from './t3.mjs';
import { json, read } from './workspace-files.mjs';
import { parseWorkflow, workflowPath } from './workflow.mjs';

const repoRoles = ['frontend', 'backend'];
const reviewRoles = ['standards', 'spec'];
const defaultRoles = [...repoRoles, ...reviewRoles];
const legacyRoles = ['matt', 'architect', 'quality'];
const teamRoles = [...defaultRoles, 'architect', 'quality'];
const workspace = resolve(fileURLToPath(new URL('../../', import.meta.url)));

export function implementationBoundary(role) {
  const contract = role === 'frontend' ? '涉及接口时，编码前从获批需求、原型和用例反推页面操作所需的输入、展示、权限与失败恢复，核对同版契约。发现技术缺口先直接与 Backend 协商；只有契约、数据模型、权限、安全或跨模块影响需要系统性决策时才升级架构师。不要因一个字段缺口阻塞无关场景，也不要用假值或降级需求绕过。' : '发现接口使用问题时直接与 Frontend 协商，先区分调用方式问题、实现缺陷和契约缺口；不要让架构师转发普通技术消息。';
  return `任务边界：只做获批的本端功能和对接，不代做依赖功能、不复制上游规则、不绕过归属方写数据。${contract}业务规则、优先级、交互取舍或验收标准不明确时，在当前用户会话直接提问并给出选项、影响和推荐，不把业务问题转给架构师代答。契约和模拟范围均已确认才用替身，不算真实验收；否则仅暂停受影响部分，继续独立工作。`;
}

export function codegraphInstruction(role) {
  const implementation = repoRoles.includes(role);
  if (!implementation && role !== 'architect' && role !== 'review' && !reviewRoles.includes(role)) return;
  const lookup = 'CodeGraph 优先：逐仓在实际树根核对回执；缺回执且有 .codegraph/、CODEGRAPH_DIR 目录或 codegraph.json 才查 codegraph status --json .。本树同版索引用 codegraph query、callers、impact 定位并读源码；未启用、不可用、异版或不足用 rg 和源码。';
  if (implementation) {
    const minimal = '最小完整实现：按获批范围、契约和本仓约定核实缺口，依次考虑本仓复用、标准库或原生能力、已装依赖、局部修改，仍不足才新增。不做预留抽象或无关重构，不为少写代码削弱可读性、安全、校验或测试。数据模型、权限、事务边界或业务语义缺失或需变更时暂停相关实现，带场景、证据和影响交架构师决定。';
    const verification = '工程约定优先：按本端任务、仓库指令、角色约束和测试规范核对新增、修改、执行权限，冲突先确认。遵循本仓测试顺序，未要求时不强制 TDD，禁写时不得用临时脚本绕过。按授权用已有测试或行为复验等方式验证，回报依据与证据，缺证据标未验证。';
    return `${implementationBoundary(role)}${lookup}${minimal}${verification}仅本树索引可用时，修改后按需 codegraph sync .，再用 codegraph affected <改动文件...> 找回归测试。自测通过且已获本地提交授权时，在独立任务分支仅提交本单改动，否则固定补丁。返修只处理阻塞项，保留上轮版本，不推送或合回。过程证据交回持单方，不在规格目录写通信、日志或逐轮报告。`;
  }
  const scope = role === 'architect' ? '只查本项目前后端、项目文档和用户提供的材料。提及旧系统不授权跨项目查找。' : '';
  const evidence = role === 'architect' ? '按仓交回调查 SHA、路径、符号与未核实项，区分文档转述和源码实证。' : '首审独立核对本轴完整差异或补丁，一次报齐，基线索引不代表候选。局部返修按原编号增量查阻塞、差异及关联回归；缺报告、范围不明或风险变化升级全审。区分阻塞、建议、回归和首审遗漏。';
  const standards = role === 'standards' || role === 'review'
    ? '仅 Standards 轴检查最小完整实现：核对重复实现、多余抽象或依赖及越界改动。可选简化和风格偏好不阻塞；阻塞须举证违反强制规范、越界或实际风险。按本端测试策略核实验证证据；合规时未用 TDD 或未新增测试不阻塞，不要求违规补测，关键行为缺证据不得判通过。'
    : '';
  return `${scope}只读，限用现成索引，禁止初始化或同步索引。${lookup}${evidence}${standards}直接返回报告，不在规格目录写过程文件。`;
}

function object(value, label, allowed) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} 需要 JSON 对象`);
  for (const key of Object.keys(value)) {
    if (allowed && !allowed.includes(key)) throw new Error(`${label} 中无法识别 ${key}`);
  }
  return value;
}

function load(file) {
  const contents = readFileSync(resolve(workspace, file), 'utf8');
  try { return JSON.parse(contents.replace(/^\uFEFF/, '')); }
  catch { throw new Error(`${file} 的 JSON 格式无效`); }
}

function roleSettings(value, label, t3, role = label) {
  const keys = [...launchKeys, 'worktree'];
  if (repoRoles.includes(role)) keys.push('reviewers', 'implementationMode');
  if (role === 'spec') keys.push('full');
  if (label === 'quality') keys.push('e2e');
  const settings = object(value, label, keys);
  checkLaunch(settings, label);
  if (settings.full !== undefined) checkLaunch(object(settings.full, `${label}.full`, t3 ? launchKeys : ['model']), `${label}.full`);
  if (settings.e2e !== undefined) checkLaunch(object(settings.e2e, 'quality.e2e', launchKeys), 'quality.e2e');
  if (settings.implementationMode !== undefined && !['auto', 'worker', 'direct'].includes(settings.implementationMode)) {
    throw new Error(`${label}.implementationMode 使用 auto、worker 或 direct`);
  }
  if (settings.worktree !== undefined && typeof settings.worktree !== 'boolean') throw new Error(`${label} 需要布尔 worktree`);
  if (settings.reviewers !== undefined) {
    const reviewers = object(settings.reviewers, `${label}.reviewers`, reviewRoles);
    for (const [axis, choices] of Object.entries(reviewers)) roleSettings(choices, `${label}.reviewers.${axis}`, t3, axis);
  }
  return settings;
}

function worktreeBase(role, options) {
  const repo = load('.matt/workspace.json')[role]?.repo;
  if (typeof repo !== 'string' || !repo || /[\\/]/.test(repo) || repo === '.' || repo === '..') throw new Error(`请核对 ${role}.repo：需要共同父目录的直接子仓`);
  const checkout = realpathSync(resolve(workspace, repo));
  const git = (...args) => execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], { cwd: checkout, env: systemEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  if (dirname(checkout) !== realpathSync(workspace) || realpathSync(git('rev-parse', '--show-toplevel')) !== checkout) throw new Error(`${role}.repo 不是本端仓库根目录`);
  const branch = git('branch', '--show-current');
  if (!branch) throw new Error(`${role} 处于 detached HEAD，请先确认并选定原分支`);
  let sha;
  try { sha = git('rev-parse', '--verify', `refs/heads/${branch}^{commit}`); }
  catch { throw new Error(`${role} 分支 ${branch} 尚无提交或无法解析其提交，请先核对基线`); }
  const dirty = Boolean(git('status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none'));
  const targetBranch = options['target-branch'] ?? branch;
  let targetSha = sha;
  if (targetBranch !== branch) {
    try {
      git('check-ref-format', `refs/heads/${targetBranch}`);
      targetSha = git('rev-parse', '--verify', '--end-of-options', `refs/heads/${targetBranch}^{commit}`);
    } catch { throw new Error(`请核对本端合回目标分支：${targetBranch}`); }
  }
  const requiredShas = options['requires-sha'] ?? [];
  const startSha = options['start-sha'] ?? requiredShas[0] ?? targetSha;
  for (const commit of new Set([startSha, ...requiredShas])) {
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit)) throw new Error('起点和依赖需要本仓已交付的完整提交 SHA');
    try {
      if (git('rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`) !== commit) throw new Error();
    } catch { throw new Error(`本仓没有可核实的提交：${commit}`); }
  }
  for (const dep of requiredShas) {
    try { git('merge-base', '--is-ancestor', dep, startSha); }
    catch { throw new Error(`起点 ${startSha} 未包含依赖 ${dep}，请提供已验证的组合提交`); }
  }
  return { checkout, branch, sha, dirty, startSha, targetBranch, targetSha };
}

function sessionSettings(t3 = isT3(workspace)) {
  const config = object(json(workspace, t3 ? '.matt/t3-sessions.json' : '.matt/sessions.json'), 'sessions', ['version', 'roles']);
  if (config.version !== 1) throw new Error('需要 sessions.json version 1');
  object(config.roles, 'roles', t3 ? teamRoles : [...defaultRoles, ...legacyRoles]);
  for (const role of t3 ? teamRoles : defaultRoles) {
    if (Object.hasOwn(config.roles, role)) roleSettings(config.roles[role], role, t3);
  }
  return config;
}

export function isolatedRole(role) {
  return sessionSettings().roles[role]?.worktree === true;
}

export function sessionPlan(args, { implementationMode } = {}) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: {
    host: { type: 'string' }, repo: { type: 'string' }, e2e: { type: 'boolean' },
    model: { type: 'string' }, agent: { type: 'string' }, effort: { type: 'string' },
    models: { type: 'string' }, 'worktree-base': { type: 'boolean' },
    tier: { type: 'string' }, dual: { type: 'boolean' },
    'target-branch': { type: 'string' }, 'start-sha': { type: 'string' }, 'requires-sha': { type: 'string', multiple: true },
  } });
  const [selected] = positionals;
  const host = resolveHost(workspace, values.host);
  const roles = host ? teamRoles : defaultRoles;
  const reviewing = selected === 'review';
  if (positionals.length > 1 || (selected !== undefined && !reviewing && !roles.includes(selected))) throw new Error('用法：sessions.mjs [角色|review] [--host t3] [--models 映射文件] [--worktree-base]');
  if (values.e2e && (!host || selected !== 'quality')) throw new Error('--e2e 仅用于 quality --host t3');
  if (launchKeys.some(key => values[key] !== undefined) && (!host || !selected)) throw new Error('--agent、--model、--effort 仅用于 T3 指定角色的派单');
  checkLaunch(values, '派单');
  if (host && (reviewing || reviewRoles.includes(selected))) {
    if (!repoRoles.includes(values.repo)) throw new Error('请用 --repo frontend 或 --repo backend 指定本次审查的责任端');
  } else if (values.repo !== undefined) throw new Error('--repo 仅用于 T3 的 standards 或 spec 审查');
  if (!reviewing && (values.tier !== undefined || values.dual)) throw new Error('--tier、--dual 仅用于 review');
  const tier = values.tier ?? 'full';
  if (!['fast', 'standard', 'full'].includes(tier)) throw new Error('--tier 使用 fast、standard 或 full');
  if (values['worktree-base'] && !repoRoles.includes(selected)) throw new Error('--worktree-base 仅用于 frontend 或 backend 实现角色');
  if (!values['worktree-base'] && ['target-branch', 'start-sha', 'requires-sha'].some(key => values[key] !== undefined)) throw new Error('起点、依赖和目标选项需要 --worktree-base');
  const config = sessionSettings(!!host);
  if (values.e2e && !parseWorkflow(read(workspace, workflowPath)).e2e.enabled) return { mode: 'not-run' };
  let aliases;
  if (values.models !== undefined) aliases = object(load(values.models), '模型映射');
  const loadAliases = () => aliases ??= object(load('.matt/private/models.json'), '模型映射');
  function session(role, repo = values.repo) {
    const settings = config.roles[role] ?? {};
    const review = reviewRoles.includes(role);
    const repoSettings = review && repo ? config.roles[repo]?.reviewers?.[role] : undefined;
    const override = reviewing && tier === 'full' && role === 'spec'
      ? { ...repoSettings, ...settings.full, ...repoSettings?.full }
      : values.e2e ? settings.e2e : repoSettings;
    const worktree = override?.worktree ?? settings.worktree ?? false;
    const result = { role, worktree, workspaceRoot: workspace, repository: review ? repo ?? 'implementation' : role, access: review ? 'read-only' : 'implementation', freshContext: true };
    if (host) {
      Object.assign(result, t3Session(result, settings, override, values, loadAliases, implementationMode));
      if (!selected && repoRoles.includes(role)) result.reviewers = Object.fromEntries(reviewRoles.map(axis => [axis, session(axis, role)]));
    } else {
      const model = override?.model ?? settings.model ?? 'inherit';
      result.model = resolveModel(model === 'bot-default' ? 'inherit' : model, role, loadAliases);
    }
    if (values['worktree-base']) {
      if (!worktree) throw new Error(`${role} 未配置 worktree: true`);
      result.worktreeBase = worktreeBase(role, values);
      result.worktreeSetup = { cwd: 'task-worktree-root', argv: [process.execPath, fileURLToPath(new URL('./worktree-codegraph.mjs', import.meta.url)), role] };
    }
    return result;
  }
  if (reviewing) {
    const [standards, spec] = reviewRoles.map(role => session(role));
    const dual = tier === 'full' || values.dual || [...launchKeys, 'worktree'].some(key => standards[key] !== spec[key]);
    const reviewers = dual ? [standards, spec].map(item => ({ ...item, axes: [item.role] })) : [{ ...standards, role: 'review', axes: reviewRoles }];
    return { tier, reviewers, instruction: codegraphInstruction(selected) };
  }
  if (!selected) return Object.fromEntries(roles.map(role => [role, session(role)]));
  const plan = session(selected);
  const instruction = codegraphInstruction(selected);
  if (instruction) plan.instruction = instruction;
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('T3 Code 自动识别，--host t3 可省略；另有 architect|quality，quality --e2e 查验收计划。审查需 --repo frontend|backend。可指定 --agent、--model、--effort，实际能力和启动回执由宿主核实。');
    console.log('指定实现、架构调查或审查角色时，把 instruction 原文交给每位 worker，续接也传。');
    console.log('sessions.mjs [frontend|backend|standards|spec|review] [--models 映射文件]\nreview [--tier fast|standard|full] [--dual] → reviewers；实现端 --worktree-base [--target-branch 分支] [--start-sha 起点] [--requires-sha 依赖，可重复] → worktreeBase、worktreeSetup。');
  } else try { console.log(JSON.stringify(sessionPlan(args), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
