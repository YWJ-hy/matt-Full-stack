import { spawnSync } from 'node:child_process';
import { systemEnv } from './system-env.mjs';
import { issueSettings } from './workflow.mjs';
import { managedLabels, progressComment, summaryPayload } from './issue-summary.mjs';

const validId = value => Number.isSafeInteger(value) && value > 0;
const tag = token => `<!-- matt:requirement ${token} -->`;

function github(method, endpoint, payload, paginate) {
  const args = ['api', '--hostname', 'github.com', '--method', method, endpoint];
  if (paginate) args.push('--paginate', '--slurp');
  if (payload) args.push('--input', '-');
  const env = { ...systemEnv(), GH_PROMPT_DISABLED: '1', NoDefaultCurrentDirectoryInExePath: '1' };
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_CONFIG_DIR']) if (process.env[name]) env[name] = process.env[name];
  const result = spawnSync('gh', args, { env, input: JSON.stringify(payload), encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error?.code === 'ENOENT') throw new Error('未找到 GitHub CLI gh；本地交付不受影响');
  if (result.status !== 0) throw new Error(`GitHub ${method} 未确认，请核对 gh 登录、权限及远端结果；勿盲目重发`);
  try { return JSON.parse(result.stdout); }
  catch { throw new Error('GitHub 回执格式异常，请核对远端结果'); }
}

function metadata(token, progress) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(token)) throw new Error('无效需求跟踪标识');
  const { phase, total, delivered, passed, notRun, pending, scenes, integration = [] } = progress;
  const title = `REQ-${token.slice(0, 8).toUpperCase()}`;
  const body = [tag(token), `状态：${phase}`, `任务端交付：${delivered}/${total}`, `组合验收通过：${passed}/${total}`,
    `E2E 未执行：${notRun}`, `登记遗留项：${pending.length}`];
  if (scenes.length) body.push(`场景相关任务全部通过：${scenes.filter(scene => scene.passed).length}/${scenes.length}`);
  if (integration.length) body.push(`已登记联调用例真实通过：${integration.filter(item => item.result === 'real').length}/${integration.length}`);
  return { title, body: body.join('\n\n') };
}

export function syncIssue(settings, record, records, progress, options, request = github) {
  const { enabled, repository, checkDependenciesOnDelivery, syncMode, progressComments } = issueSettings(settings);
  const summary = syncMode === 'summary';
  if (!enabled) throw new Error('未启用 GitHub Issues');
  const { apply, close, repo } = options;
  if ((apply || repo !== undefined) && repo?.toLowerCase() !== repository) throw new Error('写入时须用 --repo 确认已配置的工单仓 owner/repo');
  if (record.issue && record.issue.repository !== repository) throw new Error('原工单属于其他仓库，不自动迁移');
  if (close && (!record.issue || progress.phase !== '已验收')) throw new Error('只可单独关闭已绑定、当前已验收且无遗留事项的需求');
  const anonymous = metadata(record.token, progress);
  const base = `repos/${repository}`;
  const endpoint = `${base}/issues`;
  const list = path => {
    const pages = request('GET', path, undefined, true);
    if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) throw new Error('无法完整读取 GitHub 分页');
    return pages.flat();
  };
  const project = request('GET', base);
  if (project?.full_name?.toLowerCase() !== repository || project.private !== true || project.visibility !== 'private' ||
      !project.has_issues || project.archived || project.disabled) throw new Error('请核对目标名称，仅允许启用 Issues 的可用私有仓库');
  const actor = request('GET', 'user');
  if (!validId(actor?.id)) throw new Error('无法确认 GitHub 登录身份');
  const details = summary && options.details ? { ...options.details } : undefined;
  if (summary && !details) throw new Error('缺少可同步的需求摘要');
  if (summary && options.database) details.database = options.database(list, endpoint);
  const payload = summary ? summaryPayload(tag(record.token), progress, details) : anonymous;
  const labels = issue => (issue?.labels ?? []).map(item => item.name ?? item);
  const sameRepo = issue => issue?.repository_url?.toLowerCase() === `https://api.github.com/${base}`;
  function validate(issue, token, binding) {
    if (!sameRepo(issue) || issue.pull_request || labels(issue).includes('db-change') || !validId(issue.number) || !validId(issue.id) ||
        !['open', 'closed'].includes(issue.state) || issue.user?.id !== actor.id || !issue.body?.startsWith(tag(token) + '\n') ||
        binding && (issue.number !== binding.number || issue.id !== binding.id)) {
      throw new Error('工单仓、编号、作者或跟踪标识不符，拒绝写入');
    }
    return issue;
  }
  function bound(item) {
    if (item.issue.repository !== repository || !validId(item.issue.number)) throw new Error('请核对原工单绑定');
    return validate(request('GET', `${endpoint}/${item.issue.number}`), item.token, item.issue);
  }
  let current;
  if (record.issue) current = bound(record);
  else {
    const matches = list(`${endpoint}?state=all&per_page=100`).filter(item => !item.pull_request &&
      (item.title === anonymous.title || item.body?.includes(tag(record.token))));
    if (matches.length > 1) throw new Error('存在多个候选工单，请人工核对，不能重复创建');
    if (matches.length) {
      const match = validate(matches[0], record.token);
      current = bound({ token: record.token, issue: { repository, number: match.number, id: match.id } });
    }
  }
  const relations = (direction) => current ? list(`${endpoint}/${current.number}/dependencies/${direction}?per_page=100`) : [];
  const upstream = relations('blocked_by');
  const blocking = checkDependenciesOnDelivery ? relations('blocking').filter(item => sameRepo(item) && item.state === 'open' && validId(item.number)).map(item => item.number) : [];
  const missing = [], add = [];
  for (const id of progress.waitingFor) {
    const source = records.find(item => item.id === id);
    if (source?.issue?.repository !== repository) { missing.push(id); continue; }
    const issue = bound(source);
    if (issue.state === 'open' && !upstream.some(item => item.id === issue.id)) add.push(issue);
  }
  if (close && upstream.some(item => item.state !== 'closed')) throw new Error('仍有未关闭的上游工单，请核对阻塞关系');
  const titleChanged = summary && current && current.title !== payload.title;
  if (titleChanged && current.title !== (record.issue?.title ?? anonymous.title)) throw new Error('工单标题已被修改，请先核对');
  const originalLabels = labels(current);
  const labelsChanged = summary && (payload.labels.some(name => !originalLabels.includes(name)) ||
    originalLabels.some(name => managedLabels.includes(name) && !payload.labels.includes(name)));
  const action = !current ? 'create' : current.state === 'closed' ? 'closed' : close ? 'close' :
    current.body !== payload.body || titleChanged || labelsChanged ? 'update' : 'unchanged';
  if (current && current.state === 'closed' && progress.phase !== '已验收') throw new Error('原工单已关闭但本地未验收，请核对，不自动重开');
  if (current && action !== 'closed' && record.issue?.body && record.issue.body !== current.body && current.body !== payload.body) {
    throw new Error('远端受管正文已被修改，请先核对，不能覆盖');
  }
  if (current && !record.issue && current.body !== payload.body) throw new Error('候选工单正文与本地不一致，请核对原回执，勿重复创建');
  const comment = progressComments && current && current.state === 'open' && record.issue?.body !== payload.body && record.issue
    ? progressComment(record, payload, details) : undefined;
  const comments = progressComments ? [...(record.issue?.comments ?? []), ...(comment ? [comment] : [])] : [];
  const related = summary ? (details.database ?? []).filter(item => item.number && item.author === actor.id) : [];
  let binding;
  if (apply) {
    options.beforeWrite?.();
    if ((labelsChanged || related.length) && action !== 'closed') {
      const existing = list(`${base}/labels?per_page=100`).map(item => item.name);
      const needed = new Set([...payload.labels, ...related.map(item => `status:${item.status}`)]);
      for (const name of [...needed].filter(name => !existing.includes(name))) {
        const color = name === 'bug' || name === 'status:blocked' ? 'd73a4a' : name.startsWith('status:') ? '0e8a16' : '1d76db';
        try { request('POST', `${base}/labels`, { name, color }); }
        catch (error) { if (!list(`${base}/labels?per_page=100`).some(item => item.name === name)) throw error; }
      }
    }
    if (!current) current = validate(request('POST', endpoint, payload), record.token);
    else if (action === 'update' || action === 'close') {
      const change = { body: payload.body, ...(close && { state: 'closed' }) };
      if (titleChanged) change.title = payload.title;
      if (labelsChanged) change.labels = [...originalLabels.filter(name => !managedLabels.includes(name)), ...payload.labels];
      current = validate(request('PATCH', `${endpoint}/${current.number}`, change), record.token, current);
    }
    if (current.body !== payload.body || current.state !== (close || action === 'closed' ? 'closed' : 'open')) throw new Error('工单写入回执不符，请核对远端');
    binding = { repository, number: current.number, id: current.id, body: payload.body, ...(summary && { title: payload.title }) };
    if (comments.length) binding.comments = comments;
    options.saveBinding?.(binding);
    if (summary && (current.title !== payload.title || payload.labels.some(name => !labels(current).includes(name)))) throw new Error('请核对工单标题和标签权限');
    for (const item of related) {
      const path = `${endpoint}/${item.number}`;
      const registry = request('GET', path);
      const raw = /^DB-CHANGE\/2\r?\n\s*```json\r?\n([\s\S]*?)\r?\n```$/.exec(registry.body?.trim());
      const info = raw && JSON.parse(raw[1]);
      if (registry.number !== item.number || registry.user?.id !== actor.id || registry.pull_request || !labels(registry).includes('db-change') ||
          registry.html_url?.toLowerCase() !== `https://github.com/${repository}/issues/${item.number}` ||
          info?.database !== item.database || info?.task !== item.task) throw new Error('改库登记已变化，请复核');
      const keep = labels(registry).filter(name => !name.startsWith('status:') || !managedLabels.includes(name));
      const desired = `status:${item.status}`;
      if (!labels(registry).includes(desired) || keep.length + 1 !== labels(registry).length) {
        request('PATCH', path, { labels: [...keep, desired] });
      }
      const body = `关联需求 #${current.number}`;
      if (!list(`${path}/comments?per_page=100`).some(row => row.user?.id === actor.id && row.body === body)) {
        request('POST', `${path}/comments`, { body });
      }
    }
    if (comments.length && progressComments) {
      const path = `${endpoint}/${current.number}/comments`;
      const previous = list(`${path}?per_page=100`);
      for (const body of new Set(comments)) {
        if (!previous.some(item => item.user?.id === actor.id && item.body === body)) {
          const reply = request('POST', path, { body });
          if (reply?.body !== body || reply.user?.id !== actor.id) throw new Error('进度评论回执不符，请核对远端');
        }
      }
      delete binding.comments;
    }
    for (const source of add) request('POST', `${endpoint}/${current.number}/dependencies/blocked_by`, { issue_id: source.id });
    if (add.length) {
      const linked = relations('blocked_by');
      if (add.some(source => !linked.some(item => item.id === source.id))) throw new Error('依赖登记未确认，请重新预览核对');
    }
  }
  return { repository, action, applied: !!apply, payload, number: current?.number ?? null, blocking,
    addBlockedBy: add.map(issue => issue.number), unlinkedRequirements: missing,
    ...(progressComments && { comments }), ...(summary && { relatedDatabase: related.map(({ number, status }) => ({ number, status })) }),
    ...(apply && { binding }) };
}
