import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { documentLocations } from './docs.mjs';
import { verifyAnswer } from './design-answer.mjs';
import { encode, json, read, safePath, write } from './workspace-files.mjs';

const answer = '确认整版原型';
const sha = data => createHash('sha256').update(data).digest('hex');
const approvalLine = /^UX-Approved: .*$/gm;

function validDirectoryId(id) {
  return !(typeof id !== 'string' || !id.trim() || id !== id.trim() || id.startsWith('.') || /[\/\\:<>|"?*\x00-\x1f]/u.test(id) || /[ .]$/.test(id));
}

function location(root, id) {
  if (!validDirectoryId(id)) throw new Error('需要规格目录内的单段需求 ID');
  const { status, specs } = documentLocations(root, json(root, '.matt/workspace.json'));
  if (status === 'ambiguous') throw new Error('请先选择实际规格目录');
  const dir = existsSync(specs) ? safePath(specs, id, { directory: true }) : join(specs, id);
  return { dir, record: `.matt/private/ux-review/${sha(id)}.json` };
}

function entryIn(dir) {
  const entry = safePath(dir, 'ux/index.html');
  if (!existsSync(entry)) throw new Error(`缺少 UX 原型：${entry}`);
  return entry;
}

export function prototypeEntry(root, id) { return entryIn(location(root, id).dir); }

// Hash every page and local asset, not just the landing page. Never follow links.
function prototypeDigest(dir) {
  const base = dirname(entryIn(dir));
  const entries = [];
  function walk(prefix) {
    for (const item of readdirSync(prefix ? join(base, prefix) : base, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const name = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.isDirectory()) { safePath(base, name, { directory: true }); walk(name); }
      else entries.push([name, sha(readFileSync(safePath(base, name)))]);
    }
  }
  walk('');
  return sha(JSON.stringify(entries));
}

function requirement(root, id) {
  const { dir, record } = location(root, id);
  const previous = json(root, record, null);
  const shared = existsSync(dir) ? read(dir, 'shared.md') : null;
  const hasPrototype = existsSync(join(dir, 'ux'));
  if (shared === null && !hasPrototype && !previous) return null; // Lightweight cards and repairs.
  const lines = (shared ?? '').split(/\r?\n/).filter(line => line.startsWith('UX:'));
  if (lines.length === 1 && /^UX: none[ \t]+\S.*$/u.test(lines[0]) && !previous && !hasPrototype) return null;
  const revision = lines.length === 1 && /^UX: required ([^\s]+)$/u.exec(lines[0])?.[1];
  if (!revision) throw new Error('请架构师在需求根 shared.md 登记 UX: required <修订> 或 UX: none <理由>；已有 UX 原型或送审记录不能按免审派发');
  return { dir, record, previous, shared, revision };
}

const mark = (revision, digest) => `UX-Approved: ${revision} ${digest} [整版原型](ux/index.html)`;

// Called for both implementation roles. A per-task approval cannot waive this check.
export function dispatchUx(root, key, bound, approving) {
  const id = key.split('/')[1];
  // Historical ledger IDs are opaque. Non-directory IDs must never become paths.
  if (!validDirectoryId(id) && !bound) return null;
  const data = requirement(root, id);
  if (!data) {
    if (bound) throw new Error('缺少原任务引用的 UX 批准记录');
    return null;
  }
  const { previous, shared, revision, dir } = data;
  if (!previous?.receipt || previous.revision !== revision || !shared.split(/\r?\n/).includes(mark(revision, previous.digest))) throw new Error('整版 UX 原型尚未经用户确认，不得派发或开工');
  if (prototypeDigest(dir) !== previous.digest) throw new Error('原型文件已变化，请整版重新送审');
  if (!approving && (bound?.digest !== previous.digest || bound?.approvalId !== previous.id)) throw new Error('任务引用的 UX 批准已变化，请 hold 后重新登记本任务批准');
  return { entry: 'ux/index.html', revision, digest: previous.digest, approvalId: previous.id };
}

function main(root, argv) {
  const [command, id, ...args] = argv;
  const flags = command === 'prepare' ? ['return-to'] : command === 'confirm' ? ['id', 'via'] : null;
  if (!flags) throw new Error('ux-review.mjs prepare|confirm <需求ID> [选项]');
  const { values } = parseArgs({ args, options: Object.fromEntries(flags.map(f => [f, { type: 'string' }])) });
  const data = requirement(root, id);
  if (!data) throw new Error('未登记需要 UX 的完整需求');
  const { record, dir, revision, previous, shared } = data;
  const digest = prototypeDigest(dir);
  if (command === 'prepare') {
    const origin = values['return-to'];
    if (!origin?.trim()) throw new Error('需要 --return-to 原用户会话');
    if (previous?.origin === origin && previous.revision === revision && previous.digest === digest) return previous;
    if (previous?.revision === revision && previous.digest !== digest) throw new Error('送审文件已变更；先更新 shared.md 中的 UX 修订号');
    const decision = { id: randomUUID(), requirement: id, origin, revision, digest, entry: 'ux/index.html', options: [answer],
      question: `是否确认需求 ${id} 的整个 ${revision} 版原型？`, recommendation: '仅在全部页面及交互均已评审时确认', impact: '本需求下所有前后端开发任务' };
    write(root, record, encode(decision), previous ? encode(previous) : null, 0o600);
    return decision;
  }
  if (!previous || previous.id !== values.id || previous.revision !== revision || previous.digest !== digest) throw new Error('请核对本次整版 UX 送审 ID、修订及文件');
  const receipt = previous.receipt ?? verifyAnswer(previous, values.via);
  // A desktop dialog may remain open while the spec, files or question change.
  if (prototypeDigest(dir) !== digest || read(dir, 'shared.md') !== shared || read(root, record) !== encode(previous)) throw new Error('送审内容已变化，不能沿用答复');
  const approved = { ...previous, receipt };
  // Only a matching pair is dispatchable; re-running confirm repairs an interrupted write.
  write(root, record, encode(approved), encode(previous), 0o600);
  const line = mark(revision, digest);
  const next = shared.match(approvalLine) ? shared.replace(approvalLine, () => line) : `${shared.trimEnd()}\n\n${line}\n`;
  write(dir, 'shared.md', next, shared);
  return approved;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(encode(main(fileURLToPath(new URL('../../', import.meta.url)), process.argv.slice(2))).trimEnd()); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
