import { digest, read } from './workspace-files.mjs';

const types = { requirement: '功能需求', bug: '缺陷修复', improvement: '优化' };
const states = { approved: '待开工', claimed: '已认领，待开工', sent: '已派单，待开工', accepted: '已接单，待开工', working: '开发中', held: '已暂停', delivered: '已交付', canceled: '已取消' };
const results = { passed: '通过', failed: '失败', stale: '待复验', 'not-run': '未执行', unverified: '待核实', unrecorded: '待验收' };
const nextSteps = { pending: '确认分工并开工', developing: '继续开发、自测和审查', blocked: '核实阻塞原因，满足恢复条件后继续',
  approval: '等待用户确认开发库变更', testing: '核实联调与验收结果', rework: '修复问题并重新验证', done: '已完成', canceled: '已取消' };
export const managedLabels = [...Object.keys(types), ...Object.keys(nextSteps).map(state => `status:${state}`)];

export function issueText(value, limit = 300) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit ||
      /[\x00-\x1f<>`@\\]|:\/\/|\]\(|\b(?:gh[pousr]_|github_pat_|bearer\s|password\s*[:=]|token\s*[:=]|(?:alter|drop|create)\s+table|insert\s+into|select\s+.+\s+from)|(?:^|\s)\/(?:home|users|tmp|var)\//i.test(value)) {
    throw new Error('请提供简短、可供工单仓成员阅读的单行业务摘要，去掉链接、路径、SQL、凭据和个人信息');
  }
  return value.trim().replaceAll('|', '｜');
}

export function issueDetails(document, report, events) {
  const text = read(document.dir, 'shared.md') ?? read(document.dir, 'task.md') ?? '';
  const fields = name => [...text.matchAll(new RegExp(`^Issue-${name}:[ \\t]*(.*)$`, 'gm'))].map(match => match[1].trim());
  function field(name) {
    const values = fields(name);
    if (values.length > 1) throw new Error(`重复的 Issue-${name}`);
    return values[0];
  }
  const type = field('Type') ?? 'requirement';
  if (!Object.hasOwn(types, type)) throw new Error('Issue-Type 需要 requirement、bug 或 improvement');
  const title = field('Title');
  if (!title) throw new Error('请在需求根 shared.md 或 task.md 填写可外发的 Issue-Title');
  const description = field('Summary');
  const features = fields('Feature').map(value => {
    const [scene, name, extra] = value.split('|').map(item => item.trim());
    if (!scene || extra !== undefined) throw new Error('Issue-Feature 使用 场景ID | 功能名称');
    return { name: issueText(name), passed: report.progress.scenes.some(item => item.scene === scene && item.passed) };
  });
  const rows = report.tasks.map(task => {
    const history = events.filter(event => event.key === task.key);
    const last = history.findLast(event => event['issue-summary'] || ['approve', 'hold', 'cancel', 'design-hold', 'design-answer'].includes(event.command));
    const update = last?.['issue-summary'];
    const role = task.key.startsWith('frontend/') ? '前端' : '后端';
    const number = /^(?:task|t)(\d+)(?:[-_].*)?$/i.exec(task.key.split('/')[2] ?? '')?.[1];
    return { role: number ? `${role} T${number}` : role, state: states[task.implementation], result: results[task.acceptance],
      update: update ? issueText(update) : '', rework: task.implementation === 'held' && last?.reason === 'rework' };
  });
  return { title: issueText(title, 120), type, description: description ? issueText(description) : '', rows, features };
}

function status(phase, details) {
  if (phase === '已取消') return 'canceled';
  if (details.database?.some(item => item.status === 'approval')) return 'approval';
  if (details.rows.some(row => row.rework) || phase.includes('失败')) return 'rework';
  if (/阻|依赖|核对|遗留/.test(phase) || details.database?.some(item => item.status === 'blocked')) return 'blocked';
  if (details.database?.some(item => item.status === 'developing')) return 'developing';
  if (phase === '已验收') return 'done';
  if (/验收|交付，|复验|联调|核实/.test(phase)) return 'testing';
  return details.rows.some(row => ['开发中', '已交付'].includes(row.state)) ? 'developing' : 'pending';
}

export function summaryPayload(marker, progress, details) {
  const { title, description, type, rows, features, database = [] } = details;
  const state = status(progress.phase, details);
  const lines = [marker, '', `**${progress.phase}** · ${nextSteps[state]}`, '', description];
  if (features.length) lines.push('', '## 功能验收', ...features.map(item => `- [${item.passed ? 'x' : ' '}] ${item.name}`));
  if (rows.length) {
    lines.push('', '## 分工与进展', '| 责任端 | 开发 | 验收 | 进展、阻塞与下一步 |', '|---|---|---|---|',
      ...rows.map(row => `| ${row.role} | ${row.state} | ${row.result} | ${row.update || '—'} |`));
  }
  if (database.length) lines.push('', '## 数据库变更', ...database.map(item => `- ${item.number ? `#${item.number}` : '开发库'} · ${item.result}`));
  lines.push('', '## 交付与验收', `已交付 ${progress.delivered}/${progress.total} 个责任端任务，组合验收通过 ${progress.passed}/${progress.total}，待处理事项 ${progress.pending.length} 项。`);
  if (progress.scenes.length) lines.push(`- 关联任务全部通过的场景 ${progress.scenes.filter(scene => scene.passed).length}/${progress.scenes.length}`);
  if (progress.integration.length) lines.push(`- 真实联调通过 ${progress.integration.filter(item => item.result === 'real').length}/${progress.integration.length}`);
  if (progress.notRun) lines.push(`- ${progress.notRun} 个任务未执行 E2E`);
  return { title: `【${types[type]}】${title}`, body: lines.join('\n').trimEnd(), labels: [type, `status:${state}`] };
}

export function progressComment(record, payload, details) {
  const key = digest(JSON.stringify([record.token, record.versions, payload]));
  const marker = `<!-- matt:event ${key} -->`;
  const lines = details.rows.map(row => `- ${row.role} · ${row.state} · ${row.result}${row.update ? ` · ${row.update}` : ''}`);
  for (const item of details.database ?? []) lines.push(`- 开发库${item.number ? ` #${item.number}` : ''} · ${item.result}`);
  return [marker, `**${record.phase}**`, ...lines].join('\n');
}
