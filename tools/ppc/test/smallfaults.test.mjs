import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { CLI, EXAMPLE } from './helpers.mjs';

// Two faults that real chats met while closing slices (docs/parallel-plan.md, the second trial).

const run = (cwd, ...args) => spawnSync('node', [CLI, ...args], { cwd, encoding: 'utf8' });

test('ppc standards <id> shows that one, from the project or naming its folder', () => {
  const all = run(EXAMPLE, 'standards');
  assert.match(all.stdout, /^ {2}security /m);
  for (const p of [run(EXAMPLE, 'standards', 'experience'), run('/', 'standards', 'experience', EXAMPLE)]) {
    assert.equal(p.status, 0, p.stderr);
    assert.match(p.stdout, /^ {2}experience /m);
    assert.doesNotMatch(p.stdout, /^ {2}security /m);
  }
  assert.equal(run('/', 'standards', EXAMPLE).stdout, all.stdout, 'a folder alone, as before');
  const wrong = run(EXAMPLE, 'standards', 'experiense');
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /unknown standard experiense.*experience/);
});
