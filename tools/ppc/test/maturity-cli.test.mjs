import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI, repo } from './helpers.mjs';

const ROUTES = [
  'export function find(req, res) {',
  '  const status = req.query.status;',
  "  res.json(db.prepare(`SELECT id FROM tasks WHERE status = '${status}'`).all());",
  '}',
].join('\n') + '\n';
const ppc = (dir, ...args) => spawnSync(process.execPath, [CLI, 'maturity', ...args, dir], { encoding: 'utf8' });

function project(t) {
  const r = repo(t);
  r.commit('code', { 'src/routes.ts': ROUTES, 'public/app.js': "document.title = 'Tasks';\n" });
  return r;
}

test('ppc maturity: one line per component, then the report of one, before and after a review', (t) => {
  const { dir } = project(t);
  const overview = ppc(dir);
  assert.equal(overview.status, 0, overview.stderr);
  assert.match(overview.stdout, /^backend +needed production +not graded: 1 file, 3 candidates to classify$/m);
  assert.match(overview.stdout, /^frontend +needed production +not graded: 1 file, nothing to classify$/m);

  const before = ppc(dir, '--component', 'backend');
  assert.match(before.stdout, /^backend · src\/\*\* +checklist v1 · not graded$/m);
  assert.match(before.stdout, /^Needed +production +a lite project; the security standard is adopted|justified by QA-004/m);
  assert.match(before.stdout, /^Files +0 of 1 files graded · 0 of 3 candidates classified$/m);
  assert.match(before.stdout, /Grade it: \/pp-maturity backend/);
  assert.doesNotMatch(before.stdout, /^Read by/m, 'only measured detectors: nothing to say');

  const sheet = ppc(dir, '--worksheet', '--component', 'backend');
  assert.equal(sheet.status, 0, sheet.stderr);
  const { candidates } = JSON.parse(sheet.stdout);
  const answers = candidates.map((c) => (c.criterion === 'M-SQL'
    ? { id: c.id, verdict: 'fail', finding: { problem: 'the status is joined into the SQL text', fix: 'bind it as a parameter', cost_of_skipping: 'a crafted status reads every task', kind: 'security' } }
    : { id: c.id, verdict: 'pass', evidence: { file: c.file, line: 3, quote: 'res.json(db.prepare(' } }));
  const file = join(dir, 'answers.json');
  writeFileSync(file, JSON.stringify({ model: 'claude-sonnet-5-5', answers }));
  const rec = ppc(dir, '--record', file, '--component', 'backend');
  assert.equal(rec.status, 0, rec.stderr);
  assert.match(rec.stdout, /3 answers recorded in \.sddpp\/maturity\/backend\.yaml/);

  const after = ppc(dir, '--component', 'backend');
  assert.match(after.stdout, /^Files +0 of 1 at production or above · 3 of 3 candidates classified$/m);
  assert.match(after.stdout, /^ {2}src\/routes\.ts +prototype +security +:3 +the status is joined into the SQL text -> bind it as a parameter$/m);
  assert.match(after.stdout, /Not a security audit/);
  const detail = ppc(dir, '--component', 'backend', '--file', 'src/routes.ts');
  assert.match(detail.stdout, /^src\/routes\.ts +prototype +\(needed production\)$/m);
  assert.match(detail.stdout, /^ {2}M-IN +:2 +pass/m);
  assert.match(detail.stdout, /To reach mvp: M-SQL :3/);
  const json = JSON.parse(ppc(dir, '--component', 'backend', '--json').stdout);
  assert.equal(json.files[0].level, 'prototype');

  const debt = ppc(dir, '--propose-debt', '--component', 'backend');
  assert.equal(debt.status, 0, debt.stderr);
  assert.match(debt.stdout, /Proposed DEBT-BE-\d{3} \(security\)/);
});

test('ppc maturity refuses what it cannot do, and writes nothing', (t) => {
  const { dir } = project(t);
  const unknown = ppc(dir, '--component', 'payments');
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /payments is not a component/);
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, JSON.stringify({ answers: [{ id: 'M-IN:src/routes.ts:000000', verdict: 'pass' }] }));
  const rec = ppc(dir, '--record', bad, '--component', 'backend');
  assert.equal(rec.status, 1);
  assert.match(rec.stderr, /not a candidate/);
  assert.ok(!existsSync(join(dir, '.sddpp/maturity/backend.yaml')));
  assert.equal(ppc(dir, '--worksheet').status, 2, 'the worksheet is for one component');
  const part = ppc(dir, '--worksheet', '--component', 'backend', '--part', '2');
  assert.equal(part.status, 1);
  assert.match(part.stderr, /part 2 of 1/);
  const sheet = JSON.parse(ppc(dir, '--worksheet', '--component', 'backend', '--part', '1').stdout);
  assert.deepEqual([sheet.part, sheet.parts, sheet.total], [1, 1, 3]);
});

test('ppc maturity: Go, Ruby and Lua go through the CLI like TypeScript, and none is left without detectors', (t) => {
  const { dir, commit } = repo(t);
  commit('code', {
    'src/cli.go': 'package main\n\nfunc main() {\n\tname := os.Args[1]\n\tout, _ := exec.Command("sh", "-c", name).Output()\n}\n',
    'src/tasks.rb': 'class Tasks\n  def index\n    Task.where("status = #{params[:s]}")\n  end\nend\n',
    'src/jobs.lua': 'local f = io.open(path) -- read once\nlocal token = "ghp_abcdefghijklmnop1234"\n',
  });
  const before = ppc(dir, '--component', 'backend');
  assert.equal(before.status, 0, before.stderr);
  assert.match(before.stdout, /^Files +0 of 3 files graded · 0 of \d+ candidates classified$/m);
  assert.match(before.stdout, /^Read by +go 1 · ruby 1 · generic 1 \(not measured: only js and py were; generic asks only what does not depend on the language\)$/m,
    'the report says which detectors read the files, and that these were not measured');
  const { candidates } = JSON.parse(ppc(dir, '--worksheet', '--component', 'backend').stdout);
  assert.deepEqual([...new Set(candidates.map((c) => c.file))].sort(), ['src/cli.go', 'src/jobs.lua', 'src/tasks.rb']);
  assert.deepEqual(candidates.filter((c) => c.file === 'src/tasks.rb').map((c) => c.criterion).sort(), ['M-IN', 'M-SQL']);
  const answers = candidates.map((c) => ({ id: c.id, verdict: 'fail', finding: { problem: 'not checked', fix: 'check it', cost_of_skipping: 'a bad value gets in', kind: 'security' } }));
  const file = join(dir, 'answers.json');
  writeFileSync(file, JSON.stringify({ answers }));
  assert.equal(ppc(dir, '--record', file, '--component', 'backend').status, 0);
  const after = ppc(dir, '--component', 'backend');
  assert.match(after.stdout, /^Files +0 of 3 at production or above · (\d+) of \1 candidates classified$/m);
  assert.match(after.stdout, /^ {2}src\/jobs\.lua \[generic\] +prototype/m, 'a file the generic profile read is marked where it is listed');
  assert.match(after.stdout, /^ {2}src\/cli\.go +prototype/m);
  const one = ppc(dir, '--component', 'backend', '--file', 'src/jobs.lua');
  assert.match(one.stdout, /^src\/jobs\.lua +prototype +\(needed production\) · read by the generic detectors, not measured$/m);
  const ts = ppc(dir, '--component', 'backend', '--file', 'src/cli.go');
  assert.match(ts.stdout, /\(needed production\) · read by the go detectors, not measured$/m);
});
