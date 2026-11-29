export const workflowPath = '.matt/workflow.json';

export function validateProvider(value) {
  if (value !== undefined && !['orca', 'midscene'].includes(value)) throw new Error('e2e.provider 只接受 orca 或 midscene');
  return value;
}

export function validateFrontendDesign(value) {
  if (value === undefined) return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('frontendDesign 需要对象');
  if (value.provider !== undefined && !['none', 'impeccable'].includes(value.provider)) throw new Error('frontendDesign.provider 只接受 none 或 impeccable');
  if (value.detect !== undefined && !['review', 'off'].includes(value.detect)) throw new Error('frontendDesign.detect 只接受 review 或 off');
  if (value.hooks !== undefined && value.hooks !== false) throw new Error('frontendDesign.hooks 当前只能为 false；impeccable-hook 尚未接入');
  return value;
}

export function parseWorkflow(text) {
  let config;
  try { config = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error(`${workflowPath} 需要有效的 JSON`); }
  if (typeof config?.e2e?.enabled !== 'boolean') throw new Error(`${workflowPath} 的 e2e.enabled 必须为布尔值 true 或 false`);
  validateProvider(config.e2e.provider);
  validateFrontendDesign(config.frontendDesign);
  return config;
}

// The original E2E switch always selected Midscene.
export function savedProvider(e2e) {
  return e2e.provider ?? (e2e.enabled ? 'midscene' : undefined);
}

export function savedFrontendDesign(value) {
  const design = value ?? {};
  return {
    provider: design.provider ?? 'none',
    detect: design.detect ?? 'review',
    hooks: design.hooks ?? false,
  };
}
