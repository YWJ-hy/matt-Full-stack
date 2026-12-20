import { isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { systemEnv } from './system-env.mjs';
import { digest, encode, json, read, safePath, write } from './workspace-files.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const version = /^v[1-9]\d*$/;
const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const portable = path => path.split(sep).join('/');
const privateFile = (id, baseline) => `.matt/private/sources/${digest(id)}/${baseline}.json`;
const excluded = /^(?:\.git|\.matt|node_modules|dist|build|coverage|\.env(?:\..*)?|id_rsa|id_ed25519|credentials\.json|.*\.(?:pem|key|p12|pfx))$/i;

function validPath(name) {
  if (typeof name !== 'string' || name.split('/').some(part => !part || ['.', '..'].includes(part) || excluded.test(part) || /[\\:\x00-\x1f]/.test(part))) {
    throw new Error(`不允许的资料路径：${name}`);
  }
  return name;
}

function git(repo, ...args) {
  return execFileSync('git', ['--no-optional-locks', '--no-replace-objects', '-c', 'core.fsmonitor=false', ...args], {
    cwd: repo, env: { ...systemEnv(), GIT_NO_LAZY_FETCH: '1' }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024,
  });
}

function gitTest(repo, ...args) {
  try { git(repo, ...args); return true; }
  catch (error) {
    if (error.status === 1 && !error.stderr?.length) return false;
    throw error;
  }
}

function repository(root, path, repositories) {
  let repo = dirname(path);
  while (!existsSync(join(repo, '.git'))) {
    if (repo === root || dirname(repo) === repo) return;
    repo = dirname(repo);
  }
  if (!repositories.has(repo)) {
    if (realpathSync(git(repo, 'rev-parse', '--show-toplevel').toString().trimEnd()) !== repo) throw new Error('无法核实资料仓库');
    const commit = gitTest(repo, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}') ? git(repo, 'rev-parse', 'HEAD').toString().trim() : null;
    const location = portable(relative(root, repo)) || '.';
    const external = location.startsWith('../') || location === '..' || isAbsolute(location) || location.startsWith('@');
    repositories.set(repo, { repo, commit, repository: external ? `@${basename(repo)}` : location });
  }
  return repositories.get(repo);
}

function scan(root, dir, inputs, includeIgnored, compare = false) {
  const files = new Map(), repositories = new Map(), skipped = [];
  function visit(path, name) {
    const info = lstatSync(path);
    if (info.isSymbolicLink()) throw new Error(`原始资料不能使用符号链接：${name}`);
    if (info.isDirectory()) {
      if (path === root || path === dir || path === join(dir, 'sources')) throw new Error('请指定具体资料，不要采集整个工作区或需求目录');
      for (const child of readdirSync(path).sort()) {
        const file = `${name}/${child}`;
        if (child.startsWith('.') || excluded.test(child)) skipped.push(file);
        else visit(join(path, child), file);
      }
      return;
    }
    if (!info.isFile()) throw new Error(`拒绝特殊文件：${name}`);
    validPath(name);
    if (files.has(name)) throw new Error(`资料重名，请改传各自上级目录：${name}`);
    const checkout = repository(root, path, repositories);
    const file = checkout && portable(relative(checkout.repo, path));
    if (checkout && !includeIgnored && gitTest(checkout.repo, 'check-ignore', '-q', '--', file)) {
      skipped.push(name);
      return;
    }
    const bytes = readFileSync(path);
    const item = { name, sha256: sha(bytes), size: bytes.length, kind: 'snapshot' };
    if (checkout?.commit && !compare) {
      const { repo, commit, repository } = checkout;
      const entry = git(repo, '--literal-pathspecs', 'ls-tree', '-z', commit, '--', file).toString();
      if (/^100(?:644|755) blob /.test(entry) && entry.endsWith(`\t${file}\0`) && gitTest(repo, '--literal-pathspecs', 'diff-index', '--cached', '--quiet', commit, '--', file) &&
          git(repo, 'cat-file', 'blob', `${commit}:${file}`).equals(bytes)) {
        Object.assign(item, { kind: 'git', repository, path: validPath(file), commit });
      }
    }
    files.set(name, { item, path });
  }
  for (const input of inputs) {
    const path = resolve(root, input);
    if (realpathSync(path) !== path || path.split(sep).some(part => excluded.test(part)) || path.startsWith(join(dir, 'sources') + sep)) {
      throw new Error('不接受链接、私有目录、敏感文件或现有基线');
    }
    visit(path, basename(path));
  }
  const external = {};
  for (const { repo, repository } of repositories.values()) {
    if (!repository.startsWith('@')) continue;
    if (external[repository] && external[repository] !== repo) throw new Error(`外部资料仓库同名：${repository}`);
    external[repository] = repo;
  }
  return { files, skipped, external };
}

function linkResources(entries, files) {
  const byName = new Map(entries.map(item => [item.name, item.id]));
  const missing = [];
  for (const entry of entries) {
    if (!/\.(?:html?|css|svg|md)$/i.test(entry.name)) continue;
    const links = new Set();
    const content = readFileSync(files.get(entry.name).path, 'utf8');
    for (const match of content.matchAll(/(?:\b(?:src|href|poster)\s*=\s*["']|url\(\s*["']?|!\[[^\]]*\]\()([^"')\r\n]+?)(?=["')])/gi)) {
      const target = match[1].split(/[?#]/, 1)[0].trim();
      if (!target || /^(?:[a-z]+:|\/)/i.test(target)) continue;
      let name;
      try { name = posix.join(posix.dirname(entry.name), decodeURIComponent(target)); }
      catch { missing.push({ file: entry.name, target }); continue; }
      if (byName.has(name)) links.add(byName.get(name));
      else missing.push({ file: entry.name, target });
    }
    if (links.size) entry.resources = [...links];
  }
  return missing;
}

function withResources(info, ids) {
  const files = new Map(info.files.map(item => [item.id, item]));
  const selected = new Set(ids);
  for (const id of selected) {
    if (!files.has(id)) throw new Error(`缺少原始关联资源：${id}`);
    for (const child of files.get(id).resources ?? []) selected.add(child);
  }
  return [...selected].map(id => files.get(id));
}

export function sourceMarker(text) {
  const marks = text?.match(/^Sources:.*$/gm) ?? [];
  if (!marks.length) return;
  const match = /^Sources: (v[1-9]\d*) ([a-f0-9]{64})$/.exec(marks[0].trim());
  if (marks.length === 1 && match) return { baseline: match[1], revision: match[2] };
  if (marks.length === 1 && /^Sources: oral \S/.test(marks[0])) return { baseline: 'oral', revision: digest(marks[0]) };
  throw new Error('需求根只写一行 Sources: vN <清单摘要> 或 Sources: oral <已确认的口述依据>');
}

export function baselineInfo(root, dir, marker) {
  const { baseline, revision } = marker;
  if (baseline === 'oral') return { ...marker, files: [] };
  if (!version.test(baseline)) throw new Error('无效的基线版本');
  const manifest = json(dir, `sources/${baseline}/manifest.json`);
  const actual = digest(encode(manifest));
  if (manifest?.version !== 1 || manifest.baseline !== baseline || !Array.isArray(manifest.files) || !manifest.files.length ||
      (revision && revision !== actual)) throw new Error(`原始资料清单不匹配：${baseline}`);
  const ids = new Set(), names = new Set();
  for (const item of manifest.files) {
    validPath(item.name);
    if (!/^R[1-9]\d*$/.test(item.id) || ids.has(item.id) || names.has(item.name) || !/^[a-f0-9]{64}$/.test(item.sha256)) throw new Error('原始资料编号、路径或摘要无效');
    ids.add(item.id);
    names.add(item.name);
  }
  const local = json(root, privateFile(basename(dir), baseline), {});
  if (local.revision && local.revision !== actual) throw new Error(`已保存的原始资料清单发生变化：${baseline}`);
  return { baseline, revision: actual, files: manifest.files };
}

export function sourceBytes(root, dir, info, item) {
  let bytes;
  if (item.kind === 'git' && commitId.test(item.commit)) {
    const name = item.repository;
    const local = json(root, privateFile(basename(dir), info.baseline), {});
    const repo = name.startsWith('@') ? json(root, '.matt/private/source-repositories.json', {})[name] ?? local.external?.[name]
      : name === '.' ? realpathSync(root) : resolve(root, validPath(name));
    if (!repo || !isAbsolute(repo) || !existsSync(join(repo, '.git')) || realpathSync(repo) !== repo) throw new Error(`固定资料仓库不可用：${name}`);
    try { bytes = git(repo, 'cat-file', 'blob', `${item.commit}:${validPath(item.path)}`); }
    catch { throw new Error(`无法读取固定提交：${item.id} @ ${item.commit}`); }
  } else if (item.kind === 'snapshot') {
    bytes = readFileSync(safePath(dir, `sources/${info.baseline}/snapshots/${validPath(item.name)}`));
  } else throw new Error(`资料类型或提交无效：${item.id}`);
  if (sha(bytes) !== item.sha256) throw new Error(`原始资料与基线不符：${item.id} ${item.name}`);
  return bytes;
}

function capture(root, dir, options) {
  if (options.input.some(input => !input.trim())) throw new Error('需要明确的 --input 路径');
  const inputs = options.input.map(input => resolve(root, input));
  const includeIgnored = Boolean(options['include-ignored']);
  const { files, skipped, external } = scan(root, dir, inputs, includeIgnored);
  if (!files.size) throw new Error('没有可采集的资料，请核实隐藏项、忽略规则和输入范围');
  const folder = existsSync(dir) && safePath(dir, 'sources', { directory: true });
  const versions = folder && existsSync(folder) ? readdirSync(folder).filter(name => version.test(name)).sort((left, right) => Number(left.slice(1)) - Number(right.slice(1))) : [];
  let previous;
  const ids = new Map();
  let next = 1;
  for (const baseline of versions) {
    previous = baselineInfo(root, dir, { baseline });
    for (const { name, id } of previous.files) {
      ids.set(name, id);
      next = Math.max(next, Number(id.slice(1)) + 1);
    }
  }
  let entries = [...files.keys()].sort().map(name => ({ id: ids.get(name) ?? `R${next++}`, ...files.get(name).item }));
  const missing = linkResources(entries, files);
  const unchanged = previous && previous.files.length === entries.length && entries.every((entry, index) => {
    const { commit: oldCommit, ...prior } = previous.files[index];
    const { commit, ...current } = entry;
    if (encode(prior) !== encode(current)) return false;
    return oldCommit === commit || gitTest(dirname(files.get(entry.name).path), 'rev-parse', '--quiet', '--verify', `${oldCommit}^{commit}`);
  });
  if (unchanged) entries = previous.files;
  const baseline = unchanged ? previous.baseline : `v${Number(versions.at(-1)?.slice(1) ?? 0) + 1}`;
  const manifest = { version: 1, baseline, files: entries };
  const revision = digest(encode(manifest));
  const previewRevision = digest(encode({ revision, inputs, includeIgnored, skipped, external }));
  const result = { ...manifest, revision, previewRevision, marker: `Sources: ${baseline} ${revision}`, skipped, missing,
    snapshotBytes: entries.reduce((sum, item) => sum + (item.kind === 'snapshot' ? item.size : 0), 0) };
  if (!options.apply) return result;
  if (previewRevision !== options['if-revision']) throw new Error('原始资料预览不匹配，重新预览后带 --apply --if-revision <previewRevision>');
  if (!unchanged) {
    mkdirSync(dir, { recursive: true });
    const target = safePath(dir, `sources/${baseline}`, { directory: true });
    mkdirSync(dirname(target), { recursive: true });
    const staging = mkdtempSync(join(dirname(target), '.pending-'));
    try {
      for (const { item, path } of files.values()) {
        if (item.kind !== 'snapshot') continue;
        const output = safePath(staging, `snapshots/${item.name}`);
        const bytes = readFileSync(path);
        if (sha(bytes) !== item.sha256) throw new Error(`写入时资料变化：${item.name}`);
        mkdirSync(dirname(output), { recursive: true });
        writeFileSync(output, bytes, { flag: 'wx' });
      }
      writeFileSync(join(staging, 'manifest.json'), encode(manifest), { flag: 'wx' });
      renameSync(staging, target);
    } finally { if (existsSync(staging)) rmSync(staging, { recursive: true }); }
  }
  write(root, privateFile(basename(dir), baseline), encode({ revision, inputs, includeIgnored, external }), undefined, 0o600);
  for (const item of entries) sourceBytes(root, dir, result, item);
  return { ...result, applied: true, reused: Boolean(unchanged) };
}

export function sourceDiff(root, dir, info) {
  const local = json(root, privateFile(basename(dir), info.baseline), {});
  if (!local.inputs) return { status: 'unavailable' };
  const current = new Map(), missing = [];
  for (const path of local.inputs) {
    if (!existsSync(path)) { missing.push(basename(path)); continue; }
    const { files } = scan(root, dir, [path], local.includeIgnored, true);
    for (const [name, { item }] of files) current.set(name, item.sha256);
  }
  const changes = [];
  for (const { id, name, sha256 } of info.files) {
    if (!current.has(name)) changes.push({ id, name, status: 'removed' });
    else if (current.get(name) !== sha256) changes.push({ id, name, status: 'changed' });
    current.delete(name);
  }
  for (const name of current.keys()) changes.push({ name, status: 'added' });
  return { status: missing.length ? 'unavailable' : changes.length ? 'changed' : 'unchanged', changes, missing };
}

export function sourceNotice(root, dir) {
  if (!existsSync(dir)) return;
  try {
    const marker = sourceMarker(read(dir, 'shared.md') ?? read(dir, 'task.md'));
    if (!marker || marker.baseline === 'oral') return;
    const result = sourceDiff(root, dir, baselineInfo(root, dir, marker));
    if (result.status !== 'unchanged') return { baseline: marker.baseline, ...result };
  } catch (error) { return { status: 'unavailable', issue: error.message }; }
}

export function references(text, prefix) {
  return [...new Set([...text.matchAll(/(?<![A-Za-z0-9_])([RD]\d+)(?![A-Za-z0-9_])/g)].map(match => match[1]).filter(id => id.startsWith(prefix)))];
}

export function sourceIndex(root, dir, text) {
  const marker = sourceMarker(text);
  if (!marker) return;
  const info = baselineInfo(root, dir, marker);
  const files = new Map(info.files.map(item => [item.id, item]));
  const usage = new Map(), decisions = new Map();
  for (const line of text.match(/^Source:.*$/gm) ?? []) {
    const [, id, scope] = /^Source: (R\d+) (\S.*)$/.exec(line) ?? [];
    if (!files.has(id) || usage.has(id)) throw new Error(`未定义或重复的原始资料：${line}`);
    usage.set(id, scope);
  }
  for (const section of text.split(/^#{1,3} /m).slice(1)) {
    const id = /^(D\d+)(?=[：:\s])/.exec(section)?.[1];
    if (!id) continue;
    if (decisions.has(id)) throw new Error(`重复业务决定：${id}`);
    decisions.set(id, section.trim());
  }
  function validate(value) {
    for (const id of references(value, 'R')) if (!usage.has(id)) throw new Error(`缺少原始资料或采用说明 Source: ${id}`);
    for (const id of references(value, 'D')) if (!decisions.has(id)) throw new Error(`未定义的业务决定：${id}`);
  }
  function hasBasis(value) {
    return references(value, 'R').length > 0 || (marker.baseline === 'oral' && value.includes('口述'));
  }
  function select(value, decisionIds, verify) {
    validate(value);
    const ids = references(value, 'R');
    if (!hasBasis(value) && !references(value, 'D').length) throw new Error('本端需要原始资料编号、口述依据或明确的补充决定');
    const sources = withResources(info, ids).map(item => {
      if (verify) sourceBytes(root, dir, info, item);
      return { id: item.id, name: item.name, sha256: item.sha256, usage: usage.get(item.id) ?? '关联资源' };
    });
    const decisionsUsed = decisionIds.map(id => {
      if (!decisions.has(id)) throw new Error(`未定义的业务决定：${id}`);
      return [id, digest(decisions.get(id))];
    });
    const scope = digest(encode([value, sources, decisionsUsed, marker.baseline === 'oral' ? marker.revision : null]));
    return { ...marker, scope, read: value, sources, decisions: decisionIds };
  }
  return { info, validate, hasBasis, select };
}

export function cardSources(root, dir, role, verify = true) {
  if (!existsSync(dir)) return;
  const card = read(dir, 'task.md');
  const index = sourceIndex(root, dir, card);
  if (!index) return;
  const entries = [...card.matchAll(/^Read: (frontend|backend) (\S.*)$/gm)].filter(match => match[1] === role);
  if (entries.length !== 1) throw new Error(`任务卡需要唯一的 Read: ${role} <资料与决定>`);
  const value = entries[0][2];
  return index.select(value, references(value, 'D'), verify);
}

export function sources(workspace, dir, options) {
  const root = realpathSync(workspace);
  const actions = ['input', 'read', 'materialize', 'check', 'diff'].filter(name => options[name] !== undefined);
  if (actions.length > 1 || (options.input && options.baseline) || (!options.input && (options.apply || options['include-ignored'])) ||
      (options['if-revision'] && !options.apply)) throw new Error('请分开采集、读取、还原、校验和比较资料');
  if (options.input) return capture(root, dir, options);
  if (options.baseline !== undefined && !version.test(options.baseline)) throw new Error('请指定资料版本 vN');
  const marker = options.baseline ? { baseline: options.baseline } : sourceMarker(read(dir, 'shared.md') ?? read(dir, 'task.md'));
  if (!marker) throw new Error('未采用来源，先用 --input 预览，或用 --baseline vN 指定历史版本');
  const info = baselineInfo(root, dir, marker);
  if (options.diff) return sourceDiff(root, dir, info);
  const id = options.read ?? options.materialize?.[0];
  if (id !== undefined) {
    const item = info.files.find(entry => entry.id === id);
    if (!item) throw new Error(`基线中没有资料 ${id}`);
    if (options.read) {
      const bytes = sourceBytes(root, dir, info, item);
      if (!isUtf8(bytes) || bytes.includes(0)) throw new Error('不是 UTF-8 文本，请用 --materialize');
      return { baseline: info.baseline, ...item, content: bytes.toString() };
    }
    const parent = safePath(root, '.matt/private/materialized', { directory: true });
    mkdirSync(parent, { recursive: true });
    const folder = mkdtempSync(join(parent, 'source-'));
    try {
      for (const entry of withResources(info, options.materialize)) {
        const path = safePath(folder, entry.name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, sourceBytes(root, dir, info, entry), { flag: 'wx' });
        chmodSync(path, 0o400);
      }
      return { baseline: info.baseline, id, folder, path: join(folder, item.name) };
    } catch (error) { rmSync(folder, { recursive: true }); throw error; }
  }
  if (options.check) for (const item of info.files) sourceBytes(root, dir, info, item);
  return { ...info, verified: Boolean(options.check) };
}
