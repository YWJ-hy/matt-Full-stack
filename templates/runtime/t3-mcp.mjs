import { createInterface } from 'node:readline';
import { collaborate } from './t3-team.mjs';

const [role, cli] = process.argv.slice(2);
const text = { type: 'string', minLength: 1, maxLength: 4000 };
const list = { type: 'array', items: text, minItems: 1, uniqueItems: true };
const schema = {
  view: { ...text, enum: ['brief', 'full', 'delta'] },
  version: { type: 'integer', minimum: 1 }, reviewers: list, blockers: list, resolved: list,
  target: { ...text, enum: ['frontend', 'backend', 'both', 'quality', 'escalate'] },
  serviceRole: { ...text, enum: ['frontend', 'backend'] },
  from: { ...text, enum: ['architect', 'frontend', 'backend', 'quality'] },
  result: { ...text, enum: ['passed', 'failed', 'unverified'] },
};

function tool(name, description, required, optional = []) {
  const fields = required === null ? [] : ['requestId', ...required];
  const properties = Object.fromEntries([...fields, ...optional, 'view'].map(key => [key, schema[key] ?? text]));
  if (required !== null) properties.view = { ...text, enum: ['brief', 'full'] };
  return { name, description, inputSchema: { type: 'object', additionalProperties: false, required: fields, properties } };
}

const tools = [
  tool('get_context', '恢复团队、授权和任务。收到通知传 requestId、from。首次 view:full；持有完整上下文才用 delta + ifRevision。', null, ['requestId', 'from', 'ifRevision']),
  tool('get_acceptance_status', '读取就绪、轮次和缺陷，不触发验收。概览用 brief，同会话持有全文才用 delta + ifRevision。', null, ['ifRevision']),
  tool('send_to_peer', '向绑定的另一工程端发送脱敏技术消息，不自动回执。', ['message']),
  tool('send_to_quality', '向 Quality 发送测试说明、环境变化。', ['message']),
  tool('send_to_architect', '升级阻塞、越权或重大决策。消息不代表用户批准。', ['message']),
  tool('report_cases_ready', 'Quality 提交当前用例文件，计算实际修订并通知架构师。', ['evidence']),
  tool('review_blocked', '本端独立审查阻塞，登记当前任务版本、候选和阻塞编号。', ['version', 'revision', 'blockers', 'evidence'], ['resolved']),
  tool('complete_review', '按 t3-team.md 提交本端同版自测和独立审查 JSON 回执，reviewers 使用 ID:standards,spec 或双审单轴。',
    ['version', 'revision', 'tests', 'reviewers', 'spec', 'standards', 'evidence'], ['resolved', 'unchecked']),
  tool('report_ready', '上报本端已交付版本，启用 E2E 时附实际服务地址和同版 serviceVersion。', ['version', 'revision'], ['service', 'serviceVersion']),
  tool('withdraw_ready', '撤销本端就绪并废止旧验收轮次。', ['reason']),
  tool('service_blocked', 'Quality 通知绑定端恢复服务，失效当前批次，不授权修改代码。', ['round', 'serviceRole', 'reason']),
  tool('begin_acceptance', 'Quality 独立核实版本和环境后认领 round，生成各端批次。', ['round', 'environment', 'deployment', 'evidence']),
  tool('report_defect', 'Quality 登记当前 run 中已观察到的失败，返回只读诊断任务。', ['round', 'run', 'defectId', 'caseId', 'steps', 'expected', 'evidence']),
  tool('assign_fix', 'Quality 根据只读诊断回执派修；不确定选 escalate，测试脚本或数据问题选 quality。', ['defectId', 'target', 'diagnostician', 'diagnosis', 'evidence']),
  tool('accept_fix', '责任端接修已获准缺陷，核对当前交付版本后重开原单。', ['version', 'defectId', 'evidence']),
  tool('report_fix_ready', '责任端重新通过独立审查后登记新版本和已恢复服务。', ['defectId', 'version', 'revision', 'service', 'serviceVersion']),
  tool('report_acceptance', 'Quality 汇报本轮结果。通过须所有关联批次真实证据齐全。', ['round', 'result', 'evidence']),
];

function valid(value, field) {
  if (field.type === 'integer') return Number.isSafeInteger(value) && value >= field.minimum;
  if (field.type === 'array') return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length && value.every(item => valid(item, text));
  return typeof value === 'string' && value.trim() && !value.includes('\0') && value.length <= field.maxLength && (!field.enum || field.enum.includes(value));
}

function handle(method, params) {
  if (method === 'initialize') return { protocolVersion: params?.protocolVersion ?? '2025-06-18',
    capabilities: { tools: {} }, serverInfo: { name: 'matt_collaboration', version: '2.0.0' } };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools };
  if (method !== 'tools/call') return null;
  const tool = tools.find(item => item.name === params?.name);
  const args = params?.arguments ?? {};
  try {
    if (!tool || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties, key))) {
      throw new Error('未知工具或参数，不接受自选目标');
    }
    if (JSON.stringify(args).length > 16000 || tool.inputSchema.required.some(key => !Object.hasOwn(args, key)) ||
        Object.entries(args).some(([key, value]) => !valid(value, tool.inputSchema.properties[key]))) throw new Error('请按工具定义提供完整、有效的脱敏参数');
    const { view, ifRevision, ...payload } = args;
    if (ifRevision !== undefined && view !== 'delta') throw new Error('ifRevision 仅用于 view:delta');
    const result = collaborate(role, cli, tool.name, payload, { view, ifRevision });
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error.message }] };
  }
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let request;
  try { request = JSON.parse(line); }
  catch { console.log(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })); continue; }
  if (request?.id == null) continue;
  const { id, method, params } = request;
  const result = handle(method, params);
  console.log(JSON.stringify({ jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32601, message: 'Method not found' } }) }));
}
