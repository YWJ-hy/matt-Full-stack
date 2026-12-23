import { sourceLocations } from './review.mjs';
import { rows } from './task-spec.mjs';

function standardScenes(card, key) {
  const section = card?.split(/^##?[ \t]+/m).find(part => /^分端职责[ \t]*\r?\n/.test(part));
  const assigned = section?.split(/\r?\n/).map(line => line.trim().replace(/^\|/, '').split('|').map(cell => cell.trim().replace(/^`([^`]+)`$/, '$1')))
    .filter(row => row[0] === key);
  if (assigned?.length !== 1) return;
  const ids = assigned[0][1]?.split(/[\s,，、]+/);
  if (!ids?.length || new Set(ids).size !== ids.length) return;
  try {
    const cases = rows(card, '场景 / 用例 ID', 'task.md');
    if (ids.every(id => cases.has(id))) return ids;
  } catch {
    return;
  }
}

function locations(task, texts, role, scenes, checkout) {
  const refs = [];
  let invalid = false;
  for (const text of [texts.task, texts[role]]) {
    for (const line of text?.match(/^CodeRef:.*$/gm) ?? []) {
      const fields = line.slice('CodeRef:'.length).split('|').map(value => value.trim());
      const [owner, scene, sha, path, symbol] = fields;
      if (owner !== role) continue;
      if (fields.length !== 5 || !/^[\p{L}\p{N}_.-]+$/u.test(scene) || scenes && !scenes.includes(scene) ||
          !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha) || !path || !/^[\p{L}\p{N}_.$:-]+$/u.test(symbol)) {
        invalid = true;
        continue;
      }
      refs.push({ scene, sha, path, symbol });
    }
  }
  if (!refs.length && !invalid) return;
  const fallback = { relocate: true };
  if (!refs.length || task.isolated && !checkout) return fallback;
  try {
    const current = sourceLocations(role, checkout, task.isolated, refs);
    if (!current.length) return fallback;
    return { sha: current[0].sha, refs: current.map(({ scene, path, symbol }) => ({ scene, path, symbol })),
      relocate: invalid || current.length !== refs.length || undefined };
  } catch {
    return fallback;
  }
}

export function briefing(task, texts, checkout) {
  const role = task.key.split('/')[0];
  const state = task.readiness;
  const scenes = state?.mapping?.map(item => item.scene) ?? (task.tier === 'standard' ? standardScenes(texts.task, task.key) : undefined);
  const codeRefs = locations(task, texts, role, scenes, checkout);
  const files = Object.keys(task.documents?.files ?? {}).filter(name => name !== 'delivery');
  if (task.tier === 'fast' && !codeRefs && files.includes('task') && !state && !task.review && !task.stagePlan) return;
  const mustRead = ['roleConstraints', ...files];
  if (state?.sources) mustRead.push('readiness.sources');
  if (state?.mapping) mustRead.push('readiness.mapping');
  if (state?.contract) mustRead.push('readiness.contract');
  if (state?.dependencies?.length) mustRead.push('readiness.dependencies');
  if (state?.databaseChanges) mustRead.push('readiness.databaseChanges');
  if (task.stagePlan) mustRead.push('stagePlan');
  if (task.review) mustRead.push('review');
  return { role, mustRead, scenes: state?.mapping ? undefined : scenes, codeRefs,
    manual: !scenes?.length || !files.includes('task') ? '回读原交接及具名预期，不推测编号；依据不足暂停并升级' : undefined };
}

export function preflight(task, packet, options) {
  if (task.claimId !== options['claim-id'] || String(task.version) !== options.at) throw new Error('认领或版本不符，请重新取完整交接');
  const { readiness, briefing: plan } = packet;
  const mapping = readiness?.mapping;
  const expected = {
    scene: mapping?.map(item => item.scene) ?? plan?.scenes,
    case: mapping && [...new Set(mapping.flatMap(item => item.cases))],
    source: readiness?.sources?.sources.map(item => item.id),
    decision: readiness?.sources?.decisions,
    change: readiness?.databaseChanges,
  };
  const issues = [];
  if (!plan || plan.manual) issues.push('没有可完整核对的本端映射，按原交接逐项人工核实');
  for (const [name, ids] of Object.entries(expected)) {
    const received = options[name]?.split(/[,，、\s]+/) ?? [];
    const missing = ids?.filter(id => !received.includes(id)) ?? [];
    const extra = received.filter(id => !ids?.includes(id));
    if (missing.length) issues.push(`--${name} 缺少：${missing.join('、')}`);
    if (received.length !== new Set(received).size) issues.push(`--${name} 有重复项`);
    if (extra.length) issues.push(`--${name} 超出本端范围：${extra.join('、')}`);
  }
  const contract = readiness?.contract;
  if (contract?.issue || options.contract !== contract?.digest) issues.push(contract?.issue ?? '请核对本端同版契约摘要 --contract');
  if (options.unresolved !== undefined) issues.push('存在未决约束：业务问题在当前会话询问用户，系统性技术问题再交架构师核实');
  if (issues.length) return { issues, handoff: packet };
  return { key: task.key, version: task.version, checked: '仅编号与契约摘要一致，不证明理解或授权，不代替契约登记' };
}
