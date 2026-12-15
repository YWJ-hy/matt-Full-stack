import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { systemEnv } from './system-env.mjs';
import { isRoomAddress, roomAnswer } from './orca-room.mjs';

function selected(decision, text, event) {
  if (!decision.event) return decision.options.find(option => text?.trim() === `${decision.id} ${option}`);
  if (decision.event === event) return decision.priorOptions.find(option => text?.trim() === option);
}

// Read only the bound rollout. Persist only the matching user event reference.
function codexAnswer(decision) {
  const id = /^codex:([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i.exec(decision.origin)?.[1];
  if (!id) return;
  const dir = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions');
  function visit(path, depth) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const next = join(path, entry.name);
      if (depth && entry.isDirectory() && /^\d{2,4}$/.test(entry.name)) {
        const result = visit(next, depth - 1);
        if (result) return result;
      } else if (entry.isFile() && entry.name.startsWith('rollout-') && entry.name.endsWith(`-${id}.jsonl`)) {
        const lines = readFileSync(next, 'utf8').trimEnd().split('\n');
        const meta = JSON.parse(lines[0]);
        if (meta.type !== 'session_meta' || meta.payload?.id !== id) continue;
        for (let i = lines.length - 1; i > 0; i--) {
          const event = JSON.parse(lines[i]);
          if (event.type !== 'event_msg' || event.payload?.type !== 'user_message') continue;
          const answer = selected(decision, event.payload.message, `L${i + 1}`);
          if (answer) return { answer, source: `${decision.origin}/${entry.name}#L${i + 1}` };
        }
      }
    }
  }
  return visit(dir, 3);
}

function orcaAnswer(decision) {
  if (!/^orca_session_id:[\w-]+$/.test(decision.origin)) return;
  const exe = process.env.ORCA_CLI_COMMAND || (process.env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : process.platform === 'linux' ? 'orca-ide' : 'orca');
  const result = spawnSync(exe, ['agent', 'read', decision.origin, '--limit', '100', '--environment', 'local', '--json'],
    { encoding: 'utf8', env: systemEnv(), windowsHide: true, timeout: 30000 });
  if (result.status !== 0) return;
  const data = JSON.parse(result.stdout).result;
  const rows = data?.entries ?? data?.messages;
  if (!Array.isArray(rows)) return;
  for (const row of [...rows].reverse()) {
    if (row.role !== 'user' || row.fromItems || row.fromReports || row.mailFollowUp || row.automationRun || row.triggeredBy || row.requester || row.author?.kind === 'bot') continue;
    const answer = selected(decision, row.text ?? row.content, row.id ?? row.timestamp);
    if (answer) return { answer, source: `${decision.origin}/${row.id ?? row.timestamp ?? decision.id}` };
  }
}

// The answer is entered by the person in a local desktop dialog. No answer flag/stdin fallback.
function desktopAnswer(decision) {
  const text = [decision.revision, decision.question, ...decision.options, `建议：${decision.recommendation}`, `影响：${decision.impact}`].join('\n');
  let result;
  const options = { encoding: 'utf8', windowsHide: true, env: systemEnv() };
  if (process.platform === 'win32') {
    const script = `Add-Type -AssemblyName Microsoft.VisualBasic; $t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())); $v=[Microsoft.VisualBasic.Interaction]::InputBox($t,'Matt - 输入本次选择'); [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); [Console]::Write($v)`;
    result = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], { ...options, input: Buffer.from(text).toString('base64') });
  } else if (process.platform === 'darwin') {
    result = spawnSync('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'return text returned of (display dialog (item 1 of argv) default answer "" with title "Matt")', '-e', 'end run', '--', text], options);
  } else {
    result = spawnSync('zenity', ['--entry', '--title=Matt', `--text=${text}`], options);
  }
  const answer = result.stdout?.trim();
  if (result.status === 0 && decision.options.includes(answer)) return { answer, source: `desktop/${decision.id}` };
}

export function verifyAnswer(decision, via, root) {
  const channel = { codex: codexAnswer, orca: orcaAnswer, desktop: desktopAnswer }[via];
  if (typeof channel !== 'function' || !['codex','orca','desktop'].includes(via)) throw new Error('选择用户回复来源 --via codex|orca|desktop');
  let receipt;
  if (via === 'orca' && process.env.ORCA_AGENT_SESSION_ID && decision.origin !== `orca_session_id:${process.env.ORCA_AGENT_SESSION_ID}`) throw new Error('请由原提问会话核实答复');
  if (isRoomAddress(decision.origin)) {
    if (via !== 'orca') throw new Error('群聊确认需要 --via orca，并由原话题用户答复');
    receipt = roomAnswer(root, decision, selected);
  } else try { receipt = channel(decision); } catch { /* An unavailable or unreadable host leaves the question pending. */ }
  if (!receipt) throw new Error('待用户确认：尚无与当前问题匹配的用户答复，或宿主回执不可读');
  return receipt;
}

export function verifyPriorAnswer(decision, via, event, priorOptions, root) {
  if (!event?.trim() || !['codex', 'orca'].includes(via)) throw new Error('已有选择需要原会话中的用户消息编号及 --via codex|orca');
  return verifyAnswer({ ...decision, event, priorOptions }, via, root);
}
