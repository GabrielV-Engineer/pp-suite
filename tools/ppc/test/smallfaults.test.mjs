import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from 'yaml';
import { finish, start } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { CLI, EXAMPLE, lines, repo } from './helpers.mjs';

// Two faults that real chats met while closing slices (docs/parallel-plan.md, the second trial).

const run = (cwd, ...args) => spawnSync('node', [CLI, ...args], { cwd, encoding: 'utf8' });

for (const claimed of [false, true]) test(`ppc finish ${claimed ? 'counts a page a component claims' : 'does not count a log among the production lines, and says what it left out'}`, (t) => {
  const r = repo(t);
  const bp = join(r.dir, '.architect/blueprint.yaml');
  const text = readFileSync(bp, 'utf8');
  writeFileSync(bp, /^default_mode:/m.test(text) ? text : `${text}\ndefault_mode: light\n`);
  const id = loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').data.components[0];
  const doc = parseDocument(readFileSync(bp, 'utf8'));
  for (const c of doc.get('components').items) {
    c.delete('paths');
    if (c.get('id') === id) c.set('paths', ['backend/**', ...(claimed ? ['LOG.md'] : [])]);
  }
  writeFileSync(bp, String(doc));
  r.commit('chore: settings', {});
  start(r.dir, 'SL-001');
  const commit = (message, files) => {
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(join(r.dir, path, '..'), { recursive: true });
      writeFileSync(join(r.dir, path), body);
    }
    r.git('add', '--', ...Object.keys(files));
    r.git('commit', '-q', '-m', message);
    return spawnSync('git', ['rev-parse', 'HEAD'], { cwd: r.dir, encoding: 'utf8' }).stdout.trim();
  };
  const build = commit('build(SL-001): code', { 'backend/src/a.ts': lines(3), 'tests/a.test.ts': lines(2) });
  const docs = commit('docs: what the slice met', { 'LOG.md': lines(5) });
  const audit = { commits: [{ sha: build, kind: 'build' }, { sha: docs, kind: 'docs' }], tests_added: 1, decisions: [], debt_created: [], deviations: [] };
  const result = finish(r.dir, 'SL-001', audit);
  assert.equal(result.production_lines, claimed ? 8 : 3);
  assert.equal(result.documentation_lines, claimed ? undefined : 5);
  assert.equal(result.test_lines, 2);
});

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
