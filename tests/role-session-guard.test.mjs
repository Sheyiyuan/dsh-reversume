import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = await esbuild.build({
  entryPoints: [resolve(root, 'src/client/role-session-guard.ts')],
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const { createRoleSessionGuard } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`
);

test('non-forced ensure is skipped while a reset is in flight', () => {
  const g = createRoleSessionGuard();
  const t = g.begin('r', true);
  assert.ok(t);
  assert.equal(g.begin('r', false), null);
  g.end('r', t);
  assert.ok(g.begin('r', false));
});

test('newer forced reset supersedes an older run', () => {
  const g = createRoleSessionGuard();
  const a = g.begin('r', true);
  const b = g.begin('r', true);
  assert.equal(g.isCurrent('r', a), false);
  assert.equal(g.isCurrent('r', b), true);
  g.end('r', a);
  assert.equal(g.busy('r'), true);
});

test('persist is de-duplicated: simulated effect loop terminates', () => {
  const g = createRoleSessionGuard();
  let writes = 0;
  // Simulate 1000 effect re-runs each wanting to persist the same mismatching id.
  for (let i = 0; i < 1000; i += 1) if (g.shouldPersist('r', 's1')) writes += 1;
  assert.equal(writes, 1);
  assert.equal(g.shouldPersist('r', 's2'), true);
});
