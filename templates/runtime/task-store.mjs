import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { encode, json, write } from './workspace-files.mjs';
import { canonicalKey } from './task-spec.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ledger = '.matt/private/tasks.json';
const requirementOf = key => key.split('/')[1];
const indexes = new WeakMap();

export function findTask(tasks, key) {
  let index = indexes.get(tasks);
  if (!index || index.length !== tasks.length) {
    index = { length: tasks.length, byCode: Map.groupBy(tasks, task => canonicalKey(task.key)) };
    indexes.set(tasks, index);
  }
  const matches = index.byCode.get(canonicalKey(key));
  if (matches?.length > 1) throw new Error(`任务编号冲突：${matches.map(task => task.key).join('、')}，请核对索引和历史，不能自动合并`);
  return matches?.[0];
}

function historyFile(requirement) {
  // Keep common IDs readable. Other IDs get a disjoint, case-safe filename on Windows.
  const plain = /^[a-z0-9][a-z0-9_-]{0,63}$/.test(requirement)
    && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(requirement);
  const name = plain ? requirement : '_' + createHash('sha256').update(requirement).digest('hex');
  return `.matt/private/task-history/${name}.json`;
}

export function loadLedger(workspace = root) {
  const db = json(workspace, ledger, { version: 2, tasks: [] });
  if (![1, 2].includes(db?.version) || !Array.isArray(db.tasks)) throw new Error('无法识别派单记录，请核对 ' + ledger);
  return db;
}

function split(task) {
  const { history, designDecisions, ...state } = task;
  if (!Array.isArray(history) || history.length !== state.version) throw new Error('任务版本与历史条数不符：' + state.key);
  state.historyFile = historyFile(requirementOf(state.key));
  if (designDecisions) state.designDecisionCount = designDecisions.length;
  const delivery = history.findLast(event => event.command === 'deliver');
  if (delivery) state.deliveryEvidence = delivery.evidence;
  return { state, detail: designDecisions ? { history, designDecisions } : { history } };
}

function emptyHistory(requirement) {
  return { version: 1, requirement, tasks: {} };
}

// Under tasks.lock, publish the index last. An interrupted migration leaves v1 authoritative.
export function migrateLedger(db) {
  if (db.version === 2) return db;
  const groups = new Map();
  const tasks = db.tasks.map(task => {
    const { state, detail } = split(task);
    const requirement = requirementOf(state.key);
    if (!groups.has(requirement)) groups.set(requirement, emptyHistory(requirement));
    const records = groups.get(requirement).tasks;
    if (Object.hasOwn(records, state.key)) throw new Error('任务键重复：' + state.key);
    records[state.key] = detail;
    return state;
  });
  for (const [requirement, group] of groups) {
    const file = historyFile(requirement);
    const previous = json(root, file, null);
    if (previous !== null && encode(previous) !== encode(group)) throw new Error('需求历史已有其他内容，请核对 ' + file);
    write(root, file, encode(group), undefined, 0o600);
  }
  const index = { ...db, version: 2, tasks };
  write(root, ledger, encode(index), undefined, 0o600);
  return index;
}

function loadHistory(tasks, requirement) {
  const members = tasks.filter(task => requirementOf(task.key) === requirement);
  const file = historyFile(requirement);
  const stored = json(root, file, members.length ? undefined : emptyHistory(requirement));
  if (stored?.version !== 1 || stored.requirement !== requirement || !stored.tasks) throw new Error('无法识别需求历史：' + file);

  // A process may exit after replacing this file but before replacing the index. Only the
  // prefixes committed by the index are visible. The next write discards any unpublished tail.
  const group = emptyHistory(requirement);
  for (const task of members) {
    const detail = stored.tasks[task.key];
    const count = task.designDecisionCount;
    if (task.historyFile !== file || !Number.isSafeInteger(task.version) || task.version < 1 ||
        !Array.isArray(detail?.history) || detail.history.length < task.version ||
        (count !== undefined && (!Number.isSafeInteger(count) || count < 0 || !Array.isArray(detail.designDecisions) || detail.designDecisions.length < count))) {
      throw new Error('任务索引与需求历史不符：' + task.key);
    }
    group.tasks[task.key] = { history: detail.history.slice(0, task.version) };
    if (count !== undefined) group.tasks[task.key].designDecisions = detail.designDecisions.slice(0, count);
  }
  return group;
}

export function detailedTask(db, task) {
  if (db.version === 1) return task;
  return { ...task, ...loadHistory(db.tasks, requirementOf(task.key)).tasks[task.key] };
}

export function timeline(db, requirement, { key, stage, since = 0 } = {}) {
  const members = db.tasks.filter(task => requirementOf(task.key) === requirement && (!key || key === task.key));
  if (!members.length) return [];
  const group = db.version === 2 ? loadHistory(members, requirement) : null;
  return members.flatMap(task => (group ? group.tasks[task.key] : task).history.slice(since).flatMap((event, index) =>
    stage && event.stage !== stage ? [] : [{ key: task.key, version: since + index + 1, ...event }]))
    .sort((left, right) => left.time.localeCompare(right.time));
}

// Called with a v2 index under the shared task lock. Transitions see the complete current
// task and the indexed state of its dependencies, including tasks in other requirements.
export function updateTask(db, key, transition) {
  const requirement = requirementOf(key);
  const group = loadHistory(db.tasks, requirement);
  const tasks = db.tasks.map(task => task.key === key ? { ...task, ...group.tasks[key] } : task);
  const previousVersion = db.tasks.find(task => task.key === key)?.version;
  const changed = transition(tasks);
  if (changed.version === previousVersion) return changed;
  const { state, detail } = split(changed);
  group.tasks[key] = detail;
  write(root, state.historyFile, encode(group), undefined, 0o600);
  const index = { ...db, tasks: tasks.map(task => task === changed ? state : task) };
  write(root, ledger, encode(index), undefined, 0o600);
  db.tasks = index.tasks;
  return { ...state, ...detail };
}
