import { localBots } from '../../templates/orca/cli.mjs';

export { createClient, executable } from '../../templates/orca/cli.mjs';

export function inventory(client) {
  const schema = client.run(['agent-context']);
  const required = ['bot list', 'bot create', 'repo list', 'repo add'];
  if (!Array.isArray(schema.commands)) throw new Error('无法读取 Orca 命令能力；请更新 Orca');
  for (const name of required) if (!schema.commands.some(item => item.command === name)) throw new Error(`Orca 缺少 ${name}；请更新 Orca`);
  const create = schema.commands.find(item => item.command === 'bot create');
  if (!create.flags?.includes('offer')) throw new Error('当前 Orca 不支持 bot create --offer');
  const bots = localBots(client);
  const projects = client.run(['repo', 'list']);
  if (!Array.isArray(projects.repos)) throw new Error('无法识别 Orca repo 列表，未进行安装');
  return { bots, repos: projects.repos, commands: schema.commands };
}
