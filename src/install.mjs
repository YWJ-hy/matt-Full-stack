import { createHash, randomUUID } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { blocks, e2eManaged, e2eSeeds, managed, seeds, source, specTemplates, version } from './release.mjs';
import { discover } from './discover.mjs';
import { loadLedger } from '../templates/runtime/task-store.mjs';
import { skillSources } from './matt-skills.mjs';
import { askE2e } from './e2e-option.mjs';
import { issueSettings, parseWorkflow, savedFrontendDesign, savedProvider, validateProvider, workflowPath } from '../templates/runtime/workflow.mjs';
import { documentLocations, localChoice, marker } from '../templates/runtime/docs.mjs';
import { json } from '../templates/runtime/workspace-files.mjs';
import { askImpeccable } from './frontend-design-option.mjs';
import { inspectImpeccable, impeccableVersion } from './impeccable.mjs';
import { configFile, readConfigAt, standaloneConfig } from '../skills/github-db-changes/scripts/config.mjs';

const statePath = '.matt/manifest.json';
const retiredOrcaFiles = new Set([
  '.matt/ORCA_SETUP.md', '.matt/sync-orca-models.cmd', '.matt/runtime/task-e2e.mjs',
  ...['cli.mjs', 'bindings.mjs', 'launch.mjs', 'sync-models.mjs', 'team.json'].map(name => `.matt/orca/${name}`),
  ...['room', 'access', 'chat'].map(name => `.matt/runtime/orca-${name}.mjs`),
]);
// Earlier manifests recorded seed paths only. Upgrade known stock copies, preserving project edits.
const originalSpecSeeds = {
  'templates/spec/data-model.md': ['8b8e0683661d3bb4b5b7f4cda2bbcbc35c95589a3bbf150a196bd66bb0893bee'],
  'templates/spec/standard.md': ['d021f92e752a6e444000822a45ba97da0e4adc4b66b07d1d1ba2fae73d0b499b', '9271e64b3f0b4f7fb2f3fa9125967d5ac7a677ec1ecd44960ebe07e9abc57762'],
  'templates/spec/architecture.md': ['4aadf4767f017c2327c6dab41eeb6961250c729a3629c4e183f466c4d5fa69b1'],
  'templates/spec/api.md': ['c4f9872bf9a825d3e5cc7202d7224c9fdf321ee37463cb15ef0e0e946d691ae6', '22d2b0c413bdeb1bf43c889a33dc0d1e65f8445dab7a49e007b5c25f4b022281'],
  'templates/spec/backend.md': [
    'c1b0cf24d80716b6f889813800228bf1482e1c5a8a60f5eaeab7e0e4cd111e98',
    '8efa809e6a432773291b1d44556ba9a255aac55873cae3914ffeb639a57a39fe',
    'e557a3f18618b04a6db9b0e8a7b0288e8f730000d2378a246d3401c80d97388e',
    'd9e40bba2f923c5c2abbf2512f61da87e7e2c45b5ddda2ff2ae9d222ad13e630',
    '8f16d9a9e738be724ab9ebfe046bf9b534bb95a3c2000d2b9bd3b049b47bac64', '560baba294b889f1e292b3fe172c9f2f9e6e7effef00660370e4391f8de61527', '5395573706320889e6246b0f5ae44458c8b808f3a373b645b0b828e0236064f9'],
  'templates/spec/delivery.md': ['6de476c95c8531641524663fabb8fd99fe5f6363a3a7afe70eda1e483a5b4983', '32d46fdad25d5d25f08dc74a999268c6cc273a567874469c833bfc28390f106c', '704e557d3fb630ef01ae1fb217b4aa2d7d504e3797831a4a99e9f271c9f425c4', '0208cde115253d9384cf5797c55afe4bcf2f5cd54e6208efb41520fefbf87c5e', '3f8dac3c0333845e95cbb1f0d70edc284bbec87a70f05b11aebffd96e4c22dc5', '1c259dd13d84aa9135c119b55ad73f8bd2926ff1053ecdd59b7fc047cda52b8d'],
  'templates/spec/frontend.md': [
    'dc2bcbc81a2085dcee0638e04da2805010c08678b471e07e19b31aafdaf0afe9',
    'c358f2d8491d5a311de587ca9ec2a49feba289998a3104bca6044cb9fff195f3',
    'f0dd81ea711530c2355859ab4c2fc2d12442eb02cf2ac739355b7e3d27586f21',
    '8691fb3d5077cc2f1be536994767ebab539435436395d01eb8196473ee7f46c3', '6a6f9ba7e659cfe69410f3bdf25740dc5edb48098b9c6695853291931190cc47', '046a04bd2a7a8b8a74ea49c8c0c0d3ce8fc977e3e4d3087690c1d6a490d4bbcb'],
  'templates/spec/shared.md': [
    'fb0c760cd887bd55b8705c564ca11874dc3293d3674cef8c64e0847235f5363b',
    'd1f18af60a493872414282b4719a5ae69fbf13767ecee88d84b62320663036b6',
    '26bfb967aacec24129f6a01084e4b60c90848ad70d6073a1bd0a086bc91aa721',
    '781ade4d84194c485bcc86e9575dd045a12541b2d7df0589e978978d2c98c763',
    'bf494ec2c421bd3175e299254ba256a4a1c8898b0ab27abd924712871accdb16',
    '14d8009d6b1c2614a5cfe5e81e6a757c2dc9031e69ba6e4bfb685f450837bc27',
    'b3fa19e0a822d38057f2316576a5a89fcb69e3b572186e8e9c49fc352a739924',
    '8b5b4358d9f417034ba28b3b016de5d5bceb8f4110db67489dfec9d3f0924b22',
    '675987f9b17442a0a7228af5133df209238340d8308b4c394094b5444ddbf066',
    'a9313823f5a23db65dfddb70904a3302c7de4d9ef0049e2be64bba506de0d7dc',
  ],
  'templates/spec/tasks.md': [
    '2f4b878766e41efc4210a01cb5f5ef755f0e1754871fd0b2502e05378206537c',
    'a6aca9289b24bc3e1c67effcf1b741ceb0052b22f680da7c51e2147eba6437f7',
    '2c2df95d6dacaa8c0232209c47a02a31a9a959503fdcdef7d86a19398f556ae4',
  ],
  'templates/spec/task.md': ['f32e62507929f1a3f3fcae1bbdbc0c4bb614357296a12edc9a309a2d714486bc', 'bcd9f75941efbf67af1b53c7b96ee5ae99af2d86c5a4c2010919fc822925b67a', '41f92ecf5d6372a8ea2006f2f0dc22b55f26395874518a744c687831fd494785', 'c022ebdc9836b88c7503d9a0ae462b89e632bfbce2ce9ddab0e7ec155e15a440', '5d1f8b20b2875e976844a5c0bf7f06a78cab0cb4664f3d087208f54f48ca2f97'],
  'templates/spec/acceptance.md': ['6c47fa68c696c3fa9d6eed47ae6fa0c294f70f596e6f8393b4ee57db8cb5182b', 'e9df33d747e9682bd2868133a2314ae94de055d6d9dc5a259c865ba5211fa705', '0c1d0b2e6c7519012cb1a587571c9175238b4d8abc984a731cb659c64c55e3e0', '64ef428ac8732be81382dcc3615edafc544a60f98ed5392a9fe83b52480a5f93'],
};
const encode = value => JSON.stringify(value, null, 2) + '\n';
const digest = text => text === null ? null : createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
const template = name => readFileSync(join(source, name), 'utf8').replaceAll('\r\n', '\n');

function safePath(root, name) {
  let dest = root;
  const parts = name.split('/');
  for (const [index, part] of parts.entries()) {
    dest = join(dest, part);
    const stat = lstatSync(dest, { throwIfNoEntry: false });
    if (!stat) break;
    if (stat.isSymbolicLink() || (index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory() || existsSync(join(dest, '.git')))) {
      throw new Error(`路径属于子仓、链接或类型不符：${name}`);
    }
  }
  return join(root, name);
}

function read(root, name) {
  const dest = safePath(root, name);
  if (!existsSync(dest)) return null;
  const data = readFileSync(dest);
  if (!isUtf8(data)) throw new Error(`需要 UTF-8 文件：${name}`);
  return data.toString('utf8');
}

function section(name, content, body) {
  const marker = label => name === '.gitignore' ? `# matt-full-stack:${label}` : `<!-- matt-full-stack:${label} -->`;
  const start = marker('begin');
  const end = marker('end');
  const fresh = `${start}\n${body.trimEnd()}\n${end}`;
  const full = content ?? '';
  const newline = full.includes('\r\n') ? '\r\n' : '\n';
  const replacement = fresh.replaceAll('\n', newline);
  const from = full.indexOf(start);
  const to = full.indexOf(end);
  if (from === -1 && to === -1) {
    return { current: null, fresh, next: full + (full && !full.endsWith('\n') ? newline : '') + replacement + newline };
  }
  if (from < 0 || to < from || full.lastIndexOf(start) !== from || full.lastIndexOf(end) !== to) throw new Error(`请先修复重复或不完整的受管标记：${name}`);
  return { current: full.slice(from, to + end.length), fresh, next: full.slice(0, from) + replacement + full.slice(to + end.length) };
}

function atomicWrite(root, name, text) {
  const dest = safePath(root, name);
  mkdirSync(dirname(dest), { recursive: true });
  const temp = `${dest}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, text, { flag: 'wx', mode: lstatSync(dest, { throwIfNoEntry: false })?.mode ?? 0o644 });
    renameSync(temp, dest);
  } finally { if (existsSync(temp)) unlinkSync(temp); }
}

function frontendWorkspace(root) {
  const path = '.matt/workspace.json';
  if (!existsSync(safePath(root, path))) return discover(root).config;
  const mapping = json(root, path);
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) throw new Error(`${path} 需要 JSON 对象`);
  return mapping;
}

function migrateRegistry(root, backend, config, githubIssues) {
  const tracker = config.issueTracker;
  issueSettings(tracker);
  if (tracker?.dbChanges !== undefined) {
    if (config.dbChanges !== undefined) throw new Error('存在两份 dbChanges，请核对并只保留 issueTracker.dbChanges');
    return;
  }
  let path = '.matt/private/db-changes.json';
  let registry = readConfigAt(root, path);
  if (registry === undefined && backend) {
    if (typeof backend !== 'string' || /[\\/:]/.test(backend) || ['.', '..'].includes(backend)) throw new Error('迁移前请核对 backend.repo，须为直接子仓');
    path = `${backend}/${configFile}`;
    registry = readConfigAt(root, path);
  }
  if (registry === undefined) {
    if (config.dbChanges === undefined && !tracker?.enabled) return;
    path = workflowPath;
    registry = config.dbChanges === undefined ? { enabled: false } : config.dbChanges;
    if (registry?.enabled && registry.repositoryUrl === undefined && tracker?.enabled) {
      registry = { ...registry, repositoryUrl: `https://github.com/${tracker.repository}` };
    }
  }
  const legacy = standaloneConfig(registry, path);
  const target = githubIssues ?? (tracker?.enabled ? tracker.repository : undefined);
  if (legacy.enabled && target !== 'off' && legacy.repositoryUrl.toLowerCase() !== `https://github.com/${target}`.toLowerCase()) {
    throw new Error(`${path} 的改库登记仓与工单仓不一致或工单未启用。请核对在途登记，确认可同仓后指定 --github-issues OWNER/REPO，或用 --github-issues off 停用两者；不自动换仓`);
  }
  const dbChanges = { enabled: legacy.enabled && target !== 'off', database: registry.database === undefined ? 'development' : registry.database };
  config.issueTracker = { enabled: false, ...tracker, dbChanges };
  delete config.dbChanges;
  console.log(`迁移 ${path} → issueTracker.dbChanges enabled=${dbChanges.enabled} database=${dbChanges.database}，保留旧文件和本机登记`);
}

function upgradedWorkflow(text, version, githubIssues, root, backend, requestedE2e) {
  let config;
  try { config = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error(`${workflowPath} 需要有效的 JSON`); }
  const tracker = config?.issueTracker;
  if (tracker && typeof tracker === 'object') {
    const { syncMode, ...settings } = tracker;
    const legacy = syncMode === 'metadata-only' || syncMode === undefined && version.localeCompare('2.2.0', 'en', { numeric: true }) < 0;
    if (legacy) {
      if (tracker.enabled === true && githubIssues === undefined) throw new Error('旧匿名工单配置不会自动升级。确认允许外发业务摘要和进展后用 --github-issues OWNER/REPO，或用 --github-issues off 停用');
      if (tracker.enabled === true) {
        delete settings.autoSync;
        delete settings.progressComments;
      }
      config.issueTracker = settings;
    } else if (syncMode === 'summary') {
      config.issueTracker = { autoSync: false, progressComments: false, ...settings };
    }
  }
  if (config && (version.localeCompare('2.4.0', 'en', { numeric: true }) < 0 || config.dbChanges !== undefined)) {
    migrateRegistry(root, backend, config, githubIssues);
  }
  const oldProvider = config?.e2e?.provider === 'orca';
  if (oldProvider) {
    if (typeof config.e2e.enabled !== 'boolean') throw new Error(`${workflowPath} 的 e2e.enabled 必须为布尔值 true 或 false`);
    config.e2e = { ...config.e2e, enabled: requestedE2e ?? false, provider: requestedE2e ? 'midscene' : undefined };
    console.log(`原 Orca 验收配置已停用；${requestedE2e ? '按显式选择启用 Midscene' : '如需 Midscene，显式指定 --e2e on'}`);
  }
  return { workflow: parseWorkflow(encode(config)), migrated: oldProvider || tracker !== config?.issueTracker };
}

function sync(root, command, apply, keep, requestedE2e, requestedImpeccable, githubIssues, host, requestedProvider) {
  const previous = read(root, statePath);
  const state = previous === null ? { format: 1, version: '0.0.0', files: {} } : JSON.parse(previous);
  if (state.format !== 1 || !state.files || !/^\d+\.\d+\.\d+$/.test(state.version)) throw new Error('无法识别清单，请先检查其版本或恢复清单');
  if (version.localeCompare(state.version, 'en', { numeric: true }) < 0) throw new Error('当前工具早于已安装版本，请使用新版');
  if (command === 'update' && !previous) throw new Error('未初始化，请先运行 init');
  host ??= state.host;
  const t3 = host === 't3';
  if (previous && t3 !== (state.host === 't3')) {
    const active = loadLedger(root).tasks.filter(task => !task.parked && ['claimed', 'sent', 'accepted', 'working', 'held'].includes(task.status));
    if (active.length) throw new Error(`切换宿主前请先在原宿主交付、停写并交接或取消在途任务：${active.map(task => task.key).join('、')}`);
    console.log(`切换宿主 → ${host}；保留原宿主配置、任务历史和工作树。请先停止旧会话，不并行派单。`);
  }
  if (t3) console.log('host=t3 sessions=.matt/t3-sessions.json');
  const changes = [];
  const seeded = new Set(state.seeded ?? []);
  const oldWorkflow = read(root, workflowPath);
  if (oldWorkflow === null && seeded.has(workflowPath) && requestedE2e === undefined) throw new Error(`缺少 ${workflowPath}，请恢复文件或用 --e2e on|off 明确选择模式`);
  const workspace = frontendWorkspace(root);
  const { workflow, migrated } = upgradedWorkflow(oldWorkflow ?? encode({ e2e: { enabled: previous !== null } }),
    previous === null && oldWorkflow === null ? version : state.version, githubIssues, root, workspace.backend?.repo, requestedE2e);
  const enabled = requestedE2e ?? workflow.e2e.enabled;
  let provider = requestedProvider ?? savedProvider(workflow.e2e);
  if (!t3 && provider === 't3') {
    if (requestedProvider || enabled && requestedE2e === undefined) throw new Error('T3 浏览器需要 --host t3；切回通用模式请明确选择 --e2e off 或 --e2e-provider midscene');
    provider = undefined;
  }
  if (!provider && t3) provider = 't3';
  if (!provider && seeded.has('e2e/matt.config.mjs')) provider = 'midscene';
  if (!provider && enabled) provider = 'midscene';
  let workflowChanged = migrated;
  if (githubIssues !== undefined) {
    const tracker = githubIssues === 'off' ? { ...workflow.issueTracker, enabled: false }
      : issueSettings({ ...workflow.issueTracker, enabled: true, provider: 'github', repository: githubIssues });
    if (JSON.stringify(tracker) !== JSON.stringify(workflow.issueTracker)) {
      workflow.issueTracker = tracker;
      workflowChanged = true;
    }
  }
  if (workflow.issueTracker) console.log(`github-issues=${workflow.issueTracker.enabled ? workflow.issueTracker.repository : 'off'}（仅配置，不联网）`);
  if (workflow.issueTracker?.enabled) {
    const { autoSync, progressComments, dbChanges } = issueSettings(workflow.issueTracker);
    console.log(`后续业务摘要同步 autoSync=${autoSync} progressComments=${progressComments} 同仓改库登记=${dbChanges.enabled} database=${dbChanges.database}，请确认仓库成员可查看`);
  }
  if (oldWorkflow === null || enabled !== workflow.e2e.enabled || provider !== workflow.e2e.provider) {
    workflow.e2e.enabled = enabled;
    workflow.e2e.provider = provider;
    workflowChanged = true;
  }
  let designState = inspectImpeccable(root, workspace.frontend?.repo);
  const currentDesign = savedFrontendDesign(workflow.frontendDesign);
  const designProvider = requestedImpeccable === undefined
    ? currentDesign.provider
    : requestedImpeccable ? 'impeccable' : 'none';
  const frontendDesign = { ...currentDesign, provider: designProvider, choiceSource: requestedImpeccable === undefined ? currentDesign.choiceSource : 'explicit' };
  const shouldPersistDesign = oldWorkflow === null || requestedImpeccable !== undefined || workflow.frontendDesign !== undefined || designState.provider === 'impeccable';
  if (shouldPersistDesign && JSON.stringify(frontendDesign) !== JSON.stringify(workflow.frontendDesign ?? {})) {
    workflow.frontendDesign = frontendDesign;
    workflowChanged = true;
  }
  if (workflowChanged) changes.push({ name: workflowPath, old: oldWorkflow, next: encode(workflow), action: oldWorkflow === null ? 'seed' : 'configure' });
  seeded.add(workflowPath);
  const useMidscene = enabled && provider === 'midscene';
  console.log(`e2e.enabled=${enabled}（${enabled ? '开发 + E2E' : '仅开发'}） e2e.provider=${provider ?? '未选择'} frontendDesign.provider=${frontendDesign.provider}`);
  const files = {};
  let conflicts = 0;
  const hostFiles = t3 ? { 'AGENTS.md': 'templates/t3/instructions.md', '.matt/T3_CODE_SETUP.md': 'T3_CODE_SETUP.md' } : {};
  for (const [name, src] of Object.entries({ ...managed, ...e2eManaged, ...blocks, ...hostFiles })) {
    if (!useMidscene && Object.hasOwn(e2eManaged, name)) {
      if (state.files[name]) files[name] = state.files[name];
      continue;
    }
    const old = read(root, name);
    const body = name.endsWith('.cmd') ? template(src).replaceAll('\n', '\r\n') : template(src);
    const { current, fresh, next } = Object.hasOwn(blocks, name) ? section(name, old, body) : { current: old, fresh: body, next: body };
    const local = digest(current);
    const upstream = digest(fresh);
    const base = state.files[name];
    files[name] = { upstream };
    if (local === upstream) continue;
    if ((!base && current === null) || (base && local === base.upstream)) {
      changes.push({ name, old, next, action: old === null ? 'create' : 'update' });
    } else if (name !== '.gitignore' && current !== null && (keep.has(name) || (base?.upstream === upstream && base?.kept === local))) {
      files[name].kept = local;
      console.log(`keep ${name}`);
    } else {
      conflicts++;
      console.log(`CONFLICT ${name} base=${base?.upstream ?? '-'} local=${local ?? '-'} upstream=${upstream}\n  模板 ${join(source, src)}`);
    }
  }
  for (const name of keep) if (!Object.hasOwn(files, name) || name === '.gitignore') throw new Error(`无法保留此路径：${name}`);
  const retired = new Set(Object.keys(state.files).filter(name => !Object.hasOwn(files, name)));
  for (const name of retiredOrcaFiles) {
    if (!retired.has(name)) continue;
    const old = read(root, name);
    const base = state.files[name];
    if (old !== null && (base.kept || digest(old) !== base.upstream)) continue;
    if (old !== null) changes.push({ name, old, action: 'remove-retired' });
    retired.delete(name);
  }
  for (const [directory, resources] of Object.entries(skillSources)) {
    const skill = directory.split('/')[1];
    const prefix = `.agents/skills/${skill}/`;
    if (!retired.has(`${prefix}SKILL.md`)) continue;
    const removals = [];
    let customized = false;
    for (const resource of resources) {
      const name = prefix + resource;
      const old = read(root, name);
      if (old === null) continue;
      const base = state.files[name];
      if (!base || base.kept || digest(old) !== base.upstream || digest(old) !== digest(template(`vendor/mattpocock/${skill}/${resource}`))) {
        customized = true;
        break;
      }
      removals.push({ name, old, action: 'remove-duplicate' });
    }
    if (customized) {
      console.log(`保留含本地改动的 skill，请核对同名入口 ${prefix}`);
      continue;
    }
    for (const change of removals) { changes.push(change); retired.delete(change.name); }
  }
  for (const name of retired) console.log(`retired (保留原文件，停止管理) ${name}`);
  const projectSeeds = { ...(t3 ? { '.matt/t3-sessions.json': 'templates/t3/sessions.json' } : seeds), ...(useMidscene ? e2eSeeds : {}), '.matt/workspace.json': null };
  const localDocs = read(root, localChoice);
  const useLocalTemplates = seeded.has('.matt/spec-templates/shared.md') || localDocs !== null || existsSync(safePath(root, marker)) ||
    discover(root).candidates.some(({ repo }) => existsSync(join(root, repo, marker)));
  if (useLocalTemplates) {
    const docs = documentLocations(root, workspace);
    if (docs.status === 'ambiguous') throw new Error('存在多份文档配置，请先用 matt docs 查看候选并选择 --owner');
    if (localDocs === null && docs.source) changes.push({ action: 'seed', name: localChoice, old: null, next: encode({ expectedOwner: docs.owner }) });
  }
  const templates = useLocalTemplates ? '.matt/spec-templates' : 'spec/_templates';
  for (const name of specTemplates) projectSeeds[`${templates}/${name}`] = `templates/spec/${name}`;
  for (const [name, src] of Object.entries(projectSeeds)) {
    if (!seeded.has(name) && !existsSync(safePath(root, name))) changes.push({ name, old: null, next: src ? template(src) : encode(workspace), action: 'seed' });
    if (seeded.has(name) && Object.hasOwn(originalSpecSeeds, src)) {
      const old = read(root, name);
      if (originalSpecSeeds[src].includes(digest(old))) changes.push({ name, old, next: template(src), action: 'update' });
    }
    seeded.add(name);
  }
  const manifest = encode({ format: 1, version, host: t3 ? host : undefined, files, seeded: [...seeded] });
  if (digest(previous) !== digest(manifest)) changes.push({ name: statePath, old: previous, next: manifest, action: 'manifest' });
  for (const change of changes) console.log(`${change.action} ${change.name}`);
  if (conflicts) throw new Error(`${conflicts} 处冲突，本次未应用；请对比模板或查看 AI_SETUP.md 的 --keep`);
  // Verify the optional child install before committing the parent's workflow and manifest.
  if (requestedImpeccable === true && !designState.skill) {
    const checkout = designState.root;
    if (!checkout) throw new Error('已选择 Impeccable，请核对 .matt/workspace.json 的 frontend.repo 是否为共同父目录下的实际 Git 子仓');
    console.log(`install impeccable@${impeccableVersion} (${checkout})`);
    if (apply) {
      installImpeccable(checkout);
      designState = inspectImpeccable(root, workspace.frontend.repo);
      if (!designState.skill) throw new Error(`Impeccable 安装后缺少 ${join(checkout, '.agents/skills/impeccable/SKILL.md')}，请核对安装结果`);
    }
  } else if (designProvider === 'impeccable' && !designState.skill) {
    console.log(`Impeccable ${designState.status}：缺少前端 skill，请核对现有设计资产及安装状态。`);
  }
  if (requestedImpeccable === true && (apply || designState.skill)) {
    if (!designState.paths?.launcher) throw new Error('Impeccable 缺少本平台的启动器，请维护者修复前端 skill');
    if (frontendDesign.skillDigest && frontendDesign.skillDigest !== designState.versions.skillDigest) throw new Error('Impeccable skillDigest 与项目锁不符，请核对已安装分发包');
  }
  if (apply) for (const { name, old, next, action } of changes) {
    if (read(root, name) !== old) throw new Error(`文件在预览后发生变化：${name}，请重新运行`);
    if (action === 'remove-duplicate' || action === 'remove-retired') unlinkSync(safePath(root, name));
    else atomicWrite(root, name, next);
  }
  console.log(`${apply ? 'applied' : 'preview'} ${version} changes=${changes.length}`);
  return { ...workflow.e2e, host, frontendDesign, impeccable: designState };
}

function installImpeccable(checkout) {
  const args = ['--yes', `impeccable@${impeccableVersion}`, 'install', '--yes', '--providers=codex', '--scope=project', '--no-hooks'];
  const options = { cwd: checkout, stdio: 'inherit', windowsHide: true };
  if (process.platform === 'win32') {
    // Node cannot execute .cmd directly. Only fixed arguments enter cmd, never the checkout path.
    execFileSync('cmd.exe', ['/d', '/c', 'npx.cmd', ...args], {
      ...options, env: { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' },
    });
  } else execFileSync('npx', args, options);
}

export async function install(root, command, apply, keep, requestedE2e, requestedImpeccable, githubIssues, host, requestedProvider) {
  if (host !== undefined && !['generic', 't3'].includes(host)) throw new Error('--host 仅支持 generic 或 t3');
  validateProvider(requestedProvider);
  const fresh = !existsSync(safePath(root, statePath));
  if (fresh && discover(root).candidates.length < 2) throw new Error('首次安装需要在包含至少两个独立 Git 子仓库的共同父目录执行');
  if (!apply) return sync(root, command, false, keep, requestedE2e, requestedImpeccable, githubIssues, host, requestedProvider);
  const hasWorkflow = existsSync(safePath(root, workflowPath));
  if (host !== 't3' && fresh && command === 'init' && requestedE2e === undefined && !hasWorkflow) requestedE2e = await askE2e();
  if (host !== 't3' && fresh && command === 'init' && requestedImpeccable === undefined && !hasWorkflow) requestedImpeccable = await askImpeccable();
  return withInstallLock(root, () => sync(root, command, true, keep, requestedE2e, requestedImpeccable, githubIssues, host, requestedProvider));
}

export function withInstallLock(root, operation) {
  const lock = safePath(root, '.matt/install.lock');
  mkdirSync(dirname(lock), { recursive: true });
  const fd = openSync(lock, 'wx');
  try {
    writeFileSync(fd, String(process.pid));
    return operation();
  } finally { closeSync(fd); unlinkSync(lock); }
}
