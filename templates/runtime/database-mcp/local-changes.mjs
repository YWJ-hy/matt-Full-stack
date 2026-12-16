import { performance } from 'node:perf_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { encode, json, safePath, write } from '../workspace-files.mjs';
import { checkEntity, checkObjects, sameChangeScope } from './scopes.mjs';

const directory = '.matt/private/db-changes';
const active = new Set(['planned', 'executing', 'uncertain']);

export function checkExecutionStopped(record) {
  if (record.state !== 'executing') return;
  try { process.kill(record.pid, 0); }
  catch (error) { if (error.code === 'ESRCH') return; throw error; }
  throw new Error('执行进程仍在运行，请先核实执行结果');
}

function file(task) {
  if (typeof task !== 'string' || !task.trim() || task.length > 512) throw new Error('需要需求或任务包 ID');
  const plain = /^[a-z0-9][a-z0-9_-]{0,63}$/.test(task) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(task);
  return `${directory}/${plain ? task : '_' + createHash('sha256').update(task).digest('hex')}.json`;
}

export function listChanges(root) {
  const path = safePath(root, directory, { directory: true });
  if (!existsSync(path)) return [];
  return readdirSync(path).filter(name => name.endsWith('.json')).map(name => {
    const record = json(root, `${directory}/${name}`);
    if (record?.version !== 1 || file(record.task) !== `${directory}/${name}` || !record.id ||
        !['planned', 'executing', 'uncertain', 'withdrawn', 'reused', 'applied'].includes(record.state)) throw new Error(`请核实本机改库登记 ${name}`);
    checkObjects(record.objects);
    checkEntity(record.entity, record.objects);
    return record;
  });
}

function locked(root, fn) {
  const dir = safePath(root, directory, { directory: true });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = safePath(root, `${directory}/registry.lock`);
  const deadline = performance.now() + 1200;
  const delay = new Int32Array(new SharedArrayBuffer(4));
  let fd;
  while (fd === undefined) {
    try { fd = openSync(lock, 'wx', 0o600); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (performance.now() >= deadline) throw new Error('本机改库登记正在更新，请重试。持续占用时核对 registry.lock 中的 PID');
      Atomics.wait(delay, 0, 0, 15);
    }
  }
  try { writeFileSync(fd, String(process.pid)); return fn(); }
  finally { closeSync(fd); unlinkSync(lock); }
}

function save(root, record) {
  write(root, file(record.task), encode(record), undefined, 0o600);
  return record;
}

export function markApproval(root, task, id, approval) {
  return locked(root, () => {
    const record = json(root, file(task), null);
    if (record?.id === id && record.state === 'planned') save(root, { ...record, approval });
  });
}

export function registerChange(root, { task, target, objects, impact, entity }) {
  file(task);
  objects = checkObjects(objects);
  entity = checkEntity(entity, objects);
  if (!impact?.trim() || !target) throw new Error('需要开发库目标和预计影响');
  return locked(root, () => {
    const records = listChanges(root).filter(record => active.has(record.state));
    const own = records.find(record => record.task === task);
    if (own) {
      if (own.state === 'planned' && own.target === target && JSON.stringify(own.objects) === JSON.stringify(objects) && own.impact === impact && own.entity === entity) return own;
      throw new Error(`本任务已有${own.state}登记，变更前请核实并结束原登记 ${own.id}`);
    }
    const conflict = records.find(record => record.target === target && sameChangeScope(record, { objects, entity }));
    if (conflict) throw new Error(`本机范围重叠：${conflict.task}，${conflict.objects.join(', ')}，${conflict.entity ?? ''} ${conflict.impact}`);
    return save(root, { version: 1, task, id: randomUUID(), target, objects, entity, impact, state: 'planned', registeredAt: new Date().toISOString() });
  });
}

export function transitionChange(root, { task, id }, action, evidence, execution) {
  return locked(root, () => {
    const record = json(root, file(task), null);
    if (!record || record.id !== id) throw new Error('本机登记已更换，需要重新确认');
    // Retry a terminal update after a crash or a competing receipt reader.
    if (['success', 'unknown'].includes(action) && execution && record.execution?.approvalId === execution.approvalId && record.state !== 'executing') return record;
    if (action === 'execute' && record.state === 'planned') {
      Object.assign(record, { state: 'executing', pid: process.pid, execution });
    } else if (['success', 'unknown'].includes(action) && record.state === 'executing') {
      record.state = action === 'success' ? 'applied' : 'uncertain';
    } else if (['withdrawn', 'reused', 'applied'].includes(action) && evidence?.trim()) {
      if (record.state === action) return record;
      if (!active.has(record.state)) throw new Error('登记已经结束');
      checkExecutionStopped(record);
      record.state = action;
      record.evidence = evidence;
    } else throw new Error(`本机登记状态 ${record.state} 不允许此操作，请重新核实`);
    return save(root, record);
  });
}
