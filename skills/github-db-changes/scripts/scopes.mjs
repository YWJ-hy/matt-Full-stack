const identifier = '[a-z_][a-z0-9_$]*';
const pattern = new RegExp(`^(?:\\*|${identifier}\\.(?:\\*|${identifier}(?:\\.${identifier})?))$`);

export function checkObjects(objects) {
  if (!Array.isArray(objects) || !objects.length || !objects.every(key => typeof key === 'string' && pattern.test(key) && key.split('.').every(part => part.length <= 63))) {
    throw new Error('对象范围需为 schema.table.column、schema.table、schema.* 或 *');
  }
  return [...new Set(objects)].sort();
}

export function overlaps(left, right) {
  const a = left.split('.');
  const b = right.split('.');
  return a.slice(0, b.length).every((part, index) => part === '*' || b[index] === '*' || part === b[index]);
}

export function tableScope(objects) {
  return objects.some(key => key.split('.').length <= 2);
}

// For a new table, identify the business record independently of its proposed SQL name.
export function checkEntity(value, objects) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim() || value.length > 128 || !tableScope(objects)) {
    throw new Error('建表登记需要业务实体名称和表级范围');
  }
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function sameChangeScope(left, right) {
  return (left.entity !== undefined && left.entity === right.entity) ||
    left.objects.some(key => right.objects.some(other => overlaps(key, other)));
}
