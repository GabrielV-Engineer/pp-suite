import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { setAppCheck, LifecycleError } from '../src/lifecycle.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, repo } from './helpers.mjs';

// The audit of the first slice with screens names the command that opens the real app (`app.check` in .architect/ui.md). The design is
// closed to the agent's own edits while a slice is in progress (docs/enforcement.md, R1), so ppc writes that one field for it, and nothing
// else in the design.

const UI = '.architect/ui.md';
const read = (dir) => readFileSync(join(dir, UI), 'utf8');
const fails = (fn, pattern) => assert.throws(fn, (e) => e instanceof LifecycleError && pattern.test(e.message));

/** The example with screens, and no app.check yet. */
function withoutCheck(t) {
  const r = repo(t, { screens: true });
  r.write({ [UI]: read(r.dir).replace(/^app:\n( {2}.*\n)+/m, '') });
  r.git('commit', '-q', '-am', 'no app.check yet');
  return r;
}

test('app-check writes app.check into the interface document and changes nothing else', (t) => {
  const r = withoutCheck(t);
  const before = read(r.dir);
  assert.ok(validateModel(loadProject(r.dir)).some((f) => f.rule === 'U07'), 'the example without app.check should warn U07');
  setAppCheck(r.dir, 'npm run ui-check');
  assert.equal(loadProject(r.dir).ui.data.app.check, 'npm run ui-check');
  assert.ok(!validateModel(loadProject(r.dir)).some((f) => f.rule === 'U07'));
  const added = read(r.dir).split('\n').filter((line) => !before.split('\n').includes(line));
  assert.deepEqual(added.map((l) => l.trim()), ['app:', 'check: npm run ui-check']);
});

test('app-check replaces a command that was there', (t) => {
  const r = repo(t, { screens: true });
  setAppCheck(r.dir, 'node scripts/screens.mjs');
  assert.equal(loadProject(r.dir).ui.data.app.check, 'node scripts/screens.mjs');
});

test('app-check needs a command and an interface document', (t) => {
  const r = withoutCheck(t);
  fails(() => setAppCheck(r.dir, ' x '), /the command that opens the real app/);
  fails(() => setAppCheck(r.dir, undefined), /the command that opens the real app/);
  assert.ok(!('app' in loadProject(r.dir).ui.data), 'a refused call writes nothing');
  rmSync(join(r.dir, UI));
  fails(() => setAppCheck(r.dir, 'npm run ui-check'), /no \.architect\/ui\.md/);
});

test('ppc app-check runs from the command line', (t) => {
  const r = withoutCheck(t);
  const out = spawnSync('node', [CLI, 'app-check', 'npm run ui-check', r.dir], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /app\.check/);
  assert.equal(loadProject(r.dir).ui.data.app.check, 'npm run ui-check');
});
