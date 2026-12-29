import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isTestPath, testGlobs } from '../src/testpaths.mjs';

const { cases, declared } = JSON.parse(readFileSync(fileURLToPath(new URL('../../../contract/v0.1/test-path-cases.json', import.meta.url)), 'utf8'));

for (const { path, test: expected } of cases) {
  test(`isTestPath(${JSON.stringify(path)}) is ${expected}`, () => {
    assert.equal(isTestPath(path), expected);
  });
}

for (const { path, test: expected } of declared.cases) {
  test(`isTestPath(${JSON.stringify(path)}) with the declared test_paths is ${expected}`, () => {
    assert.equal(isTestPath(path, declared.test_paths), expected);
  });
}

test('testGlobs: reads test_paths from the blueprint, and nothing else', () => {
  assert.deepEqual(testGlobs({ test_paths: ['e2e/**'] }), ['e2e/**']);
  assert.deepEqual(testGlobs({}), []);
  assert.deepEqual(testGlobs(undefined), []);
});
