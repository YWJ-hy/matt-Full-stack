#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { launchArgs } from '../templates/runtime/launch.mjs';
import { createClient } from '../src/orca/cli.mjs';
import { apply } from '../src/orca/install.mjs';
import { doctor } from '../src/orca/doctor.mjs';
import { previewUx } from '../src/orca/preview-ux.mjs';
import { delegateReview } from '../src/orca/delegate-review.mjs';
import { buildPlan, groupPlan, report } from '../src/orca/plan.mjs';

try {
  const operation = process.argv[2];
  const reviewFlags = Object.fromEntries(['to', 'request', 'requirement', 'subject', 'body-file', 'chat'].map(key => [key, { type: 'string' }]));
  const doctorFlags = { quick: { type: 'boolean' }, intake: { type: 'boolean' }, pending: { type: 'boolean' }, lean: { type: 'boolean' }, guide: { type: 'boolean' },
    task: { type: 'string' }, revision: { type: 'string' }, session: { type: 'string' }, 'if-revision': { type: 'string' }, 'if-pending': { type: 'string' } };
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { workspace: { type: 'string', default: '.' }, json: { type: 'boolean' }, help: { type: 'boolean' }, ...(['delegate-review', 'ask'].includes(operation) ? reviewFlags : operation === 'preview-ux' ? { request: { type: 'string' } } : operation === 'doctor' ? doctorFlags : {}) } });
  const [command] = positionals;
  if (values.help || !command) {
    console.log('项目群核对：group --workspace <父目录> [--json] 只读列出本机成员、匹配的群和建议默认回复人。群内定向委派省略 --chat。');
    console.log('日常接单：从已登记的 bot home 执行 doctor --quick --workspace <父目录> [--json]；团队就绪检查用完整 doctor。');
    console.log('合并接单：doctor --quick --intake --workspace <父目录> --json [--lean] [--guide] [--task <本端任务键> [--revision <交接修订>]] [--pending] [--session <会话> [--if-revision <环境修订>] [--if-pending <待办修订>]]');
    console.log('拆分预审：架构师自行调查和建包，委派 Quality 时另传 --requirement <需求ID>。');
    console.log('用法：node bin/matt-orca.mjs plan|apply|doctor --workspace <已初始化的父目录> [--json]\nplan 只读预览；apply 可重复安装/升级，从架构师 bot 会话提出创建卡片；doctor 只读校验。\n点对点提问：ask --workspace <父目录> --to <角色> --request <需求ID>/<问题标识> --subject <主题> --body-file <正文路径> [--chat <聊天ID>] [--json]\n评审前委派：node bin/matt-orca.mjs delegate-review --workspace <父目录> --to quality --request <请求标识> --subject <主题> --body-file <正文路径> [--chat <已有聊天ID>] [--json]\n设计委派：delegate-review --workspace <父目录> --to design --requirement <需求ID> --subject <主题> --body-file <正文路径> [--json]\nUX 原型预览：node bin/matt-orca.mjs preview-ux --workspace <父目录> --request <需求ID> [--json]\n退出码：0 成功，1 错误/冲突，2 apply/doctor 仍有待处理项。');
  } else if (command === 'group' && positionals.length === 1) {
    const result = groupPlan({ root: values.workspace, client: createClient() });
    if (values.json) console.log(JSON.stringify(result, null, 2));
    else {
      for (const member of result.members) console.log(`${member.role} · ${member.name} · ${member.status}`);
      for (const group of result.groups) console.log(`${group.name} · ${group.bound ? '已绑定' : '候选群'} · ${group.defaultArchitect ? '默认 Architect' : '核对回复设置'} · 缺少 ${group.missing.join('、') || '无'}`);
      console.log(`在 Orca 选择或新建项目群，Replies 选 ${result.replies}，每个需求新开一个话题。`);
    }
  } else if (command === 'preview-ux' && positionals.length === 1) {
    const result = await previewUx({ root: realpathSync(values.workspace), request: values.request, client: createClient() });
    console.log(values.json ? JSON.stringify(result, null, 2) : `已在 Orca 内置浏览器打开 ${result.entry}（${result.browserPageId}）；等待用户确认`);
  } else if (['delegate-review', 'ask'].includes(command) && positionals.length === 1) {
    const sent = delegateReview({ peer: command === 'ask', root: realpathSync(values.workspace), client: createClient(), role: values.to, request: values.request, requirement: values.requirement, subject: values.subject, bodyFile: values['body-file'], chat: values.chat });
    console.log(values.json ? JSON.stringify(sent, null, 2) : sent.status === 'local' ? '本端直收仅设计，无需发信' : `已发给 ${sent.target}（${sent.messageId}）${sent.warnings?.length ? '\n' + sent.warnings.join('\n') : ''}`);
  } else {
    if (positionals.length !== 1 || !['plan', 'apply', 'doctor'].includes(command)) throw new Error('仅支持 plan、apply、doctor、group、ask、delegate-review、preview-ux');
    const root = realpathSync(values.workspace);
    if (values.intake && (!values.quick || !values.json)) throw new Error('--intake 仅适用于 doctor --quick --json');
    if (!values.intake && ['task', 'revision', 'pending', 'session', 'if-revision', 'if-pending', 'lean', 'guide'].some(name => values[name] !== undefined)) throw new Error('接单选项需要 --intake');
    const options = { root, client: createClient(), quick: values.quick, intake: values.intake, task: values.task, lean: values.lean, guide: values.guide,
      session: values.session, ifRevision: values['if-revision'], pending: values.pending, ifPending: values['if-pending'], revision: values.revision };
    const result = command === 'apply' ? apply(options) : command === 'doctor' ? doctor(options) : { ...report(buildPlan(options)), status: 'planned' };
    if (values.json) console.log(JSON.stringify(result, null, values.intake ? 0 : 2));
    else if (values.quick) console.log(`doctor --quick: ${result.status} · ${result.projectId}/${result.scope}\n${result.validation}`);
    else {
      console.log(`${command}: ${result.status} · ${result.projectId}`);
      console.log(`共享工程约定 ${result.documents.agentDocs}\n需求规格 ${result.documents.specs}`);
      for (const bot of result.bots) {
        const settings = launchArgs(bot.settings ?? {}).join(' ');
        console.log(`${bot.role}: ${bot.name} · ${bot.status}${bot.agent ? ` · ${bot.agent}` : ''}${settings ? ` · 配置 ${settings}` : ''}${bot.home ? ` · ${bot.home}` : ''}`);
        if (bot.guard) console.log(`Architect PreToolUse: ${bot.guard.status} · ${bot.guard.detail}`);
      }
      if (result.database.enabledRoles.length) console.log(`数据库结构 MCP · ${result.database.enabledRoles.join('、')} · ${result.database.configPath}`);
      for (const item of result.applied ?? []) console.log(`applied ${item.action} ${item.path ?? item.name}`);
      for (const item of result.changes) console.log(`${item.action} ${item.path}`);
      for (const item of result.conflicts) console.log(`CONFLICT ${item.path}`);
      for (const item of result.pending) console.log(`pending ${item.detail}`);
      if (result.validation) console.log(result.validation);
      if (result.pending.some(item => ['bot', 'binding'].includes(item.kind))) console.log(`\n${result.bootstrap}`);
    }
    process.exitCode = result.conflicts?.length ? 1 : command !== 'plan' && result.status !== 'ready' ? 2 : 0;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
