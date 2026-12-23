import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { packageId, packageIds, rows, specLocation } from './task-spec.mjs';
import { digest, encode, json, read, write } from './workspace-files.mjs';

const columns = ['任务 ID', '任务名称', '工作简介', '涉及端', '依赖'];

function proposal(preview) {
  const items = rows(preview, columns[0], 'tasks.md', columns);
  if (preview.split(/\r?\n/).filter(line => line.trim().startsWith('|')).length !== items.size + 2) {
    throw new Error('拆分预案只能有一张连续的任务表，请核对空行和遗漏任务');
  }
  for (const [code, , , side, needs] of items.values()) {
    if (!/^T(?:0[1-9]|[1-9]\d+)$/.test(code) || !['前端', '后端', '前后端'].includes(side)) {
      throw new Error(`拆分预案 ${code} 请使用 T01 等稳定编号，涉及端填前端、后端或前后端`);
    }
    if (needs !== '无' && needs.split(/[\s,，、]+/).some(dep => dep === code || !items.has(dep))) {
      throw new Error(`拆分预案 ${code} 的依赖请填无或其他任务 ID`);
    }
  }
  if (items.size > 5 && !/^保留理由[：:][ \t]*\S/m.test(preview)) throw new Error('超过 5 个任务，先尝试合并；确需保留请写「保留理由：…」');
  if (items.size >= 10 && !/^分期建议[：:][ \t]*\S/m.test(preview)) throw new Error('达到 10 个任务，请写「分期建议：…」并请用户明确确认数量');
  return items;
}

function readSplit(root, id, { dir = specLocation(root, id).dir, shared = existsSync(dir) ? read(dir, 'shared.md') : null } = {}) {
  const file = `.matt/private/task-splits/${digest(id)}.json`;
  const record = json(root, file, null);
  const marks = shared?.match(/^Split:.*$/gm) ?? [];
  if (!marks.length && !record) return { status: 'legacy' };
  if (marks.length !== 1 || marks[0].trim() !== 'Split: v1' || !/^Coverage: v[12][ \t]*$/m.test(shared)) {
    throw new Error('请在 shared.md 保留 Coverage: v1 或 v2 和 Split: v1，已有拆分预审不能绕过');
  }
  const sections = (read(dir, 'tasks.md') ?? '').split(/^## 拆分预案[ \t]*\r?$/m);
  if (sections.length === 1 && !record && packageIds(dir).length < 2) return { status: 'single' };
  if (sections.length !== 2) throw new Error('多任务需求需要在 tasks.md 保留唯一的「## 拆分预案」并先请用户确认');
  const preview = sections[1].split(/^## /m, 1)[0].trim();
  const items = proposal(preview);
  if (items.size === 1 && !record) {
    if (packageIds(dir).length > 1) throw new Error('多个正式任务包不能使用单项预案');
    return { status: 'single' };
  }
  const revision = digest(`${id}\n${preview}`);
  const current = record?.revision === revision ? record : null;
  const status = current?.receipt ? 'confirmed' : 'pending';
  return { dir, file, record, current, items, preview, revision, status };
}

export function splitReview(root, id, { 'return-to': origin, id: questionId, 'confirm-count': confirmedCount, evidence }) {
  const { file, record, current, items, preview, revision, status } = readSplit(root, id);
  const confirming = questionId !== undefined || confirmedCount !== undefined || evidence !== undefined;
  if (!items) {
    if (confirming) throw new Error('没有待确认的拆分预案');
    return { requirement: id, status };
  }
  const count = items.size;
  const recommendation = count >= 10 ? '建议分期交付' : count > 5 ? '建议优先合并至 5 个以内' : '可修改、合并、删减或调整先后顺序';
  const question = count >= 10 ? `这 ${count} 项都保留，还是调整数量或分期？` : '这样拆分可以吗，还是需要调整？';
  let decision = current;
  if (origin !== undefined || confirming) {
    if (!origin?.trim() || origin !== origin.trim()) throw new Error('请用 --return-to 指定原用户会话');
    const { T3CODE_THREAD_ID: t3, CODEX_THREAD_ID: codex } = process.env;
    const sessions = [t3, codex && `codex:${codex}`].filter(Boolean);
    if ((record && record.origin !== origin) || (sessions.length && !sessions.includes(origin))) {
      throw new Error('请回原用户会话调整或确认拆分预案');
    }
  }
  if (confirming) {
    if (!decision || decision.id !== questionId) throw new Error('拆分预案或问题 ID 已变化，请重新展示本版预案并确认');
    if (confirmedCount !== String(count)) throw new Error('请用 --confirm-count 登记用户同意的本版任务数量');
    if (!evidence?.trim()) throw new Error('待用户确认：请用 --evidence 登记原会话的用户确认依据');
    if (!decision.receipt) {
      const receipt = { source: 'conversation', count, evidence: evidence.trim() };
      if (readSplit(root, id).revision !== revision) throw new Error('拆分预案已变化，请重新确认');
      decision = { ...decision, receipt };
      write(root, file, encode(decision), encode(record), 0o600);
    }
  } else if (origin && !decision) {
    decision = { id: randomUUID().slice(0, 8), origin, revision };
    write(root, file, encode(decision), record ? encode(record) : null, 0o600);
  }
  return { requirement: id, count, preview, revision, question, recommendation, id: decision?.id, origin: record?.origin ?? decision?.origin,
    status: decision?.receipt ? 'confirmed' : 'pending' };
}

export function requireSplit(root, id, options = {}) {
  const { status, items, dir } = readSplit(root, id, options);
  if (status === 'pending') throw new Error('拆分预案尚未经用户确认或已变化，请先用 tasks.mjs split 送审');
  if (!items) return null;
  const single = items.size === 1;
  if (options.prepared) {
    const actual = packageIds(dir);
    const expected = single ? [] : [...items.keys()].map(packageId);
    if (actual.length !== expected.length || expected.some(code => !actual.includes(code)) || (read(dir, 'task.md') !== null) !== single) {
      throw new Error('正式任务包与已确认的拆分预案不一致，请核对编号与范围；合并为一项时使用根任务');
    }
  }
  return single ? new Map([['root', items.values().next().value]]) : items;
}
