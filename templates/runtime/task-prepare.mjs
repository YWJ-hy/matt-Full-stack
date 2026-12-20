import { join } from 'node:path';
import { checkoutInfo } from './review.mjs';
import { reviewInstruction, taskSessions } from './task-flow.mjs';
import { codegraphInstruction } from './sessions.mjs';
import { json } from './workspace-files.mjs';
import { isT3, t3Packet } from './t3.mjs';
import { teamApproval, teamGuide, threadPacket } from './t3-projects.mjs';

function required(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim() !== value) throw new Error(`需要 ${label}`);
  return value;
}

const rule = '只调用工作流命令；参数查子命令 --help，不读脚本源码。核实同版授权和相关文件；实施或负责 Spec 轴且有 readiness.sources 时按 read 范围核对适用决定和原文，文件用 sources <需求ID> --baseline vN --read R编号，核对交接摘要，不用当前文件代替。截断须继续检查，缺证据标未验证。';
const workerRule = '只读 guide 公共正文及本端适用段落，按本仓约定实现、测试并回报版本和证据。';
const reviewRule = '按分配轴核对，报告版本、证据、遗留项。Spec 只核本端同版实施依据，不扩展范围；依据冲突升级，不计代码返修。';

export function t3Handoff(root, state, target) {
  if (!isT3(root) || !['worker', 'review'].includes(target)) throw new Error('T3 交接使用 --for worker|review');
  if (target === 'review') {
    if (state.status !== 'working') throw new Error('实现开工后才准备本单派审');
    return { instruction: reviewInstruction(state) + reviewRule + rule };
  }
  if (!['accepted', 'working'].includes(state.status)) throw new Error('委派须先 begin 接单');
  return { guide: join(root, '.agents/skills/matt-full-stack/references/dispatch.md'),
    ...(teamApproval(state.basis) && { teamGuide, collaboration: 'matt_collaboration.get_context；绑定并收到开工通知前只读' }),
    instruction: codegraphInstruction(state.key.split('/')[0]) + workerRule + rule };
}

export function prepareTask(root, state, worker, packet, options) {
  const target = options.for;
  const { key, claimId, owner, tree, basis, returns, status, dispatcher } = state;
  if (options.host === 't3' && target === 'worker' && teamApproval(basis)) throw new Error('本单请使用 --for thread --approval，不能改派普通 worker');
  const role = key.split('/')[0];
  const revision = packet.handoffRevision;
  const scope = required(options.scope, '--scope 本次职责和批准范围');
  const tests = required(options.tests, '--tests 测试边界');
  const info = checkoutInfo(role, required(options.checkout, '--checkout 实际根目录'), required(options.base, '--base 起始 SHA'));
  const runtime = join(root, '.matt/runtime/tasks.mjs');
  const read = [runtime, 'handoff', key, '--revision', revision, '--lean'];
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
    if (status !== 'working') throw new Error('实现开工后才准备本单派审');
    if (role === 'frontend' && state.readiness?.contract?.current === false) throw new Error('前端派审前请用 progress --contract 核对当前契约修订');
    const input = required(options.input, '--input 待审 SHA 或补丁路径和摘要');
    if (input === state.review?.revision) throw new Error('该版本已登记阻塞，请核对返修后的候选再派审');
    const prepared = { ...common, read, input, reviewers: plan.reviewers,
      instruction: `用 node 执行 read。${plan.reviewInstruction}${reviewRule}${rule}` };
    return options.host === 't3' ? t3Packet(prepared) : prepared;
  }
  const { instruction, ...session } = plan.session;
  if (state.isolated !== info.isolated || state.isolated !== session.worktree) throw new Error('实际工作树、任务隔离方式与配置不一致');
  if (!session.resumeWorker && info.isolated && info.head !== info.base) throw new Error('新工作树 HEAD 与起点不符');
  const prepared = { ...common, read, session, guide: join(root, '.agents/skills/matt-full-stack/references/dispatch.md'),
    instruction: `用 node 执行 read。${instruction}${workerRule}${rule}` };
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
