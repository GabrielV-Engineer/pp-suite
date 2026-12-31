import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI, repo } from './helpers.mjs';

// `ppc secrets` and `ppc dependencies` (docs/standards.md, "Secrets and dependencies"). The scanners are stand-ins (test/fake-scan).

const FAKE = fileURLToPath(new URL('./fake-scan', import.meta.url));
const SECRET = 'FAKE_SECRET_abc';
const ZERO = '0'.repeat(40);

/** A PATH with git, node and sh, and the scanners only when asked: the machine that runs the tests may have the real ones. */
function machine(t, { scanners = true } = {}) {
  const bin = mkdtempSync(join(tmpdir(), 'ppc-bin-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  for (const name of ['git', 'sh', 'env']) symlinkSync(spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim(), join(bin, name));
  symlinkSync(process.execPath, join(bin, 'node'));
  writeFileSync(join(bin, 'ppc'), `#!/bin/sh\nexec node ${CLI} "$@"\n`);
  chmodSync(join(bin, 'ppc'), 0o755);
  return { ...process.env, PATH: [...(scanners ? [FAKE] : []), bin].join(delimiter) };
}
const ppc = (env, dir, args, input) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, env, encoding: 'utf8', input: input ?? '' });
  return { code: r.status, text: r.stdout + r.stderr };
};
/** A project with a remote that has its first commit. */
function pushed(t) {
  const r = repo(t);
  const remote = mkdtempSync(join(tmpdir(), 'ppc-remote-'));
  t.after(() => rmSync(remote, { recursive: true, force: true }));
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  r.git('remote', 'add', 'origin', remote);
  r.git('push', '-q', '-u', 'origin', 'main');
  return r;
}

test('secrets: finds one in a commit that was not pushed, says where, and never prints it', (t) => {
  const r = pushed(t);
  const env = machine(t);
  assert.equal(ppc(env, r.dir, ['secrets']).code, 0);
  const sha = r.commit('add', { 'src/a.js': `${SECRET}\n` });
  const { code, text } = ppc(env, r.dir, ['secrets']);
  assert.equal(code, 1);
  assert.match(text, /src\/a\.js:1/);
  assert.ok(text.includes(`${sha}:src/a.js:fake-rule:1`));
  assert.ok(!text.includes(SECRET));
});

test('secrets: taken out in a later commit, it is still in the history that would be pushed', (t) => {
  const r = pushed(t);
  r.commit('add', { 'src/a.js': `${SECRET}\n` });
  r.commit('out', { 'src/a.js': 'clean\n' });
  assert.equal(ppc(machine(t), r.dir, ['secrets']).code, 1);
});

test('secrets: one written while a merge was resolved is seen, and a comment in the code does not silence it', (t) => {
  const r = pushed(t);
  r.git('checkout', '-q', '-b', 'other');
  r.commit('theirs', { 'src/a.js': 'theirs\n' });
  r.git('checkout', '-q', 'main');
  r.commit('ours', { 'src/a.js': 'ours\n' });
  spawnSync('git', ['merge', '-q', 'other'], { cwd: r.dir });
  r.commit('merge', { 'src/a.js': `${SECRET} // gitleaks:allow\n` });
  assert.equal(ppc(machine(t), r.dir, ['secrets']).code, 1);
});

test('secrets: a scanner that is missing, fails or cannot read git is "not known", never "none"', (t) => {
  const r = pushed(t);
  r.commit('add', { 'src/a.js': 'x\n' });
  const missing = ppc(machine(t, { scanners: false }), r.dir, ['secrets']);
  assert.equal(missing.code, 3);
  assert.match(missing.text, /not known.*not installed/is);
  const broken = ppc({ ...machine(t), FAKE_BREAK: '2' }, r.dir, ['secrets']);
  assert.equal(broken.code, 3);
  const outside = mkdtempSync(join(tmpdir(), 'ppc-nogit-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  assert.equal(ppc(machine(t), outside, ['secrets']).code, 3);
});

test('secrets --since: the commits after it; with none, or one that is gone, those the main branch lacks, or all', (t) => {
  const r = pushed(t);
  r.commit('old', { 'src/a.js': `${SECRET}\n` });
  r.git('push', '-q', 'origin', 'main');
  const env = machine(t);
  const since = (ref) => ppc(env, r.dir, ['secrets', '--since', ref, '--main', 'origin/main']).code;
  const old = r.git('rev-parse', 'HEAD');
  r.commit('new', { 'src/b.js': 'x\n' });
  assert.equal(since(old), 0);
  assert.equal(since(ZERO), 0);
  assert.equal(since(`${old}~1`), 1);
  r.git('push', '-q', 'origin', 'main');
  assert.equal(since(ZERO), 1, 'on the main branch itself nothing says what is new, so it looks at all of it');
});

test('the pre-push hook stops a push with a secret, and lets it go with a warning when nobody could look', (t) => {
  const r = pushed(t);
  const env = machine(t);
  const hook = join(r.dir, '.git/hooks/pre-push');
  mkdirSync(dirname(hook), { recursive: true });
  const text = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(new URL('../src/scan.mjs', import.meta.url).href)}).then((m) => process.stdout.write(m.PRE_PUSH))`], { encoding: 'utf8' }).stdout;
  writeFileSync(hook, text, { mode: 0o755 });
  const push = (e, ...args) => spawnSync('git', ['push', ...args], { cwd: r.dir, env: e, encoding: 'utf8' });
  r.commit('fine', { 'src/b.js': 'x\n' });
  assert.equal(push(env, 'origin', 'main').status, 0);
  r.git('checkout', '-q', '-b', 'slice');
  r.commit('add', { 'src/a.js': `${SECRET}\n` });
  const stopped = push(env, 'origin', 'slice');
  assert.notEqual(stopped.status, 0);
  assert.match(stopped.stderr, /src\/a\.js:1/);
  assert.ok(!stopped.stderr.includes(SECRET));
  const blind = push(machine(t, { scanners: false }), 'origin', 'slice');
  assert.equal(blind.status, 0);
  assert.match(blind.stderr, /not known/i);
  // a branch pinned to a ppc from before `ppc secrets`, or one that breaks, must not hold every push
  const old = machine(t);
  writeFileSync(join(old.PATH.split(delimiter).at(-1), 'ppc'), '#!/bin/sh\nexit 1\n');
  const older = push(old, 'origin', 'slice:other');
  assert.equal(older.status, 0);
  assert.match(older.stderr, /not known/);
  assert.equal(push(env, 'origin', '--delete', 'slice').status, 0);
});

test('a person says it is not a secret: the question names the exact command, and the reason stays in git', (t) => {
  const r = pushed(t);
  const env = machine(t);
  const id = `${r.commit('add', { 'src/a.js': `${SECRET}\n` })}:src/a.js:fake-rule:1`;
  const asked = JSON.parse(ppc(env, r.dir, ['ask', 'secret', '--secret', id, '--reason', 'An example in the docs of the API']).text);
  const [first, second] = asked.questions[0].options;
  assert.match(first.label, /real/i);
  assert.ok(second.label.endsWith(`ppc allow-secret "${id}" --reason "An example in the docs of the API"`));
  assert.equal(ppc(env, r.dir, ['allow-secret', id]).code, 1, 'it needs a reason');
  assert.equal(ppc(env, r.dir, ['allow-secret', 'x y', '--reason', 'long enough reason']).code, 1);
  assert.equal(ppc(env, r.dir, ['allow-secret', id, '--reason', 'An example in the docs of the API']).code, 0);
  assert.match(readFileSync(join(r.dir, '.gitleaksignore'), 'utf8'), /^# Test, \d{4}-\d\d-\d\d: An example in the docs of the API\n.*fake-rule:1\n$/);
  assert.equal(ppc(env, r.dir, ['secrets']).code, 0);
});

test('dependencies: what is known, the worst first and where it is fixed; no answer is "not known"', (t) => {
  const r = repo(t);
  const env = machine(t);
  const run = (code) => ppc({ ...env, FAKE_OSV: String(code) }, r.dir, ['dependencies']);
  assert.equal(run(0).code, 0);
  const found = run(1);
  assert.equal(found.code, 1);
  assert.match(found.text, /lodash 4\.17\.11.*2 known.*7\.2.*4\.17\.21/s);
  assert.equal(run(127).code, 3);
  assert.match(run(127).text, /not known/i);
  assert.equal(run(128).code, 0);
  assert.match(run(128).text, /no lock file/i);
  const none = ppc(machine(t, { scanners: false }), r.dir, ['dependencies']);
  assert.equal(none.code, 3);
  assert.match(none.text, /not installed/);
  assert.ok(!existsSync(join(r.dir, 'osv')));
});
