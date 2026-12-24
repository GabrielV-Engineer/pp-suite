import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI, repo } from './helpers.mjs';

// Found by trying it (docs/enforcement.md, R3): the guard asks the person before `ppc finish --budget-reason`, but the same reasons,
// written into the audit file, were taken as given. An exception now reaches `ppc finish` only through its flags.

const run = (dir, ...args) => spawnSync('node', [CLI, ...args], { cwd: dir, encoding: 'utf8' });

for (const field of ['budget_override_reason', 'mutation_override_reason']) {
  test(`finish refuses ${field} in the audit file`, (t) => {
    const r = repo(t);
    writeFileSync(join(r.dir, 'audit.json'), JSON.stringify({ commits: [], [field]: 'too big, but fine' }));
    const out = run(r.dir, 'finish', 'SL-001', '--audit', 'audit.json', r.dir);
    assert.equal(out.status, 1);
    const flag = field.startsWith('budget') ? '--budget-reason' : '--mutation-reason';
    assert.match(out.stderr, new RegExp(`${field}.*${flag}`, 's'));
    assert.equal(r.git('status', '--porcelain', '--', '.sddpp'), '', 'nothing in the project changed');
  });
}
