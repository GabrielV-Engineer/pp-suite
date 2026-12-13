import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compactInstructions, COMPACT_CAP } from '../src/session.mjs';
import { CLI, repo } from './helpers.mjs';

// Claude Code's PreCompact hook: what it prints becomes the instructions for the summary that replaces the conversation
// (code.claude.com/docs/en/hooks: "Claude Code uses its stdout as instructions for the compaction summary", cut at 10,000
// characters). The summary should keep what is not in any file yet, and point at the files for the rest.

const SL002 = '.sddpp/slices/SL-002-create-and-list-tasks.md';
const inBuild = (r) => {
  const text = readFileSync(join(r.dir, SL002), 'utf8').replace(/^status: .*$/m, 'status: in_progress').replace(/^status: in_progress$/m, 'status: in_progress\nphase: build\napproved_by: reviewer');
  r.commit('chore(SL-002): start', { [SL002]: text });
};

test('compact: with a slice in progress, the summary is told to keep its id, phase, file, acceptance and out of scope', (t) => {
  const r = repo(t);
  inBuild(r);
  const out = compactInstructions(r.dir);
  for (const part of ['SL-002', 'build', SL002, /acceptance/i, /out of scope/i]) assert.match(out, part instanceof RegExp ? part : new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(out, /ppc next/);
  assert.ok(out.length <= COMPACT_CAP);
});

test('compact: with nothing in progress, it still asks to keep the decisions not yet in a file, and names no slice', (t) => {
  const r = repo(t);
  const out = compactInstructions(r.dir);
  assert.match(out, /not yet (written|in a file)/i);
  assert.doesNotMatch(out, /SL-\d+/);
});

test('compact: silent outside a pp-suite project, so the default summary applies', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ppc-nocompact-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(compactInstructions(dir), '');
});

test('compact: `ppc session <dir> --compact` prints the instructions', (t) => {
  const r = repo(t);
  inBuild(r);
  const res = spawnSync(process.execPath, [CLI, 'session', r.dir, '--compact'], { encoding: 'utf8' });
  assert.equal(res.status, 0);
  assert.equal(res.stdout, compactInstructions(r.dir));
});
