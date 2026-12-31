import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { automatic } from './automatic.mjs';
import { git, ppc } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-36: strict slices in the automatic pace, with a stand-in for `claude` that does what `ppc next` names
// (test/fake/claude). No real chat is launched here.

export const BOTH = ['SL-003', 'SL-006'];
export const ONE = 'chats: 1\ncost: 10\n';
/** Strict, with only these slices left to build: the others wait for something else. */
export function strict(t, plan, { only = BOTH, light = [], ...options } = {}) {
  const p = automatic(t, plan, { mode: 'strict', ...options });
  const dir = join(p.dir, '.sddpp/slices');
  for (const f of readdirSync(dir)) {
    const file = join(dir, f);
    const text = readFileSync(file, 'utf8');
    if (light.includes(f.slice(0, 6))) writeFileSync(file, text.replace(/^status: /m, 'mode: light\nstatus: '));
    else if (!only.includes(f.slice(0, 6)) && !/^SL-00[12]/.test(f)) writeFileSync(file, text.replace(/^depends_on: .*$/m, 'depends_on: [SL-002]'));
  }
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'only these');
  p.slice = (id) => loadProject(existsSync(p.folder(id)) ? p.folder(id) : p.dir).slices.find((s) => s.data.id === id).data;
  p.questions = () => {
    const r = ppc(p.dir, 'ask', 'inbox', '--all');
    return r.status === 0 ? JSON.parse(r.stdout).questions.filter((q) => q.options[0].label.includes('../app-')) : [];
  };
  /** Run, and say yes to all that waits about these slices, until nothing does. */
  p.drive = (max = 12) => {
    let r;
    for (let i = 0; i < max; i++) {
      const ids = [...new Set(p.questions().map((q) => q.header))];
      if (ids.length) p.yes(...ids);
      r = p.run();
      assert.equal(r.code, 0, r.err);
      if (r.status !== 'decide' && !p.questions().length) return r;
    }
    return r;
  };
  p.back = (id, words) => assert.equal(ppc(p.dir, 'change-tests', id, '--reason', words, '--by', 'Owner', `../app-${id}`).status, 0);
  return p;
}
