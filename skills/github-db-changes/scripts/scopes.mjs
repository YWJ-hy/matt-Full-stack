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
