import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient } from '../orca/cli.mjs';
import { specLocation } from './task-spec.mjs';
import { digest, encode, json, read, safePath, write } from './workspace-files.mjs';

export function chatTitle(root, requirement, role) {
  const labels = { frontend: '前端开发', backend: '后端开发', quality: '用例设计与验收' };
  const { dir } = specLocation(root, requirement);
  const text = existsSync(dir) ? read(dir, 'shared.md') ?? read(dir, 'task.md') ?? '' : '';
  const title = (text.match(/^Issue-Title:[ \t]*(.+)$/m)?.[1] ?? text.match(/^#[ \t]+(.+)$/m)?.[1])?.trim().replace(/\s*·\s*共用业务规则$/, '');
  return `${title && !/[<>\x00-\x1f]/.test(title) ? title : requirement} · ${labels[role]}`;
}

function chatId(value) {
  const id = value?.replace(/^chat:/, '').replace(/^orca_session_id:/, '');
  if (!id || id === 'new' || !/^[\w-]+$/.test(id)) throw new Error('请核对 Orca 私聊 ID');
  return id;
}

export function botRoute(root, requirement, botId, client = createClient()) {
  const key = { requirement, botId };
  const name = `.matt/private/bot-chats/${digest(JSON.stringify(key))}.json`;
  const saved = json(root, name, null);
  if (saved && (saved.requirement !== requirement || saved.botId !== botId || !saved.pending && !saved.chat)) throw new Error('需求与 Bot 会话绑定不符');
  function available(id) {
    const { chats } = client.run(['bot', 'chats', '--bot', botId, '--all']);
    if (!Array.isArray(chats)) throw new Error('无法核实 Bot 会话，停止派发');
    const matches = chats.filter(chat => chat.id === id || chat.id === `orca_session_id:${id}`);
    if (matches.length !== 1 || matches[0].reason === 'unverifiable') throw new Error('找不到唯一的原 Bot 会话，请核实后再派发');
    const [chat] = matches;
    if (typeof chat.home !== 'boolean') throw new Error('无法核实 Home 标记，请检查 Orca 版本');
    return !chat.home && !chat.closed && !chat.readOnly;
  }
  function checkRequirement(id) {
    const folder = dirname(safePath(root, name));
    if (!existsSync(folder)) return;
    for (const file of readdirSync(folder)) {
      if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
      const other = json(folder, file);
      if (other.botId === botId && other.requirement !== requirement && other.chat === id) throw new Error('该聊天已绑定其他需求，请使用独立会话');
    }
  }
  function dedicated(id) {
    if (!available(id)) throw new Error('不能使用 Home 或已关闭、只读的聊天，请在本需求专属会话操作');
    checkRequirement(id);
  }
  function resolve(owner, requested) {
    if (saved?.pending) throw new Error(`首次联系送达待核对，不另开会话：${name}`);
    const known = owner ? chatId(owner) : saved && chatId(saved.chat);
    const explicit = requested && requested !== 'new' ? chatId(requested) : null;
    if (!known && !explicit) return 'new';
    if (known && available(known)) {
      if (explicit && explicit !== known) throw new Error('请复用本需求已绑定的 Bot 会话');
      checkRequirement(known);
      return known;
    }
    if (owner) throw new Error('原执行会话不可续接，请核实停写并 transfer');
    if (!explicit) return 'new';
    dedicated(explicit);
    return explicit;
  }
  function save(chat, expected) {
    write(root, name, encode({ ...key, chat }), expected && encode(expected), 0o600);
    return chat;
  }
  function bind(value, { owner, transfer } = {}) {
    if (saved?.pending) throw new Error(`首次联系送达待核对，不另开会话：${name}`);
    const chat = chatId(value);
    if (transfer) dedicated(chat);
    else resolve(owner, chat);
    return save(chat, saved);
  }
  function send(args, chat, input) {
    let expected = saved;
    if (chat === 'new') {
      expected = { ...key, pending: true };
      if (saved) write(root, name, encode(expected), encode(saved), 0o600);
      else {
        const path = safePath(root, name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, encode(expected), { flag: 'wx', mode: 0o600 });
      }
    }
    const receipt = client.run([...args, '--full'], input);
    const messageId = receipt.message?.id ?? receipt.messageId;
    if (!messageId?.trim()) throw new Error('缺少 Orca 消息 ID');
    const target = receipt.message?.to_handle;
    if (chat === 'new' && !target?.startsWith('orca_session_id:')) throw new Error(`消息 ${messageId} 缺少目标会话，请核实送达，不重发`);
    const actual = chatId(target ?? chat);
    if (chat !== 'new' && actual !== chat) throw new Error('回执中的收件会话与原绑定不符');
    if (chat === 'new') dedicated(actual);
    save(actual, expected);
    return { messageId, chatId: actual, warnings: receipt.warnings, next: receipt.next };
  }
  return { resolve, bind, send, previous: saved?.chat };
}
