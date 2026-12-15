export const launchKeys = ['agent', 'model', 'effort'];

function validModel(value) {
  return typeof value === 'string' && value.trim() === value && value.length > 0 && !/[\x00-\x1f]/.test(value);
}

export function checkLaunch(settings, label) {
  for (const key of ['agent', 'effort']) {
    const value = settings[key];
    if (value !== undefined && (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/.test(value))) {
      throw new Error(`${label}.${key} 需要有效的 Orca 标识`);
    }
  }
  if (settings.model !== undefined && (!validModel(settings.model) || settings.model.startsWith('-'))) {
    throw new Error(`${label}.model 需要非空模型 ID 或 @别名`);
  }
}

export function resolveModel(requested, label, loadAliases) {
  if (!requested.startsWith('@')) return requested;
  const aliases = loadAliases();
  const alias = requested.slice(1);
  const model = aliases && Object.hasOwn(aliases, alias) ? aliases[alias] : undefined;
  if (!alias || !validModel(model) || /^[@-]/.test(model) || ['inherit', 'bot-default'].includes(model)) {
    throw new Error(`请为 ${label} 的 ${requested} 映射当前工具支持的模型 ID`);
  }
  return model;
}

export function launchArgs(settings) {
  return launchKeys.flatMap(key => settings[key] ? [`--${key}`, settings[key]] : []);
}
