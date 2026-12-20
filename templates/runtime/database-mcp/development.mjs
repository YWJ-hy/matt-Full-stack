import { createHash, randomUUID } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { documentLocations } from '../docs.mjs';
import { taskPlan } from '../task-coverage.mjs';
import { packageId } from '../task-spec.mjs';
import { requirements } from '../task-progress.mjs';
import { findTask, loadLedger } from '../task-store.mjs';
import { encode, json, read, safePath, write } from '../workspace-files.mjs';
import { databaseConfig, developmentTarget } from './config.mjs';
import { checkExecutionStopped, listChanges, registerChange, transitionChange } from './local-changes.mjs';

const receipts = '.matt/private/development-sql';
const sha256 = data => createHash('sha256').update(data).digest('hex');

function component(name) {
  return typeof name === 'string' && !!name.trim() && !name.startsWith('.') &&
    !/[<>:"/\\|?*\x00-\x1f]/.test(name) && !/[ .]$/.test(name) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
}

function approvedScope(root, specs, [id, folder]) {
  const shared = read(specs, `${id}/shared.md`);
  if (!/^Database:/m.test(shared ?? '')) return undefined;
  const key = folder ? `backend/${id}/${packageId(folder)}` : `backend/${id}`;
  const plan = taskPlan(root, key, true);
  if (!plan.databaseChanges) throw new Error('本包未申报改库，请先补充 data-model.md 并评审');
  const task = findTask(loadLedger(root).tasks, key);
  if (task?.coverage !== plan.scope || task.sourceScope !== plan.sources?.backend?.scope || ['held', 'canceled'].includes(task.status)) {
    throw new Error('请先核对本包 data-model.md 改库清单并取得当前版本的开工批准');
  }
  return task.sourceScope ? sha256(encode([plan.scope, task.sourceScope])) : plan.scope;
}

function snapshot(root, requirement, file) {
  const parts = typeof requirement === 'string' ? requirement.split('/') : [];
  if (!parts.length || parts.length > 2 || !parts.every(part => component(part) && part.toLowerCase() !== '_templates') || !component(file) || !/\.sql$/i.test(file)) {
    throw new Error('请提供需求或需求/任务包目录，以及 delivery-sql 中的 SQL 文件名');
  }
  const connectionString = databaseConfig(root).developmentWriteConnectionString;
  if (!connectionString) throw new Error('本项目尚未启用开发库写连接');
  const docs = documentLocations(root, json(root, '.matt/workspace.json'));
  if (!docs.specs) throw new Error('请先确定本项目的 spec 位置');
  if (read(docs.specs, requirement + '/delivery.md') === null && !requirements(root).some(item => item.id === parts[0] && item.tracking)) {
    throw new Error('请先在需求目录建立 delivery.md 或保存 GitHub 跟踪需求的检查点');
  }
  const relativePath = 'delivery-sql/' + file;
  const name = requirement + '/' + relativePath;
  const sql = read(docs.specs, name);
  if (!sql?.trim() || sql.includes('\0')) throw new Error('需要非空的 UTF-8 SQL 文件');
  const scope = { requirement, file, relativePath, path: join(docs.specs, name), sha256: sha256(sql), target: developmentTarget(connectionString) };
  scope.approvedScope = approvedScope(root, docs.specs, parts);
  return { sql, scope, connectionString };
}

export function planDevelopmentChange(root, { requirement, objects, impact, entity }) {
  const url = databaseConfig(root).developmentWriteConnectionString;
  if (!url) throw new Error('本项目尚未启用开发库写连接');
  // Local tasks sharing a database coordinate even when their login roles differ.
  const endpoint = new URL(url);
  const target = `${endpoint.hostname}:${endpoint.port || '5432'}${endpoint.pathname}`;
  return registerChange(root, { task: requirement, target, objects, impact, entity });
}

export async function confirmDevelopmentSql(root, { requirement, file, impact, objects = ['*'], entity }, confirm) {
  const { sql, scope, connectionString } = snapshot(root, requirement, file);
  const plan = planDevelopmentChange(root, { requirement, objects, impact, entity });
  const intent = { impact, objects: plan.objects, entity: plan.entity };
  if (!await confirm({ ...scope, ...intent, sql }, plan.id)) return { status: '未批准' };
  const record = { version: 3, ...scope, ...intent, registration: { task: plan.task, id: plan.id }, binding: sha256(connectionString) };
  Object.assign(record, { approvedAt: new Date().toISOString(), nonce: randomUUID() });
  const approvalId = sha256(JSON.stringify(record));
  write(root, receipts + '/' + approvalId + '.json', encode(record), null, 0o600);
  return { status: '已批准', approvalId, ...scope };
}

export async function applyDevelopmentSql(root, approvalId, execute) {
  if (!/^[0-9a-f]{64}$/.test(approvalId)) throw new Error('无效的人工批准编号');
  const base = receipts + '/' + approvalId;
  const grant = json(root, base + '.json', {});
  if (!grant.approvedAt || sha256(JSON.stringify(grant)) !== approvalId) throw new Error('缺少本次脚本的有效人工批准');
  const receipt = base + '.execution.json';
  const prior = json(root, receipt, null);
  if (prior) {
    const record = grant.registration && listChanges(root).find(item => item.id === grant.registration.id);
    if (record?.state === 'executing' && record.execution?.approvalId === approvalId) {
      const action = prior.status === '执行成功' ? 'success' : 'unknown';
      transitionChange(root, grant.registration, action, null, { approvalId });
    }
    return prior;
  }
  const claim = base + '.claimed';
  const pending = { requirement: grant.requirement, relativePath: grant.relativePath, sha256: grant.sha256,
    target: grant.target, approvedAt: grant.approvedAt, status: '执行中或结果待核对' };
  if (read(root, claim) !== null) return pending;
  if (grant.version !== 3 || !grant.registration) throw new Error('旧批准需要按当前登记重新确认');
  const { scope, sql, connectionString } = snapshot(root, grant.requirement, grant.file);
  if (grant.approvedScope !== scope.approvedScope) throw new Error('改库设计或开工范围已变化，需要重新确认 SQL');
  if (grant.path !== scope.path || grant.sha256 !== scope.sha256 || grant.binding !== sha256(connectionString)) {
    throw new Error('脚本内容、位置或开发库连接已变化，需要重新确认');
  }
  // Exclusive creation precedes any database I/O. A lost reply or process crash
  // leaves a durable claim which a retry can inspect but can never execute again.
  try { writeFileSync(safePath(root, claim), '', { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code === 'EEXIST') return json(root, receipt, pending);
    throw error;
  }
  try { transitionChange(root, grant.registration, 'execute', null, { approvalId }); }
  catch (error) { unlinkSync(safePath(root, claim)); throw error; }
  const result = { ...pending };
  let action = 'unknown';
  try {
    await execute(connectionString, sql);
    result.status = '执行成功';
    action = 'success';
  } catch (error) {
    result.status = '执行未确认成功，请核对数据库后再申请';
    if (/^[A-Z0-9]{5}$/.test(error.code)) result.sqlState = error.code;
  }
  result.finishedAt = new Date().toISOString();
  write(root, receipt, encode(result), null, 0o600);
  transitionChange(root, grant.registration, action, null, { approvalId });
  return result;
}

export async function finishDevelopmentChange(root, { task, id, result, evidence }) {
  if (!['withdrawn','reused','applied'].includes(result) || !evidence?.trim()) throw new Error('需要核实结果和证据');
  const record = listChanges(root).find(item => item.task === task && item.id === id);
  if (!record) throw new Error('本机登记已更换，请重新核实');
  checkExecutionStopped(record);
  if (record.execution?.approvalId && ['uncertain','executing'].includes(record.state)) {
    const base = receipts + '/' + record.execution.approvalId;
    const prior = json(root, base + '.execution.json', null);
    if (!prior || prior.status.startsWith('执行未确认')) {
      const receipt = { ...prior, requirement: task, status: result === 'applied' ? '执行成功' : '人工已核实并结束登记',
        resolution: result, evidence, verifiedAt: new Date().toISOString() };
      write(root, base + '.execution.json', encode(receipt), undefined, 0o600);
    }
  }
  return transitionChange(root, { task, id }, result, evidence);
}
