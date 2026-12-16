import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient } from '../orca/cli.mjs';
import { digest, encode, json, safePath, write } from './workspace-files.mjs';

function chatId(value) {
  const id = value?.replace(/^(?:orca_session_id|chat):/, '');
  if (!id || id === 'new' || !/^[\w-]+$/.test(id)) throw new Error('请核对 Orca 私聊 ID');
  return id;
}

export function botRoute(root, requirement, botId, client = createClient()) {
  const key = { requirement, botId };
  const name = `.matt/private/bot-chats/${digest(JSON.stringify(key))}.json`;
  const saved = json(root, name, null);
  if (saved && (saved.requirement !== requirement || saved.botId !== botId || !saved.pending && !saved.chat)) throw new Error('需求与 Bot 会话绑定不符');
  function resolve(owner, requested) {
    if (saved?.pending) throw new Error(`首次联系送达待核对，不另开会话：${name}`);
    const known = owner ? chatId(owner) : saved && chatId(saved.chat);
    const explicit = requested && requested !== 'new' ? chatId(requested) : null;
    if (!known && !explicit) return 'new';
    const { chats } = client.run(['bot', 'chats', '--bot', botId, '--all']);
    if (!Array.isArray(chats)) throw new Error('无法核实 Bot 会话，停止派发');
    function available(id) {
      const matches = chats.filter(chat => chat.id === id);
      if (matches.length !== 1 || matches[0].reason === 'unverifiable') throw new Error('找不到唯一的原 Bot 会话，请核实后再派发');
      return !matches[0].closed && !matches[0].readOnly;
    }
    if (known && available(known)) {
      if (explicit && explicit !== known) throw new Error('请复用本需求已绑定的 Bot 会话');
      return known;
    }
    if (owner) throw new Error('原执行会话不可续接，请核实停写并 transfer');
    if (!explicit) return 'new';
    if (!available(explicit)) throw new Error('指定的会话已不可用');
    return explicit;
  }
  function bind(value, expected = saved) {
    const chat = chatId(value);
    write(root, name, encode({ ...key, chat }), expected && encode(expected), 0o600);
    return chat;
  }
  function send(args, chat) {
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
    const receipt = client.run([...args, '--full']);
    const messageId = receipt.message?.id ?? receipt.messageId;
    if (!messageId?.trim()) throw new Error('缺少 Orca 消息 ID');
    const target = receipt.message?.to_handle;
    if (chat === 'new' && !target?.startsWith('orca_session_id:')) throw new Error(`消息 ${messageId} 缺少目标会话，请核实送达，不重发`);
    const actual = chatId(target ?? chat);
    if (chat !== 'new' && actual !== chat) throw new Error('回执中的收件会话与原绑定不符');
    bind(actual, expected);
    return { messageId, chatId: actual, warnings: receipt.warnings, next: receipt.next };
  }
  return { resolve, bind, send, previous: saved?.chat };
}
