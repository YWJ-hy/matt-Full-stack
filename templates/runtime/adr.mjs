import { randomUUID } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectMarkdownPath } from './docs.mjs';
import { orcaCaller, requireRole } from './orca-access.mjs';
import { json } from './workspace-files.mjs';

function markdown(file) {
  const bytes = readFileSync(file);
  const label = file === 0 ? '标准输入' : file;
  if (!isUtf8(bytes)) throw new Error(`需要 UTF-8 正文：${label}`);
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  if (!text.trim()) throw new Error(`ADR 正文为空：${label}`);
  return text;
}

function record(path, text) {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  // Publish complete content without replacing an existing decision, including on retry.
  const temp = join(dir, `.${randomUUID()}.tmp`);
  writeFileSync(temp, text, { flag: 'wx' });
  try {
    try { linkSync(temp, path); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (markdown(path) !== text) throw new Error(`该 ADR 已有不同内容，请核对编号与授权路径：${path}`);
    }
  } finally { unlinkSync(temp); }
}

const usage = '用法：adr.mjs record <已授权的 ADR 绝对路径> [UTF-8 草稿文件，默认读标准输入] 或 adr.mjs read <ADR 绝对路径>';
if (process.argv.includes('--help')) console.log(usage);
else try {
  const [operation, target, draft, ...rest] = process.argv.slice(2);
  if (!target || rest.length || !['record', 'read'].includes(operation) || (operation === 'read' && draft)) {
    throw new Error(usage);
  }
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const path = projectMarkdownPath(root, json(root, '.matt/workspace.json'), target);
  if (operation === 'record') {
    requireRole(orcaCaller(root, { preview: true }), 'architect');
    record(path, markdown(draft ?? 0));
    console.log(path);
  } else process.stdout.write(markdown(path));
} catch (error) { console.error(error.message); process.exitCode = 1; }
