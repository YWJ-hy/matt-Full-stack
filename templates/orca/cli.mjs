import { spawnSync } from 'node:child_process';

export function executable(env = process.env, platform = process.platform) {
  return env.ORCA_CLI_COMMAND || (env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : platform === 'linux' ? 'orca-ide' : 'orca');
}

export function createClient({ cwd = process.cwd(), env = process.env, command = executable(env), spawn = spawnSync } = {}) {
  if (/\.(?:cmd|bat)$/i.test(command)) throw new Error('请使用 Orca 原生可执行文件，不能使用 .cmd/.bat');
  const localEnv = { ...env };
  delete localEnv.ORCA_ENVIRONMENT;
  delete localEnv.ORCA_PAIRING_CODE;
  return {
    command,
    run(args, input) {
      // Mail is always carried by the caller's Orca. Supplying --environment can refuse the send.
      const localOnly = args[0] === 'agent-context' || (args[0] === 'orchestration' && args[1] === 'send');
      const flags = localOnly ? ['--json'] : ['--environment', 'local', '--json'];
      const result = spawn(command, [...args, ...flags], { cwd, env: localEnv, input, encoding: 'utf8', windowsHide: true, shell: false, timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
      if (result.error) {
        const gap = result.error.code === 'ENOBUFS' ? '输出不完整，请核对原始回执；' : '';
        throw new Error(`Orca ${args.slice(0, 2).join(' ')}：${result.error.message}；${gap}未自动重试`);
      }
      let reply;
      try { reply = JSON.parse(result.stdout); }
      catch { throw new Error(`Orca 返回非 JSON（exit ${result.status}）；未自动重试：${result.stderr || result.stdout || ''}`); }
      if (result.status !== 0 || reply.ok === false) throw new Error(`Orca 命令失败；未自动重试：${JSON.stringify(reply.error ?? reply)}`);
      return reply.result ?? reply;
    },
  };
}

export function localBots(client) {
  const roster = client.run(['bot', 'list']);
  if (!Array.isArray(roster.bots)) throw new Error('无法识别 Orca bot 列表');
  const bots = roster.bots.filter(bot => !bot.server);
  for (const bot of bots) if (typeof bot.id !== 'string' || typeof bot.name !== 'string' || typeof bot.agent !== 'string') throw new Error('无法识别 Orca bot 记录');
  return bots;
}
