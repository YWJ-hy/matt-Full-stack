import { createInterface } from 'node:readline/promises';

export function parseImpeccableOption(value) {
  if (value === undefined) return undefined;
  if (!['on', 'off'].includes(value)) throw new Error('--impeccable 只接受 on 或 off');
  return value === 'on';
}

export async function askImpeccable() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return undefined;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await prompt.question('是否在前端子仓安装可选的 Impeccable 设计能力？[y/N，默认不安装] ')).trim().toLowerCase();
    if (['', 'n', 'no'].includes(answer)) return false;
    if (['y', 'yes'].includes(answer)) return true;
    throw new Error('请选择 y 或 n，或使用 --impeccable on|off');
  } finally { prompt.close(); }
}
