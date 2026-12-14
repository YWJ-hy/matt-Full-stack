import { existsSync, readdirSync } from 'node:fs';
import { relative } from 'node:path';
import { canonicalKey, packageId, specLocation, taskDocuments, validDirectoryId } from './task-spec.mjs';
import { findTask } from './task-store.mjs';
import { digest, read } from './workspace-files.mjs';

const phases = ['development', 'integration', 'acceptance'];

function rows(text, header, file) {
  const lines = text.split(/\r?\n/).map(line => line.trim());
  const cells = line => line.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/^`([^`]+)`$/, '$1'));
  const starts = lines.flatMap((line, index) => line.startsWith('|') && cells(line)[0] === header ? [index] : []);
  const start = starts[0];
  if (starts.length !== 1 || !lines[start + 1]?.startsWith('|')) throw new Error(`${file} 需要唯一的「${header}」表`);
  const columns = cells(lines[start]);
  const width = columns.length;
  const minimum = { '场景 ID': 4, '接单端': 3, '用例 ID': 5, '能力 ID': 4 };
  if (width < minimum[header] || (['接单端', '用例 ID'].includes(header) && columns[1] !== '场景 ID')) {
    throw new Error(`${file} 请沿用模板的「${header}」表列顺序`);
  }
  const divider = cells(lines[start + 1]);
  if (divider.length !== width || divider.some(value => !/^:?-+:?$/.test(value))) throw new Error(`${file}「${header}」表分隔行无效`);
  const result = new Map();
  for (let index = start + 2; lines[index]?.startsWith('|'); index++) {
    const row = cells(lines[index]);
    if (row.length !== width || row.some(value => !value) || !/^[\p{L}\p{N}_.-]+$/u.test(row[0]) || result.has(row[0])) {
      throw new Error(`${file}:${index + 1} 请核对列数、空值和重复或无效的${header}：${row[0]}`);
    }
    result.set(row[0], row);
  }
  if (!result.size) throw new Error(`${file}「${header}」表没有内容`);
  return result;
}

function document(folder, name) {
  const text = folder && read(folder, name);
  if (!text?.trim()) throw new Error(`缺少或空白：${name}`);
  return text;
}

function requirement(root, id, required) {
  if (!validDirectoryId(id)) throw new Error('需要单段需求 ID');
  const { dir } = specLocation(root, id);
  const shared = existsSync(dir) ? read(dir, 'shared.md') : null;
  const marks = shared?.match(/^Coverage:.*$/gm) ?? [];
  if (!marks.length && !required) return null;
  if (marks.length !== 1 || marks[0].trim() !== 'Coverage: v1') throw new Error('新完整单需要在 shared.md 单独写一行 Coverage: v1');
  const section = shared.split(/^## 用户场景[ \t]*\r?$/m);
  if (section.length !== 2) throw new Error('shared.md 需要唯一的「用户场景」小节');
  return { dir, scenes: rows(section[1].split(/^## /m, 1)[0], '场景 ID', 'shared.md') };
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
    if (!evidence || !['verified', 'implemented', 'contract', 'requirements', 'missing', 'conflict'].includes(status)) {
      throw new Error(`architecture.md 请核对 ${name} 的状态与证据`);
    }
    const ready = status === 'verified' || (minimum === 'contract' && status === 'contract');
    return { role, phase, name, minimum, provider, status, evidence, ready };
  });
  for (const input of inputs.filter(item => item.minimum === 'contract')) {
    if (!inputs.some(item => item.name === input.name && item.role === input.role && item.phase !== 'development')) {
      inputs.push({ ...input, phase: 'integration', minimum: 'verified', ready: input.status === 'verified' });
    }
  }
  return inputs.sort((left, right) => phases.indexOf(left.phase) - phases.indexOf(right.phase));
}

function assignment(root, key, { dir, scenes }) {
  const { folder } = taskDocuments(root, key);
  const card = document(folder, 'task.md');
  const roles = rows(card, '接单端', 'task.md');
  const cases = rows(document(folder, 'acceptance.md'), '用例 ID', 'acceptance.md');
  const assigned = new Map();
  const keys = [];
  const ids = row => (row[1] ?? '').split(/[\s,，、]+/);
  for (const [role, row] of roles) {
    if (!['frontend', 'backend'].includes(role)) throw new Error(`task.md 接单端无效：${role}`);
    document(folder, `${role}.md`);
    keys.push(canonicalKey(`${role}/${key.slice(key.indexOf('/') + 1)}`));
    for (const scene of ids(row)) {
      if (!scenes.has(scene)) throw new Error(`task.md 未定义的场景：${scene}`);
      if (!assigned.has(scene)) assigned.set(scene, { scene, roles: [], cases: [] });
      assigned.get(scene).roles.push(role);
    }
  }
  for (const row of cases.values()) {
    for (const scene of ids(row)) {
      if (!assigned.has(scene)) throw new Error(`acceptance.md 用例 ${row[0]} 引用了本包未分配的场景：${scene}`);
      assigned.get(scene).cases.push(row[0]);
    }
  }
  const mapping = [...assigned.values()];
  const missing = mapping.filter(item => !item.cases.length).map(item => item.scene);
  if (missing.length) throw new Error(`缺少验收用例：${missing.join('、')}`);
  const inputs = externalInputs(dir, card, roles);
  const exceptions = card.match(/^Contract:.*$/gm) ?? [];
  if (exceptions.length && (exceptions.length !== 1 || !/^Contract: none[ \t]+\S/.test(exceptions[0]))) {
    throw new Error('无跨端契约时使用 Contract: none <具体原因>，有契约时删除该行');
  }
  const contract = roles.size === 2 && !exceptions.length;
  const scope = digest(JSON.stringify([mapping.map(item => scenes.get(item.scene)), [...roles], [...cases], exceptions,
    inputs.map(({ role, phase, name, minimum, provider }) => [role, phase, name, minimum, provider])]));
  return { keys, mapping, contract, inputs, scope };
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

export function checkCoverage(root, id) {
  const spec = requirement(root, id, true);
  const packages = readdirSync(spec.dir, { withFileTypes: true }).filter(entry => entry.isDirectory() && /^T\d+$/i.test(packageId(entry.name)));
  const keys = packages.length ? packages.map(entry => canonicalKey(`frontend/${id}/${packageId(entry.name)}`)) : [`frontend/${id}`];
  const issues = [];
  if (packages.length && read(spec.dir, 'task.md') !== null) issues.push('不要混用根任务和编号分包');
  const plans = [];
  for (const key of new Set(keys)) {
    try { plans.push(assignment(root, key, spec)); }
    catch (error) { issues.push(`${key.slice(key.indexOf('/') + 1)}：${error.message}`); }
  }
  const mapped = new Set(plans.flatMap(plan => plan.mapping.map(item => item.scene)));
  const uncovered = [...spec.scenes.keys()].filter(scene => !mapped.has(scene));
  if (uncovered.length) issues.push(`未分配场景：${uncovered.join('、')}`);
  return { requirement: id, packages: plans, uncovered, issues };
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
    if (task.coverage !== plan.scope) throw new Error('本包场景、用例或依赖范围已变化，请核实授权后 hold 并修订批准');
    const result = { mapping: plan.mapping.filter(item => item.roles.includes(role)), dependencies: plan.inputs.filter(input => input.role === role) };
    if (plan.contract) {
      const backend = role === 'backend' ? task : findTask(tasks, plan.keys.find(key => key.startsWith('backend/')));
      try {
        const contract = contractVersion(root, task.key);
        const published = backend?.coverage === task.coverage && ['working', 'delivered'].includes(backend.status) && backend.contract === contract.digest;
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
