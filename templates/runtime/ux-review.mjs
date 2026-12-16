import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { canonicalKey, packageId, specLocation, standardIntegration, validDirectoryId } from './task-spec.mjs';
import { verifyAnswer, verifyPriorAnswer } from './design-answer.mjs';
import { createClient } from '../orca/cli.mjs';
import { requireRoom } from './orca-room.mjs';
import { orcaCaller, requireDesigner, requireRole } from './orca-access.mjs';
import { encode, json, read, safePath, write } from './workspace-files.mjs';

const answer = '确认整版原型';
const choices = { direct: '直接做，成品再看', review: '先看关键交互方案，再开工' };
const priorChoices = new Map([
  [choices.direct, 'direct'], ['按现有风格直接做，成品再看', 'direct'], ['按项目惯例直接做，成品再看', 'direct'],
  [choices.review, 'review'], ['先给我看方案', 'review'], ['先看方案，再开工', 'review'],
]);
const scopedAnswer = '确认本版关键交互';
const sha = data => createHash('sha256').update(data).digest('hex');
const approvalLine = /^UX-Approved: .*$/gm;

function location(root, id) {
  const { dir } = specLocation(root, id);
  return { dir, record: `.matt/private/ux-review/${sha(id)}.json`, choiceRecord: `.matt/private/ux-review/${sha(id)}-choice.json` };
}

function entryIn(dir) {
  const entry = safePath(dir, 'ux/index.html');
  if (!existsSync(entry)) throw new Error(`缺少 UX 原型：${entry}`);
  return entry;
}

export function prototypeEntry(root, id) { return entryIn(location(root, id).dir); }

function fileDigests(base, prefix = '') {
  return readdirSync(prefix ? join(base, prefix) : base, { withFileTypes: true }).sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0).flatMap(item => {
    const name = prefix ? `${prefix}/${item.name}` : item.name;
    if (!item.isDirectory()) return [[name, sha(readFileSync(safePath(base, name)))]];
    safePath(base, name, { directory: true });
    return fileDigests(base, name);
  });
}

function prototypeDigest(dir) { return sha(JSON.stringify(fileDigests(dirname(entryIn(dir))))); }

function businessText(text) {
  return text?.replace(/^## (?:用户评审|交付记录)[ \t]*\r?$(?:\n(?!#{1,2} )[^\n]*)*/gm, '').trimEnd() ?? null;
}

function specDigest({ dir, tasks }, scoped = true) {
  const names = ['shared.md', 'frontend.md', 'backend.md', 'task.md', 'data-model.md', 'acceptance.md'];
  const packages = tasks.map(key => key.split('/')[2]).filter(Boolean).map(packageId);
  const numbered = packages.length === tasks.length && packages.every(id => /^T\d+$/.test(id));
  function packageFiles(prefix = '') {
    const folder = prefix ? join(dir, prefix) : dir;
    const design = safePath(folder, 'design', { directory: true });
    const values = names.map(name => {
      const text = read(folder, name);
      return scoped && ['shared.md', 'task.md'].includes(name) ? businessText(text) : text;
    });
    const assets = existsSync(design) ? fileDigests(design) : [];
    const children = readdirSync(folder, { withFileTypes: true }).filter(item => {
      if (!item.isDirectory() || item.name.startsWith('.') || ['ux', 'design', 'delivery-sql'].includes(item.name)) return false;
      if (!scoped || prefix || !numbered) return true;
      const id = packageId(item.name);
      return !/^T\d+$/.test(id) || packages.includes(id);
    });
    return [...(values.some(value => value !== null) || assets.length ? [[prefix, values, assets]] : []), ...children.map(item => item.name).sort().flatMap(name => packageFiles(prefix ? `${prefix}/${name}` : name))];
  }
  return sha(JSON.stringify(packageFiles()));
}

function scopedKeys(id, text) {
  const tasks = text.split(/[ \t]+/u);
  if (!tasks.every(key => /^(frontend|backend)\/[^/\s]+(?:\/[^\s/]+)?$/u.test(key) && key.split('/')[1] === id)) {
    throw new Error('任务范围使用 frontend/<需求ID> 或 backend/<需求ID>，分包追加 /<任务>，每项必须属于本需求，不能含空格');
  }
  return [...new Set(tasks)];
}

function requirement(root, id, tier) {
  const { dir, record, choiceRecord } = location(root, id);
  const previous = json(root, record, null);
  const choice = json(root, choiceRecord, null);
  const shared = existsSync(dir) ? read(dir, 'shared.md') : null;
  const card = shared === null && existsSync(dir) ? read(dir, 'task.md') : null;
  if (tier === 'standard' && (!card || !/^UX:/m.test(card))) throw new Error('普通单需要在需求根 task.md 写明 UX 选择或免审理由；已有 shared.md 请按完整单办理');
  const hasPrototype = existsSync(join(dir, 'ux'));
  if (shared === null && !/^(?:UX|Blocked-Task):/m.test(card) && !hasPrototype && !previous && !choice) return null;
  const sharedLines = (shared ?? card ?? '').split(/\r?\n/);
  const blocked = sharedLines.filter(line => line.startsWith('Blocked-Task:')).flatMap(line => scopedKeys(id, line.slice('Blocked-Task:'.length).trim()));
  const lines = sharedLines.filter(line => line.startsWith('UX:'));
  const scope = lines.length === 1 && /^UX: choice[ \t]+(\S.*)$/u.exec(lines[0])?.[1];
  const tasks = scope ? scopedKeys(id, scope.trim()) : [];
  if (shared === null && [...blocked, ...tasks].some(key => key.split('/').length !== 2)) throw new Error('普通单不分包，UX 和业务阻塞均使用 责任端/需求ID');
  if (scope) return { dir, record, previous, shared, card, choiceRecord, choice, tasks, blocked };
  if (lines.length === 1 && /^UX: none[ \t]+\S.*$/u.test(lines[0]) && !previous && !hasPrototype && !choice) return { blocked, card };
  const revision = lines.length === 1 && /^UX: required ([^\s]+)$/u.exec(lines[0])?.[1];
  if (!revision || shared === null) throw new Error('请架构师在需求根 shared.md 或普通单 task.md 登记 UX: choice <任务键> 或 UX: none <理由>；已有 UX 原型或送审记录不能按免审派发');
  return { dir, record, previous, shared, revision, blocked };
}

const mark = (revision, digest) => `UX-Approved: ${revision} ${digest} [整版原型](ux/index.html)`;

function matchesSpec(data) {
  return JSON.stringify(data.choice.tasks) === JSON.stringify(data.tasks) && data.choice.spec === specDigest(data, data.choice.scoped === true);
}

function currentChoice(data) {
  return data?.tasks && data.choice?.receipt && Object.hasOwn(choices, data.choice.mode) && matchesSpec(data) ? data.choice : null;
}

export function requireReviewChoice(root, id) {
  const choice = currentChoice(requirement(root, id));
  if (choice?.mode !== 'review') throw new Error('用户尚未选择先看当前规格的交互方案，不派设计单');
  return choice;
}

// Called for both implementation roles. A per-task approval cannot waive this check.
export function dispatchScope(root, key, bound, approving, origin, tier) {
  const id = key.split('/')[1];
  // Historical ledger IDs are opaque. Non-directory IDs must never become paths.
  if (!validDirectoryId(id) && !bound && tier !== 'standard') return { ux: null, integration: [] };
  const data = requirement(root, id, tier);
  const ux = dispatchUx(data, canonicalKey(key), bound, approving, origin);
  const integration = tier === 'standard' && approving ? standardIntegration(data.card, key) : [];
  return { ux, integration };
}

function dispatchUx(data, key, bound, approving, origin) {
  const matches = other => canonicalKey(other) === key;
  if (data?.blocked.some(matches)) throw new Error('此任务存在未决业务规则，请架构师核对并更新规格后再批准');
  if (data?.tasks) {
    if (!data.tasks.some(matches)) {
      if (bound && !approving) throw new Error('交互范围已变化，请 hold 后重新登记本任务批准');
      return null;
    }
    const choice = currentChoice(data);
    if (!choice) throw new Error('待用户选择当前规格的开工方式');
    if (approving && choice.origin !== origin) throw new Error('本任务需引用登记开工选择的原用户会话');
    let approval = { mode: choice.mode, choiceId: choice.id, spec: choice.spec };
    if (choice.mode === 'review') {
      const { previous, dir } = data;
      if (!previous?.receipt || previous.choiceId !== choice.id) throw new Error('本版关键交互尚未经用户确认');
      if (prototypeDigest(dir) !== previous.digest) throw new Error('原型文件已变化，请重新送审');
      approval = { ...approval, entry: previous.entry, revision: previous.revision, digest: previous.digest, approvalId: previous.id };
    }
    if (!approving && (bound?.choiceId !== approval.choiceId || bound?.approvalId !== approval.approvalId)) throw new Error('交互授权已变化，请 hold 后重新登记本任务批准');
    return approval;
  }
  if (!data?.revision) {
    if (bound) throw new Error('缺少原任务引用的 UX 批准记录');
    return null;
  }
  const { previous, shared, revision, dir } = data;
  if (!previous?.receipt || previous.choiceId || previous.revision !== revision || !shared.split(/\r?\n/).includes(mark(revision, previous.digest))) throw new Error('整版 UX 原型尚未经用户确认，不得派发或开工');
  if (prototypeDigest(dir) !== previous.digest) throw new Error('原型文件已变化，请整版重新送审');
  if (!approving && (bound?.digest !== previous.digest || bound?.approvalId !== previous.id)) throw new Error('任务引用的 UX 批准已变化，请 hold 后重新登记本任务批准');
  return { entry: 'ux/index.html', revision, digest: previous.digest, approvalId: previous.id };
}

function choiceItem(client, number, botId, origin, after) {
  const view = client.run(['bot', 'item', 'show', number, ...(after ? ['--after', after] : [])]);
  const item = view.item;
  if (item?.number !== Number(number) || item.owner?.botId !== botId || item.chat?.gone ||
      `orca_session_id:${item.chat?.id}` !== origin || !item.uid || !Number.isSafeInteger(item.version) || !item.lastEventId) {
    throw new Error('事项不属于当前 Bot 和原提问会话，或事项回执不完整');
  }
  return view;
}

function postChoice(root, record, choice, number, caller) {
  if (!caller || caller.members || !/^[1-9]\d*$/.test(number)) throw new Error('请在 Orca 原私聊指定有效事项编号');
  const client = createClient();
  const botId = caller.bound(caller.role).id;
  const { item } = choiceItem(client, number, botId, choice.origin);
  if (!['planned', 'in_progress'].includes(item.status) || item.question || item.waitingAsk) throw new Error('请使用未关闭且没有待答问题的事项');
  const bound = { ...choice, item: { number, uid: item.uid, botId, after: item.lastEventId } };
  write(root, record, encode(bound), encode(choice), 0o600);
  try {
    const posted = client.run(['bot', 'item', 'set', number, '--expected-version', String(item.version), '--status', 'needs-you',
      '--comment', choice.impact, '--ask', choice.question,
      ...choice.options.flatMap(option => ['--option', option])]);
    if (posted.item?.uid !== item.uid || !posted.item.question?.eventId) throw new Error('未取得原事项的提问事件 ID');
    const confirmed = { ...bound, item: { ...bound.item, question: posted.item.question.eventId } };
    write(root, record, encode(confirmed), encode(bound), 0o600);
    return confirmed;
  } catch (error) { throw new Error(`事项提问送达待核对，不要重复发送：${error.message}`); }
}

function itemChoice(choice, caller) {
  const { number, uid, botId, after, question: questionId } = choice.item;
  if (!caller || caller.members || caller.bound(caller.role).id !== botId) throw new Error('请由原提问 Bot 核对事项');
  if (!questionId) throw new Error('事项提问回执不完整，请核对原事项，不要重复发送');
  const client = createClient();
  let cursor = after, asked = false, receipt;
  const seen = new Set();
  do {
    if (seen.has(cursor)) throw new Error('事项活动分页异常');
    seen.add(cursor);
    const view = choiceItem(client, number, botId, choice.origin, cursor);
    if (view.item.uid !== uid || !Array.isArray(view.events) || ['done', 'canceled'].includes(view.item.status)) throw new Error('原事项已变化或关闭');
    for (const event of view.events) {
      if (event.kind !== 'commented') continue;
      const ask = event.data?.ask;
      if (ask || event.id === questionId) {
        if (!ask || event.id !== questionId) throw new Error('事项提问与本版选择不一致');
        const question = ask.questions?.[0];
        if (asked || event.actor?.kind !== 'bot' || event.actor.botId !== botId || `orca_session_id:${event.actor.chatId}` !== choice.origin ||
            ask.context !== choice.impact || ask.questions?.length !== 1 || question?.multi || question?.prompt !== choice.question ||
            !Array.isArray(question.options) || JSON.stringify(question.options.map(option => option.label)) !== JSON.stringify(choice.options)) throw new Error('事项提问与本版选择不一致');
        asked = true;
      } else if (asked && event.actor?.kind === 'owner') {
        const answer = event.data?.text?.trim();
        if (!event.id || !choice.options.includes(answer) || receipt && receipt.answer !== answer) throw new Error('事项答复不明确，请核对原选择');
        receipt = { answer, source: `${choice.origin}/item/${uid}/${event.id}`, questionId };
      }
    }
    cursor = view.nextCursor;
  } while (cursor);
  if (!receipt) throw new Error('待用户确认：原事项尚无可核实的本人答复，不重复提问');
  return receipt;
}

function choose(root, id, data, command, values, caller) {
  if (!data?.tasks) throw new Error('请先在本版规格登记 UX: choice 及任务范围');
  const { choiceRecord, choice } = data;
  if (command === 'choose') {
    const origin = values['return-to'];
    if (!origin?.trim()) throw new Error('需要 --return-to 原用户会话');
    if (choice && matchesSpec(data)) {
      if (choice.origin !== origin) throw new Error('当前规格已有选择记录，请回原用户会话续接');
      if (values.item && choice.item && choice.item.number !== values.item) throw new Error('当前选择已绑定其他事项');
      if (values.item && !choice.item && !choice.receipt) return postChoice(root, choiceRecord, choice, values.item, caller);
      return choice;
    }
    const usedSources = [...(choice?.usedSources ?? []), ...(choice?.receipt ? [choice.receipt.source] : [])];
    const decision = { id: randomUUID(), requirement: id, origin, spec: specDigest(data), scoped: true, tasks: data.tasks, options: Object.values(choices), usedSources,
      question: `需求 ${id} 的这些任务要什么时候看交互？`, recommendation: '由用户选择；没有专业建议时不推荐', impact: data.tasks.join('、') };
    write(root, choiceRecord, encode(decision), choice ? encode(choice) : null, 0o600);
    return values.item ? postChoice(root, choiceRecord, decision, values.item, caller) : decision;
  }
  if (!choice || !matchesSpec(data) || choice.id !== values.id) throw new Error('规格或范围已变化，请核对当前选择 ID');
  if (choice.receipt) return choice;
  const { event, quote } = values;
  if ((event || quote) && !(event && priorChoices.has(quote))) throw new Error('已有选择需提供 --event 和可明确匹配的 --quote；否则使用本次选择问题请用户作答');
  const receipt = event ? verifyPriorAnswer(choice, values.via, event, [quote], root) :
    choice.item && values.via === 'orca' ? itemChoice(choice, caller) : verifyAnswer(choice, values.via, root);
  if (choice.usedSources.includes(receipt.source)) throw new Error('原选择已用于旧规格，请用户确认本版');
  if (!matchesSpec(data)) throw new Error('规格或范围已变化，不能沿用答复');
  const recorded = { ...choice, mode: priorChoices.get(receipt.answer), receipt };
  write(root, choiceRecord, encode(recorded), encode(choice), 0o600);
  return recorded;
}

function main(root, argv) {
  const [command, id, ...args] = argv;
  const flags = { choose: ['return-to', 'item'], 'record-choice': ['id', 'via', 'event', 'quote'], prepare: ['return-to', 'revision'], confirm: ['id', 'via'] };
  if (command !== '--help' && !Object.hasOwn(flags, command)) throw new Error('ux-review.mjs choose|record-choice|prepare|confirm <需求ID> [选项]');
  if (argv.includes('--help')) {
    const inputs = { 'return-to': '原用户会话', item: '可选：Orca 私聊事项编号', id: '问题ID', via: 'orca|codex|desktop', event: '已有用户消息ID', quote: '原话', revision: '方案修订' };
    const commands = command === '--help' ? Object.keys(flags) : [command];
    return commands.map(name => `ux-review.mjs ${name} <需求ID> ${flags[name].map(flag => `--${flag} <${inputs[flag]}>`).join(' ')}`).join('\n') + '\n已有选择才附 --event 和 --quote；新方案送审才需 --revision。';
  }
  const { values } = parseArgs({ args, options: Object.fromEntries(flags[command].map(f => [f, { type: 'string' }])) });
  const room = requireRoom(root, id);
  const caller = orcaCaller(root, { room, preview: true });
  if (caller && values['return-to'] !== undefined && values['return-to'] !== caller.actor) throw new Error('请使用当前提问会话作为 --return-to');
  const data = requirement(root, id);
  if (command === 'choose' || command === 'record-choice') {
    requireRole(caller, 'architect', 'frontend');
    if (caller && command === 'record-choice' && caller.actor !== data?.choice?.origin) throw new Error('请回原提问会话确认开工选择');
    return choose(root, id, data, command, values, caller);
  }
  if (!data?.revision && !data?.tasks) throw new Error('未登记需要 UX 的完整需求');
  const { record, dir, previous, shared } = data;
  const choice = data.tasks ? requireReviewChoice(root, id) : null;
  if (caller) requireDesigner(root, id, caller.role, choice?.id);
  const revision = choice ? command === 'prepare' ? values.revision : previous?.revision : data.revision;
  if (!revision || /\s/u.test(revision)) throw new Error('需要 --revision 本版原型修订号，不含空格');
  const digest = prototypeDigest(dir);
  if (command === 'prepare') {
    const origin = values['return-to'];
    if (!origin?.trim()) throw new Error('需要 --return-to 原用户会话');
    if (!caller && choice && origin !== choice.origin) throw new Error('请在登记开工选择的原用户会话确认方案');
    if (previous?.origin === origin && previous.choiceId === choice?.id && previous.revision === revision && previous.digest === digest) return previous;
    if (previous?.revision === revision && previous.digest !== digest) throw new Error('送审文件已变更；先更新 UX 修订号');
    const decision = { id: randomUUID(), requirement: id, origin, revision, digest, entry: 'ux/index.html',
      ...(choice && { choiceId: choice.id, tasks: choice.tasks }), options: [choice ? scopedAnswer : answer],
      question: choice ? `是否确认需求 ${id} 的 ${revision} 版关键交互？` : `是否确认需求 ${id} 的整个 ${revision} 版原型？`,
      recommendation: choice ? '确认本次约定范围即可' : '仅在全部页面及交互均已评审时确认', impact: choice ? choice.impact : '本需求下所有前后端开发任务' };
    write(root, record, encode(decision), previous ? encode(previous) : null, 0o600);
    return decision;
  }
  if (!previous || previous.id !== values.id || previous.choiceId !== choice?.id || previous.revision !== revision || previous.digest !== digest) throw new Error('请核对本次 UX 送审 ID、修订及文件');
  if (caller && previous.origin !== caller.actor) throw new Error('请回原提问会话确认方案');
  const receipt = previous.receipt ?? verifyAnswer(previous, values.via, root);
  // A desktop dialog may remain open while the spec, files or question change.
  if (prototypeDigest(dir) !== digest || (!choice && read(dir, 'shared.md') !== shared) || read(root, record) !== encode(previous)) throw new Error('送审内容已变化，不能沿用答复');
  const approved = { ...previous, receipt };
  if (choice && requireReviewChoice(root, id).id !== choice.id) throw new Error('开工选择已变化，不能沿用答复');
  // Only a matching pair is dispatchable; re-running confirm repairs an interrupted write.
  write(root, record, encode(approved), encode(previous), 0o600);
  if (choice) return approved;
  const line = mark(revision, digest);
  const next = shared.match(approvalLine) ? shared.replace(approvalLine, () => line) : `${shared.trimEnd()}\n\n${line}\n`;
  write(dir, 'shared.md', next, shared);
  return approved;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = main(fileURLToPath(new URL('../../', import.meta.url)), process.argv.slice(2));
    console.log(typeof result === 'string' ? result : encode(result).trimEnd());
  }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
