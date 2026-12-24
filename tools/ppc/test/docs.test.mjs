import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RULES } from '../src/validate.mjs';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

test('docs/contract-v0.1.md documents every rule the validator can emit', () => {
  const doc = read('../../../docs/contract-v0.1.md');
  for (const id of Object.keys(RULES)) assert.ok(doc.includes(`| \`${id}\` |`), `rule ${id} is missing from the contract doc`);
});

test('the contract doc does not document rules that do not exist', () => {
  const doc = read('../../../docs/contract-v0.1.md');
  const documented = [...doc.matchAll(/^\| `([A-Z]+\d*)` \|/gm)].map((m) => m[1]);
  for (const id of documented) assert.ok(id in RULES, `${id} is documented but not implemented`);
});

test('docs/enforcement.md names only rules that exist', () => {
  const doc = read('../../../docs/enforcement.md');
  const named = [...doc.matchAll(/`([A-Z]\d{2})`/g)].map((m) => m[1]);
  assert.ok(named.length > 0, 'the page names no rule');
  for (const id of named) assert.ok(id in RULES, `${id} is named in docs/enforcement.md but is not a rule of ppc`);
});

test('docs/enforcement.md names only test files that exist', () => {
  const doc = read('../../../docs/enforcement.md');
  const here = readdirSync(fileURLToPath(new URL('.', import.meta.url)));
  const guard = readdirSync(fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-guard/tests/', import.meta.url)));
  const named = [...doc.matchAll(/`([\w*-]+\.test\.mjs|test_\w+\.py)`/g)].map((m) => m[1]);
  assert.ok(named.length > 0, 'the page names no test file');
  for (const name of named) {
    const pattern = new RegExp(`^${name.replace(/[.]/g, '\\.').replace(/\*/g, '.*')}$`);
    assert.ok([...here, ...guard].some((f) => pattern.test(f)), `${name} is named in docs/enforcement.md but no such test file exists`);
  }
});
