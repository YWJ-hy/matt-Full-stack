import { issueSettings } from './registry/config.mjs';

export { issueSettings };

export const workflowPath = '.matt/workflow.json';

export function validateProvider(value) {
  if (value !== undefined && !['midscene', 't3'].includes(value)) throw new Error('e2e.provider（--e2e-provider）只接受 midscene 或 t3');
  return value;
}

export function parseWorkflow(text) {
  let config;
  try { config = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error(`${workflowPath} 需要有效的 JSON`); }
  if (typeof config?.e2e?.enabled !== 'boolean') throw new Error(`${workflowPath} 的 e2e.enabled 必须为布尔值 true 或 false`);
  validateProvider(config.e2e.provider);
  if (config.frontendDesign !== undefined) delete config.frontendDesign;
  issueSettings(config.issueTracker);
  if (config.dbChanges !== undefined) throw new Error('顶层 dbChanges 已废弃，请运行 matt update 迁移至 issueTracker.dbChanges');
  return config;
}

// The original E2E switch always selected Midscene.
export function savedProvider(e2e) {
  return e2e.provider ?? (e2e.enabled ? 'midscene' : undefined);
}

export function workflowPlan(root, workspace, workflow) {
  const { e2e } = workflow;
  const result = { enabled: e2e.enabled, provider: savedProvider(e2e) ?? null };
  if (workflow.issueTracker) result.issueTracker = issueSettings(workflow.issueTracker);
  return result;
}
