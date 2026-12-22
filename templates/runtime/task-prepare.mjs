import { join } from 'node:path';
import { checkoutInfo, fixedPatch, reviewDiff } from './review.mjs';
import { reviewInstruction, taskSessions } from './task-flow.mjs';
import { codegraphInstruction } from './sessions.mjs';
import { digest, json } from './workspace-files.mjs';
import { isT3, t3Packet } from './t3.mjs';
import { teamApproval, teamGuide, threadPacket } from './t3-projects.mjs';

function required(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim() !== value) throw new Error(`需要 ${label}`);
  return value;
}

const commonRule = '核实同版授权、约束和文件；参数查子命令 --help，不读脚本源码。截断续查，缺证据标未验证。';
const sourceRule = '实施或 Spec 按 readiness.sources 的 read 范围核对决定和原文，用 sources <需求ID> --baseline vN --read R编号 核对交接摘要，不用当前文件代替。';
const taskRule = state => commonRule + (state.readiness?.sources ? sourceRule : '') +
  (state.tier === 'full' || state.tier === 'standard' ? '按 briefing.mustRead 读本端原文，线索只定位；上下文不足用 --refresh，依据冲突暂停升级。' : '');
const workerRule = '用 tasks.mjs rules <本端 frontend|backend> 读 guide 公共及本端原文，按本仓约定实现、测试并回报版本和证据。';
const reviewRule = '按分配轴报告版本、证据、遗留项。Spec 限本端同版依据；依据冲突升级，不计返修。';

function requireReviewReady(state) {
  if (state.status !== 'working') throw new Error('实现开工后才准备本单派审');
  if (state.key.startsWith('frontend/') && state.readiness?.contract?.current === false) throw new Error('前端派审前请用 progress --contract 核对当前契约修订');
}

export function t3Handoff(root, state, target) {
  if (!isT3(root) || !['worker', 'review'].includes(target)) throw new Error('T3 交接使用 --for worker|review');
  const rule = taskRule(state);
  if (target === 'review') {
    requireReviewReady(state);
    return { instruction: reviewInstruction(state) + reviewRule + rule };
  }
  if (!['accepted', 'working'].includes(state.status)) throw new Error('委派须先 begin 接单');
  return { guide: join(root, '.agents/skills/matt-full-stack/references/dispatch.md'),
    ...(teamApproval(state.basis) && { teamGuide, collaboration: 'matt_collaboration.get_context；绑定并收到开工通知前只读' }),
    instruction: codegraphInstruction(state.key.split('/')[0]) + workerRule + rule + preflightRule(state) };
}

function preflightRule(state) {
  return state.readiness?.mapping ? '写代码前按实读结果执行 tasks.mjs preflight（参数查 --help），不照抄清单；缺项先核实。' : '';
}

function reviewScope(root, info, prepared, targets) {
  const { key, revision, scope, tests, input, review, reviewers, base, checkout } = prepared;
  const basis = digest(JSON.stringify({ key, revision, scope, tests, base, checkout, targets, reviewers }));
  const current = { mode: 'full', round: (review?.round ?? 0) + 1, limit: review?.limit ?? 3, basis,
    patch: fixedPatch(info, input)?.patch, previousRevision: review?.revision, previousReport: review?.evidence, blockers: review?.blockers };
  if (!review) return { ...current, reason: '首审' };
  if (Object.values(targets).some(target => !target?.sha || target.upstream && !target.upstreamSha)) return { ...current, reason: '无法核实目标或上游' };
  try {
    const report = review.evidence?.startsWith('.matt/reports/') && json(root, review.evidence, null);
    if (!report || report.key !== key || report.revision !== review.revision || !Array.isArray(report.blockers) ||
        !review.blockers.every(id => report.blockers.includes(id)) || report.blockers.length !== review.blockers.length) {
      return { ...current, reason: '缺少匹配上轮候选和阻塞编号的报告' };
    }
    if (report.basis !== basis) return { ...current, reason: '基线、目标、交接范围、测试要求或派审配置变化' };
    const difference = reviewDiff(info, review.revision, input);
    return { ...current, ...difference, mode: 'incremental',
      diff: [join(root, '.matt/runtime/review.mjs'), 'diff', key.split('/')[0], '--checkout', checkout, '--base', base,
        '--previous', review.revision, '--revision', input] };
  } catch {
    return { ...current, reason: '无法核实原报告或两版差异' };
  }
}

export function prepareTask(root, state, worker, packet, options) {
  const target = options.for;
  const rule = taskRule(state);
  const { key, claimId, owner, tree, basis, returns, status, dispatcher } = state;
  if (options.host === 't3' && target === 'worker' && teamApproval(basis)) throw new Error('本单请使用 --for thread --approval，不能改派普通 worker');
  const role = key.split('/')[0];
  const revision = packet.handoffRevision;
  const scope = required(options.scope, '--scope 本次职责和批准范围');
  const tests = required(options.tests, '--tests 测试边界');
  const info = checkoutInfo(role, required(options.checkout, '--checkout 实际根目录'), required(options.base, '--base 起始 SHA'));
  const runtime = join(root, '.matt/runtime/tasks.mjs');
  const read = [runtime, 'handoff', key, '--revision', revision, '--lean'];
  if (info.isolated) read.push('--checkout', info.checkout);
  const common = { key, claimId, revision, tier: state.tier, basis, scope, tests, returns, dispatcher, owner, tree, checkout: info.checkout, base: info.base, review: state.review, stagePlan: state.stagePlan };
  if (target === 'dispatch') {
    if (status !== 'claimed') throw new Error('仅为本次认领准备派单；已派任务先核对原消息');
    return { ...common, runtime, instruction: `接单时校验 claimId 和 --revision；先核对回执，不重复派发。${rule}` };
  }
  if (['worker', 'thread'].includes(target) && status !== 'accepted' && !(status === 'working' && worker && options.host)) {
    throw new Error('委派须先 begin 接单；主会话已开工不得再派 worker');
  }
  const plan = taskSessions(state, { ...options, view: target === 'thread' ? 'worker' : target }, worker);
  if (target === 'review') {
    requireReviewReady(state);
    const input = required(options.input, '--input 待审 SHA 或补丁路径和摘要');
    if (input === state.review?.revision) throw new Error('该版本已登记阻塞，请核对返修后的候选再派审');
    const prepared = { ...common, read, input, reviewers: plan.reviewers,
      instruction: `用 node 执行 read。${plan.reviewInstruction}${reviewRule}${rule}` };
    if (options.host === 't3') prepared.reviewScope = reviewScope(root, info, prepared, options.targets);
    return options.host === 't3' ? t3Packet(prepared) : prepared;
  }
  const { instruction, ...session } = plan.session;
  if (state.isolated !== info.isolated || state.isolated !== session.worktree) throw new Error('实际工作树、任务隔离方式与配置不一致');
  if (!session.resumeWorker && info.isolated && info.head !== info.base) throw new Error('新工作树 HEAD 与起点不符');
  const prepared = { ...common, read, session, guide: join(root, '.agents/skills/matt-full-stack/references/dispatch.md'),
    instruction: `用 node 执行 read。${instruction}${workerRule}${rule}${preflightRule(state)}` };
  if (target === 'thread') return threadPacket(root, prepared, options.approval);
  return options.host === 't3' ? t3Packet(prepared) : prepared;
}

export function startReceipt(root, task, worker, options) {
  const { receipt, ...identity } = options;
  if (options.worker !== undefined || options.evidence !== undefined) throw new Error('--receipt 不与 --worker 或 --evidence 混用');
  const actual = json(root, required(receipt, '--receipt 父目录内相对路径'));
  if (task.status !== 'accepted' || actual?.key !== task.key || actual.claimId !== task.claimId || actual.claimId !== options['claim-id']) {
    throw new Error('启动回执与当前任务、认领或接单状态不符');
  }
  const { session } = taskSessions(task, { host: 't3', view: 'worker' }, worker);
  required(actual.agent, '实际启动工具 agent');
  for (const name of ['agent', 'model', 'effort']) {
    if (session[name] && session[name] !== 'inherit' && session[name] !== actual[name]) throw new Error(`实际 ${name} 与本单配置不符，请核实启动回执`);
  }
  if (session.resumeWorker && session.resumeWorker !== actual.worker) throw new Error('返修请续接原 worker');
  if (task.isolated && (!actual.tree || actual.tree !== (options.tree ?? task.tree))) throw new Error('实际启动目录与工作树 ID 不符');
  return { ...identity, worker: required(actual.worker, '实际 worker ID'), evidence: required(actual.evidence, '真实启动回执引用') };
}
