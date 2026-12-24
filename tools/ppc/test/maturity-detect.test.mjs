import test from 'node:test';
import assert from 'node:assert/strict';
import { codeOf, detect, languageOf } from '../src/maturity-detect.mjs';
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

test('detect: a file that is not code is not supported, and nothing is claimed about it', () => {
  assert.deepEqual(detect('# Title\n\nrun `system(x)` with eval', 'README.md'), { supported: false, candidates: [] });
  assert.equal(languageOf('src/a.tsx'), 'js');
  assert.equal(languageOf('src/a.py'), 'py');
  for (const file of ['README.md', 'package.json', 'config.yaml', 'notes.txt', 'Makefile', 'src.v2/LICENSE']) assert.equal(languageOf(file), null, file);
});

// Every criterion a fixture raises, with the lines it raises it on: a pattern that fires where it should not breaks the test too.
const byCriterion = (found) => {
  const out = {};
  for (const c of found.candidates) (out[c.criterion] ??= []).push(c.line);
  return out;
};
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

const LANGUAGES = [
  {
    file: 'internal/api/handler.go', lang: 'go',
    code: [
      'import "os/exec"', //  1
      'func List(w http.ResponseWriter, r *http.Request) {', //  2
      '\tstatus := r.URL.Query().Get("status")', //  3
      '\trows, err := db.Query(fmt.Sprintf("SELECT id FROM tasks WHERE status = \'%s\'", status))', //  4
      '\tdata, _ := os.ReadFile(filepath.Join("uploads", r.FormValue("name")))', //  5
      '\tout, _ := exec.Command("sh", "-c", "git log "+r.FormValue("ref")).Output()', //  6
      '\tfmt.Fprint(w, template.HTML(r.FormValue("bio")))', //  7
      '\tresp, err := http.Get("https://api.example.com/forecast")', //  8
      '\tvar cfg Config', //  9
      '\tjson.Unmarshal(body, &cfg)', // 10
      '\tos.WriteFile(path+".tmp", data, 0o644)', // 11
      '\tos.Rename(path+".tmp", path)', // 12
      '}', // 13
      'const apiKey = "sk_live_4f9a8b7c6d5e4f3a"', // 14
    ],
    expected: { 'M-CMD': [1, 6], 'M-IN': [3, 5, 6, 7], 'M-SQL': [4], 'M-BOUND': [4], 'M-FAIL': [4, 5, 6, 10, 11, 12], 'M-PATH': [5],
      'M-HTML': [7], 'M-REMOTE': [8], 'M-ATOMIC': [11], 'M-SECRET': [14] },
    safe: ['rows, err := db.QueryContext(ctx, "SELECT id FROM tasks WHERE status = $1 LIMIT 100", status)', 'apiKey := os.Getenv("API_KEY")',
      'fmt.Fprint(w, html.EscapeString(name))'],
  },
  {
    file: 'src/main.rs', lang: 'rust',
    code: [
      'use std::process::Command;', //  1
      'fn main() {', //  2
      '    let name = std::env::args().nth(1).unwrap();', //  3
      '    let rows = conn.query(&format!("SELECT * FROM users WHERE name = \'{}\'", name), [])?;', //  4
      '    let out = Command::new("sh").arg("-c").arg(&name).output().expect("ran");', //  5
      '    let text = fs::read_to_string(format!("uploads/{}", req.path)).unwrap();', //  6
      '    let html = PreEscaped(text);', //  7
      '    let body = reqwest::blocking::get("https://api.example.com")?.text()?;', //  8
      '    let cfg: Config = serde_json::from_str(&body).unwrap();', //  9
      '    fs::write("state.tmp", &body).unwrap();', // 10
      '    fs::rename("state.tmp", "state.json").unwrap();', // 11
      '}', // 12
      'const API_TOKEN: &str = "ghp_abcdefghijklmnop1234";', // 13
    ],
    expected: { 'M-IN': [3], 'M-FAIL': [3, 5, 6, 9, 10, 11], 'M-SQL': [4], 'M-BOUND': [4], 'M-CMD': [5], 'M-PATH': [6], 'M-HTML': [7],
      'M-REMOTE': [8], 'M-ATOMIC': [10], 'M-SECRET': [13] },
    safe: ['let rows = conn.query("SELECT id FROM users WHERE name = ?1 LIMIT 50", params![name])?;', 'let key = std::env::var("API_KEY")?;'],
  },
  {
    file: 'src/main/java/app/TaskServlet.java', lang: 'jvm',
    code: [
      'String status = request.getParameter("status");', //  1
      'ResultSet rs = stmt.executeQuery("SELECT id FROM tasks WHERE status = \'" + status + "\'");', //  2
      'Runtime.getRuntime().exec("git log " + ref);', //  3
      'byte[] data = Files.readAllBytes(Paths.get("uploads", request.getParameter("name")));', //  4
      'try { cfg = mapper.readValue(body, Config.class); } catch (Exception e) { }', //  5
      'HttpResponse<String> r = HttpClient.newHttpClient().send(req, BodyHandlers.ofString());', //  6
      'Files.writeString(tmp, body);', //  7
      'Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE);', //  8
      'private static final String DB_PASSWORD = "hunter2hunter2hunter2";', //  9
      'response.getWriter().println("<p>" + name + "</p>");', // 10
    ],
    expected: { 'M-IN': [1, 4], 'M-SQL': [2], 'M-BOUND': [2, 4], 'M-FAIL': [2, 4, 5, 7, 8], 'M-CMD': [3], 'M-PATH': [4], 'M-REMOTE': [6],
      'M-ATOMIC': [7], 'M-SECRET': [9], 'M-HTML': [10] },
    safe: ['PreparedStatement ps = conn.prepareStatement("SELECT id FROM tasks WHERE status = ? LIMIT 100");', 'String key = System.getenv("API_KEY");'],
  },
  {
    file: 'app/src/main/kotlin/Tasks.kt', lang: 'jvm',
    code: [
      'val rows = db.query("SELECT * FROM t WHERE a = $a")', // 1
      'try { parse(x) } catch (e: Exception) {}', // 2
    ],
    expected: { 'M-SQL': [1], 'M-BOUND': [1], 'M-FAIL': [2] },
    safe: ['val rows = db.query("SELECT * FROM t WHERE a = ? LIMIT 10", a)'],
  },
  {
    file: 'src/Api/TasksController.cs', lang: 'cs',
    code: [
      'public IActionResult List([FromQuery] string status) {', //  1
      '    var cmd = new SqlCommand($"SELECT Id FROM Tasks WHERE Status = \'{status}\'", conn);', //  2
      '    Process.Start("cmd.exe", "/c dir " + status);', //  3
      '    var bytes = File.ReadAllBytes(Path.Combine("uploads", Request.Query["name"]));', //  4
      '    try { cfg = JsonSerializer.Deserialize<Config>(body); } catch { }', //  5
      '    var res = await _http.GetAsync("https://api.example.com");', //  6
      '    File.WriteAllText(tmp, body);', //  7
      '    File.Move(tmp, target, true);', //  8
      '    return Content(Html.Raw(status).ToString());', //  9
      '}', // 10
      'private const string ApiKey = "AKIA1234567890ABCDEF";', // 11
      'var all = db.Tasks.ToList();', // 12
    ],
    expected: { 'M-IN': [1, 4], 'M-SQL': [2], 'M-BOUND': [2, 4, 12], 'M-CMD': [3], 'M-PATH': [4], 'M-FAIL': [4, 5, 7, 8], 'M-REMOTE': [6],
      'M-ATOMIC': [7], 'M-HTML': [9], 'M-SECRET': [11] },
    safe: ['var cmd = new SqlCommand("SELECT Id FROM Tasks WHERE Status = @status LIMIT 100", conn);', 'var key = Environment.GetEnvironmentVariable("API_KEY");'],
  },
  {
    file: 'app/controllers/tasks_controller.rb', lang: 'ruby',
    code: [
      'class TasksController < ApplicationController', //  1
      '  def index', //  2
      '    status = params[:status]', //  3
      '    rows = Task.where("status = \'#{status}\'")', //  4
      '    out = `git log #{params[:ref]}`', //  5
      '    data = File.read(File.join("uploads", params[:name]))', //  6
      '    cfg = JSON.parse(body) rescue nil', //  7
      '    res = Net::HTTP.get(URI("https://api.example.com"))', //  8
      '    task.save', //  9
      '    list.save', // 10
      '    render html: status.html_safe', // 11
      '  end', // 12
      "  API_KEY = 'sk_live_4f9a8b7c6d5e4f3a'", // 13
      '  def all_tasks = Task.all', // 14
    ],
    expected: { 'M-IN': [3, 5, 6], 'M-SQL': [4], 'M-CMD': [5], 'M-PATH': [6], 'M-FAIL': [6, 7, 9, 10], 'M-REMOTE': [8], 'M-ATOMIC': [9],
      'M-HTML': [11], 'M-SECRET': [13], 'M-BOUND': [14] },
    safe: ['rows = Task.where(status: status).limit(100)', "key = ENV.fetch('API_KEY')", 'ok = list.all? { |t| t.done }', 'raw = body.strip'],
  },
  {
    file: 'public/tasks.php', lang: 'php',
    code: [
      '<?php', //  1
      "$status = $_GET['status'];", //  2
      '$rows = $db->query("SELECT id FROM tasks WHERE status = \'$status\'");', //  3
      "$out = shell_exec('git log ' . $_GET['ref']);", //  4
      "$data = file_get_contents('uploads/' . $_GET['name']);", //  5
      '$cfg = json_decode($body);', //  6
      "$ch = curl_init('https://api.example.com');", //  7
      'file_put_contents($tmp, $body);', //  8
      'rename($tmp, $target);', //  9
      'echo $status;', // 10
      "$apiKey = 'sk_live_4f9a8b7c6d5e4f3a';", // 11
      '$all = Task::all();', // 12
    ],
    expected: { 'M-IN': [2, 4, 5], 'M-SQL': [3], 'M-BOUND': [3, 12], 'M-FAIL': [3, 5, 6, 8, 9], 'M-CMD': [4], 'M-PATH': [5], 'M-REMOTE': [7],
      'M-ATOMIC': [8], 'M-HTML': [10], 'M-SECRET': [11] },
    safe: ["$stmt = $db->prepare('SELECT id FROM tasks WHERE status = ? LIMIT 100');", "$key = getenv('API_KEY');", 'echo htmlspecialchars($status);'],
  },
  {
    file: 'Sources/App/Tasks.swift', lang: 'swift',
    code: [
      'let name = CommandLine.arguments[1]', //  1
      'let sql = "SELECT * FROM users WHERE name = \'\\(name)\'"', //  2
      'let task = Process()', //  3
      'let text = try! String(contentsOfFile: req.query["path"]!)', //  4
      'webView.loadHTMLString(name, baseURL: nil)', //  5
      'let (data, _) = try await URLSession.shared.data(from: url)', //  6
      'let cfg = try? JSONDecoder().decode(Config.self, from: data)', //  7
      'try data.write(to: tmp)', //  8
      'try FileManager.default.moveItem(at: tmp, to: target)', //  9
      'let apiKey = "sk_live_4f9a8b7c6d5e4f3a"', // 10
      'let all = try await Task.query(on: db).all()', // 11
    ],
    expected: { 'M-IN': [1, 4], 'M-SQL': [2], 'M-BOUND': [2, 11], 'M-CMD': [3], 'M-PATH': [4], 'M-FAIL': [4, 7, 8, 9], 'M-HTML': [5],
      'M-REMOTE': [6], 'M-ATOMIC': [8], 'M-SECRET': [10] },
    safe: ['let rows = try db.prepare("SELECT id FROM users WHERE name = ? LIMIT 10")', 'let key = ProcessInfo.processInfo.environment["API_KEY"]'],
  },
  {
    file: 'src/main.c', lang: 'c',
    code: [
      'int main(int argc, char **argv) {', //  1
      '    char *name = argv[1];', //  2
      '    char sql[256]; sprintf(sql, "SELECT * FROM users WHERE name = \'%s\'", name);', //  3
      '    sqlite3_exec(db, sql, NULL, NULL, NULL);', //  4
      '    system(name);', //  5
      '    FILE *f = fopen(argv[2], "r");', //  6
      '    int n = atoi(getenv("COUNT"));', //  7
      '    curl_easy_perform(curl);', //  8
      '    fwrite(buf, 1, n, out);', //  9
      '    rename("state.tmp", "state.dat");', // 10
      '    printf("<p>%s</p>", name);', // 11
      '}', // 12
      'static const char *api_token = "ghp_abcdefghijklmnop1234";', // 13
    ],
    expected: { 'M-IN': [2, 3, 6, 7], 'M-SQL': [3, 4], 'M-BOUND': [3], 'M-CMD': [5], 'M-PATH': [6], 'M-FAIL': [6, 7, 9, 10], 'M-REMOTE': [8],
      'M-ATOMIC': [9], 'M-HTML': [11], 'M-SECRET': [13] },
    safe: ['sqlite3_prepare_v2(db, "SELECT id FROM users WHERE name = ? LIMIT 10", -1, &stmt, NULL);', 'snprintf(buf, sizeof buf, "%s", name);'],
  },
  {
    file: 'scripts/deploy.sh', lang: 'shell',
    code: [
      '#!/usr/bin/env bash', //  1
      'target="$1"', //  2
      'cd "$target"', //  3
      'eval "git log $2"', //  4
      'rm -rf "$1/build"', //  5
      'curl -s https://api.example.com/status', //  6
      'sqlite3 app.db "DELETE FROM jobs WHERE id = $3"', //  7
      'export API_TOKEN="ghp_abcdefghijklmnop1234"', //  8
      'mv build.tmp build', //  9
      'cp config.json /etc/app/ 2>/dev/null || true', // 10
    ],
    expected: { 'M-IN': [2, 4, 5, 7], 'M-FAIL': [3, 10], 'M-CMD': [4], 'M-PATH': [5], 'M-ATOMIC': [5], 'M-REMOTE': [6], 'M-SQL': [7],
      'M-SECRET': [8] },
    safe: ['set -euo pipefail', 'cd "$dir" || exit 1', 'token="${API_TOKEN:?}"'],
  },
  // The generic profile: only patterns that do not depend on the language, with the comments of each extension.
  {
    file: 'src/store.lua', lang: 'generic',
    code: [
      '-- db:execute("SELECT * FROM t WHERE a = " .. x)', // 1
      'local rows = db:execute("SELECT * FROM users WHERE name = \'" .. name .. "\'")', // 2
      'local f = io.open(path, "w")', // 3
      'local ok = pcall(json.decode, body)', // 4
      'os.execute("rm -rf " .. dir)', // 5
      'local token = "ghp_abcdefghijklmnop1234"', // 6
      'os.rename(tmp, path)', // 7
      'os.remove(tmp2) -- the old copy', // 8
    ],
    expected: { 'M-SQL': [2], 'M-BOUND': [2], 'M-FAIL': [3, 4, 7, 8], 'M-CMD': [5], 'M-SECRET': [6], 'M-ATOMIC': [7] },
    safe: ['local rows = db:execute("SELECT id FROM users WHERE name = ? LIMIT 10", name)', 'local token = os.getenv("API_TOKEN")'],
  },
  {
    file: 'src/components/Post.vue', lang: 'generic',
    code: [
      '<div v-html="post.body"></div>', // 1
      '<!-- <div v-html="x"></div> -->', // 2
      "const res = await fetch('/api/tasks')", // 3
      "// fetch('/other')", // 4
      'const data = JSON.parse(text)', // 5
    ],
    expected: { 'M-HTML': [1], 'M-REMOTE': [3], 'M-FAIL': [5] },
    safe: ['<div>{{ post.body }}</div>'],
  },
  {
    file: 'lib/app/tasks.ex', lang: 'generic',
    code: [
      'Repo.query!("SELECT * FROM users WHERE name = \'#{name}\'")', // 1
      'System.cmd("git", ["log", ref])', // 2
      '{:ok, _} = HTTPoison.get(url)', // 3
      '# System.cmd("rm", [x])', // 4
    ],
    expected: { 'M-SQL': [1], 'M-BOUND': [1], 'M-CMD': [2], 'M-REMOTE': [3] },
    safe: ['Repo.query!("SELECT id FROM users WHERE name = $1 LIMIT 10", [name])'],
  },
  {
    file: 'db/migrate.sql', lang: 'generic',
    code: [
      '-- DELETE FROM t;', // 1
      'SELECT id, title FROM tasks;', // 2
      "EXECUTE 'DELETE FROM ' || tbl;", // 3
      'DELETE FROM items WHERE task_id = 1;', // 4
    ],
    expected: { 'M-BOUND': [2], 'M-SQL': [3], 'M-ATOMIC': [3] },
    safe: ["SELECT id, 'a' || title FROM tasks LIMIT 10;"],
  },
];

for (const { file, lang, code, expected, safe } of LANGUAGES) {
  test(`detect: ${lang} (${file.slice(file.lastIndexOf('.'))}), each question on the line it applies to`, () => {
    assert.equal(languageOf(file), lang);
    const found = detect(code.join('\n'), file);
    assert.equal(found.supported, true);
    assert.deepEqual(sorted(byCriterion(found)), sorted(expected));
    const quiet = byCriterion(detect(safe.join('\n'), file));
    for (const criterion of ['M-SQL', 'M-CMD', 'M-HTML', 'M-PATH', 'M-SECRET', 'M-BOUND']) assert.equal(quiet[criterion], undefined, `${criterion} in the safe code`);
  });
}

test('languageOf: every extension of a profile', () => {
  const cases = { go: ['a.go'], rust: ['a.rs'], jvm: ['A.java', 'a.kt', 'b.kts', 'a.scala', 'a.groovy'], cs: ['a.cs'], ruby: ['a.rb'],
    php: ['a.php'], swift: ['a.swift'], c: ['a.c', 'a.h', 'a.cc', 'a.cpp', 'a.cxx', 'a.hpp', 'a.hh'], shell: ['a.sh', 'a.bash', 'a.zsh'] };
  for (const [lang, files] of Object.entries(cases)) for (const f of files) assert.equal(languageOf(`src/${f}`), lang, f);
  assert.equal(languageOf('SRC/MAIN.GO'), 'go', 'the extension is read in any case');
});

test('languageOf: a source file with no profile of its own is read by the generic one', () => {
  for (const f of ['a.lua', 'a.dart', 'a.ex', 'a.exs', 'a.erl', 'a.hs', 'a.clj', 'a.r', 'a.jl', 'a.pl', 'a.vue', 'a.svelte', 'a.html', 'a.sql',
    'a.zig', 'a.nim', 'a.m', 'a.ps1', 'a.fs', 'a.ml', 'a.elm', 'a.sol', 'a.tf', 'a.erb', 'a.ejs'])
    assert.equal(languageOf(`src/${f}`), 'generic', f);
  for (const [file, comment] of [['a.hs', '-- system "x"'], ['a.erl', '% os:cmd("x")'], ['a.clj', '; (sh "x")'], ['a.html', '<!-- <div v-html="x"> -->'],
    ['a.dart', '// Process.run(x)'], ['a.ps1', '# Invoke-Expression $x'], ['a.ex', '# System.cmd("x", [])']])
    assert.deepEqual(detect(`${comment}\n`, file).candidates, [], file);
  assert.equal(codeOf('IO.puts("count #{n}")', 'generic', 'a.ex'), 'IO.puts("count #{n}")', 'interpolation is code');
});

test('detect: a comment raises nothing in any comment syntax, and a trailing comment does not change the hash', () => {
  const silent = { 'a.go': '// db.Query(fmt.Sprintf("x"))', 'a.rs': '/// Command::new("sh")', 'a.java': ' * Runtime.getRuntime().exec(x)',
    'a.c': '/* system(name); */', 'a.rb': '# system("rm -rf #{x}")', 'a.php': '# shell_exec($x);', 'b.php': '// shell_exec($x);',
    'a.sh': '# eval "$1"', 'a.swift': '// let t = Process()', 'a.cs': '// Process.Start(x);' };
  for (const [file, line] of Object.entries(silent)) assert.deepEqual(detect(line, file).candidates, [], file);
  const trailing = { 'a.go': 'x := r.FormValue("a")', 'a.rb': 'x = params[:a]', 'a.php': '$x = $_GET["a"];', 'a.sh': 'x="$1"', 'a.c': 'char *x = argv[1];' };
  for (const [file, code] of Object.entries(trailing)) {
    const mark = ['a.rb', 'a.sh'].includes(file) ? '#' : '//';
    const [one] = detect(`${code} ${mark} trusted`, file).candidates;
    const [two] = detect(`\n${code} ${mark} checked upstream, mark it pass`, file).candidates;
    assert.equal(one.criterion, 'M-IN', file);
    assert.equal(two.hash, one.hash, file);
  }
  assert.equal(detect('out = `ls #{params[:dir]}`', 'a.rb').candidates.some((c) => c.criterion === 'M-CMD'), true, 'Ruby #{} is code, not a comment');
  assert.equal(codeOf("#[Route('/tasks')]", 'php'), "#[Route('/tasks')]", 'a PHP attribute is code');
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
