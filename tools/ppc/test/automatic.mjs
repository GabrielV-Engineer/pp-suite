import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../src/load.mjs';
import { CLI } from './helpers.mjs';
import { ppc, project } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-32: the coordinator, with a stand-in for `claude` (test/fake/claude). No real chat is launched here.

export const FAKE = fileURLToPath(new URL('./fake', import.meta.url));
export const REPO = fileURLToPath(new URL('../../../', import.meta.url));

/** A project in the automatic pace, whose chats do what `plan` says: { 'SL-003': ['die', 'resume'] }. */
export function automatic(t, plan = {}, { settings = 'chats: 2\ncost: 10\n', mode, files, standards, inside, ms = 0 } = {}) {
  const p = project(t, { ids: null, mode, files, standards, inside });
  // SL-001 touches every component, so it would go alone: it is out of these tests
  const env = { ...process.env, PATH: `${FAKE}${delimiter}${process.env.PATH}`, FAKE_REPO: REPO, FAKE_PLAN: join(p.base, 'plan.json'), FAKE_LOG: join(p.base, 'log'), FAKE_MS: String(ms), CLAUDE_PROJECT_DIR: '/elsewhere', CLAUDECODE: '1' };
  writeFileSync(env.FAKE_PLAN, JSON.stringify(plan));
  writeFileSync(join(p.dir, '.sddpp/parallel.yaml'), `pace: automatic\ninstall: false\nprepare: false\ntest: sh test.sh\n${settings}decided_by: Owner\ndecided_on: 2026-12-30\n`);
  const run = (...args) => {
    const r = spawnSync('node', [CLI, 'parallel', 'run', '--json', ...args], { cwd: p.dir, encoding: 'utf8', env, timeout: 90000 });
    return { ...(r.stdout.startsWith('{') ? JSON.parse(r.stdout) : {}), code: r.status, err: r.stderr };
  };
  /** Again while it only says that something new waits for the person: the next slice asks for its yes while another chat works. */
  const settle = () => {
    let r;
    do r = run();
    while (r.status === 'decide');
    return r;
  };
  const log = () => (existsSync(env.FAKE_LOG) ? readFileSync(env.FAKE_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  const stop = () => spawnSync('node', [CLI, 'parallel', 'stop'], { cwd: p.dir, encoding: 'utf8', env });
  t.after(stop);
  /** What the chat with the person does: the first option of each question whose id is named. */
  const yes = (...ids) => {
    const asked = JSON.parse(ppc(p.dir, 'ask', 'inbox', '--all').stdout);
    for (const id of ids) {
      const q = asked.questions.find((x) => x.header === id);
      const r = spawnSync('sh', ['-c', `${q.options[0].label.split(' — ').at(-1).replace(/^ppc/, `node ${CLI}`)} ${/ finish | widen /.test(q.options[0].label) ? '' : '--by Owner'}`], { cwd: p.dir, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    }
  };
  return { ...p, env, run, settle, log, yes, stop, launches: (id) => log().filter((l) => l.slice === id) };
}
export const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return !/^\s*Z/.test(spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout);
  } catch {
    return false;
  }
};
export const until = async (what, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (what()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};
export const done = (p, id) => loadProject(p.dir).slices.find((s) => s.data.id === id).data.status === 'done';
