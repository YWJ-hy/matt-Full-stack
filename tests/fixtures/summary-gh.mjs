import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

const original = childProcess.spawnSync;
childProcess.spawnSync = (file, args, options) => {
  if (file !== 'gh') return original(file, args, options);
  const store = JSON.parse(readFileSync('summary-remote.json', 'utf8'));
  const [, , , , method, path] = args;
  const base = 'repos/account/private-tasks';
  const user = { id: 23, login: 'alice' };
  const input = options.input && JSON.parse(options.input);
  const number = Number(path.split('/')[4]);
  const issue = store.issues.find(item => item.number === number);
  const labels = names => names.map(name => ({ name }));
  let result;
  if (store.offline) return { status: 1 };
  if (path === 'user') result = user;
  else if (path === base) result = { full_name: base.slice(6), private: true, visibility: 'private', has_issues: true };
  else if (path.startsWith(base + '/labels?')) result = [store.labels];
  else if (path === base + '/labels') {
    store.labels.push(input);
    result = input;
  } else if (path.includes('/comments?')) result = [store.comments.filter(item => item.number === number)];
  else if (path.endsWith('/comments')) {
    result = { ...input, number, user };
    store.comments.push(result);
  } else if (path.includes('/dependencies/')) result = [[]];
  else if (path.includes('?labels=db-change')) result = [store.issues.filter(item => item.labels.some(label => label.name === 'db-change'))];
  else if (path.includes('/issues?')) result = [store.issues];
  else if (method === 'POST' && path === base + '/issues') {
    result = { ...input, labels: labels(input.labels ?? []), number: 11, id: 201, user, state: 'open', repository_url: `https://api.github.com/${base}` };
    store.issues.push(result);
  } else if (method === 'PATCH') {
    result = Object.assign(issue, input, input.labels ? { labels: labels(input.labels) } : {});
  } else if (method === 'GET') result = issue;
  if (!result) throw new Error(`unexpected request ${method} ${path}`);
  if (method !== 'GET') store.writes++;
  writeFileSync('summary-remote.json', JSON.stringify(store));
  if (store.lost && path.endsWith('/comments')) return { status: 1 };
  return { status: 0, stdout: JSON.stringify(result) };
};
syncBuiltinESMExports();
