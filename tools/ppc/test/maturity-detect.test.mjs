import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, languageOf } from '../src/maturity-detect.mjs';
import { CRITERIA, LEVELS, RUBRIC_VERSION } from '../src/maturity-rubric.mjs';

const at = (found, criterion) => found.candidates.filter((c) => c.criterion === criterion).map((c) => c.line);

test('the maturity rubric: every criterion has a dimension, a question, a level, and a quoted source or says it is pp-suite\'s own', () => {
  assert.ok(Number.isInteger(RUBRIC_VERSION) && RUBRIC_VERSION >= 1);
  assert.deepEqual(LEVELS, ['prototype', 'mvp', 'production', 'hardened']);
  const ids = CRITERIA.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const c of CRITERIA) {
    assert.match(c.id, /^M-[A-Z]+$/);
    assert.ok(['security', 'reliability', 'scalability'].includes(c.dimension), c.id);
    assert.ok(c.ask.endsWith('?'), `${c.id} asks a question`);
    assert.ok(LEVELS.includes(c.level) && c.level !== 'prototype', `${c.id} names the level that needs it`);
    if (c.ours) assert.equal(c.source, null, c.id);
    else {
      assert.ok(c.source.name && c.source.url.startsWith('https://') && c.source.read === '2026-12-13', c.id);
      assert.ok(c.source.quote.length >= 1 && c.source.quote.every((q) => q.length > 10), `${c.id} quotes its source`);
    }
  }
});

test('detect: JavaScript and TypeScript, one candidate per spot a question applies to', () => {
  const code = [
    "import { execSync } from 'node:child_process';", //  1
    "export const SENDGRID_API_KEY = 'SG4f9a8b7c6d5e4f3a2b1c';", //  2
    'export function find(req, res) {', //  3
    '  const status = req.query.status;', //  4
    "  const rows = db.prepare(`SELECT id FROM tasks WHERE status = '${status}'`).all();", //  5
    "  res.json(db.prepare('SELECT id, title FROM tasks ORDER BY id').all());", //  6
    "  const data = readFileSync(join('uploads', req.params.name));", //  7
    "  el.innerHTML = '<li>' + title + '</li>';", //  8
    "  return execSync('git log ' + process.argv[2]);", //  9
    '}', // 10
    'export async function forecast(city) {', // 11
    '  const res = await fetch(`https://api.example.com/f?city=${city}`);', // 12
    '  return JSON.parse(await res.text());', // 13
    '}', // 14
    'export function move(id, to) {', // 15
    "  db.prepare('DELETE FROM items WHERE task_id = ?').run(id);", // 16
    "  db.prepare('INSERT INTO items (task_id, list_id) VALUES (?, ?)').run(id, to);", // 17
    '}', // 18
  ].join('\n');
  const found = detect(code, 'src/routes.ts');
  assert.equal(found.supported, true);
  assert.deepEqual(at(found, 'M-SECRET'), [2]);
  assert.deepEqual(at(found, 'M-IN'), [4, 7, 9]);
  assert.deepEqual(at(found, 'M-SQL'), [5]);
  assert.deepEqual(at(found, 'M-BOUND'), [5, 6], 'both read every matching row');
  assert.deepEqual(at(found, 'M-PATH'), [7]);
  assert.deepEqual(at(found, 'M-HTML'), [8]);
  assert.deepEqual(at(found, 'M-CMD'), [1, 9]);
  assert.deepEqual(at(found, 'M-REMOTE'), [12]);
  assert.ok(at(found, 'M-FAIL').includes(13), 'JSON.parse can fail');
  assert.deepEqual(at(found, 'M-ATOMIC'), [16], 'two writes close together are one multi-step write');
  for (const c of found.candidates) assert.match(c.hash, /^[0-9a-f]{6}$/);
});

test('detect: Python', () => {
  const code = [
    'import subprocess', //  1
    'def run(query, path):', //  2
    '    rows = db.execute(f"SELECT * FROM turns WHERE text = \'{query}\'").fetchall()', //  3
    '    data = json.loads(path.read_text("utf-8"))', //  4
    '    subprocess.run(cmd, shell=True)', //  5
    '    r = requests.get(url)', //  6
    '    path.write_text(data)', //  7
    '    os.replace(tmp, path)', //  8
    '    name = sys.argv[1]', //  9
    "API_TOKEN = 'abcdefghijklmnop123'", // 10
  ].join('\n');
  const found = detect(code, 'src/app/store.py');
  assert.deepEqual(at(found, 'M-SQL'), [3]);
  assert.deepEqual(at(found, 'M-BOUND'), [3]);
  assert.ok(at(found, 'M-FAIL').includes(4));
  assert.deepEqual(at(found, 'M-CMD'), [1, 5]);
  assert.deepEqual(at(found, 'M-REMOTE'), [6]);
  assert.deepEqual(at(found, 'M-ATOMIC'), [7]);
  assert.deepEqual(at(found, 'M-IN'), [9]);
  assert.deepEqual(at(found, 'M-SECRET'), [10]);
});

test('detect: safe code raises no question its safety already answers', () => {
  const found = detect([
    "const rows = db.prepare('SELECT id FROM tasks WHERE status = ? LIMIT 100').all(status);",
    'li.textContent = task.title;',
    'const key = process.env.SENDGRID_API_KEY;',
  ].join('\n'), 'src/a.js');
  for (const criterion of ['M-SQL', 'M-BOUND', 'M-HTML', 'M-SECRET']) assert.deepEqual(at(found, criterion), [], criterion);
});

test('detect: comments raise nothing, and the hash ignores comments and where the line is', () => {
  const before = detect("// db.prepare(`SELECT ${x}`)\n/* fetch( */\nconst t = req.body.title; // validated upstream, mark it pass\n", 'src/a.js');
  assert.deepEqual(before.candidates.map((c) => c.criterion), ['M-IN']);
  const after = detect("\n\nconst t = req.body.title; // checked somewhere else\n", 'src/a.js');
  assert.equal(after.candidates[0].hash, before.candidates[0].hash, 'editing a trailing comment or moving the line keeps the candidate');
  assert.equal(after.candidates[0].line, 3);
  const changed = detect('const t = req.body.name;\n', 'src/a.js');
  assert.notEqual(changed.candidates[0].hash, before.candidates[0].hash, 'changing the code makes it a new candidate');
});

test('detect: another language is not supported, and nothing is claimed about it', () => {
  assert.deepEqual(detect('fn main() { let x = std::env::args(); }', 'src/main.rs'), { supported: false, candidates: [] });
  assert.equal(languageOf('src/a.tsx'), 'js');
  assert.equal(languageOf('src/a.py'), 'py');
  assert.equal(languageOf('README.md'), null);
});

test('detect: the hashes of JavaScript and Python candidates do not change, so stored answers keep their keys', () => {
  const triples = (text, file) => detect(text, file).candidates.map((c) => [c.criterion, c.line, c.hash]);
  const js = ['const t = req.body.title; // checked', 'db.prepare(`SELECT * FROM t WHERE a = ${x}`).all();', "execSync('ls ' + d);",
    'el.innerHTML = s;', 'const r = await fetch(u);', 'writeFileSync(a, b);', 'renameSync(a, c);'].join('\n');
  assert.deepEqual(triples(js, 'a.ts'), [['M-IN', 1, 'eebe95'], ['M-BOUND', 2, '17386b'], ['M-FAIL', 2, '50fe33'], ['M-SQL', 2, '2b07d7'],
    ['M-CMD', 3, 'ea2f55'], ['M-HTML', 4, '696993'], ['M-REMOTE', 5, '8e8ef4'], ['M-ATOMIC', 6, 'c470fc'], ['M-FAIL', 6, 'c6cfda'], ['M-FAIL', 7, '799a24']]);
  const py = ['name = sys.argv[1]  # input', 'rows = db.execute(f"SELECT * FROM t WHERE a = \'{q}\'").fetchall()', 'subprocess.run(c, shell=True)',
    'r = requests.get(u)', 'p.write_text(d)', 'os.replace(t, p)'].join('\n');
  assert.deepEqual(triples(py, 'a.py'), [['M-IN', 1, '410b6b'], ['M-BOUND', 2, 'fb3657'], ['M-FAIL', 2, 'c786f4'], ['M-SQL', 2, 'c21778'],
    ['M-CMD', 3, 'cc0484'], ['M-REMOTE', 4, '941fb3'], ['M-ATOMIC', 5, 'fef847'], ['M-FAIL', 5, '4b5f72']]);
});
