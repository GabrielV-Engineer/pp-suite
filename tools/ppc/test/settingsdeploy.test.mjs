import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RECIPES, recipesFor, toFill } from '../src/recipes.mjs';
import { productionProblem, splitCommands } from '../src/standards.mjs';
import { project } from './settingsproject.mjs';

// docs/settings-plan.md, "By subject", part C: deploying, and the errors and alerts of what is in service, without going to the chat.

const DEPLOY = { production: 'on-approval', deploy: 'sh deploy.sh', rollback: 'sh back.sh', errors: 'sh errors.sh' };

test('deploying is set up in one save, and a command that is emptied is out', (t) => {
  const p = project(t);
  assert.deepEqual([p.row('production').label, p.row('errors').when], ['Not set up', { production: ['platform', 'on-approval', 'custom'] }]);
  p.save({ set: DEPLOY });
  const saved = () => p.standards().production;
  assert.deepEqual([saved().choice, saved().deploy_command, saved().rollback_command, saved().errors_command, saved().decided_by], ['on-approval', 'sh deploy.sh', 'sh back.sh', 'sh errors.sh', 'Owner']);
  p.save({ set: { rollback: '', verify: 'sh check.sh' } });
  assert.deepEqual([saved().deploy_command, saved().verify_command, 'rollback_command' in saved()], ['sh deploy.sh', 'sh check.sh', false]);
  p.save({ set: { production: 'platform' } });
  assert.deepEqual([saved().choice, 'deploy_command' in saved(), saved().verify_command], ['platform', false, 'sh check.sh'], 'the platform deploys, so the command goes and the others stay');
  p.save({ set: { production: 'not_needed' } });
  assert.equal(saved().decision, 'not_needed');
  assert.equal(p.run('validate').status, 0);
});

test('what cannot work is refused, and nothing is written', (t) => {
  const p = project(t);
  const before = p.state();
  for (const [set, why] of [
    [{ production: 'on-approval' }, /write the command that deploys/], [{ errors: 'sh errors.sh' }, /chosen first/], [{ ...DEPLOY, deploy: 'sh d.sh --token abc' }, /secret/],
    [{ ...DEPLOY, errors: RECIPES[0].command }, /in place of <org>/], [{ ...DEPLOY, deploy: 'a ;; b' }, /one command/], [{ 'mutation-command': 'sh m.sh' }, /chosen first/], [{ 'sources-first': 'x' }, /not a setting/],
  ]) {
    const r = p.apply({ set });
    assert.equal(r.status, 1, JSON.stringify(set));
    assert.match(r.stderr, why);
    assert.equal(p.state(), before);
  }
});

test('what the experience and mutation testing carry is saved with them', (t) => {
  const p = project(t);
  p.save({ set: { experience: 'glance', measure: 'npm run speed', 'allowed-tools': 'playwright, lighthouse', mutation: 'close', 'mutation-command': 'sh m.sh' } });
  const { experience, mutation } = p.standards();
  assert.deepEqual([experience.measure_command, experience.allowed_tools, mutation.mutation_command], ['npm run speed', ['playwright', 'lighthouse'], 'sh m.sh']);
  assert.equal(p.row('allowed-tools').value, 'playwright, lighthouse');
  p.save({ set: { measure: '', 'allowed-tools': '', 'mutation-command': '' } });
  const now = p.standards();
  assert.deepEqual(['measure_command' in now.experience, 'allowed_tools' in now.experience, 'mutation_command' in now.mutation], [false, false, false]);
  assert.equal(p.run('validate').status, 0);
});

test('a command is tried before it is saved: what it reads, or why it does not work', (t) => {
  const p = project(t);
  const tried = (command) => JSON.parse(p.ok('settings', '--try', command, '--json'));
  writeFileSync(join(p.dir, 'list.json'), JSON.stringify([{ ref: 'GET /x', times: 2 }, { ref: 'GET /y', times: 1 }]));
  writeFileSync(join(p.dir, 'bad.sh'), 'echo "first line" >&2; echo "You are not signed in" >&2; exit 4\n');
  const before = p.state();
  assert.deepEqual([tried('cat list.json').total, tried('cat list.json ;; cat list.json').total, tried('cat list.json').first], [2, 4, ['GET /x', 'GET /y']]);
  assert.match(tried('sh bad.sh').why, /ended with 4.*You are not signed in$/);
  assert.match(tried('no-such-program-here').why, /not installed/);
  assert.match(tried('echo hello').why, /JSON|Expected/i);
  assert.equal(p.run('settings', '--try', 'sentry issue list <org>/x').status, 1);
  assert.equal(p.state(), before);
});

test('each known tool has the command of the document, which can be recorded, and the one that the project uses is first', () => {
  const doc = readFileSync(new URL('../../../docs/incidents.md', import.meta.url), 'utf8');
  for (const r of RECIPES) {
    assert.ok(doc.includes(r.command), r.name);
    for (const c of splitCommands(r.command)) assert.equal(productionProblem(c, r.of), null, r.name);
  }
  assert.equal(toFill(RECIPES[0].command), '<org>');
  assert.deepEqual(recipesFor('alerts', ['vercel']).map((r) => r.name).slice(0, 2), ['Vercel', 'Datadog']);
});

test('the area names the tools that the commands are of', (t) => {
  const p = project(t);
  const label = (alerts) => {
    p.save({ set: { ...DEPLOY, alerts } });
    return p.row('alerts').label;
  };
  assert.equal(label("gcx alert rules list --limit 0 -o json ;; curl -gsf -K ~/k 'https://api.pagerduty.com/incidents?limit=100'"), 'Grafana, PagerDuty');
  assert.equal(label('sh alerts.sh'), '1 command');
});
