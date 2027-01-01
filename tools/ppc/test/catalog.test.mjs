import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readCatalog, searchCatalog, signsIn } from '../src/catalog.mjs';
import { ROLES } from '../src/tools.mjs';
import { project } from './settingsproject.mjs';

// The official catalog, from the copy that Claude Code keeps (docs/tools.md, "The catalog"). The one here is made up.

const put = (p, file, data) => {
  mkdirSync(dirname(join(p.dir, file)), { recursive: true });
  writeFileSync(join(p.dir, file), typeof data === 'string' ? data : JSON.stringify(data));
};
const MARKET = '.claude/plugins/marketplaces/claude-plugins-official/.claude-plugin/marketplace.json';
const plugin = (name, description, category, more = {}) => ({ name, description, category, source: { source: 'url', url: `https://github.com/someone/${name}.git`, sha: 'abcdef1234567890abcdef1234567890abcdef12' }, ...more });
function withCatalog(t) {
  const p = project(t);
  put(p, MARKET, { plugins: [
    plugin('wall', 'Finds vulnerabilities', 'security'), plugin('gate', 'Security review of a change', 'development'), plugin('sentry', 'Looks at errors', 'monitoring'), plugin('terraform', 'Infrastructure as code', 'development'),
    plugin('recipes', 'What to cook', 'productivity'), { name: '$(rm)', description: 'x' }, 'nonsense',
  ] });
  put(p, '.claude/plugins/plugin-catalog-cache.json', { catalog: { plugins: { 'gate@claude-plugins-official': { unique_installs: 900, tokens: { m: { always_on: 120 } } }, 'wall@claude-plugins-official': { unique_installs: 5 } } } });
  return p;
}

test('the catalog is read from the copy of Claude Code, and a name that is not one is left out', (t) => {
  const p = withCatalog(t);
  const list = readCatalog({ home: p.dir });
  assert.deepEqual(list.map((x) => x.name), ['wall', 'gate', 'sentry', 'terraform', 'recipes']);
  const gate = list[1];
  assert.deepEqual([gate.from, gate.version, gate.installs, gate.tokens], ['github.com/someone/gate', 'abcdef123456', 900, 120]);
  put(p, '.claude/plugins/marketplaces/claude-plugins-official/.claude-plugin/marketplace.json', { plugins: [{ name: 'own', source: './plugins/own', homepage: 'https://example.invalid' }, plugin('gate', '', '')] });
  assert.equal(readCatalog({ home: p.dir })[0].from, 'github.com/anthropics/claude-plugins-official/tree/main/plugins/own', 'where its files are, and not its web page');
  rmSync(join(p.dir, '.claude/plugins/plugin-catalog-cache.json'));
  assert.equal(readCatalog({ home: p.dir })[1].installs, undefined, 'without the numbers it still lists them');
  put(p, MARKET, 'broken');
  assert.deepEqual(readCatalog({ home: p.dir }), []);
  assert.equal(readCatalog({ home: join(p.dir, 'nowhere') }), null);
});

test('a search: what fits the role or everything, the most installed first, and what has the word in its name before', (t) => {
  const list = readCatalog({ home: withCatalog(t).dir });
  const names = (o) => searchCatalog(list, o).plugins.map((x) => x.name);
  assert.deepEqual(names({ role: 'security-review' }), ['gate', 'wall']);
  assert.deepEqual(names({ words: 'COOK' }), ['recipes']);
  assert.deepEqual(names({ words: 'security review', role: 'monitoring' }), []);
  const many = Array.from({ length: 30 }, (_, i) => ({ ...list[0], name: `w${i}` }));
  assert.deepEqual([searchCatalog(many, {}).total, searchCatalog(many, {}).plugins.length], [30, 12]);
  for (const r of ROLES) assert.ok(Array.isArray(searchCatalog(list, { role: r.id }).plugins), r.id);
});

test('ppc tools --catalog says it for a person and for the panel, and when there is no copy', (t) => {
  const p = withCatalog(t);
  assert.match(p.ok('tools', '--catalog', '--for', 'security-review'), /2 of 2 plugins[\s\S]*gate \(900 installs\): Security review/);
  const out = JSON.parse(p.ok('tools', '--catalog', '--search', 'errors', '--json'));
  assert.deepEqual([out.total, out.plugins[0].name], [1, 'sentry']);
  assert.equal(p.run('tools', '--catalog', '--for', 'nothing').status, 2);
  rmSync(join(p.dir, '.claude/plugins'), { recursive: true });
  assert.match(p.ok('tools', '--catalog'), /marketplace add/);
  assert.equal(JSON.parse(p.ok('tools', '--catalog', '--json')).here, false);
});

test('what the project has names a tool, with the proof; what is not tracked, or only looks like it, does not', (t) => {
  const p = project(t);
  put(p, 'app/package.json', { dependencies: { '@sentry/node': '1' }, devDependencies: { 'not-prisma': '1' } });
  put(p, 'api/requirements.txt', 'boto3==1.0\n# mongodb is not used\n');
  put(p, 'infra/main.tf', '');
  assert.ok(!signsIn(p.dir).some((x) => ['sentry', 'terraform'].includes(x.name)));
  p.git('add', '-A');
  const found = Object.fromEntries(signsIn(p.dir).map((x) => [x.name, x.proof]));
  assert.equal(found.sentry, '@sentry/node is in app/package.json');
  assert.equal(found['aws-core'], 'boto3 is in api/requirements.txt');
  assert.equal(found.terraform, 'infra/main.tf is in the project');
  assert.ok(!('prisma' in found) && !('mongodb' in found));
});
