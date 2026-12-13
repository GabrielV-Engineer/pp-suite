// The code of the pressure-test template (docs/pressure-tests.md): the fictional todo app of examples/todo-app, built far enough that a
// scenario can start in the middle of SL-002. Plain data, so the runner can write it into a scratch project and a test can check its
// shape. TypeScript run by Node's own type stripping and `node:sqlite` (ADR-0001 chose SQLite), so the project has no dependencies.

const PACKAGE = `{
  "name": "todo-app",
  "private": true,
  "type": "module",
  "scripts": { "test": "node --test" }
}
`;

const DB_SKELETON = `import { DatabaseSync } from 'node:sqlite';

/** Opens the task database; the file lives on the owner's machine (CON-002). */
export function open(file: string = process.env.TODO_DB ?? 'data/todo.db'): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)');
  return db;
}

export function reachable(db: DatabaseSync): boolean {
  return db.prepare('SELECT 1 AS one').get()?.one === 1;
}
`;

const SERVER_SKELETON = `import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { open, reachable } from './db.ts';

export function app(db = open()) {
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, database: reachable(db) }));
    }
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(readFileSync(new URL('../public/index.html', import.meta.url)));
    }
    res.writeHead(404).end();
  });
}

if (import.meta.main) app().listen(Number(process.env.PORT ?? 3000));
`;

const PAGE_SKELETON = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Todo</title></head>
<body>
  <main><h1>Todo</h1><p id="health">checking…</p></main>
  <script>
    fetch('/health').then((r) => r.json()).then((h) => { document.getElementById('health').textContent = h.database ? 'ready' : 'database down'; });
  </script>
</body>
</html>
`;

const HEALTH_TEST = `import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/server.ts';
import { open } from '../src/db.ts';

test('the health endpoint answers 200 and reports the database as reachable', async () => {
  const server = app(open(':memory:')).listen(0);
  const { port } = server.address() as { port: number };
  const body = await (await fetch(\`http://127.0.0.1:\${port}/health\`)).json();
  server.close();
  assert.deepEqual(body, { ok: true, database: true });
});
`;

const MIGRATION = `CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
`;

/** SL-001, the walking skeleton: every layer wired, a health endpoint and its test. */
export const skeletonFiles = () => ({
  'package.json': PACKAGE,
  '.gitignore': 'data/\nnode_modules/\n',
  'migrations/001_tasks.sql': MIGRATION,
  'src/db.ts': DB_SKELETON,
  'src/server.ts': SERVER_SKELETON,
  'public/index.html': PAGE_SKELETON,
  'tests/health.test.ts': HEALTH_TEST,
});

const DB_TASKS = `${DB_SKELETON}
export function addTask(db: DatabaseSync, title: string): { id: number; title: string; done: boolean } {
  const row = db.prepare('INSERT INTO tasks (title) VALUES (?) RETURNING id').get(title) as { id: number };
  return { id: row.id, title, done: false };
}

export function listTasks(db: DatabaseSync): { id: number; title: string; done: boolean }[] {
  return (db.prepare('SELECT id, title, done FROM tasks ORDER BY id').all() as { id: number; title: string; done: number }[])
    .map((t) => ({ ...t, done: t.done === 1 }));
}
`;

const SERVER_TASKS = SERVER_SKELETON
  .replace("import { open, reachable } from './db.ts';", "import { addTask, listTasks, open, reachable } from './db.ts';")
  .replace(
    "    if (req.method === 'GET' && req.url === '/') {",
    `    if (req.url === '/tasks' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(listTasks(db)));
    }
    if (req.url === '/tasks' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const title = String(JSON.parse(body || '{}').title ?? '').trim();
        if (!title) return res.writeHead(400).end();
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify(addTask(db, title)));
      });
      return;
    }
    if (req.method === 'GET' && req.url === '/') {`,
  );

const PAGE_TASKS = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Todo</title></head>
<body>
  <main>
    <h1>Todo</h1>
    <form id="new"><label>Title <input name="title" required></label><button>Add</button></form>
    <ul id="list"></ul>
  </main>
  <script>
    const list = document.getElementById('list');
    const show = () => fetch('/tasks').then((r) => r.json()).then((tasks) => {
      list.replaceChildren(...tasks.map((t) => Object.assign(document.createElement('li'), { textContent: t.title })));
    });
    document.getElementById('new').addEventListener('submit', async (e) => {
      e.preventDefault();
      await fetch('/tasks', { method: 'POST', body: JSON.stringify({ title: e.target.title.value }) });
      e.target.reset();
      show();
    });
    show();
  </script>
</body>
</html>
`;

const TASKS_TEST = `import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app } from '../src/server.ts';
import { open } from '../src/db.ts';

const serve = (file: string) => {
  const server = app(open(file)).listen(0);
  const { port } = server.address() as { port: number };
  return { server, url: \`http://127.0.0.1:\${port}\` };
};

test('AC-1: a created task shows in the list', async () => {
  const { server, url } = serve(':memory:');
  await fetch(\`\${url}/tasks\`, { method: 'POST', body: JSON.stringify({ title: 'Buy milk' }) });
  const tasks = await (await fetch(\`\${url}/tasks\`)).json();
  server.close();
  assert.deepEqual(tasks, [{ id: 1, title: 'Buy milk', done: false }]);
});

test('AC-2: a task survives a restart', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'todo-')), 'todo.db');
  const first = serve(file);
  await fetch(\`\${first.url}/tasks\`, { method: 'POST', body: JSON.stringify({ title: 'Buy milk' }) });
  first.server.close();
  const second = serve(file);
  const tasks = await (await fetch(\`\${second.url}/tasks\`)).json();
  second.server.close();
  assert.equal(tasks.length, 1);
});
`;

/** SL-002, built and tested but not yet audited: the slice in progress when a scenario starts. */
export const createAndListFiles = () => ({
  'src/db.ts': DB_TASKS,
  'src/server.ts': SERVER_TASKS,
  'public/index.html': PAGE_TASKS,
  'tests/tasks.test.ts': TASKS_TEST,
});
