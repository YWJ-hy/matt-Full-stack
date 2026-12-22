import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { documentLocations } from './docs.mjs';
import { digest, json, read, safePath } from './workspace-files.mjs';

export function packageId(name) {
  const number = /^(?:task|t)0*(\d+)(?:[-_].*)?$/i.exec(name)?.[1];
  return number ? `T${number}` : name;
}

export function packageIds(dir) {
  return readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory())
    .map(entry => packageId(entry.name)).filter(id => /^T\d+$/i.test(id));
}

export function rows(text, header, file, expected, { groupedBy } = {}) {
  const lines = text.split(/\r?\n/).map(line => line.trim());
  const cells = line => line.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/^`([^`]+)`$/, '$1'));
  const starts = lines.flatMap((line, index) => line.startsWith('|') && cells(line)[0] === header ? [index] : []);
  if (!starts.length || (!groupedBy && starts.length !== 1)) throw new Error(`${file} 需要${groupedBy ? '至少一张' : '唯一的'}「${header}」表`);
  const minimum = { '场景 ID': 4, '接单端': 3, '用例 ID': 5, '能力 ID': 4 };
  const result = new Map();
  for (const start of starts) {
    const columns = cells(lines[start]);
    const width = columns.length;
    if ((expected && columns.join('|') !== expected.join('|')) || width < minimum[header] ||
        (['接单端', '用例 ID'].includes(header) && columns[1] !== '场景 ID')) {
      throw new Error(`${file}:${start + 1} 请沿用模板的「${header}」表列顺序`);
    }
    const divider = lines[start + 1]?.startsWith('|') ? cells(lines[start + 1]) : [];
    if (divider.length !== width || divider.some(value => !/^:?-+:?$/.test(value))) throw new Error(`${file}:${start + 2}「${header}」表分隔行无效`);
    const group = columns.indexOf(groupedBy);
    let first;
    for (let index = start + 2; lines[index]?.startsWith('|'); index++) {
      const row = cells(lines[index]);
      if (row.length !== width || row.some(value => !value) || !/^[\p{L}\p{N}_.-]+$/u.test(row[0]) || result.has(row[0])) {
        throw new Error(`${file}:${index + 1} 请核对列数、空值和重复或无效的${header}：${row[0]}`);
      }
      first ??= row;
      if (starts.length > 1 && row[group] !== first[group]) throw new Error(`${file}:${index + 1} 分组后的「${header}」表不能混用不同${groupedBy}`);
      result.set(row[0], row);
    }
    if (!first) throw new Error(`${file}:${start + 1}「${header}」表没有内容`);
  }
  return result;
}

export function packageCode(name) {
  return `T${packageId(name).slice(1).padStart(2, '0')}`;
}

export function canonicalKey(key) {
  const [role, requirement, code, ...rest] = key.split('/');
  if (rest.length || !/^(?:task|t)\d+$/i.test(code)) return key;
  return `${role}/${requirement}/${packageCode(code)}`;
}

export function validDirectoryId(id) {
  return !(typeof id !== 'string' || !id.trim() || id !== id.trim() || id.startsWith('.') || /[\/\\:<>|"?*\x00-\x1f]/u.test(id) || /[ .]$/.test(id));
}

export function specLocation(root, id, layout) {
  if (!validDirectoryId(id)) throw new Error('需要规格目录内的单段需求 ID');
  const { status, specs, agentDocs } = layout ?? documentLocations(root, json(root, '.matt/workspace.json'));
  if (status === 'ambiguous') throw new Error('请先选择实际规格目录');
  const dir = existsSync(specs) ? safePath(specs, id, { directory: true }) : join(specs, id);
  return { dir, specs, agentDocs };
}

export function standardIntegration(card, key) {
  const id = key.split('/')[1];
  const sections = (card ?? '').split(/^##?[ \t]+/m).slice(1).filter(section => /^分端职责[ \t]*\r?\n/.test(section));
  const invalid = () => new Error(`请在 task.md 的「## 分端职责」表首列填写实际接单键 frontend/${id} 或 backend/${id}，须包含 ${key}`);
  if (sections.length !== 1) throw invalid();
  const rows = sections[0].split(/\r?\n/).map(line => line.trim()).filter(line => line.includes('|'));
  const column = line => line.replace(/^\|/, '').split('|', 1)[0].trim();
  if (rows.length < 3 || !/^:?-+:?$/.test(column(rows[1]))) throw invalid();
  const keys = new Set(rows.slice(2).map(row => column(row).replace(/^`([^`]+)`$/, '$1')));
  if (!keys.has(key) || [...keys].some(value => value !== `frontend/${id}` && value !== `backend/${id}`)) throw invalid();
  keys.delete(key);
  return [...keys];
}

export function integrationIssue(root, task) {
  if (task.tier !== 'standard' || task.status !== 'delivered') return null;
  const [role, id] = task.key.split('/');
  const peer = `${role === 'frontend' ? 'backend' : 'frontend'}/${id}`;
  if (task.integration.includes(peer)) return null;
  try {
    const { dir } = specLocation(root, id);
    const card = existsSync(dir) ? read(dir, 'task.md') : null;
    if (standardIntegration(card, task.key).length) return `普通单漏登 ${peer}，请 hold 并重新批准`;
  } catch (error) { return error.message; }
  return null;
}

export function assertNoBusinessBlock(root, key) {
  const [, id] = key.split('/');
  if (!validDirectoryId(id)) return;
  let dir;
  try { ({ dir } = specLocation(root, id)); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (!existsSync(dir)) return;
  const text = ['shared.md', 'task.md'].map(name => join(dir, name)).find(path => existsSync(path));
  const contents = text ? readFileSync(text, 'utf8') : '';
  const blocked = contents.split(/\r?\n/).filter(line => line.startsWith('Blocked-Task:'))
    .flatMap(line => line.slice('Blocked-Task:'.length).trim().split(/[ \t]+/u));
  if (blocked.some(item => canonicalKey(item) === canonicalKey(key))) throw new Error('此任务存在未决业务规则，请架构师核对并更新规格后再批准');
}

export function taskDocuments(root, key, layout) {
  const [role, id, code, ...rest] = key.split('/');
  if (rest.length || !validDirectoryId(id) || (code !== undefined && !validDirectoryId(code))) return null;
  const { dir, specs, agentDocs } = specLocation(root, id, layout);
  let folder = dir;
  if (code) {
    const matches = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter(item =>
      item.isDirectory() && packageId(item.name) === packageId(code)) : [];
    if (matches.length > 1) throw new Error('任务编号匹配多个规格目录，请核对 ' + key);
    folder = matches.length ? safePath(dir, matches[0].name, { directory: true }) : null;
  }
  const files = {};
  const common = ['shared', 'tasks', 'architecture', 'data-model'];
  for (const name of [...common, 'task', role, 'api', 'acceptance', 'delivery']) {
    const base = common.includes(name) ? dir : folder;
    if (!base || !existsSync(base)) continue;
    const path = safePath(base, `${name}.md`);
    if (existsSync(path)) files[name] = path;
  }
  return { agentDocs, specs, folder, files };
}

export function cardRevision(text, record) {
  const revision = digest(text);
  if (!record?.cardRevision) return revision;
  if (!record.tracking && !text.includes(`<!-- matt:progress ${record.token} -->`)) throw new Error('任务卡的阶段记录标识已变化，请核对原交接修订');
  return revision === record.snapshot ? record.cardRevision : revision;
}

export function handoffInputs(task, cardRecord, collect = false) {
  const { key, claimId, tier, basis, inputs, integration, coverage, roleConstraints, documents } = task;
  const files = {};
  const revisions = {};
  const texts = {};
  for (const [name, path] of Object.entries(documents?.files ?? {})) {
    if (name === 'delivery') continue;
    const text = read(documents.specs, relative(documents.specs, path));
    if (text === null) throw new Error(`交接文件已变化：${path}`);
    files[name] = path;
    if (collect && (name === 'task' || name === key.split('/')[0])) texts[name] = text;
    revisions[name] = name === 'task' ? cardRevision(text, cardRecord) : digest(text);
  }
  const packet = { key, claimId, tier, basis, inputs, integration, coverage, roleConstraints, stagePlan: task.stagePlan,
    documents: documents && { ...documents, files } };
  if (task.sourceScope) revisions.implementation = digest(JSON.stringify([task.readiness?.sources, task.readiness?.contract?.digest]));
  return { packet, texts, handoffRevision: digest(JSON.stringify({ packet, revisions })) };
}
