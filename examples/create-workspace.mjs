import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const examples = fileURLToPath(new URL('.', import.meta.url));

function create() {
  if (process.argv.length !== 3) throw new Error('用法：node examples/create-workspace.mjs <新目录>');
  const workspace = resolve(process.argv[2]);
  mkdirSync(workspace);
  for (const role of ['frontend', 'backend']) {
    const repo = join(workspace, role);
    cpSync(join(examples, role), repo, {
      recursive: true,
      filter: file => !['.git', 'node_modules', 'dist'].includes(basename(file)),
    });
    const git = args => execFileSync('git', args, { cwd: repo, stdio: 'inherit' });
    git(['init', '-q']);
    git(['add', '--', '.']);
    git(['-c', 'user.name=Matt Demo', '-c', 'user.email=demo@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=.unused-hooks', 'commit', '-qm', 'Start ticket desk exercise']);
  }
  console.log(`已在 ${workspace} 创建 frontend 和 backend 两个 Git 子仓。请按工具包中的 AI_SETUP.md 或 ORCA_SETUP.md，在共同父目录初始化当前工作流。`);
}

try { create(); } catch (error) { console.error(error.message); process.exitCode = 1; }
