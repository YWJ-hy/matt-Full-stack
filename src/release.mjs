import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const source = fileURLToPath(new URL('../', import.meta.url));
export const version = JSON.parse(readFileSync(join(source, 'package.json'))).version;
const runtimeFiles = names => Object.fromEntries(names.map(name => [`.matt/runtime/${name}`, `templates/runtime/${name}`]));
export const managed = {
  ...runtimeFiles(['worktree-codegraph.mjs', 'task-flow.mjs', 'task-spec.mjs', 'task-coverage.mjs', 'task-progress.mjs', 'github-issues.mjs']),
  '.matt/runtime/database-mcp/scopes.mjs': 'skills/github-db-changes/scripts/scopes.mjs',
  ...runtimeFiles(['database-mcp/local-changes.mjs', 'database-mcp/server.mjs', 'database-mcp/config.mjs', 'database-mcp/development.mjs', 'database-mcp/confirmation.mjs', 'database-mcp/package.json', 'database-mcp/package-lock.json']),
  ...runtimeFiles(['run.mjs', 'workflow.mjs', 'frontend-design.mjs', 'design.mjs', 'design-answer.mjs', 'ux-review.mjs', 'system-env.mjs', 'sessions.mjs', 'task-store.mjs', 'tasks.mjs', 'workspace-files.mjs', 'docs.mjs', 'adr.mjs']),
  '.matt/AI_SETUP.md': 'AI_SETUP.md',
  '.matt/ORCA_SETUP.md': 'ORCA_SETUP.md',
  '.matt/WORKFLOW_CONFIG.md': 'WORKFLOW_CONFIG.md',
  '.agents/skills/matt-full-stack/SKILL.md': 'templates/matt-full-stack/SKILL.md',
  '.agents/skills/matt-full-stack/references/acceptance.md': 'templates/matt-full-stack/references/acceptance.md',
  '.agents/skills/matt-full-stack/references/dispatch.md': 'templates/matt-full-stack/references/dispatch.md',
  '.agents/skills/matt-full-stack/references/issues.md': 'templates/matt-full-stack/references/issues.md',
  '.agents/skills/matt-full-stack/references/tasks.md': 'templates/matt-full-stack/references/tasks.md',
  '.agents/skills/matt-full-stack/references/coverage.md': 'templates/matt-full-stack/references/coverage.md',
  '.agents/skills/matt-full-stack/references/claims.md': 'templates/matt-full-stack/references/claims.md',
  '.agents/skills/matt-full-stack/references/review.md': 'templates/matt-full-stack/references/review.md',
  '.agents/skills/matt-full-stack/references/ux.md': 'templates/matt-full-stack/references/ux.md',
  '.agents/skills/matt-full-stack/references/frontend-design.md': 'templates/matt-full-stack/references/frontend-design.md',
  '.agents/skills/matt-full-stack/references/worktrees.md': 'templates/matt-full-stack/references/worktrees.md',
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
