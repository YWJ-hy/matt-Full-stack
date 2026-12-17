import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { digest, encode, json, safePath, write } from './files.mjs';
import { botRoot, botSession, checkBotHome, roles } from './plan.mjs';
import { requireReviewChoice } from '../../templates/runtime/ux-review.mjs';
import { requireSplit } from '../../templates/runtime/task-split.mjs';
import { specLocation, validDirectoryId } from '../../templates/runtime/task-spec.mjs';
import { requireRoom } from '../../templates/runtime/orca-room.mjs';
import { botRoute, chatTitle } from '../../templates/runtime/orca-chat.mjs';

// Original needs and draft specs can be delegated before implementation approval.
export function delegateReview({ root, client, role, request, requirement, subject, bodyFile, chat, peer = false, homes = botRoot(), cwd = process.cwd() }) {
  if (peer ? !roles.includes(role) : !['quality', 'design'].includes(role)) throw new Error(peer ? '请指定项目内的专业 Bot' : '评审前委派使用 --to quality 或 design，架构师自行调查和建包');
  const design = role === 'design';
  if (design && request !== undefined) throw new Error('设计委派使用 --requirement，不传 --request');
  const choice = design ? requireReviewChoice(realpathSync(root), requirement) : null;
  if (design) request = choice.id;
  if (![request, subject, bodyFile, chat ?? 'new'].every(value => typeof value === 'string' && value.trim())) {
    throw new Error('需要 --request <稳定请求标识>、--subject <主题>、--body-file <正文路径> 和有效的聊天目标');
  }
  root = realpathSync(root);
  const id = design ? requirement : request.split('/')[0];
  const file = realpathSync(resolve(cwd, bodyFile));
  if (validDirectoryId(id)) {
    const { specs } = specLocation(root, id);
    const path = relative(specs, file);
    if (!isAbsolute(path) && path.split(sep)[0] !== '..' && path !== `${id}${sep}task.md`) {
      throw new Error('不得使用规格目录存放通信正文，请改用父目录 .matt/private/messages/ 下的临时文件');
    }
  }
  const body = readFileSync(file, 'utf8');
  if (!body.trim()) throw new Error('请填写委派正文');
  const { config, bindings, local, role: sender } = botSession({ root, client, homes, cwd });
  if (!peer && sender !== 'architect' && !(design && sender === 'frontend' && process.env.ORCA_AGENT_SESSION_ID && choice.origin === `orca_session_id:${process.env.ORCA_AGENT_SESSION_ID}`)) throw new Error('仅架构师或直收设计的前端可以派发评审前委派');
  if (sender === role) throw new Error('无需向自己发信');
  if (peer && (!validDirectoryId(id) || !request.startsWith(`${id}/`) || !request.slice(id.length + 1).trim() || requirement !== undefined)) throw new Error('直接沟通使用 --request <需求ID>/<问题标识>');
  const room = requireRoom(root, id, undefined, sender);
  if (room && (chat !== undefined || (requirement !== undefined && requirement !== room.requirement))) throw new Error('群内委派请沿用本需求话题，省略 --chat');
  chat = room ? room.actor : chat;
  const folder = peer ? `peer-requests/${sender}` : 'review-requests';
  const name = `.matt/private/${folder}/${role}-${digest(design ? requirement : request)}.json`;
  const path = safePath(root, name);
  const bodyHash = digest(body);
  function existing() {
    const saved = json(root, name, null);
    if (!saved) return null;
    if (saved.request !== request || saved.bodyHash !== bodyHash || saved.subject !== subject || chat && saved.chat !== chat || (!design && saved.target.toLowerCase() !== `bot:${config.bots[role]}`)) {
      throw new Error(`请求标识已用于不同的委派，请核对 ${path}${design ? '；设计改版在原负责人聊天续接，不重新派单' : ''}`);
    }
    if (saved.status === 'sent' && saved.messageId || design && saved.status === 'local' && saved.botId === bindings.frontend?.id) return saved;
    throw new Error(`原委派送达待核对，请查 ${saved.target} 的聊天和 Orca 回执。记录在 ${path}`);
  }
  if (design) {
    const saved = existing();
    if (saved) return saved;
  }
  if (!peer && role === 'quality') {
    if (!validDirectoryId(id) || requirement !== undefined && requirement !== id) throw new Error('委派请求与需求 ID 不符');
    requireSplit(root, id, { prepared: true });
  }
  const available = candidate => {
    if (room && !room.members[candidate]) return null;
    const matches = local.filter(bot => bot.name.toLowerCase() === config.bots[candidate]);
    if (matches.length !== 1 || matches[0].paused || matches[0].id !== bindings[candidate]?.id) return null;
    checkBotHome({ root, projectId: config.projectId, role: candidate, botId: matches[0].id, home: bindings[candidate].home, homes, bound: true });
    return matches[0];
  };
  const recipient = design ? available('ux') ?? available('frontend') : available(role);
  const target = `bot:${design ? recipient?.name.toLowerCase() ?? config.bots.frontend : config.bots[role]}`;
  if (!recipient) {
    throw new Error(`派发受阻，请核对 ${target} 的本机绑定和暂停状态`);
  }
  const prior = existing();
  if (prior && prior.botId === recipient.id) return prior;
  if (prior) throw new Error('原收件 Bot 绑定已变化，请核对原请求');
  const route = !room && ['frontend', 'backend', 'quality'].includes(role) ? botRoute(root, id, recipient.id, client) : null;
  chat = route ? route.resolve(null, chat) : chat ?? 'new';
  const title = route && chat === 'new' ? chatTitle(root, id, role) : null;
  const pending = { request, target, botId: recipient.id, subject, chat, bodyHash, status: 'unknown' };
  const before = encode(pending);
  mkdirSync(dirname(path), { recursive: true });
  // Reserve before sending. A concurrent call, process crash or lost receipt must not open a second chat.
  try { writeFileSync(path, before, { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const saved = existing();
    if (saved && (design || saved.botId === recipient.id)) return saved;
    throw new Error(`请求标识已用于不同的委派，请核对 ${path}`);
  }
  try {
    if (design && sender === 'frontend' && recipient.id === bindings.frontend.id) {
      const local = { ...pending, status: 'local' };
      write(root, name, encode(local), before);
      return local;
    }
    const topic = design ? `UX 设计（仅方案） · ${subject}` : title ?? subject;
    const args = ['orchestration', 'send', '--to', `bot:${pending.botId}`, ...(room ? [] : ['--chat', chat]), '--type', 'question', '--subject', topic, '--body-file', title ? '-' : file];
    const receipt = route ? route.send(args, chat, title ? `${subject}\n${body}` : undefined) : client.run(args);
    if (typeof receipt.messageId !== 'string' || !receipt.messageId.trim()) throw new Error('缺少 Orca 消息 ID');
    const sent = { ...pending, status: 'sent', messageId: receipt.messageId };
    if (receipt.chatId) sent.chatId = receipt.chatId;
    if (receipt.warnings?.length) sent.warnings = receipt.warnings;
    if (receipt.next) sent.next = receipt.next;
    write(root, name, encode(sent), before);
    return sent;
  } catch (error) {
    throw new Error(`派发受阻，${target} 的送达结果待核对。保留原请求 ${request} 和正文。${error.message}`);
  }
}
