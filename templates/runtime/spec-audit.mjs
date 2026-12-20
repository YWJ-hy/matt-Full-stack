import { existsSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { packageId, specLocation } from './task-spec.mjs';
import { read, safePath } from './workspace-files.mjs';
import { sourceIndex } from './spec-sources.mjs';

export const specTemplates = ['shared.md', 'architecture.md', 'frontend.md', 'backend.md', 'data-model.md', 'delivery.md', 'tasks.md', 'task.md', 'standard.md', 'api.md', 'acceptance.md'];

function referenceIssue(dir, file, target) {
  const path = target.split(/[?#]/, 1)[0];
  if (!path || /^(?:https?:|mailto:)/i.test(path)) return;
  try {
    const decoded = decodeURIComponent(path);
    const name = relative(dir, resolve(dir, dirname(file), decoded));
    if (isAbsolute(decoded) || /^(?:[a-z]+:|[\\/])/i.test(decoded) || isAbsolute(name) || name.split(sep)[0] === '..') return '引用应使用需求内相对路径';
    if (!name || decoded.endsWith('/')) return;
    if (!existsSync(safePath(dir, name))) return '找不到引用文件';
  } catch { return '引用格式无效或路径不安全'; }
}

export function auditSpec(root, id, tasks) {
  const { dir } = specLocation(root, id);
  if (!existsSync(dir)) throw new Error('找不到需求目录，请核对需求 ID');
  const approved = tasks.filter(task => task.key.split('/')[1] === id && task.status !== 'canceled');
  const warnings = [];
  const paragraphs = new Map();
  const warn = (file, code, message, line) => warnings.push({ file, line, code, message });
  let sources;
  try { sources = sourceIndex(root, dir, read(dir, 'shared.md') ?? read(dir, 'task.md')); }
  catch (error) { warn('sources', 'invalid-source', error.message); }
  function inspect(file, name, code) {
    const text = read(dir, file);
    const active = approved.some(task => !code || packageId(task.key.split('/')[2] ?? '') === code);
    const entries = new Set();
    let fence, managed = false;
    for (const [index, raw] of text.split(/\r?\n/).entries()) {
      const line = index + 1;
      const marker = raw.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker.startsWith(fence)) fence = undefined;
        continue;
      }
      if (raw.startsWith('<!-- matt:progress ')) managed = true;
      if (raw.startsWith('<!-- /matt:progress -->')) managed = false;
      if (fence || managed) continue;
      const content = raw.replace(/`[^`]*`/g, '').trim();
      const draftDesign = (name === 'data-model.md' && /^# .*待评审/.test(content)) ||
        (name === 'shared.md' && /\[[^\]]*(?:待评审|草案)[^\]]*\]\((?:\.\/)?data-model\.md(?:#[^)]*)?\)/.test(content));
      if (active && (draftDesign || /^# .*草案/.test(content) || /尚?未获(?:得)?开工批准|尚未授权开工|当前未获批/.test(content))) {
        warn(file, 'stale-draft', '已有任务获批，核对草案或未批准表述是否过期', line);
      }
      if (name === 'delivery.md' && /^#{1,6}\s+.*(?:候选\s*[0-9a-f]{7,}|复审|返修复测|第.+轮.*审查|启动回执|构建日志)/i.test(content)) {
        warn(file, 'process-log', '交付单只保留当前结论和未解风险，逐轮过程留在私有记录', line);
      }
      const entry = /^(Pending|Integration|Provides):\s*([^|]+)/.exec(content);
      if (entry) {
        const key = `${entry[1]}: ${entry[2].trim()}`;
        if (entries.has(key)) warn(file, 'duplicate-record', `重复记录 ${key}`, line);
        entries.add(key);
      } else if (content.length >= 60 && !/^[#|<>]/.test(content)) {
        const prior = paragraphs.get(raw.trim());
        if (prior) warn(file, 'duplicate-text', `与 ${prior} 有相同长段落，核实是否应改用引用`, line);
        else paragraphs.set(raw.trim(), `${file}:${line}`);
      }
      const targets = [...content.matchAll(/\]\((?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\)/g)].map(match => match[1] ?? match[2]);
      if (name === 'api.md' && content.startsWith('API-File:')) {
        const target = content.slice(9).trim();
        if (sources && /^R\d+$/.test(target)) {
          try { sources.validate(target); }
          catch (error) { warn(file, 'invalid-source', error.message, line); }
        } else targets.push(target);
      }
      for (const target of targets) {
        const base = content.startsWith('API-File:') ? 'api.md' : file;
        const issue = referenceIssue(dir, base, target);
        if (issue) warn(file, 'invalid-reference', issue, line);
      }
    }
  }
  function scan(folder, code) {
    const location = folder ? safePath(dir, folder, { directory: true }) : dir;
    for (const entry of readdirSync(location, { withFileTypes: true })) {
      const name = entry.name;
      const file = folder ? `${folder}/${name}` : name;
      try {
        if (entry.isDirectory()) {
          if (['design', 'sources'].includes(name) && !folder) continue;
          if (name === 'delivery-sql' && !folder.endsWith('delivery-sql')) { scan(file, code); continue; }
          if (!folder && /^T\d+$/.test(packageId(name))) { scan(file, packageId(name)); continue; }
        } else if (entry.isFile()) {
          if (folder.endsWith('delivery-sql') && name.endsWith('.sql')) continue;
          if (!folder.endsWith('delivery-sql') && specTemplates.includes(name)) { inspect(file, name, code); continue; }
        }
        warn(file, 'unexpected-entry', '非模板文件或目录，核实用途；通信、审查及临时材料不进入规格');
      } catch (error) { warn(file, 'unreadable', error.message); }
    }
  }
  scan('');
  return { requirement: id, warnings };
}
