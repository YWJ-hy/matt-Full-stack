import { inspectImpeccable } from './frontend-design.mjs';

export const workflowPath = '.matt/workflow.json';

export function validateProvider(value) {
  if (value !== undefined && !['orca', 'midscene'].includes(value)) throw new Error('e2e.provider 只接受 orca 或 midscene');
  return value;
}

export function issueSettings(value) {
  if (value === undefined) return { enabled: false };
  const fields = ['enabled', 'provider', 'repository', 'syncMode', 'autoClose', 'checkDependenciesOnDelivery', 'autoSync', 'progressComments'];
  if (typeof value?.enabled !== 'boolean' || Object.keys(value).some(key => !fields.includes(key))) {
    throw new Error('issueTracker 需要布尔 enabled，仅接受工单配置字段，不能保存凭据');
  }
  const { enabled, provider, repository, syncMode = 'metadata-only', autoClose = false, checkDependenciesOnDelivery = true } = value;
  const { autoSync = false, progressComments = false } = value;
  if ((provider !== undefined && provider !== 'github') || !['metadata-only', 'summary'].includes(syncMode) || autoClose !== false ||
      ![autoSync, progressComments, checkDependenciesOnDelivery].every(flag => typeof flag === 'boolean') || progressComments && syncMode !== 'summary') {
    throw new Error('请核对 issueTracker 的 github、metadata-only 或 summary、布尔开关及 autoClose: false。进度评论仅支持 summary');
  }
  if (enabled || repository !== undefined) {
    if (provider !== 'github' || typeof repository !== 'string' || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i.test(repository) || /\.git$/i.test(repository)) {
      throw new Error('issueTracker 请明确指定 github 和独立工单仓 owner/repo，不接受地址、凭据或 .git 后缀');
    }
  }
  return enabled ? { enabled, provider, repository: repository.toLowerCase(), syncMode, checkDependenciesOnDelivery, autoClose, autoSync, progressComments } : { enabled: false };
}

export function validateFrontendDesign(value) {
  if (value === undefined) return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('frontendDesign 需要对象');
  if (value.provider !== undefined && !['none', 'impeccable'].includes(value.provider)) throw new Error('frontendDesign.provider 只接受 none 或 impeccable');
  if (value.choiceSource !== undefined && !['explicit', 'default', 'unknown'].includes(value.choiceSource)) throw new Error('frontendDesign.choiceSource 无效');
  if (value.skillDigest !== undefined && !/^[a-f0-9]{64}$/.test(value.skillDigest)) throw new Error('frontendDesign.skillDigest 需要 SHA-256');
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
  issueSettings(config.issueTracker);
  if (config.dbChanges !== undefined) {
    const registry = config.dbChanges;
    if (typeof registry?.enabled !== 'boolean' || Object.keys(registry).some(key => !['enabled', 'database', 'repositoryUrl'].includes(key)) ||
        registry.repositoryUrl !== undefined && (typeof registry.repositoryUrl !== 'string' || !/^https:\/\/github\.com\/[a-z0-9-]+\/(?!\.{1,2}\/?$)[a-z0-9_.-]+\/?$/i.test(registry.repositoryUrl) || /\.git\/?$/i.test(registry.repositoryUrl)) ||
        registry.database !== undefined && (typeof registry.database !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(registry.database))) {
      throw new Error('请核对 dbChanges.enabled、database 和 repositoryUrl');
    }
  }
  return config;
}

// The original E2E switch always selected Midscene.
export function savedProvider(e2e) {
  return e2e.provider ?? (e2e.enabled ? 'midscene' : undefined);
}

export function workflowPlan(root, workspace, workflow) {
  const { e2e } = workflow;
  const frontendDesign = savedFrontendDesign(workflow.frontendDesign);
  const impeccable = inspectImpeccable(root, workspace.frontend?.repo);
  const result = { enabled: e2e.enabled, provider: savedProvider(e2e) ?? null };
  if (workflow.issueTracker) result.issueTracker = issueSettings(workflow.issueTracker);
  if (workflow.dbChanges) result.dbChanges = workflow.dbChanges;
  if (frontendDesign.provider !== 'none' || impeccable.provider === 'impeccable') {
    Object.assign(result, { frontendDesign, impeccable, reviewDetector: frontendDesign.detect, detectorScope: '前端 reviewer 扫描固定候选，Frontend 的实现收尾扫描单列' });
  }
  return result;
}

export function savedFrontendDesign(value) {
  const design = value ?? {};
  return {
    provider: design.provider ?? 'none',
    choiceSource: design.choiceSource ?? (design.provider === 'impeccable' ? 'unknown' : 'default'),
    ...(design.skillDigest ? { skillDigest: design.skillDigest } : {}),
    detect: design.detect ?? 'review',
    hooks: design.hooks ?? false,
  };
}
