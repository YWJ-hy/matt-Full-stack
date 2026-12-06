import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { readRegistryConfig, repositoryRoot } from './config.mjs';
import { checkIssues, githubIssues, taskIssues } from './issues.mjs';
import { checkEntity, checkObjects, sameChangeScope, tableScope } from './scopes.mjs';

// Offline reader for exported DB-CHANGE/1 comments when moving off a shared issue.

const validId = value => Number.isSafeInteger(value) && value > 0;
const hasText = value => typeof value === 'string' && value.trim().length > 0;

function readClaims(pages) {
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) {
    throw new Error('需要 GitHub 评论分页数组（gh api --paginate --slurp）');
  }
  const claims = new Map();
  for (const comment of pages.flat().sort((a, b) => a.id - b.id)) {
    if (typeof comment.body !== 'string') throw new Error('缺少评论正文');
    const [marker, ...lines] = comment.body.trim().split(/\r?\n/);
    if (!marker.startsWith('DB-CHANGE/')) continue;
    try {
      if (marker !== 'DB-CHANGE/1' || !validId(comment.id) || !validId(comment.user?.id)) throw new Error('无法识别协议或作者');
      const record = JSON.parse(lines.join('\n'));
      if (Object.hasOwn(record, 'release')) {
        if (!validId(record.release) || !['applied', 'reused', 'withdrawn'].includes(record.result)) throw new Error('结束记录无效');
        const claim = claims.get(record.release);
        if (claim?.authorId === comment.user.id) claim.result ??= record.result;
      } else {
        if (!hasText(record.task) || !hasText(record.summary)) throw new Error('缺少任务或变更摘要');
        const objects = checkObjects(record.objects);
        claims.set(comment.id, {
          id: comment.id, url: comment.html_url, author: comment.user.login, authorId: comment.user.id,
          task: record.task, summary: record.summary, objects, entity: checkEntity(record.entity, objects),
        });
      }
    } catch (error) {
      throw new Error(`请核实登记 ${comment.html_url ?? comment.id}：${error.message}`);
    }
  }
  return claims;
}

function check(claims, command, args) {
  let self;
  let objects;
  let entity;
  if (command === 'scan-create') {
    objects = checkObjects(args.slice(1));
    entity = checkEntity(args[0], objects);
  } else if (command === 'scan') {
    objects = checkObjects(args);
  } else if (command === 'status' && args.length === 1) {
    self = claims.get(Number(args[0]));
    if (!self) throw new Error('未读到指定登记，请核对 Issue、评论 ID 和分页');
    if (self.result) return { status: 'released', claim: self };
    objects = self.objects;
    entity = self.entity;
  } else {
    throw new Error('用法：check.mjs scan <对象...>、scan-create <业务实体> <对象...> 或 status <评论ID>');
  }
  const others = [...claims.values()].filter(claim => claim.id !== self?.id);
  const activeMatch = claim => !claim.result && sameChangeScope(claim, { objects, entity });
  const matches = others.filter(activeMatch);
  // Include completed and legacy table-level records for a human comparison of aliases and row meaning.
  const review = entity ? { reviewCandidates: others.filter(claim => claim.result !== 'withdrawn' &&
    tableScope(claim.objects) && !activeMatch(claim)) } : {};
  if (!self) return { status: matches.length ? 'overlap' : 'clear', conflicts: matches, ...review };
  const conflicts = matches.filter(claim => claim.id < self.id);
  const queuedBehind = matches.filter(claim => claim.id > self.id);
  return { status: conflicts.length ? 'waiting' : 'first', claim: self, conflicts, queuedBehind, ...review };
}

const gh = (args, input) => execFileSync('gh', args, { input, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });

export function run(command, args, callGh = gh) {
  if (['config', 'github', 'snapshot'].includes(command)) {
    if (command === 'config' ? args.length > 1 : args.length < 2) {
      throw new Error('用法：config [业务仓路径]、github <业务仓路径> <scan|scan-create|register|revise|status|finish> ... 或 snapshot <业务仓路径> <scan|scan-create|status> ...');
    }
    const config = readRegistryConfig(repositoryRoot(args[0]));
    if (command === 'config') return config;
    if (!config.enabled) return { status: 'disabled', ...config };
    const result = command === 'github' ? githubIssues(config, args[1], args.slice(2), callGh) :
      checkIssues(taskIssues(JSON.parse(readFileSync(0, 'utf8')), config), args[1], args.slice(2));
    return { repositoryUrl: config.repositoryUrl, database: config.database, ...result };
  }
  return check(readClaims(JSON.parse(readFileSync(0, 'utf8'))), command, args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, ...args] = process.argv.slice(2);
    const result = run(command, args);
    console.log(JSON.stringify(result, null, 2));
    if (['overlap', 'waiting', 'released', 'duplicate'].includes(result.status)) process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
