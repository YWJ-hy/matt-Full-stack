import { readFileSync } from 'node:fs';
import { databaseAlias } from './config.mjs';
import { checkEntity, checkObjects, sameChangeScope, tableScope } from './scopes.mjs';

const label = 'db-change';
const results = ['applied', 'reused', 'withdrawn'];
const hasText = value => typeof value === 'string' && value.trim().length > 0;
const validId = value => Number.isSafeInteger(value) && value > 0;

function change(record) {
  if (!hasText(record?.task) || !hasText(record.summary)) throw new Error('请填写 task 和 summary');
  const objects = checkObjects(record.objects);
  const entities = record.entities === undefined ? [] : record.entities;
  if (!Array.isArray(entities) || (record.entity !== undefined && record.entities !== undefined)) {
    throw new Error('建一张表填 entity，建多张表可填 entities 数组');
  }
  const names = record.entity === undefined ? entities : [record.entity];
  return { task: record.task.trim(), summary: record.summary.trim(), objects,
    entities: [...new Set(names.map(name => checkEntity(name, objects)))].sort() };
}

function body(record) {
  return `DB-CHANGE/2\n\n\`\`\`json\n${JSON.stringify(record, null, 2)}\n\`\`\``;
}

function fromFile(path, database) {
  const input = JSON.parse(readFileSync(path, 'utf8'));
  if (!input || Object.keys(input).some(key => !['task', 'summary', 'objects', 'entity', 'entities'].includes(key))) {
    throw new Error('登记文件只接受 task、summary、objects 和可选的 entity 或 entities');
  }
  return { database, ...change(input) };
}

function title(record) {
  return `[${record.database}] ${record.task} · ${record.summary}`.replace(/\s+/g, ' ').slice(0, 240);
}

function readIssue(issue, config) {
  if (!validId(issue.number) || issue.html_url?.toLowerCase() !== `${config.repositoryUrl}/issues/${issue.number}`.toLowerCase() ||
      !validId(issue.user?.id) || !['open', 'closed'].includes(issue.state) || !issue.labels?.some(item => item.name === label)) {
    throw new Error(`请核对登记 Issue 的仓库、编号、作者、状态和 ${label} 标签`);
  }
  try {
    const match = /^DB-CHANGE\/2\r?\n\s*```json\r?\n([\s\S]*?)\r?\n```$/.exec(issue.body?.trim());
    if (!match) throw new Error('缺少 DB-CHANGE/2 登记正文');
    const record = JSON.parse(match[1]);
    const database = databaseAlias(record.database);
    if (database !== config.database) return null;
    const claim = { number: issue.number, url: issue.html_url, author: issue.user.login, authorId: issue.user.id,
      database, ...change(record), state: issue.state };
    if (issue.state === 'closed' ? !results.includes(record.result) : record.result !== undefined) {
      throw new Error('Issue 开关状态和 result 不一致，请原登记人核对并恢复');
    }
    return { ...claim, result: record.result };
  } catch (error) { throw new Error(`请核实 ${issue.html_url}：${error.message}`); }
}

function rows(pages) {
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) throw new Error('需要完整的 GitHub API 分页数组');
  return pages.flat();
}

export function taskIssues(pages, config) {
  const claims = rows(pages).filter(issue => !issue.pull_request).map(issue => readIssue(issue, config)).filter(Boolean);
  if (new Set(claims.map(claim => claim.number)).size !== claims.length) throw new Error('分页中有重复 Issue，请重新读取');
  return claims.sort((a, b) => a.number - b.number);
}

function byNumber(claims, number) {
  const self = claims.find(claim => String(claim.number) === number);
  if (!self) throw new Error(`本开发库未读到登记 Issue #${number}，请核对仓库、库别名、标签和分页`);
  return self;
}

export function checkIssues(claims, command, args) {
  let self, objects, entities = [];
  if (command === 'status' && args.length === 1) {
    self = byNumber(claims, args[0]);
    if (self.result) return { status: 'released', claim: self };
    ({ objects, entities } = self);
  } else if (command === 'scan') {
    objects = checkObjects(args);
  } else if (command === 'scan-create' && args.length > 1) {
    objects = checkObjects(args.slice(1));
    entities = [checkEntity(args[0], objects)];
  } else throw new Error('用法：scan <对象...>、scan-create <业务实体> <对象...> 或 status <Issue编号>');

  const others = claims.filter(claim => claim !== self);
  const overlaps = claim => sameChangeScope(claim, { objects }) || claim.entities.some(name => entities.includes(name));
  const matches = others.filter(claim => !claim.result && overlaps(claim));
  const history = others.filter(claim => ['applied', 'reused'].includes(claim.result) && overlaps(claim));
  const review = entities.length ? { reviewCandidates: others.filter(claim => claim.result !== 'withdrawn' &&
    tableScope(claim.objects) && !matches.includes(claim)) } : {};
  if (!self) return { status: matches.length ? 'overlap' : 'clear', conflicts: matches, history, ...review };
  const duplicates = others.filter(claim => !claim.result && claim.task === self.task);
  const conflicts = matches.filter(claim => claim.number < self.number);
  const queuedBehind = matches.filter(claim => claim.number > self.number);
  const status = duplicates.length ? 'duplicate' : conflicts.length ? 'waiting' : 'first';
  return { status, claim: self, conflicts, queuedBehind, duplicates, history, ...review };
}

export function githubIssues(config, operation, args, callGh) {
  const endpoint = `repos${new URL(config.repositoryUrl).pathname}`;
  const api = (...options) => JSON.parse(callGh(['api', '--hostname', 'github.com', ...options]));
  if (config.path.endsWith('workflow.json')) {
    const project = api(endpoint);
    if (project?.full_name?.toLowerCase() !== endpoint.slice(6) || project.private !== true || project.visibility !== 'private' ||
        !project.has_issues || project.archived || project.disabled) throw new Error('请核对目标名称，仅允许启用 Issues 的可用私有仓库');
  }
  const write = (method, path, data) => JSON.parse(callGh(['api', '--hostname', 'github.com', '--method', method, path, '--input', '-'], JSON.stringify(data)));
  const pages = path => api('--paginate', '--slurp', path);
  const list = () => taskIssues(pages(`${endpoint}/issues?labels=${label}&state=all&sort=created&direction=asc&per_page=100`), config);
  const claims = list();
  function ownedIssue(number) {
    const listed = byNumber(claims, number);
    const current = readIssue(api(`${endpoint}/issues/${listed.number}`), config);
    if (current?.number !== listed.number || current.task !== listed.task || current.authorId !== api('user').id) {
      throw new Error(`请核对当前任务并由原登记人 ${listed.author} 更新 ${listed.url}`);
    }
    return current;
  }
  function registerLabel() {
    const exists = () => rows(pages(`${endpoint}/labels?per_page=100`)).some(item => item.name === label);
    if (exists()) return;
    try { write('POST', `${endpoint}/labels`, { name: label, color: '1d76db', description: '开发数据库变更' }); }
    catch (error) { if (!exists()) throw error; } // Another task may have just created it.
  }
  function recheck(claim) {
    // GitHub may return the new issue before the paginated list reflects its creation or revision.
    let snapshot = list();
    const visible = () => snapshot.some(row => row.number === claim.number && row.authorId === claim.authorId &&
      JSON.stringify(change(row)) === JSON.stringify(change(claim)));
    for (let retry = 0; !visible() && retry < 2; retry++) snapshot = list();
    if (!visible()) {
      throw new Error(`GitHub 已返回 ${claim.url}，列表尚未读到本版登记。保留该编号，稍后按原单复查。`);
    }
    const status = checkIssues(snapshot, 'status', [String(claim.number)]);
    if (!status.claim.result) {
      const related = [...new Set([...status.conflicts, ...status.queuedBehind, ...status.duplicates].map(row => row.number))];
      if (related.length) {
        const text = `关联改库任务 ${related.map(number => `#${number}`).join('、')}。请核对改动范围、目标定义与执行人。`;
        const comments = `${endpoint}/issues/${claim.number}/comments`;
        if (!rows(pages(comments + '?per_page=100')).some(comment => comment.user?.id === claim.authorId && comment.body === text)) {
          write('POST', comments, { body: text });
        }
      }
    }
    return status;
  }
  if (operation === 'register' && args.length === 1) {
    const record = fromFile(args[0], config.database);
    const author = api('user');
    if (!validId(author.id)) throw new Error('无法核对当前 GitHub 账号');
    const previous = claims.filter(claim => claim.task === record.task);
    const open = previous.filter(claim => !claim.result);
    if (open.length > 1) throw new Error(`任务 ${record.task} 已有多个开放 Issue，请按编号复核：${open.map(row => row.url).join(' ')}`);
    const existing = open[0] ?? previous.at(-1);
    if (existing) {
      if (existing.authorId !== author.id || JSON.stringify(change(existing)) !== JSON.stringify(change(record))) {
        throw new Error(`同一任务已有登记，请核对原账号和变更范围：${existing.url}`);
      }
      return recheck(existing);
    }
    registerLabel();
    const issue = write('POST', `${endpoint}/issues`, { labels: [label], title: title(record), body: body(record) });
    let claim;
    try { claim = readIssue(issue, config); }
    catch (error) { throw new Error(`GitHub 已返回 ${issue.html_url}，先核实此单及标签权限再重试。${error.message}`); }
    if (!claim || claim.authorId !== author.id) throw new Error(`请核对新登记 ${issue.html_url}`);
    return recheck(claim);
  }
  if (operation === 'revise' && args.length === 2) {
    const claim = ownedIssue(args[0]);
    const record = fromFile(args[1], config.database);
    if (claim.result || claim.task !== record.task) throw new Error(`请修订同一开放任务：${claim.url}`);
    if (JSON.stringify(change(claim)) !== JSON.stringify(change(record))) {
      write('PATCH', `${endpoint}/issues/${claim.number}`, { title: title(record), body: body(record) });
    }
    return recheck({ ...claim, ...record });
  }
  if (operation === 'finish' && args.length === 2 && results.includes(args[1])) {
    const [number, result] = args;
    const claim = ownedIssue(number);
    if (claim.result && claim.result !== result) throw new Error(`已结束，原结果为 ${claim.result}：${claim.url}`);
    if (claim.result) return { status: 'closed', claim };
    const record = { database: claim.database, ...change(claim), result };
    // Persist the outcome and close in the same request so an interrupted run can be recovered by number.
    const updated = readIssue(write('PATCH', `${endpoint}/issues/${number}`, { body: body(record), state: 'closed' }), config);
    if (updated?.number !== claim.number || updated.result !== result) throw new Error(`请核对结束结果：${claim.url}`);
    return { status: 'closed', claim: updated };
  }
  if (['register', 'revise', 'finish'].includes(operation)) throw new Error('用法：register <登记JSON文件>、revise <Issue编号> <登记JSON文件> 或 finish <Issue编号> <applied|reused|withdrawn>');
  return checkIssues(claims, operation, args);
}
