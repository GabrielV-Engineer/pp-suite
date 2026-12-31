import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { loadProject } from '../src/load.mjs';
import { close, code as codeOf, git, ppc, project } from './joinproject.mjs';

// docs/autonomy-plan.md, AUT-01: a project whose SL-003, SL-004 and SL-006 can go in a list, in one folder.

export const ALL = ['SL-003', 'SL-004', 'SL-006'];
const code = (id) => (id === 'SL-006' ? { 'migrations/SL-006.sql': 'a\n', 'tests/SL-006.test.ts': 'a\n' } : codeOf(id));
export const FILE = '.sddpp/autonomy.yaml';

export function free(t, options = {}) {
  const p = project(t, { ids: null, ...options });
  // the others wait for something else, so that the list is these three
  const dir = join(p.dir, '.sddpp/slices');
  for (const f of readdirSync(dir)) {
    if (/^SL-00[578]/.test(f)) writeFileSync(join(dir, f), readFileSync(join(dir, f), 'utf8').replace(/^depends_on: .*$/m, 'depends_on: [SL-002]'));
  }
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'only these');
  p.ppc = (...args) => ppc(p.dir, ...args);
  p.git = (...args) => git(p.dir, ...args);
  p.ok = (...args) => {
    const r = p.ppc(...args);
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  p.no = (pattern, ...args) => {
    const before = git(p.dir, 'status', '--porcelain') + git(p.dir, 'diff');
    const r = p.ppc(...args);
    assert.notEqual(r.status, 0, `${args.join(' ')} was accepted: ${r.stdout}`);
    assert.match(r.stderr, pattern);
    assert.equal(git(p.dir, 'status', '--porcelain') + git(p.dir, 'diff'), before, 'something was written');
  };
  p.ask = (...args) => JSON.parse(p.ok('ask', 'delegate', ...args));
  p.next = () => JSON.parse(p.ok('next', '--json'));
  p.file = () => parse(readFileSync(join(p.dir, FILE), 'utf8'));
  p.slice = (id) => loadProject(p.dir).slices.find((s) => s.data.id === id).data;
  p.path = (id) => join(p.dir, '.sddpp/slices', readdirSync(join(p.dir, '.sddpp/slices')).find((f) => f.startsWith(id)));
  p.edit = (id, from, to) => {
    const text = readFileSync(p.path(id), 'utf8');
    assert.notEqual(text.replace(from, to), text, 'the edit changed nothing');
    writeFileSync(p.path(id), text.replace(from, to));
  };
  /** Hand the list over as a person does: the command of an option of the question. */
  p.hand = (ids = ALL, stop = 2) => p.ok('delegate', ...ids, ...(stop ? ['--stop-after', String(stop)] : ['--no-stop']), '--by', 'Owner');
  /** Start and close the next one, as /pp does. */
  p.build = (id, files = code(id)) => {
    p.ok('start', id);
    return close(p.dir, id, files, { started: true });
  };
  return p;
}
