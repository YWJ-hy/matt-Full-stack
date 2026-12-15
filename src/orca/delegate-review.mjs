import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { digest, encode, json, safePath, write } from './files.mjs';
import { botRoot, checkBotHome, mattSession } from './plan.mjs';
import { requireReviewChoice } from '../../templates/runtime/ux-review.mjs';
import { requireSplit } from '../../templates/runtime/task-split.mjs';
import { validDirectoryId } from '../../templates/runtime/task-spec.mjs';
import { requireRoom } from '../../templates/runtime/orca-room.mjs';

// Original needs and draft specs can be delegated before implementation approval.
export function delegateReview({ root, client, role, request, requirement, subject, bodyFile, chat, homes = botRoot(), cwd = process.cwd() }) {
  if (!['architect', 'quality', 'design'].includes(role)) throw new Error('评审前委派使用 --to architect、quality 或 design');
  const design = role === 'design';
  if (design && request !== undefined) throw new Error('设计委派使用 --requirement，不传 --request');
  const choice = design ? requireReviewChoice(realpathSync(root), requirement) : null;
  if (design) request = choice.id;
  if (![request, subject, bodyFile, chat ?? 'new'].every(value => typeof value === 'string' && value.trim())) {
    throw new Error('需要 --request <稳定请求标识>、--subject <主题>、--body-file <正文路径> 和有效的聊天目标');
  }
  root = realpathSync(root);
  const file = resolve(cwd, bodyFile);
  const body = readFileSync(file, 'utf8');
  if (!body.trim()) throw new Error('请填写委派正文');
  const { config, bindings, local } = mattSession({ root, client, homes, cwd });
  const room = requireRoom(root, design ? requirement : request.split('/')[0], undefined, 'matt');
  if (room && (chat !== undefined || (requirement !== undefined && requirement !== room.requirement))) throw new Error('群内委派请沿用本需求话题，省略 --chat');
  chat = room ? room.actor : chat ?? 'new';
  const name = `.matt/private/review-requests/${role}-${digest(design ? requirement : request)}.json`;
  const path = safePath(root, name);
  const bodyHash = digest(body);
  function existing() {
    const saved = json(root, name, null);
    if (!saved) return null;
    if (saved.request !== request || saved.bodyHash !== bodyHash || saved.subject !== subject || saved.chat !== chat || (!design && saved.target.toLowerCase() !== `bot:${config.bots[role]}`)) {
      throw new Error(`请求标识已用于不同的委派，请核对 ${path}${design ? '；设计改版在原负责人聊天续接，不重新派单' : ''}`);
    }
    if (saved.status === 'sent' && saved.messageId) return saved;
    throw new Error(`原委派送达待核对，请查 ${saved.target} 的聊天和 Orca 回执。记录在 ${path}`);
  }
  if (design) {
    const saved = existing();
    if (saved) return saved;
  }
  if (role === 'quality' || (role === 'architect' && requirement !== undefined)) {
    const id = requirement ?? request.split('/')[0];
    if (requirement !== undefined || validDirectoryId(id)) requireSplit(root, id, { prepared: role === 'quality' });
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
    const receipt = client.run(['orchestration', 'send', '--to', `bot:${pending.botId}`, ...(room ? [] : ['--chat', chat]), '--type', 'question', '--subject', design ? `UX 设计（仅方案） · ${subject}` : subject, '--body-file', file]);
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
