import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { systemEnv } from './system-env.mjs';
import { json, read } from './workspace-files.mjs';
import { parseWorkflow, workflowPath } from './workflow.mjs';
import { checkLaunch, launchArgs, launchKeys, resolveModel } from './launch.mjs';
import { orcaCaller, requireRole } from './orca-access.mjs';

const repoRoles = ['frontend', 'backend'];
const reviewRoles = ['standards', 'spec'];
const defaultRoles = [...repoRoles, ...reviewRoles];
const orcaRoles = [...defaultRoles, 'architect', 'ux', 'quality'];
const workspace = resolve(fileURLToPath(new URL('../../', import.meta.url)));

export function codegraphInstruction(role) {
  const implementation = repoRoles.includes(role);
  if (!implementation && role !== 'architect' && role !== 'review' && !reviewRoles.includes(role)) return;
  const lookup = 'CodeGraph 优先。逐仓在实际工作树根目录核对本树回执，缺回执且有 .codegraph/、CODEGRAPH_DIR 指定目录或 codegraph.json 才查 codegraph status --json .。索引匹配本树和目标版本时先用 codegraph query <符号>、codegraph callers <符号>、codegraph impact <符号> 定位，再读源码核实。未启用、不可用、版本不符或结果不足时用 rg 和源码。';
  if (implementation) return `${lookup}仅本树索引可用时，修改后按需 codegraph sync .，再用 codegraph affected <改动文件...> 找回归测试。自测通过且已获本地提交授权时，在独立任务分支仅提交本单改动，否则固定补丁。返修只处理阻塞项，保留上轮版本，不推送或合回。过程证据交回持单方，不在规格目录写通信、日志或逐轮报告。`;
  const scope = role === 'architect' ? '只查本项目绑定的前后端、项目文档和用户提供的材料。提及旧系统不授权跨项目查找。未经用户明确授权，不探测外部目录、不列举 Orca 项目。' : '';
  const evidence = role === 'architect' ? '按仓交回调查 SHA、路径、符号与未核实项，区分文档转述和源码实证。' : '首审独立核实本轴完整差异或补丁，一次报齐，基线索引不能代表候选。局部返修默认增量复审，按原编号验证阻塞项、两版差异及影响范围内的回归；缺原报告、范围不明或风险变化按审查指南升级全审。区分阻塞与建议、返修回归与首审遗漏。';
  return `${scope}只读，限用现成索引，禁止初始化或同步索引。${lookup}${evidence}直接返回报告，不在规格目录写过程文件。`;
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

function roleSettings(value, label, implementation = false) {
  const keys = [...launchKeys, 'worktree'];
  if (implementation) keys.push('reviewers', 'implementationMode');
  if (label === 'quality') keys.push('e2e');
  const settings = object(value, label, keys);
  checkLaunch(settings, label);
  if (settings.implementationMode !== undefined && !['auto', 'worker', 'direct'].includes(settings.implementationMode)) {
    throw new Error(`${label}.implementationMode 使用 auto、worker 或 direct`);
  }
  if (settings.e2e !== undefined) checkLaunch(object(settings.e2e, 'quality.e2e', launchKeys), 'quality.e2e');
  if (settings.worktree !== undefined && typeof settings.worktree !== 'boolean') throw new Error(`${label} 需要布尔 worktree`);
  if (settings.reviewers !== undefined) {
    const reviewers = object(settings.reviewers, `${label}.reviewers`, reviewRoles);
    for (const [axis, choices] of Object.entries(reviewers)) roleSettings(choices, `${label}.reviewers.${axis}`);
  }
  return settings;
}

function workerLaunch(role, binding, layers, loadAliases) {
  const defaults = binding?.synced ?? {};
  let agent = binding?.agent ?? null, agentSource = 'bot-default';
  let model = defaults.model ?? null, modelSource = 'bot-default';
  let effort = model ? defaults.effort ?? null : null;
  for (const [source, choices] of layers) {
    if (!choices) continue;
    if (choices.agent !== undefined) {
      if (choices.agent !== agent) {
        agent = choices.agent;
        model = agent === binding?.agent ? defaults.model ?? null : null;
        effort = model ? defaults.effort ?? null : null;
        modelSource = 'bot-default';
      }
      agentSource = source;
    }
    if (choices.model !== undefined) {
      const inherit = ['inherit', 'bot-default'].includes(choices.model);
      if (inherit) {
        model = agent === binding?.agent ? defaults.model ?? null : null;
        effort = model ? defaults.effort ?? null : null;
        modelSource = 'bot-default';
      } else {
        if (modelSource === 'bot-default') effort = null;
        model = choices.model;
        modelSource = source;
      }
    }
    if (choices.effort !== undefined) effort = choices.effort;
  }
  if (model) model = resolveModel(model, role, loadAliases);
  if (effort && !model) throw new Error(`${role} 的 worker --effort 需要同时指定 --model`);
  if (effort && ['opencode', 'opencode2'].includes(agent)) throw new Error(`${agent} worker 不支持 --effort`);
  const workerArgs = launchArgs({ agent, model, effort });
  return { agent, agentSource, model, modelSource, effort, workerArgs, workerModelArgs: model ? ['--model', model] : [] };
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

function sessionSettings() {
  const config = object(load('.matt/sessions.json'), 'sessions', ['version', 'roles']);
  if (config.version !== 1) throw new Error('需要 sessions.json version 1');
  if (config.roles) delete config.roles.matt;
  object(config.roles, 'roles', orcaRoles);
  for (const [role, settings] of Object.entries(config.roles)) roleSettings(settings, role, repoRoles.includes(role));
  return config;
}

export function configuredMode(role) {
  return sessionSettings().roles[role]?.implementationMode ?? 'auto';
}

export function directSession(role, worktree = sessionSettings().roles[role]?.worktree ?? false) {
  return { mode: 'direct', role, botRole: role, repository: role, access: 'implementation', worktree, freshContext: false, instruction: codegraphInstruction(role) };
}

export function sessionPlan(args, { botBindings, caller, implementationMode } = {}) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: {
    models: { type: 'string' }, model: { type: 'string' }, agent: { type: 'string' }, effort: { type: 'string' },
    host: { type: 'string' }, repo: { type: 'string' }, 'worktree-base': { type: 'boolean' },
    tier: { type: 'string' }, dual: { type: 'boolean' }, e2e: { type: 'boolean' },
    'target-branch': { type: 'string' }, 'start-sha': { type: 'string' }, 'requires-sha': { type: 'string', multiple: true },
  } });
  const [selected] = positionals;
  const roles = values.host === 'orca' ? orcaRoles : defaultRoles;
  const reviewing = selected === 'review';
  if (caller) {
    if (!selected) throw new Error('Orca Bot 请只查询本角色的会话配置');
    requireRole(caller, reviewing || reviewRoles.includes(selected) ? values.repo : selected);
  }
  if (values.e2e && (values.host !== 'orca' || selected !== 'quality')) throw new Error('--e2e 仅用于 quality --host orca');
  if (positionals.length > 1 || (selected !== undefined && !reviewing && !roles.includes(selected))) throw new Error('用法：sessions.mjs [角色|review] [--host orca] [--repo frontend|backend] [--models 映射文件] [--worktree-base]');
  if (!reviewing && (values.tier !== undefined || values.dual)) throw new Error('--tier、--dual 仅用于 review');
  const tier = values.tier ?? 'full';
  if (!['fast', 'standard', 'full'].includes(tier)) throw new Error('--tier 使用 fast、standard 或 full');
  if (values.host !== undefined && values.host !== 'orca') throw new Error('--host 仅支持 orca；其他宿主省略该参数');
  if (launchKeys.some(key => values[key] !== undefined) && (values.host !== 'orca' || !selected)) throw new Error('--agent、--model、--effort 仅用于 --host orca 且已指定角色的派单');
  checkLaunch(values, '派单');
  if (values.host === 'orca' && (reviewing || reviewRoles.includes(selected))) {
    if (!repoRoles.includes(values.repo)) throw new Error('请用 --repo frontend 或 --repo backend 指定本次审查的责任端');
  } else if (values.repo !== undefined) throw new Error('--repo 仅用于 --host orca 的 standards 或 spec 审查');
  if (values['worktree-base'] && !repoRoles.includes(selected)) throw new Error('--worktree-base 仅用于 frontend 或 backend 实现角色');
  if (!values['worktree-base'] && ['target-branch', 'start-sha', 'requires-sha'].some(key => values[key] !== undefined)) throw new Error('起点、依赖和目标选项需要 --worktree-base');
  const config = sessionSettings();
  const bindings = values.host === 'orca' ? botBindings ?? json(workspace, '.matt/private/orca-install.json', {}).bots : undefined;
  let aliases;
  if (values.models !== undefined) aliases = object(load(values.models), '模型映射');
  const loadAliases = () => aliases ??= object(load('.matt/private/models.json'), '模型映射');
  const execution = config.roles.quality?.e2e;
  const configured = Boolean(Object.keys(execution ?? {}).length);
  const enabled = () => parseWorkflow(read(workspace, workflowPath) ?? '').e2e.enabled;
  if (values.e2e) {
    if (!enabled()) return { mode: 'not-run' };
    if (!configured) return { mode: 'direct' };
    return session('quality', undefined, true);
  }
  function session(role, repo, e2e = false) {
    const settings = config.roles[role] ?? {};
    const review = reviewRoles.includes(role);
    const override = review && repo ? config.roles[repo]?.reviewers?.[role] : undefined;
    const worktree = override?.worktree ?? settings.worktree ?? false;
    const result = { role, worktree, workspaceRoot: workspace, repository: review ? repo ?? 'implementation' : role, access: review ? 'read-only' : 'implementation', freshContext: true };
    if (values.host === 'orca') {
      result.botRole = review ? repo ?? null : role;
      const access = { architect: 'specification', ux: 'prototype', quality: 'verification' };
      if (access[role]) {
        result.repository = 'workspace';
        result.access = access[role];
      }
      const layers = [['role', settings], ['role', e2e ? execution : override], ['dispatch', values]];
      if (repoRoles.includes(role)) result.implementationMode = implementationMode ?? settings.implementationMode ?? 'auto';
      const overrides = launchKeys.some(key => values[key] !== undefined);
      if (result.implementationMode === 'direct' && overrides) throw new Error(`${role} 固定由主会话实现，不可覆盖 worker 启动参数`);
      if (result.implementationMode === 'direct' || (values['worktree-base'] && !overrides && result.implementationMode === 'auto')) Object.assign(result, directSession(role, worktree));
      else Object.assign(result, workerLaunch(role, bindings?.[result.botRole], layers, loadAliases));
      if (result.implementationMode === 'worker') result.mode = 'worker';
      if (role === 'architect') {
        result.worktree = false;
        result.workerArgs = [];
        result.workerModelArgs = [];
      }
      if (e2e) Object.assign(result, { mode: 'worker', worktree: false });
      else if (role === 'quality' && configured && enabled()) {
        if (selected) result.e2eConfigured = true;
        else result.e2e = session(role, undefined, true);
      }
      if (!selected && repoRoles.includes(role)) result.reviewers = Object.fromEntries(reviewRoles.map(axis => [axis, session(axis, role)]));
    } else {
      result.model = resolveModel(settings.model ?? 'inherit', role, loadAliases);
      if (result.model === 'bot-default') throw new Error('bot-default 仅适用于 --host orca');
    }
    if (values['worktree-base']) {
      if (!worktree) throw new Error(`${role} 未配置 worktree: true`);
      result.worktreeBase = worktreeBase(role, values);
      result.worktreeSetup = { cwd: 'task-worktree-root', argv: [process.execPath, fileURLToPath(new URL('./worktree-codegraph.mjs', import.meta.url)), role] };
    }
    return result;
  }
  if (reviewing) {
    const [standards, spec] = reviewRoles.map(axis => session(axis, values.repo));
    const dual = tier === 'full' || values.dual || [...launchKeys, 'worktree'].some(key => standards[key] !== spec[key]);
    const reviewers = dual ? [standards, spec].map(item => ({ ...item, axes: [item.role] })) : [{ ...standards, role: 'review', axes: reviewRoles }];
    return { tier, reviewers, instruction: codegraphInstruction(selected) };
  }
  if (!selected) return Object.fromEntries(roles.map(role => [role, session(role)]));
  const plan = session(selected, values.repo);
  const instruction = codegraphInstruction(selected);
  if (instruction) plan.instruction = instruction;
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Orca 前后端 implementationMode：auto 按需委派，worker 必须委派，direct 仅主会话。已有任务以 intake 为准。');
    console.log('指定实现、架构调查或审查角色时，把 instruction 原文交给每位 worker，续接也传。');
    console.log('quality --host orca --e2e → mode: not-run（关闭）| direct（原流程）| worker（本批 workerArgs），不启动。');
    console.log('sessions.mjs [frontend|backend|standards|spec|review|architect|ux|quality] [--models 映射文件]\nOrca：--host orca [--agent 工具] [--model 模型或别名] [--effort 强度]；审查另需 --repo frontend|backend。\nreview [--tier fast|standard|full] [--dual] → reviewers；实现端 --worktree-base [--target-branch 分支] [--start-sha 起点] [--requires-sha 依赖，可重复] → worktreeBase、worktreeSetup。');
  } else try { console.log(JSON.stringify(sessionPlan(args, { caller: orcaCaller(workspace, { preview: true }) }), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
