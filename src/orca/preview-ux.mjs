import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { botSession } from './plan.mjs';
import { requireDesigner } from '../../templates/runtime/orca-access.mjs';
import { requireRoom } from '../../templates/runtime/orca-room.mjs';

// Load lazily so preview-specific errors cannot break install, doctor or review mail.
async function resolveEntry(root, request) {
  const { prototypeEntry } = await import('../../templates/runtime/ux-review.mjs').catch(error => {
    throw new Error(`无法加载共享 UX 入口解析器，请核对工具包版本：${error.message}`);
  });
  return prototypeEntry(root, request);
}

export async function previewUx({ root, request, client, cwd, homes, entryFor = resolveEntry }) {
  if (typeof request !== 'string' || !request.trim()) throw new Error('预览需要 --request <需求ID>');
  root = realpathSync(root);
  const { role } = botSession({ root, client, cwd, homes });
  requireRoom(root, request, undefined, role);
  requireDesigner(root, request, role);
  const entry = await entryFor(root, request);
  const url = pathToFileURL(entry);
  if (url.hostname) throw new Error(`UX 预览只允许本机文件，不支持网络共享：${entry}`);
  let page;
  try {
    const { commands } = client.run(['agent-context']);
    for (const [command, flags] of [['tab create', ['worktree', 'focus']], ['goto', ['page', 'url']]]) {
      const supported = commands?.find(item => item.command === command)?.flags;
      if (!flags.every(flag => supported?.includes(flag))) throw new Error(`本机 Orca 不支持 ${command} 所需参数，请更新客户端`);
    }
    // A successful tab create alone does not guarantee that Orca loaded a file.
    const tab = client.run(['tab', 'create', '--worktree', 'current', '--focus']);
    if (typeof tab?.browserPageId !== 'string' || !tab.browserPageId.trim()) throw new Error('缺少 browserPageId 回执');
    page = tab.browserPageId;
    const opened = client.run(['goto', '--page', page, '--url', url.href]);
    if (opened?.url !== url.href) throw new Error('导航回执不是本次原型入口');
    return { status: 'opened', request, entry, browserPageId: page, url: url.href };
  } catch (error) {
    throw new Error(`未能确认 Orca 内置浏览器已打开 UX 原型 ${entry}${page ? `（页面 ${page}）` : ''}。请核对本机桌面客户端和设计会话；未改用系统浏览器、未发布、未批准。${error.message}`);
  }
}
