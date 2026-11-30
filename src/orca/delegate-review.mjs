import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { digest, encode, json, safePath, write } from './files.mjs';
import { botRoot, checkBotHome, configuration, loadState, samePath } from './plan.mjs';

// Original needs and draft specs can be delegated before implementation approval.
export function delegateReview({ root, client, role, request, subject, bodyFile, chat = 'new', homes = botRoot(), cwd = process.cwd() }) {
  if (!['architect', 'quality'].includes(role)) throw new Error('评审前委派使用 --to architect 或 --to quality');
  if (![request, subject, bodyFile, chat].every(value => typeof value === 'string' && value.trim())) {
    throw new Error('需要 --request <稳定请求标识>、--subject <主题>、--body-file <正文路径> 和有效的聊天目标');
  }
  root = realpathSync(root);
  const file = resolve(cwd, bodyFile);
  const body = readFileSync(file, 'utf8');
  if (!body.trim()) throw new Error('请填写委派正文');
  const { config } = configuration(root);
  const { bots: bindings } = loadState(root, config);
  const { bots } = client.run(['bot', 'list']);
  const local = bots.filter(bot => !bot.server);
  const callers = local.filter(bot => bot.self);
  if (callers.length !== 1 || callers[0].name.toLowerCase() !== config.bots.matt || !bindings.matt || callers[0].id !== bindings.matt.id) {
    throw new Error('派发受阻，请从本项目已绑定的 Matt bot 会话委派');
  }
  const target = `bot:${config.bots[role]}`;
  const targets = local.filter(bot => bot.name.toLowerCase() === config.bots[role]);
  if (targets.length !== 1 || !bindings[role] || targets[0].id !== bindings[role].id || targets[0].paused) {
    throw new Error(`派发受阻，请核对 ${target} 的本机绑定和暂停状态`);
  }
  for (const boundRole of ['matt', role]) {
    const binding = bindings[boundRole];
    const checked = checkBotHome({ root, projectId: config.projectId, role: boundRole, botId: binding.id, home: binding.home, homes, bound: true });
    if (boundRole === 'matt' && !samePath(realpathSync(cwd), checked.home)) throw new Error(`派发受阻，请从 Matt 的 bot home ${checked.home} 执行委派`);
  }

  const name = `.matt/private/review-requests/${role}-${digest(request)}.json`;
  const path = safePath(root, name);
  const pending = { request, target, botId: targets[0].id, subject, chat, bodyHash: digest(body), status: 'unknown' };
  const before = encode(pending);
  mkdirSync(dirname(path), { recursive: true });
  // Reserve before sending. A concurrent call, process crash or lost receipt must not open a second chat.
  try { writeFileSync(path, before, { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const saved = json(root, name);
    if (saved.bodyHash !== pending.bodyHash || saved.subject !== subject || saved.chat !== chat || saved.botId !== pending.botId) {
      throw new Error(`请求标识已用于不同的委派，请核对 ${path}`);
    }
    if (saved.status === 'sent' && saved.messageId) return saved;
    throw new Error(`原委派送达待核对，请查 ${target} 的聊天和 Orca 回执。记录在 ${path}`);
  }
  try {
    const receipt = client.run(['orchestration', 'send', '--to', `bot:${pending.botId}`, '--chat', chat, '--type', 'question', '--subject', subject, '--body-file', file]);
    if (typeof receipt.messageId !== 'string' || !receipt.messageId.trim()) throw new Error('缺少 Orca 消息 ID');
    const sent = { ...pending, status: 'sent', messageId: receipt.messageId };
    if (receipt.warnings?.length) sent.warnings = receipt.warnings;
    if (receipt.next) sent.next = receipt.next;
    write(root, name, encode(sent), before);
    return sent;
  } catch (error) {
    throw new Error(`派发受阻，${target} 的送达结果待核对。保留原请求 ${request} 和正文。${error.message}`);
  }
}
