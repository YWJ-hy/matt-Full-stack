import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { sessionPlan } from './sessions.mjs';
import { rows } from './task-spec.mjs';
import { sourceMarker } from './spec-sources.mjs';
import { digest, encode, json, read, safePath, write } from './workspace-files.mjs';

const full = ['用例 ID', '场景 ID', '角色、前置状态和数据', '操作', '预期结果'];
const standard = ['场景 / 用例 ID', '角色、前提及操作', '可观察预期（含边界、失败或读回）'];
const reportPath = run => `.matt/reports/${run}/report.json`;

function requireText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`需要 ${label}`);
  return value.trim();
}

function scope(task, candidate, reviewing = false) {
  const ready = ['verify', 'resolve-verification'].includes(task.next.action) || (reviewing && task.acceptance === 'passed');
  if (!task.e2e.enabled || !candidate || task.candidate !== candidate || !ready) {
    throw new Error('请核对 E2E 开关、受验候选和组合就绪状态；换版须重新验收');
  }
  if (Object.values(task.targets).some(target => !target?.sha || (target.upstream && !target.upstreamSha))) throw new Error('无法核实合并目标或其上游提交');
  return caseInputs(task.documents, task.tier);
}

export function caseInputs({ specs, folder, files }, tier) {
  const name = tier === 'standard' ? 'task.md' : 'acceptance.md';
  const contents = folder && read(folder, name);
  if (!contents) throw new Error(`缺少 ${name}，交 Quality 核实用例`);
  const source = relative(specs, join(folder, name));
  const columns = tier === 'standard' ? standard : /^\s*\|\s*用例 ID\s*\|\s*场景 ID\s*\|\s*需求依据\s*\|/m.test(contents)
    ? full.toSpliced(2, 0, '需求依据') : full;
  const cases = [...rows(contents, columns[0], source, columns).values()].map(row => ({ id: row[0], inputs: row.slice(1, -1), expected: row.at(-1) }));
  const shared = files?.shared ? read(specs, relative(specs, files.shared)) : null;
  const basis = shared ?? (tier === 'standard' ? contents : '');
  const marker = sourceMarker(basis);
  const requirements = marker && digest(basis.split(/^## (?:用户评审|交付记录)/m)[0].trim());
  return { source, revision: digest(JSON.stringify({ source, columns, cases, requirements })), columns, cases };
}

export function prepareBatch(root, key, options, current) {
  const session = sessionPlan(['quality', '--host', 't3', '--e2e']);
  if (session.mode === 'not-run') return session;
  const task = current(key, options['target-branch']);
  if (!['standard', 'full'].includes(task.tier)) return { mode: 'direct' };
  const { source, revision, columns, cases } = scope(task, options.candidate);
  const run = `e2e-${randomUUID()}`;
  const batch = { run, key: task.key, candidate: task.candidate, targets: task.targets, branches: options['target-branch'], team: options.team,
    deployment: requireText(options.deployment, '--deployment 实际部署版本对'), provider: task.e2e.provider,
    source, revision, columns, cases: cases.map(item => ({ ...item, attempts: [] })) };
  write(root, reportPath(run), encode(batch), null, 0o600);
  return { mode: session.mode, session, run, provider: batch.provider, count: cases.length,
    read: ['e2e-summary', run, '--cases'], report: reportPath(run) };
}

function loadBatch(root, run, current, reviewing = false) {
  if (!/^e2e-[0-9a-f-]{36}$/.test(run)) throw new Error('需要 e2e-prepare 返回的 run');
  const batch = json(root, reportPath(run));
  const task = current(batch.key, batch.branches);
  const { revision, source, cases } = scope(task, batch.candidate, reviewing);
  const recorded = batch.cases.map(({ attempts, ...item }) => item);
  if (batch.run !== run || batch.source !== source || batch.revision !== revision || batch.provider !== task.e2e.provider ||
      encode(batch.targets) !== encode(task.targets) || encode(recorded) !== encode(cases)) {
    throw new Error('用例版本、执行工具或批次变化，保留原报告并重新验收');
  }
  return batch;
}

function evidenceHash(root, run, file) {
  if (!file || /[:\\]/.test(file) || file.toLowerCase() === 'report.json') throw new Error('证据须为本批目录下独立文件的相对路径');
  const data = readFileSync(safePath(root, `.matt/reports/${run}/${file}`));
  if (!data.length) throw new Error('证据文件为空');
  return createHash('sha256').update(data).digest('hex');
}

export function recordCase(root, run, options, current) {
  const batch = loadBatch(root, run, current);
  if (batch.team) {
    const team = json(root, '.matt/private/t3-team.json', null);
    if (!team || team.revokedAt || team.id !== batch.team.id || team.phase !== 'accepting' || team.round?.id !== batch.team.round ||
        team.quality?.worker !== process.env.T3CODE_THREAD_ID || !team.round.batches.some(item => item.run === run && item.key === batch.key)) {
      throw new Error('仅当前团队 Quality 可登记本轮活跃批次');
    }
  }
  const item = batch.cases.find(entry => entry.id === options.id);
  if (!item) throw new Error('请核对本批用例 --id');
  if (item.attempts.length && item.attempts.at(-1).result !== 'retry-read') throw new Error('用例已登记，不覆盖原结果；交 Quality 核实');
  let { result, evidence } = options;
  if (!['passed', 'failed', 'unverified', 'retry-read'].includes(result)) throw new Error('请核对 --result，无法判断时用 unverified');
  const observed = requireText(options.observed, '--observed 脱敏观察或阻塞原因');
  if (result === 'passed' && (!options.real || !evidence)) throw new Error('通过需要 --real 确认真实断言与必要读回，并提供 --evidence；否则标 unverified');
  if (result === 'retry-read' && item.attempts.length) result = 'unverified';
  const sha256 = evidence === undefined ? undefined : evidenceHash(root, run, evidence);
  item.attempts.push({ result, observed, real: options.real, evidence, sha256 });
  write(root, reportPath(run), encode(batch), undefined, 0o600);
  const next = result === 'retry-read' ? 'retry-read' : result === 'passed' ? 'continue' : 'quality';
  return { id: item.id, result, next };
}

export function batchSummary(root, run, current, includeCases = false) {
  const batch = loadBatch(root, run, current, !includeCases);
  const { key, candidate, deployment, provider, cases } = batch;
  const pending = [], exceptions = [];
  let passed = 0;
  for (const item of cases) {
    const last = item.attempts.at(-1);
    if (!last || last.result === 'retry-read') pending.push(item);
    else if (last.result !== 'passed') exceptions.push({ id: item.id, ...last });
    else if (!last.real || evidenceHash(root, run, last.evidence) !== last.sha256) throw new Error(`用例 ${item.id} 证据变化，交 Quality 核实`);
    else passed++;
  }
  const result = exceptions.some(item => item.result === 'failed') ? 'failed' : passed === cases.length ? 'passed' : 'unverified';
  const summary = { key, candidate, deployment, provider, result, total: cases.length, passed, pending: pending.map(item => item.id), exceptions,
    next: result === 'passed' ? 'report' : 'quality', report: reportPath(run) };
  if (includeCases) {
    Object.assign(summary, { columns: batch.columns, source: batch.source, cases: pending });
    if (pending.length && !exceptions.length) summary.next = 'execute';
  }
  return summary;
}
