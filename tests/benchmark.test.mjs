import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { source } from '../src/release.mjs';
import { put, run, temp } from './helpers.mjs';

test('只汇总宿主实测用量：分离角色、模型和强度，缺项不补零，缓存与推理不重复累加', () => {
  const dir = temp('usage-only-');
  const command = [join(source, 'scripts/workflow-benchmark.mjs'), '--t3', '--usage-only', '--usage', 'usage.json'];
  const worker = { role: 'frontend', model: 'mid', effort: 'medium', hostTokens: 100, inputTokens: 70, cachedInputTokens: 50, outputTokens: 30, reasoningTokens: 10 };
  const reviewer = { role: 'spec', model: 'senior', effort: 'high', hostTokens: 200 };
  const baseline = Object.fromEntries(['fast', 'standard', 'repair', 'resume', 'cross', 'diagnosis', 'recheck', 'acceptance', 'held'].map(name => [name, 20]));
  baseline.full = [worker, reviewer];
  put(dir, 'usage.json', { baseline, optimized: { fast: [worker, { ...worker, effort: 'high' }], full: [worker, reviewer] } });
  const result = JSON.parse(run(dir, process.execPath, command));
  assert.equal(result.baseline.hostTotals.hostTokens, 480);
  assert.equal(result.baseline.hostTotals.inputTokens, null);
  assert.equal(result.optimized.hostTotals.hostTokens, null);
  assert.equal(result.optimized.host.full.hostTokens, 300);
  assert.equal(result.optimized.host.full.inputTokens, null);
  assert.equal(result.optimized.byModelRole.length, 3);
  assert.deepEqual(result.optimized.byModelRole[0], { ...worker, scenarios: ['fast', 'full'], records: 2,
    hostTokens: 200, inputTokens: 140, cachedInputTokens: 100, outputTokens: 60, reasoningTokens: 20 });
  for (const invalid of [[], [{ model: 'mid', hostTokens: 90 }], [{ ...worker, prompt: 'private' }], [{ ...worker, inputTokens: -1 }]]) {
    put(dir, 'usage.json', { baseline: { fast: invalid } });
    assert.match(run(dir, process.execPath, command, 1), /Token/);
  }
});

test('T3 专项基准：精简回执不减少审查、返修或验收要求，宿主指标与模拟分开', () => {
  const dir = temp('usage-t3-');
  const metrics = { inputTokens: 2380, cachedInputTokens: 1200, outputTokens: 600, agents: 2, elapsedMs: 1234, mcpCalls: 1 };
  put(dir, 'usage.json', { optimized: { fast: metrics } });
  const command = [join(source, 'scripts/workflow-benchmark.mjs'), '--t3', '--usage', 'usage.json'];
  const { baseline, optimized } = JSON.parse(run(dir, process.execPath, command));
  assert.equal(Object.keys(optimized.scenarios).length, 10);
  assert.deepEqual(optimized.host.fast, metrics);
  assert.equal(optimized.total.hostTokens, null);
  assert.equal(optimized.total.launchedAgents, 0);
  assert.equal(optimized.scenarios.held.reworks, 2);
  assert.equal(optimized.scenarios.recheck.reworks, 1);
  assert.equal(optimized.outcomes.held[0].rounds, 3);
  assert.equal(optimized.outcomes.acceptance[0].acceptance, 'failed');
  assert.equal(optimized.outcomes.recheck[0].rounds, 2);
  assert.equal(optimized.byCommand['e2e-record'].commands, 1);
  assert.equal(optimized.byCommand.preflight.commands, 2);
  assert.equal(optimized.byRole.reviewer.commands, baseline.byRole.reviewer.commands);
  assert.equal(optimized.total.recordedAgents, baseline.total.recordedAgents);
  assert.ok(optimized.total.outputChars < baseline.total.outputChars);
  put(dir, 'usage.json', { optimized: { fast: { agents: -1 } } });
  assert.match(run(dir, process.execPath, command, 1), /Token/);
});

test('工作流基准区分 CLI 输出、模拟回执与宿主用量，五类场景交付条件不变', () => {
  const dir = temp('usage-');
  put(dir, 'usage.json', { optimized: { fast: 1234 } });
  const command = [join(source, 'scripts/workflow-benchmark.mjs'), '--usage', 'usage.json'];
  const results = JSON.parse(run(dir, process.execPath, command));
  assert.deepEqual(Object.keys(results.optimized.scenarios), ['fast', 'standard', 'full', 'repair', 'resume']);
  assert.equal(results.optimized.scenarios.fast.hostTokens, 1234);
  assert.equal(results.optimized.scenarios.standard.hostTokens, null);
  assert.equal(results.baseline.scenarios.fast.hostTokens, null);
  assert.equal(results.optimized.scenarios.full.recordedAgents, 8);
  for (const [name, current] of Object.entries(results.optimized.scenarios)) {
    const prior = results.baseline.scenarios[name];
    assert.equal(current.recordedAgents, prior.recordedAgents);
    assert.equal(current.launchedAgents, 0);
    assert.ok(current.commands < prior.commands && current.commands > 0, name);
    assert.ok(current.outputChars > 0);
  }
  assert.ok(results.optimized.total.outputChars < results.baseline.total.outputChars);
  for (const breakdown of [results.optimized.byRole, results.optimized.byCommand]) {
    assert.equal(Object.values(breakdown).reduce((sum, row) => sum + row.outputChars, 0), results.optimized.total.outputChars);
  }
  assert.equal(results.optimized.byRole.reviewer.commands, 8);
  assert.equal(results.optimized.byRole.worker.commands, 6);
  put(dir, 'usage.json', { optimized: { fast: -1 } });
  assert.match(run(dir, process.execPath, command, 1), /Token/);
});
