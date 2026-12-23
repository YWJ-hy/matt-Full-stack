import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const source = fileURLToPath(new URL('../', import.meta.url));
export const version = JSON.parse(readFileSync(join(source, 'package.json'))).version;
const runtimeFiles = names => Object.fromEntries(names.map(name => [`.matt/runtime/${name}`, `templates/runtime/${name}`]));
export const workflowGuides = ['acceptance', 'adr', 'claims', 'coverage', 'diagnosis', 'dispatch',
  'full', 'issues', 'recovery', 'review', 'sources', 't3', 't3-team', 'tasks', 'worktrees'].map(name => `.agents/skills/matt-full-stack/references/${name}.md`);
export const issueAssets = {
  ...runtimeFiles(['issue-summary.mjs', 'github-issues.mjs', 'database-mcp/local-changes.mjs']),
  ...Object.fromEntries(['config', 'issues', 'scopes'].map(name => [`.matt/runtime/registry/${name}.mjs`, `skills/github-db-changes/scripts/${name}.mjs`])),
  '.matt/runtime/database-mcp/scopes.mjs': 'skills/github-db-changes/scripts/scopes.mjs',
};
export const managed = {
  ...issueAssets,
  ...runtimeFiles(['t3-team.mjs', 't3-projects.mjs', 't3-mcp.mjs', 't3-acceptance.mjs']),
  ...runtimeFiles(['task-cli.mjs', 'task-briefing.mjs', 'task-prepare.mjs', 'task-stages.mjs', 'spec-audit.mjs', 'spec-sources.mjs', 'review.mjs', 't3.mjs', 't3-e2e.mjs']),
  ...runtimeFiles(['worktree-setup.mjs', 'worktree-codegraph.mjs', 'launch.mjs', 'task-flow.mjs', 'task-spec.mjs', 'task-split.mjs', 'task-coverage.mjs', 'task-progress.mjs']),
  ...runtimeFiles(['database-mcp/server.mjs', 'database-mcp/config.mjs', 'database-mcp/development.mjs', 'database-mcp/confirmation.mjs', 'database-mcp/package.json', 'database-mcp/package-lock.json']),
  ...runtimeFiles(['run.mjs', 'workflow.mjs', 'system-env.mjs', 'sessions.mjs', 'task-store.mjs', 'tasks.mjs', 'workspace-files.mjs', 'docs.mjs', 'adr.mjs']),
  '.matt/AI_SETUP.md': 'AI_SETUP.md',
  '.matt/WORKFLOW_CONFIG.md': 'WORKFLOW_CONFIG.md',
  '.agents/skills/matt-full-stack/SKILL.md': 'templates/matt-full-stack/SKILL.md',
  '.agents/skills/matt-full-stack/agents/openai.yaml': 'templates/matt-full-stack/agents/openai.yaml',
  ...Object.fromEntries(workflowGuides.map(path => [path, path.replace('.agents/skills/', 'templates/')])),
};
export const e2eManaged = {
  ...runtimeFiles(['package.json', 'package-lock.json', 'project.mjs', 'selftest/environment.yaml', 'selftest/config.mjs']),
  '.matt/model.env.example': 'templates/model.env.example',
};
export const blocks = { 'AGENTS.md': 'templates/instructions.md', '.gitignore': 'templates/ignores.txt' };
export const seeds = { '.matt/sessions.json': 'templates/sessions.json' };
export { specTemplates } from '../templates/runtime/spec-audit.mjs';
export const e2eSeeds = {
  'e2e/matt.config.mjs': 'templates/matt.config.mjs',
  'e2e/login.mjs': 'templates/login.mjs',
};
