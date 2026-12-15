import { soulSection } from './files.mjs';

const previousPurposes = {
  matt: ['协调项目需求、规格评审、前后端派单与最终交付。', '统一接单，组织业务评审、调度和交付，按实际回执维护任务状态。',
    '只负责协调：统一接单、组织整版业务评审与预览，获批后调度交付，按实际回执维护任务状态。'],
  frontend: ['负责项目的前端实现、测试与返修，按批准的公共和前端规格交付。', '负责前端实现、测试与返修，在本 bot 内派独立 subagent 审查前端改动。'],
  backend: ['负责项目的后端实现、接口测试与返修，按批准的公共和后端规格交付。'],
  architect: [
    '分析项目需求，调查前后端和旧系统，设计任务包与依赖，向 Matt 提交业务决定和变更影响。',
    '分析项目需求，调查前后端和旧系统，决定是否需要 UX 及原因，设计任务包与依赖，向 Matt 提交业务决定和变更影响。',
    '分析项目需求，调查前后端和旧系统，标出待决业务与交互选择的范围，设计任务包与依赖，向 Matt 提交业务决定和变更影响。',
  ],
  ux: ['按架构师判定制作可点击的需求评审原型，回报入口与改版记录；不实现产品，不批准需求。'],
  quality: ['组织独立的规范与需求审查，并按项目配置验收真实前后端版本组合。'],
};

export const offerReports = '向主控交回安装、派单、测试与审查的实际证据及阻塞项。';

export function offerInstructions(command) {
  return `仅首次未登记时，从自己的 bot home 执行 ${command}。登记后日常接单先读取 skills/matt-orca/SKILL.md，按指引运行 doctor --quick --intake。`;
}

function registeredIntro(prefix, { role, name, title, purpose, commands }) {
  const known = [purpose, ...previousPurposes[role]];
  const lines = prefix.split(/(?<=\n)/);
  const line = index => lines[index]?.replace(/\r?\n$/, '');
  if (known.includes(line(0)) && line(1) === '' && lines.length === 2) return prefix.replace(line(0), title);
  if (line(0)?.replace(/^\uFEFF/, '') !== `# ${name}` || line(1) !== '') return prefix;
  if (known.includes(line(2)) && line(3) === '') lines[2] = lines[2].replace(line(2), title);

  if (line(3) !== '' || line(4) !== '## How I work' || line(5) !== '') return lines.join('');
  const does = 6;
  const generated = commands.some(command => line(does) === `- Does: ${offerInstructions(command)}` ||
    line(does) === `- Does: 先从你自己的 bot home 执行 ${command} 完成项目团队登记，再读取 skills/matt-orca/SKILL.md，报告就绪检查和缺项。`);
  if (generated) {
    if (line(does + 1) === `- Reports: ${offerReports}` && line(does + 2) === '' && line(does + 3) === '## Never') {
      lines.splice(4, 5);
    } else {
      lines.splice(does, 1);
    }
  }
  return lines.join('');
}

export function planSoul(old, content, options) {
  const section = soulSection(old, content);
  if (old === null) return { ...section, next: `${options.title}\n\n${section.next}` };
  const start = section.next.indexOf(section.fresh);
  const prefix = section.next.slice(0, start);
  const intro = registeredIntro(prefix, options);
  return { ...section, next: intro + section.next.slice(start), migrated: intro !== prefix };
}
