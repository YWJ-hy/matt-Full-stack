import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { source } from '../src/release.mjs';
import { put, run, temp } from './helpers.mjs';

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
