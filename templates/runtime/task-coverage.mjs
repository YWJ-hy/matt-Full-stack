import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { canonicalKey, packageCode, packageIds, rows, specLocation, taskDocuments, validDirectoryId } from './task-spec.mjs';
import { requireSplit } from './task-split.mjs';
import { findTask } from './task-store.mjs';
import { digest, read } from './workspace-files.mjs';

const phases = ['development', 'integration', 'acceptance'];

function document(folder, name) {
  const text = folder && read(folder, name);
  if (!text?.trim()) throw new Error(`缺少或空白：${name}`);
  return text;
}

function databaseChanges(dir, shared) {
  const marks = shared.match(/^Database:.*$/gm) ?? [];
  if (!marks.length) return new Map();
  if (marks.length === 1 && /^Database: none[ \t]+\S/.test(marks[0])) return new Map();
  if (marks.length !== 1 || marks[0].trim() !== 'Database: change') {
    throw new Error('shared.md 请明确 Database: change 或 Database: none <不改库的理由>');
  }
  const model = document(dir, 'data-model.md');
  const changes = rows(model, '变更 ID', 'data-model.md', ['变更 ID', '任务包', '操作', '表名', '用途与原因', '历史数据与上线影响']);
  const details = rows(model, '明细 ID', 'data-model.md', ['明细 ID', '变更 ID', '字段或对象', '操作', '变更前', '变更后', '说明'], { groupedBy: '变更 ID' });
  const byChange = Map.groupBy(details.values(), row => row[1]);
  for (const id of byChange.keys()) {
    if (!changes.has(id)) throw new Error(`data-model.md 明细引用了未知变更 ID：${id}`);
  }
  const packages = packageIds(dir).map(packageCode);
  if (!packages.length) packages.push('root');
  const byPackage = new Map();
  for (const row of changes.values()) {
    const [id, code] = row;
    if (!packages.includes(code)) throw new Error(`data-model.md ${id} 请核对责任任务包：${code}`);
    if (!byChange.has(id)) throw new Error(`data-model.md ${id} 缺少字段或对象明细`);
    if (!byPackage.has(code)) byPackage.set(code, []);
    byPackage.get(code).push({ row, details: byChange.get(id) });
  }
  return byPackage;
}

function requirement(root, id, required) {
  if (!validDirectoryId(id)) throw new Error('需要单段需求 ID');
  const { dir } = specLocation(root, id);
  const shared = existsSync(dir) ? read(dir, 'shared.md') : null;
  const split = requireSplit(root, id, { dir, shared, prepared: true });
  const marks = shared?.match(/^Coverage:.*$/gm) ?? [];
  if (!marks.length && !required) return null;
  if (marks.length !== 1 || marks[0].trim() !== 'Coverage: v1') throw new Error('新完整单需要在 shared.md 单独写一行 Coverage: v1');
  const section = shared.split(/^## 用户场景[ \t]*\r?$/m);
  if (section.length !== 2) throw new Error('shared.md 需要唯一的「用户场景」小节');
  return { dir, split, database: databaseChanges(dir, shared), scenes: rows(section[1].split(/^## /m, 1)[0], '场景 ID', 'shared.md') };
}

function externalInputs(dir, card, roles) {
  const lines = card.match(/^Dependency:.*$/gm) ?? [];
  if (!lines.length) return [];
  const capabilities = rows(document(dir, 'architecture.md'), '能力 ID', 'architecture.md');
  const inputs = lines.map(line => {
    const [, role, phase, name, minimum = 'verified', extra] = line.trim().split(/\s+/);
    if (extra || !roles.has(role) || !phases.includes(phase) ||
        !capabilities.has(name) || !(minimum === 'verified' || (minimum === 'contract' && phase === 'development'))) {
      throw new Error(`请核对 task.md 依赖的接单端、阶段、能力 ID 和最低要求：${line}`);
    }
    const [, provider, status, evidence] = capabilities.get(name);
    if (!evidence || !['verified', 'ready', 'reported', 'implemented', 'contract', 'requirements', 'missing', 'conflict'].includes(status)) {
      throw new Error(`architecture.md 请核对 ${name} 的状态与证据`);
    }
    const ready = status === 'verified' || (minimum === 'contract' && ['contract', 'ready'].includes(status));
    return { role, phase, name, minimum, provider, status, evidence, ready };
  });
  for (const input of inputs.filter(item => item.minimum === 'contract')) {
    if (!inputs.some(item => item.name === input.name && item.role === input.role && item.phase !== 'development')) {
      inputs.push({ ...input, phase: 'integration', minimum: 'verified', ready: input.status === 'verified' });
    }
  }
  return inputs.sort((left, right) => phases.indexOf(left.phase) - phases.indexOf(right.phase));
}

function sceneIds(row) {
  return (row[1] ?? '').split(/[\s,，、]+/);
}

function acceptanceCases(folder, assigned) {
  const cases = rows(document(folder, 'acceptance.md'), '用例 ID', 'acceptance.md');
  for (const row of cases.values()) {
    for (const scene of sceneIds(row)) {
      if (!assigned.has(scene)) throw new Error(`acceptance.md 用例 ${row[0]} 引用了本包未分配的场景：${scene}`);
      assigned.get(scene).cases.push(row[0]);
    }
  }
  const missing = [...assigned.values()].filter(item => !item.cases.length).map(item => item.scene);
  if (missing.length) throw new Error(`缺少验收用例：${missing.join('、')}`);
  return cases;
}

function assignment(root, key, { dir, scenes, split, database }, { draft, issues } = {}) {
  const { folder } = taskDocuments(root, key);
  const card = document(folder, 'task.md');
  const roles = rows(card, '接单端', 'task.md');
  const code = canonicalKey(key).split('/')[2] ?? 'root';
  const proposed = split?.get(code);
  const changes = database.get(code);
  if (changes && !roles.has('backend')) throw new Error('data-model.md 的改库任务包需要 Backend 接单');
  if (split && (!proposed || proposed[3] !== (roles.size === 2 ? '前后端' : roles.has('frontend') ? '前端' : '后端'))) {
    throw new Error('任务编号或接单端与已确认的拆分预案不一致');
  }
  const assigned = new Map();
  const keys = [];
  for (const [role, row] of roles) {
    if (!['frontend', 'backend'].includes(role)) throw new Error(`task.md 接单端无效：${role}`);
    document(folder, `${role}.md`);
    keys.push(canonicalKey(`${role}/${key.slice(key.indexOf('/') + 1)}`));
    for (const scene of sceneIds(row)) {
      if (!scenes.has(scene)) throw new Error(`task.md 未定义的场景：${scene}`);
      if (!assigned.has(scene)) assigned.set(scene, { scene, roles: [], cases: [] });
      assigned.get(scene).roles.push(role);
    }
  }
  const mapping = [...assigned.values()];
  const inputs = externalInputs(dir, card, roles);
  const exceptions = card.match(/^Contract:.*$/gm) ?? [];
  if (exceptions.length && (exceptions.length !== 1 || !/^Contract: none[ \t]+\S/.test(exceptions[0]))) {
    throw new Error('无跨端契约时使用 Contract: none <具体原因>，有契约时删除该行');
  }
  const contract = roles.size === 2 && !exceptions.length;
  const plan = { keys, mapping, contract, inputs };
  if (changes) plan.databaseChanges = changes.map(({ row }) => row[0]);
  if (draft) return { ...plan, mapping: mapping.map(({ scene, roles }) => ({ scene, roles })) };
  let cases;
  try { cases = acceptanceCases(folder, assigned); }
  catch (error) {
    if (!issues) throw error;
    issues.push(`${key.slice(key.indexOf('/') + 1)}：${error.message}`);
    return plan;
  }
  const scope = digest(JSON.stringify([mapping.map(item => scenes.get(item.scene)), [...roles], [...cases], exceptions,
    inputs.map(({ role, phase, name, minimum, provider }) => [role, phase, name, minimum, provider]), ...(proposed ? [proposed] : []), ...(changes ?? [])]));
  return { ...plan, scope };
}

export function taskPlan(root, key, required = false) {
  const [role, id, code, ...rest] = key.split('/');
  if (!required && !validDirectoryId(id)) return null;
  const spec = requirement(root, id, required);
  if (!spec) return null;
  if (rest.length || (code !== undefined && !/^T\d+$/i.test(code))) throw new Error(`完整单分包需要使用 T01 等编号：${key}`);
  const plan = assignment(root, key, spec);
  if (!plan.keys.includes(canonicalKey(key))) throw new Error(`task.md 未给 ${role} 分配场景`);
  return plan;
}

export function checkCoverage(root, id, { draft = false } = {}) {
  const spec = requirement(root, id, true);
  const packages = packageIds(spec.dir);
  const keys = packages.length ? packages.map(code => canonicalKey(`frontend/${id}/${code}`)) : [`frontend/${id}`];
  const issues = [];
  if (packages.length && read(spec.dir, 'task.md') !== null) issues.push('不要混用根任务和编号分包');
  const plans = [], uniqueKeys = new Set(keys);
  for (const key of uniqueKeys) {
    try { plans.push(assignment(root, key, spec, { draft, issues })); }
    catch (error) { issues.push(`${key.slice(key.indexOf('/') + 1)}：${error.message}`); }
  }
  const mapping = plans.flatMap(plan => plan.mapping);
  const mapped = new Set(mapping.map(item => item.scene));
  const uncovered = plans.length === uniqueKeys.size ? [...spec.scenes.keys()].filter(scene => !mapped.has(scene)) : [];
  if (uncovered.length) issues.push(`未分配场景：${uncovered.join('、')}`);
  const report = { requirement: id, packages: plans, uncovered, issues };
  if (plans.length !== uniqueKeys.size) report.mappingIncomplete = true;
  if (!draft) return report;
  const roleCounts = Object.fromEntries(['frontend', 'backend'].map(role => [role,
    new Set(mapping.filter(item => item.roles.includes(role)).map(item => item.scene)).size]));
  return { ...report, stage: 'draft', totalScenes: spec.scenes.size, roleCounts };
}

function contractVersion(root, key) {
  const { folder } = taskDocuments(root, key);
  const api = document(folder, 'api.md');
  const revisions = api.match(/^API-Revision:.*$/gm) ?? [];
  const revision = /^API-Revision:[ \t]+([^\s<>]+)$/.exec(revisions[0]?.trim())?.[1];
  if (!revision || revisions.length !== 1 || !api.replace(/^API-Revision:.*$/gm, '').trim()) {
    throw new Error('api.md 需要契约正文和唯一的 API-Revision: <修订>');
  }
  const { dir } = specLocation(root, key.split('/')[1]);
  const files = contractFiles(dir, api);
  return { revision, digest: digest(JSON.stringify([digest(api), files])) };
}

function contractFiles(dir, api, snapshotIssues) {
  return (api.match(/^API-File:.*$/gm) ?? []).map(line => {
    const name = line.slice('API-File:'.length).trim();
    try {
      if (!name.startsWith('design/') || /[\\:]/.test(name)) throw new Error('API-File 必须指向需求根 design/ 下的本地契约文件');
      return [name, digest(document(dir, name))];
    } catch (error) {
      if (!snapshotIssues) throw error;
      snapshotIssues.add(error.message);
      return [name, null];
    }
  });
}

export function specificationSnapshot(root, id, keys, snapshotIssues) {
  const { dir, specs } = specLocation(root, id);
  const files = new Map();
  for (const key of new Set(keys)) {
    for (const [name, path] of Object.entries(taskDocuments(root, key)?.files ?? {})) {
      if (name === 'delivery' || files.has(path)) continue;
      const text = read(specs, relative(specs, path));
      if (text === null) throw new Error(`规格已变化：${path}`);
      files.set(path, [digest(text), name === 'api' ? contractFiles(dir, text, snapshotIssues) : undefined]);
    }
  }
  return digest(JSON.stringify([...files]));
}

export function coverageReceipt(root, report, session, previous) {
  if (report.issues.length) return report;
  let snapshot;
  try { snapshot = specificationSnapshot(root, report.requirement, report.packages.flatMap(plan => plan.keys)); }
  catch (error) { return { ...report, reuseIssue: error.message }; }
  const coverageRevision = digest(JSON.stringify([session, report, snapshot]));
  if (previous !== coverageRevision) return { ...report, coverageRevision };
  const assignedScenes = new Set(report.packages.flatMap(plan => plan.mapping.map(item => item.scene))).size;
  const blocked = report.packages.flatMap(plan => plan.inputs.filter(input => !input.ready).map(input => ({
    key: plan.keys.find(key => key.startsWith(`${input.role}/`)), ...input,
  })));
  return { brief: true, requirement: report.requirement, coverageRevision, totalScenes: assignedScenes + report.uncovered.length,
    assignedScenes, uncovered: report.uncovered, issues: report.issues, blocked };
}

export function readiness(root, tasks, task) {
  if (!task.coverage) return null;
  const [role] = task.key.split('/');
  try {
    const plan = taskPlan(root, task.key, true);
    if (task.coverage !== plan.scope) throw new Error('本包场景、用例、改库清单或依赖范围已变化，请核实授权后 hold 并修订批准');
    const result = { mapping: plan.mapping.filter(item => item.roles.includes(role)), dependencies: plan.inputs.filter(input => input.role === role) };
    if (role === 'backend' && plan.databaseChanges) result.databaseChanges = plan.databaseChanges;
    if (plan.contract) {
      const backend = role === 'backend' ? task : findTask(tasks, plan.keys.find(key => key.startsWith('backend/')));
      try {
        const contract = contractVersion(root, task.key);
        const published = backend?.coverage === task.coverage && backend.status !== 'canceled' && backend.contract === contract.digest;
        result.contract = { ...contract, published, current: published && task.contract === contract.digest };
      } catch (error) { result.contract = { issue: error.message, published: false, current: false }; }
    }
    return result;
  } catch (error) { return { issue: error.message, dependencies: [] }; }
}

export function pendingInput(state, phase) {
  return state?.dependencies.find(item => item.phase === phase && !item.ready)?.name;
}

export function checkStep(root, tasks, task, command, options) {
  const state = readiness(root, tasks, task);
  if (state?.issue) throw new Error(state.issue);
  const missing = pendingInput(state, 'development');
  if (missing) throw new Error(`开发所需能力未就绪：${missing}`);
  const contract = state?.contract;
  if (command === 'progress') {
    if (!contract || !contract.digest || options.contract !== contract.digest) throw new Error(contract?.issue ?? '请按 context 核对本包 api.md 当前契约摘要');
    task.contract = contract.digest;
  }
  if (contract && task.key.startsWith('frontend/') && !contract.published) throw new Error(contract.issue ?? '请等待 Backend 发布同版契约');
  if (command === 'deliver' && contract && !contract.current) throw new Error(contract.issue ?? '请用 progress --contract 发布或核对当前契约修订');
}
