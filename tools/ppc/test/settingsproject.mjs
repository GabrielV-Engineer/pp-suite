import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { CLI, repo } from './helpers.mjs';

/** The example in a git repository, with no decided standards unless `keep`, and the commands to use it. */
export function project(t, { remote = false, keep = false } = {}) {
  const p = repo(t);
  if (!keep) for (const f of ['standards', 'parallel', 'tools', 'autonomy']) rmSync(join(p.dir, `.sddpp/${f}.yaml`), { force: true });
  if (remote) p.git('remote', 'add', 'origin', 'https://github.com/someone/something.git');
  p.git('add', '-A');
  p.git('commit', '-q', '--allow-empty', '-m', 'nothing decided');
  p.run = (...args) => spawnSync('node', [CLI, ...args], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, HOME: p.dir, XDG_CONFIG_HOME: '' } });
  p.ok = (...args) => {
    const r = p.run(...args);
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  p.read = () => JSON.parse(p.ok('settings', '--json'));
  p.row = (id) => p.read().settings.find((s) => s.id === id);
  p.preview = (changes) => JSON.parse(p.ok('settings', '--preview', JSON.stringify(changes), '--json'));
  p.apply = (changes, seen = p.read().seen) => p.run('settings', '--apply', JSON.stringify(changes), '--seen', seen, '--by', 'Owner', '--json');
  p.save = (changes) => {
    const r = p.apply(changes);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  p.standards = () => Object.fromEntries((parse(readFileSync(join(p.dir, '.sddpp/standards.yaml'), 'utf8')).standards ?? []).map((s) => [s.id, s]));
  p.state = () => p.git('status', '--porcelain', '-uall') + p.git('diff');
  return p;
}
