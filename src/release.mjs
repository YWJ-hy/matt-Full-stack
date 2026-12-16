import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const source = fileURLToPath(new URL('../', import.meta.url));
export const version = JSON.parse(readFileSync(join(source, 'package.json'))).version;
const runtimeFiles = names => Object.fromEntries(names.map(name => [`.matt/runtime/${name}`, `templates/runtime/${name}`]));
export const workflowGuides = ['acceptance', 'adr', 'claims', 'coverage', 'diagnosis', 'dispatch', 'frontend-design',
  'full', 'issues', 'recovery', 'review', 'tasks', 'ux', 'worktrees'].map(name => `.agents/skills/matt-full-stack/references/${name}.md`);
export const issueAssets = {
  ...runtimeFiles(['issue-summary.mjs', 'github-issues.mjs', 'database-mcp/local-changes.mjs']),
  ...Object.fromEntries(['config', 'issues', 'scopes'].map(name => [`.matt/runtime/registry/${name}.mjs`, `skills/github-db-changes/scripts/${name}.mjs`])),
  '.matt/runtime/database-mcp/scopes.mjs': 'skills/github-db-changes/scripts/scopes.mjs',
};
export const managed = {
  ...issueAssets,
  ...runtimeFiles(['task-cli.mjs', 'task-prepare.mjs', 'task-e2e.mjs', 'orca-room.mjs', 'orca-access.mjs', 'orca-chat.mjs', 'review.mjs']),
  '.matt/orca/cli.mjs': 'templates/orca/cli.mjs',
  ...runtimeFiles(['worktree-codegraph.mjs', 'launch.mjs', 'task-flow.mjs', 'task-spec.mjs', 'task-split.mjs', 'task-coverage.mjs', 'task-progress.mjs']),
  ...runtimeFiles(['database-mcp/server.mjs', 'database-mcp/config.mjs', 'database-mcp/development.mjs', 'database-mcp/confirmation.mjs', 'database-mcp/package.json', 'database-mcp/package-lock.json']),
  ...runtimeFiles(['run.mjs', 'workflow.mjs', 'frontend-design.mjs', 'design.mjs', 'design-answer.mjs', 'ux-review.mjs', 'system-env.mjs', 'sessions.mjs', 'task-store.mjs', 'tasks.mjs', 'workspace-files.mjs', 'docs.mjs', 'adr.mjs']),
  '.matt/AI_SETUP.md': 'AI_SETUP.md',
  '.matt/ORCA_SETUP.md': 'ORCA_SETUP.md',
  '.matt/WORKFLOW_CONFIG.md': 'WORKFLOW_CONFIG.md',
  '.agents/skills/matt-full-stack/SKILL.md': 'templates/matt-full-stack/SKILL.md',
  ...Object.fromEntries(workflowGuides.map(path => [path, path.replace('.agents/skills/', 'templates/')])),
};
export const orcaManaged = {
  '.matt/sync-orca-models.cmd': 'templates/orca/sync-orca-models.cmd',
  ...Object.fromEntries(['bindings.mjs', 'launch.mjs', 'sync-models.mjs', 'team.json'].map(name => [`.matt/orca/${name}`, `templates/orca/${name}`])),
};
export const e2eManaged = {
  ...runtimeFiles(['package.json', 'package-lock.json', 'project.mjs', 'selftest/environment.yaml', 'selftest/config.mjs']),
  '.matt/model.env.example': 'templates/model.env.example',
};
export const blocks = { 'AGENTS.md': 'templates/instructions.md', '.gitignore': 'templates/ignores.txt' };
export const seeds = { '.matt/sessions.json': 'templates/sessions.json' };
export const specTemplates = ['shared.md', 'architecture.md', 'frontend.md', 'backend.md', 'data-model.md', 'delivery.md', 'tasks.md', 'task.md', 'standard.md', 'api.md', 'acceptance.md'];
export const e2eSeeds = {
  'e2e/matt.config.mjs': 'templates/matt.config.mjs',
  'e2e/login.mjs': 'templates/login.mjs',
};
