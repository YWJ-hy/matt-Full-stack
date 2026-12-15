import { readFileSync } from 'node:fs';

const reason = 'Architect 只负责规划与派单，禁止启动、续派 worker 或代建工作树。请用 prepare --for dispatch 定向发给责任端 Bot；遇到阻塞停下报告。';

try {
  const { tool_name: tool, tool_input: input } = JSON.parse(readFileSync(0, 'utf8'));
  if (!['Bash', 'PowerShell'].includes(tool)) throw new Error(reason);
  if (typeof input?.command !== 'string') throw new Error('无法核实 Architect 工具调用，已阻止执行');
  const command = input.command.replace(/(?:\\|`)\r?\n/g, '').replace(/["'`]/g, '').replace(/,/g, ' ');
  const launch = /\borchestration\s+(?:worker-start|dispatch)(?![\w-])|\bworktree\s+(?:create|add)\b|\b(?:agent\s+(?:launch|send)|terminal\s+send)\b/i;
  const sends = command.split(/\borchestration\s+send\b/i).slice(1);
  if (launch.test(command) || sends.some(send => {
    const targets = [...send.matchAll(/--to(?:=|\s+)(\S+)/gi)];
    return targets.length !== 1 || !targets[0][1].startsWith('bot:') || /--(?:dispatch-id|type(?:=|\s+)dispatch)\b/i.test(send);
  })) {
    throw new Error(reason);
  }
} catch (error) {
  console.error(error instanceof SyntaxError ? '无法核实 Architect 工具调用，已阻止执行' : error.message);
  process.exitCode = 2;
}
