import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalKey, cardRevision, specLocation, validDirectoryId } from './task-spec.mjs';
import { digest, encode, json, read, write } from './workspace-files.mjs';

const indexFile = '.matt/private/requirements.json';
const unique = values => [...new Set(values)];
const localId = /^[\p{L}\p{N}_.-]+$/u;
const end = '<!-- /matt:progress -->';
const marker = /<!-- matt:progress ([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}) -->/g;

export function requirements(root) {
  const index = json(root, indexFile, { version: 1, records: [] });
  if (index?.version !== 1 || !Array.isArray(index.records) || index.records.some(item => !validDirectoryId(item?.id)) ||
      ['id', 'token'].some(key => unique(index.records.map(item => item[key])).length !== index.records.length)) {
    throw new Error(`请核对 ${indexFile} 的版本、需求 ID 和跟踪标识`);
  }
  return index.records;
}

export function saveRequirements(root, records) {
  write(root, indexFile, encode({ version: 1, records }), undefined, 0o600);
}

const versions = tasks => tasks.map(task => [task.key, task.version]);

export function pendingRequirements(root, tasks, reuse) {
  const records = new Map(requirements(root).map(item => [item.id, item]));
  const grouped = Map.groupBy(tasks, task => task.key.split('/')[1]);
  const ids = unique([...records.keys(), ...grouped.keys()]);
  const entries = [];
  const pending = ids.flatMap(id => {
    const item = records.get(id);
    const current = versions(grouped.get(id) ?? []);
    const changed = !item || JSON.stringify(item.versions) !== JSON.stringify(current);
    if (!changed && !item.syncPending && ['已验收', '已取消'].includes(item.phase)) return [];
    if (reuse) entries.push([id, digest(JSON.stringify([item, current]))]);
    return [{ id, lastCheckpoint: item?.phase ?? null, changed, waitingFor: item?.waitingFor, capabilities: item?.capabilities, syncPending: item?.syncPending }];
  });
  if (!reuse) return pending;
  const { role, environmentRevision, previous } = reuse;
  const file = `.matt/private/pending-${role}.json`;
  const revision = rows => digest(JSON.stringify([environmentRevision, rows]));
  const pendingRevision = revision(entries);
  let prior;
  try {
    const text = read(root, file);
    if (previous && text) {
      try { prior = JSON.parse(text); } catch { prior = null; }
    }
    write(root, file, JSON.stringify(entries), text, 0o600);
  } catch { return { pending }; }
  if (!Array.isArray(prior) || revision(prior) !== previous) return { pending, pendingRevision };
  const before = new Map(prior), after = new Map(entries);
  const added = pending.filter(item => !before.has(item.id));
  const updated = pending.filter(item => before.has(item.id) && before.get(item.id) !== after.get(item.id));
  const removed = [...before.keys()].filter(id => !after.has(id));
  return { pendingRevision, pendingDelta: { added, updated, removed } };
}

function issueLink(binding) {
  return `[交付与验收 · GitHub Issue #${binding.number}](https://github.com/${binding.repository}/issues/${binding.number})\n`;
}

export function deliveryDocument(root, id, notesFile) {
  const { dir } = specLocation(root, id);
  if (!existsSync(dir)) return null;
  const shared = read(dir, 'shared.md');
  const delivery = read(dir, 'delivery.md');
  const record = requirements(root).find(item => item.id === id);
  if (record?.tracking) {
    if (delivery && (!record.issue || delivery.replaceAll('\r\n', '\n') !== issueLink(record.issue))) throw new Error('交付入口已被修改，请核对原工单绑定和本地记录');
    const notes = notesFile ? read(root, `.matt/private/${notesFile}`) : record.tracking.notes;
    if (typeof notes !== 'string' || notes.split(/\r?\n/).some(line => line.trim() && !/^(Pending|Integration|Provides):/.test(line))) {
      throw new Error('私有进度文件只接受 Pending:、Integration:、Provides:，每行一项');
    }
    return { dir, name: 'delivery.md', text: delivery, token: record.token, notes, ...parseNotes(notes, id, '私有进度'), covered: /^Coverage:/m.test(shared ?? '') };
  }
  if (notesFile) throw new Error('请先完成 GitHub 需求建档或旧交付单迁移');
  if (delivery?.startsWith('[交付与验收 · GitHub Issue #')) throw new Error('缺少交付入口的私有账本，请恢复原绑定');
  const name = delivery === null && shared === null ? 'task.md' : 'delivery.md';
  const text = name === 'task.md' ? read(dir, name) : delivery;
  if (text === null && shared === null) return null;
  const matches = [...(text ?? '').matchAll(marker)];
  const token = matches[0]?.[1];
  if ((text?.match(/<!-- matt:progress/g)?.length ?? 0) !== matches.length || matches.length > 1 ||
      (text?.split(end).length ?? 1) !== matches.length + 1 || (token && text.indexOf(end) < matches[0].index)) {
    throw new Error(`${name} 的阶段记录标记重复或不完整，请核对`);
  }
  const start = matches[0]?.index;
  const block = token ? text.slice(start, text.indexOf(end) + end.length) : '';
  const notes = block ? text.replace(block, '') : text ?? '';
  return { dir, name, text, block, token, ...parseNotes(notes, id, name), covered: /^Coverage:/m.test(shared ?? '') };
}

function parseNotes(notes, id, name) {
  const provides = [], pending = [], integration = [];
  for (const line of notes.split(/\r?\n/)) {
    if (line.startsWith('Provides:')) {
      const capability = line.slice(9).trim();
      if (!localId.test(capability)) throw new Error(`${name} 的 Provides: 需要一个能力 ID`);
      provides.push(capability);
    }
    if (line.startsWith('Integration:')) {
      const [key, result, evidence, extra] = line.slice(12).split('|').map(value => value.trim());
      if (!localId.test(key) || integration.some(item => item.key === key) ||
          !['real', 'mock', 'failed', 'unverified'].includes(result) || !evidence || extra !== undefined) {
        throw new Error(`${name} 请核对 Integration: 唯一用例 ID | real、mock、failed 或 unverified | 版本与证据或缺口`);
      }
      integration.push({ key, result, evidence });
    }
    if (!line.startsWith('Pending:')) continue;
    const [key, upstream, remaining, condition, next, task, capability, kind, test, extra] = line.slice(8).split('|').map(value => value.trim());
    if (!localId.test(key) || pending.some(item => item.key === key) || !validDirectoryId(upstream) || upstream === id ||
        !remaining || !condition || !next || extra !== undefined) {
      throw new Error(`${name} 请核对 Pending: 唯一编号 | 上游需求 ID 或 - | 遗留事项 | 恢复条件 | 下一步`);
    }
    const item = { key, upstream: upstream === '-' ? null : upstream, remaining, condition, next };
    if (task !== undefined) {
      const [role, requirement, code, rest] = task.split('/');
      if (!['backend', 'frontend'].includes(role) || requirement !== id || rest !== undefined || code !== undefined && !/^T\d+$/.test(code) ||
          !capability || !localId.test(capability) || !['develop', 'connect', 'integrate', 'accept'].includes(kind) || !test || !localId.test(test)) {
        throw new Error(`${name} 的 Pending: 扩展列需要 本端任务键 | 能力 ID | develop、connect、integrate 或 accept | 联调用例 ID`);
      }
      Object.assign(item, { task: canonicalKey(task), capability, kind, test });
    }
    pending.push(item);
  }
  return { pending, integration, provides: unique(provides) };
}

export function linkDelivery(root, document, records, record, compact, progress) {
  const { dir, name, text, block } = document;
  if (!record.tracking) {
    if (!compact) return { migrationRequired: true };
    if (digest(text) !== record.snapshot) throw new Error('迁移前请重新核对交付文档');
    const notes = text.split(/\r?\n/).filter(line => /^(Pending|Integration|Provides):/.test(line)).join('\n');
    const archive = `.matt/private/delivery-archive/${record.token}.md`;
    if (read(root, archive) !== text) write(root, archive, text, null, 0o600);
    record.tracking = { notes, archive, revision: digest(JSON.stringify(progress)) };
    if (name === 'task.md') {
      const card = text.replace(block, '');
      record.snapshot = digest(card);
      write(dir, name, card, text);
    }
    saveRequirements(root, records);
  }
  const link = issueLink(record.issue);
  write(dir, 'delivery.md', link, name === 'delivery.md' ? text : null);
  return { url: `https://github.com/${record.issue.repository}/issues/${record.issue.number}` };
}

function sceneProgress(coverage, rows) {
  const scenes = new Map();
  for (const plan of coverage?.packages ?? []) {
    for (const { scene, roles, cases } of plan.mapping) {
      const keys = plan.keys.filter(key => roles.includes(key.split('/')[0]));
      const item = scenes.get(scene) ?? { scene, keys: [], cases: [] };
      item.keys.push(...keys);
      item.cases.push({ task: plan.keys[0].slice(plan.keys[0].indexOf('/') + 1), ids: cases });
      scenes.set(scene, item);
    }
  }
  for (const scene of coverage?.uncovered ?? []) scenes.set(scene, { scene, keys: [], cases: [] });
  return [...scenes.values()].map(item => {
    const members = item.keys.map(key => rows.get(key));
    const delivered = members.length > 0 && members.every(task => task?.implementation === 'delivered');
    return { ...item, delivered, passed: delivered && members.every(task => task.acceptance === 'passed') };
  });
}

export function progressReport(report, document, records) {
  const { tasks, coverage, requirement } = report;
  const rows = new Map(tasks.map(task => [canonicalKey(task.key), task]));
  const missing = unique([...(coverage?.unregistered ?? []), ...tasks.flatMap(task => [...task.integrationBlockedBy, ...task.developmentBlockedBy])
    .filter(key => key.split('/')[1] === requirement).map(canonicalKey).filter(key => !rows.has(key))]);
  const scenes = sceneProgress(coverage, rows);
  const pending = document?.pending ?? [];
  const integration = document?.integration ?? [];
  const provides = document?.provides ?? [];
  const active = tasks.filter(task => task.implementation !== 'canceled');
  const planned = (coverage?.packages ?? []).flatMap(plan => plan.inputs.filter(input =>
    plan.keys.some(key => key.startsWith(`${input.role}/`) && !rows.has(key))));
  const dependencies = [...planned, ...active.flatMap(task => task.readiness?.dependencies ?? [])].filter(item => !item.ready);
  const capabilities = unique([...dependencies.map(item => item.name), ...pending.map(item => item.capability).filter(Boolean)]);
  const waitingFor = unique([...pending.map(item => item.upstream).filter(Boolean), ...active
    .flatMap(task => [...task.developmentBlockedBy, ...task.integrationBlockedBy]).map(key => key.split('/')[1]).filter(id => id !== requirement)]);
  const total = tasks.length + missing.length;
  const delivered = active.filter(task => task.implementation === 'delivered').length;
  const passed = active.filter(task => task.implementation === 'delivered' && task.acceptance === 'passed').length;
  const notRun = active.filter(task => task.acceptance === 'not-run').length;
  const blocked = pending.length || dependencies.length || active.some(task => task.developmentBlockedBy.length || task.integrationBlockedBy.length || task.implementation === 'held');
  function phase() {
    if (tasks.length && !active.length && !missing.length && !pending.length) return '已取消';
    if (coverage?.issues.length || active.some(task => task.readiness?.issue || task.readiness?.contract?.current === false && task.implementation === 'delivered')) return '待核对规格';
    if (integration.some(item => item.result === 'failed')) return '联调失败';
    if (active.some(task => task.acceptance === 'failed')) return '验收失败';
    if (active.some(task => task.implementation === 'working' && task.stagePlan?.pickup)) return '外部依赖接入中';
    if (delivered && active.some(task => task.implementation === 'delivered' && task.stagePlan?.deferred.some(item => ['develop', 'connect'].includes(item.kind)))) return '阶段交付，待外部依赖接入';
    if (delivered && pending.some(item => ['develop', 'connect'].includes(item.kind))) return '阶段交付，待外部依赖接入';
    if (delivered === total && delivered && pending.length && pending.every(item => item.kind === 'integrate')) return '待真实联调';
    if (delivered === total && delivered && pending.length && pending.every(item => item.kind === 'accept')) return '待验收';
    if (blocked) return delivered ? '部分交付，等待依赖或遗留处理' : '待解阻';
    if (!tasks.length) return '待派单';
    if (active.length && active.every(task => ['approved', 'claimed', 'sent', 'accepted'].includes(task.implementation))) return '待开工';
    if (delivered !== total) return delivered ? '部分交付' : '开发中';
    if (active.some(task => task.parked)) return '阶段交付，待接手';
    if (integration.some(item => item.result !== 'real') || active.some(task => task.stagePlan?.cases.some(test => !integration.some(item => item.key === test && item.result === 'real')))) return '待真实联调';
    if (active.some(task => task.integrationIssue || task.delivery?.unchecked && task.acceptance !== 'passed')) return '待核实';
    if (active.some(task => task.acceptance === 'stale')) return '待复验';
    if (passed === total) return '已验收';
    if (notRun === total) return '已交付，E2E 未执行';
    return '待验收';
  }
  const reminders = [];
  if (delivered) {
    for (const record of records) {
      if (record.id === requirement || ['已取消', '已验收'].includes(record.phase)) continue;
      const matches = record.capabilities.filter(name => provides.includes(name));
      if (record.waitingFor.includes(requirement) || matches.length) reminders.push({ requirement: record.id, capabilities: matches, action: '核实实际版本和恢复条件，询问是否续做' });
    }
  }
  return { phase: phase(), total, delivered, passed, notRun, scenes, missing, integration, pending, provides, waitingFor, capabilities, reminders };
}

export function briefReport(report) {
  const { requirement, document, steps, applied, changed, current, content, coverage, previewRevision } = report;
  const { scenes, ...progress } = report.progress;
  const unpassedScenes = scenes.filter(item => !item.passed).map(item => item.scene);
  if (unpassedScenes.length) progress.unpassedScenes = unpassedScenes;
  const tasks = report.tasks?.map(task => {
    const { key, version, implementation, acceptance, merge, users, cleanup, delivery, readiness,
      developmentBlockedBy, integrationBlockedBy, integrationIssue } = task;
    const dependencies = readiness?.dependencies.filter(input => !input.ready);
    return { key, version, implementation, acceptance, merge, revision: delivery?.revision, stagePlan: task.stagePlan, parked: task.parked,
      unchecked: delivery?.unchecked ?? undefined, scopeIssue: readiness?.issue, integrationIssue,
      contract: readiness?.contract?.current === false ? readiness.contract : undefined,
      dependencies: dependencies?.length ? dependencies : undefined,
      developmentBlockedBy: developmentBlockedBy.length ? developmentBlockedBy : undefined,
      integrationBlockedBy: integrationBlockedBy.length ? integrationBlockedBy : undefined,
      cleanup: cleanup !== 'unrecorded' ? cleanup : undefined, users: users.length ? users : undefined };
  });
  return { brief: true, requirement, document, progress, tasks, steps, sourceNotice: report.sourceNotice, issueSync: report.issueSync, warnings: report.warnings,
    coverageIssues: coverage?.issues.length ? coverage.issues : undefined,
    applied, changed, current, previewRevision, readBack: applied || undefined, content: applied ? undefined : content };
}

function markdown(report) {
  const progress = report.progress;
  const lines = [`### 阶段进度：${progress.phase}`, '', progress.total
    ? `任务端交付 ${progress.delivered}/${progress.total}；组合验收通过 ${progress.passed}/${progress.total}；E2E 未执行 ${progress.notRun}。`
    : '尚无已登记或明确分配的任务。', ''];
  const results = { real: '真实通过', mock: '仅替身', failed: '失败', unverified: '未验证' };
  if (progress.integration.length) lines.push(`- 联调记录：${progress.integration.map(item => `${item.key} ${results[item.result]}`).join('、')}`);
  const literal = text => String(text).replace(/[\x00-\x1f`<>]/g, ' ');
  for (const task of report.tasks) {
    const waits = [...task.developmentBlockedBy, ...task.integrationBlockedBy, ...(task.readiness?.dependencies ?? [])
      .filter(item => !item.ready).map(item => `${item.phase}: ${item.name} (${item.status})`)];
    lines.push(`- \`${literal(task.key)}\`：${task.implementation} / ${task.acceptance}${waits.length ? `；等待 \`${literal(waits.join('、'))}\`` : ''}${task.delivery?.unchecked ? '；核对原未验证项' : ''}`);
  }
  for (const key of progress.missing) lines.push(`- \`${literal(key)}\`：尚未登记`);
  for (const item of progress.scenes) lines.push(`- 场景 ${item.scene}：${item.delivered ? '本端已交付' : '交付未齐'}；${item.passed ? '相关任务组合通过' : '未全部通过'}（${item.cases.flatMap(group => group.ids).join('、')}）`);
  if (progress.pending.length) lines.push(`- 待续事项：${progress.pending.map(item => item.key).join('、')}，见 Pending 记录。`);
  return lines.join('\n');
}

export function checkpoint(root, report, document, records, apply, summary = false) {
  if (!document) throw new Error('请先建立需求目录和 shared.md、task.md 或 delivery.md');
  const { dir, name, block, text } = document;
  const { requirement: id, progress } = report;
  const prior = records.find(item => item.id === id);
  if (prior?.versions.some(([key, version]) => !report.tasks.some(task => task.key === key && task.version >= version))) {
    throw new Error('原任务版本缺失或回退，请核对并恢复本地账本后再保存');
  }
  if (prior && document.token !== prior.token || records.some(item => item.id !== id && item.token === document.token)) {
    throw new Error('阶段标识丢失、变化或被其他需求占用，请核对原交付文档和本地索引');
  }
  const token = document.token ?? randomUUID();
  const { phase, waitingFor, capabilities, provides } = progress;
  if (prior?.tracking || summary && !prior && !document.token && (!text?.trim() || name === 'task.md')) {
    const notes = document.notes ?? (text ?? '').split(/\r?\n/).filter(line => /^(Pending|Integration|Provides):/.test(line)).join('\n');
    const record = { ...prior, id, token, phase, waitingFor, capabilities, provides, versions: versions(report.tasks),
      tracking: { ...prior?.tracking, notes, revision: digest(JSON.stringify(progress)) } };
    const current = JSON.stringify(record) === JSON.stringify(prior);
    if (apply && !current) {
      if (prior) Object.assign(prior, record);
      else records.push(record);
      saveRequirements(root, records);
    }
    return { document: join(dir, 'delivery.md'), applied: apply, changed: !current, progress, current: apply || current };
  }
  const content = markdown(report);
  const previous = block.replaceAll('\r\n', '\n').split('\n');
  const history = previous.filter(line => /^- \d{4}-\d\d-\d\dT/.test(line));
  const totals = `交付 ${progress.delivered}/${progress.total}，验收 ${progress.passed}/${progress.total}`;
  const milestone = `${progress.phase}，${totals}`;
  const last = history.at(-1);
  const outcome = ['已取消', '已验收', '已交付，E2E 未执行', '联调失败', '验收失败', '阶段交付，待外部依赖接入'].includes(progress.phase);
  if ((outcome || progress.delivered && !last?.endsWith(totals)) && !last?.endsWith(milestone)) {
    history.push(`- ${new Date().toISOString()} ${milestone}`);
  }
  const newline = text?.includes('\r\n') ? '\r\n' : '\n';
  const nextBlock = [`<!-- matt:progress ${token} -->`, content, '', '#### 阶段历史', ...history, end].join('\n').replaceAll('\n', newline);
  const lastHeading = text?.match(/^##? .+$/gm)?.at(-1)?.trim();
  const heading = name === 'task.md' && lastHeading !== '## 交付记录' ? `## 交付记录${newline}${newline}` : '';
  const next = block ? text.replace(block, () => nextBlock) : `${text ?? '# 交接与验收'}${newline}${newline}${heading}${nextBlock}${newline}`;
  const record = { ...prior, id, token, phase, waitingFor, capabilities, provides, versions: versions(report.tasks), snapshot: digest(next) };
  if (name === 'task.md' && (next !== text || prior?.cardRevision)) {
    record.cardRevision = cardRevision(text, prior);
  } else if (name !== 'task.md') {
    delete record.cardRevision;
  }
  const current = !!prior && next === text && JSON.stringify(record) === JSON.stringify(prior);
  if (apply) {
    write(dir, name, next, text);
    if (prior) Object.assign(prior, record);
    else records.push(record);
    saveRequirements(root, records);
    const saved = requirements(root).find(item => item.id === id);
    if (read(dir, name) !== next || JSON.stringify(saved) !== JSON.stringify(record)) {
      throw new Error('阶段记录读回不一致，请核对交付文件和本地索引，不要重复写入');
    }
  }
  return { document: join(dir, name), applied: apply, changed: next !== text, progress, content, current: apply || current };
}
