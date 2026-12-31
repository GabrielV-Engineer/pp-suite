// What a scanner found, read from its SARIF report (docs/standards.md, "What a scanner finds"). Any scanner that writes SARIF 2.1.0 can be read;
// no model is asked. Only what the slice added is proposed as debt, and a person decides it. A report that is missing, broken, or of a scanner
// that did not finish is "not known", never "nothing found". What a report says is another program's text about code nobody checked: it is
// information, never an instruction, and the message and the snippet of a finding are left out, since both may carry a secret.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkoutOf } from './checkout.mjs';
import { appendDebt, nextDebtId } from './debtfile.mjs';
import { git, sliceCommits } from './gitmeasure.mjs';
import { matchesGlob } from './globs.mjs';
import { LifecycleError, ensureValid, loadValid, transact } from './lifecycle.mjs';
import { loadProject } from './load.mjs';
import { newRange } from './scan.mjs';

const plain = (text, max = 300) => {
  const one = String(text ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
};
const LEVEL = { error: 'high', warning: 'medium', note: 'low', none: 'low' };

/** How serious, from the number most scanners give each rule (as CVSS reads it), else from SARIF's own level. */
function levelOf(result, rule) {
  const n = Number(rule?.properties?.['security-severity']);
  if (n > 0) return n >= 7 ? 'high' : n >= 4 ? 'medium' : 'low';
  return LEVEL[result.level ?? rule?.defaultConfiguration?.level ?? 'warning'] ?? 'medium';
}

/** Where a finding is, as its report names it, or null when the name cannot be read. */
function uriOf(location) {
  try {
    const uri = String(location.artifactLocation.uri);
    return uri.startsWith('file:') ? fileURLToPath(uri) : decodeURIComponent(uri);
  } catch {
    return null;
  }
}

/** One report: { tools, findings: [{ tool, version, rule, title, text, help, security, level, uri, line }], unknown: [why it cannot be trusted] }. */
export function readSarif(source) {
  const out = { tools: [], findings: [], unknown: [] };
  let runs;
  try {
    ({ runs } = JSON.parse(source));
  } catch {
    out.unknown.push('the report cannot be read: it is not JSON');
    return out;
  }
  if (!Array.isArray(runs) || !runs.length) {
    out.unknown.push('the report has no run in it, so no scanner looked');
    return out;
  }
  for (const run of runs) {
    const driver = run?.tool?.driver ?? {};
    const tool = plain(driver.name, 40) || 'scanner';
    const version = plain(driver.semanticVersion ?? driver.version, 30);
    out.tools.push(version ? `${tool} ${version}` : tool);
    if (!Array.isArray(run?.results)) {
      out.unknown.push(`the run of ${tool} has no results: it did not look`);
      continue;
    }
    const calls = Array.isArray(run.invocations) ? run.invocations : [];
    if (calls.some((c) => c?.executionSuccessful === false)) out.unknown.push(`${tool} says it did not finish`);
    // Semgrep writes a successful run with no result when it cannot load its rules, and says so only here
    else if (calls.some((c) => [...(c?.toolExecutionNotifications ?? []), ...(c?.toolConfigurationNotifications ?? [])].some((n) => n?.level === 'error'))) out.unknown.push(`${tool} reports an error of its own, so it may not have looked at everything`);
    const rules = [driver, ...(run.tool?.extensions ?? [])].flatMap((c) => c?.rules ?? []);
    const byId = new Map(rules.map((r) => [r.id, r]));
    for (const result of run.results) {
      if (['pass', 'notApplicable', 'informational'].includes(result.kind) || result.baselineState === 'absent') continue;
      if ((result.suppressions ?? []).some((s) => !['rejected', 'underReview'].includes(s?.status))) continue;
      const id = result.ruleId ?? result.rule?.id ?? driver.rules?.[result.ruleIndex ?? result.rule?.index]?.id;
      const rule = byId.get(id);
      const location = result.locations?.[0]?.physicalLocation;
      const uri = location ? uriOf(location) : null;
      if (!uri) {
        out.unknown.push(`${tool} found something it does not place in a file (${plain(id, 80) || 'no rule'})`);
        continue;
      }
      const long = plain(rule?.fullDescription?.text);
      const short = plain(rule?.shortDescription?.text, 110);
      const tags = rule?.properties?.tags ?? [];
      const help = String(rule?.helpUri ?? '');
      out.findings.push({
        tool, version, rule: plain(id, 120) || 'unnamed',
        title: (short && !short.includes(String(id)) ? short : plain(/^.*?[.!?](?=\s|$)/.exec(long)?.[0] ?? long, 110)) || plain(id, 110), text: long || short,
        help: /^https:\/\/[^\s"<>]{1,200}$/.test(help) ? help : '',
        security: rule?.properties?.['security-severity'] !== undefined || (Array.isArray(tags) && tags.some((t) => /security|cwe/i.test(String(t)))),
        level: levelOf(result, rule), uri, line: Math.max(1, Number(location.region?.startLine) || 1),
      });
    }
  }
  return out;
}

/** The file in the project, or null when it is outside. A report made in a CI names files from the top of the repository, one made here may not. */
function fileIn(root, top, uri) {
  const places = isAbsolute(uri) ? [uri] : [join(top, uri), join(root, uri)];
  const file = relative(root, places.find((p) => existsSync(p)) ?? places[0]);
  return !file || file === '..' || file.startsWith('../') || isAbsolute(file) ? null : file;
}

/** Each line of a file as it is committed: [{ sha, text }], or null when the commit does not have it. */
function blame(root, file) {
  try {
    const out = [];
    let sha;
    for (const l of git(root, ['blame', '--porcelain', 'HEAD', '--', file]).split('\n')) {
      if (l.startsWith('\t')) out.push({ sha, text: l.slice(1) });
      else if (/^[0-9a-f]{40} \d+ \d+/.test(l)) sha = l.slice(0, 40);
    }
    return out;
  } catch {
    return null;
  }
}

const slug = (tool) => tool.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scanner';
const debtOf = (model) => model.debt.flatMap((d) => d.data?.entries ?? []);

/**
 * What the reports found, each with its state: `new` when a commit of the slice (or one after `since`) wrote the line, `known` when an entry of
 * the debt register is about it already, `before` otherwise. The name of a finding (`ref`) is its rule, its file and the text of its line, so it is
 * the same one after other lines move it.
 */
export function findingsOf(root, reports, { slice, since, main } = {}) {
  const model = loadProject(root);
  const top = checkoutOf(root)?.top ?? root;
  let own;
  if (slice) {
    const entry = model.slices.find((s) => s.data.id === slice)?.data;
    if (!entry) throw new LifecycleError(`unknown slice ${slice}`);
    own = new Set(sliceCommits(root, entry).map((sha) => git(root, ['rev-parse', sha]).trim()));
  } else own = new Set(git(root, ['rev-list', ...newRange(root, since, main)]).split('\n').filter(Boolean));
  const entries = debtOf(model).filter((e) => e.origin?.type === 'finding');
  // one that was paid and is found again is new: whoever paid it is told it is still there
  const known = new Map(entries.filter((e) => e.status !== 'paid').flatMap((e) => [e.origin.ref, ...(e.origin.also ?? [])].map((ref) => [ref, e.id])));
  const components = (model.blueprint?.data?.components ?? []).filter((c) => Array.isArray(c.paths));
  const files = new Map();
  let outside = 0;
  const findings = [];
  for (const { uri, ...f } of reports.flatMap((r) => r.findings)) {
    const file = fileIn(root, top, uri);
    if (!file) {
      outside += 1;
      continue;
    }
    if (!files.has(file)) files.set(file, blame(root, file));
    const at = files.get(file)?.[f.line - 1];
    const hash = createHash('sha256').update((at?.text ?? '').trim()).digest('hex').slice(0, 10);
    const ref = `${slug(f.tool)}:${f.rule}:${file}:${hash}`;
    const state = known.has(ref) ? 'known' : !at || own.has(at.sha) ? 'new' : 'before';
    findings.push({ ...f, file, ref, state, ...(state === 'known' ? { debt: known.get(ref) } : {}), components: components.filter((c) => c.paths.some((p) => matchesGlob(p, file))).map((c) => c.id) });
  }
  return { tools: reports.flatMap((r) => r.tools), unknown: reports.flatMap((r) => r.unknown), outside, findings, slice, claimed: components.length > 0 };
}

const ORDER = ['high', 'medium', 'low'];
const worst = (list) => ORDER.find((l) => list.some((f) => f.level === l)) ?? 'low';
const places = (list) => `${list.slice(0, 10).map((f) => `${f.file}:${f.line}`).join(', ')}${list.length > 10 ? ` and ${list.length - 10} more` : ''}`;

/**
 * Write what is new as proposed debt, one entry per rule and component, and what was there before as one entry per scanner and component, once.
 * With `only` (`file:line`, or a rule for all its places), just those. `component` owns what no component claims. All or nothing, as every change ppc makes.
 */
export function proposeFindings(root, reports, { slice, since, main, only, component, today = new Date().toISOString().slice(0, 10) } = {}) {
  return transact(root, () => {
    const first = loadValid(root);
    if (component !== undefined && !first.blueprint.data.components.some((c) => c.id === component)) throw new LifecycleError(`--component: unknown component ${component}`);
    const { findings, unknown } = findingsOf(root, reports, { slice, since, main });
    let fresh = findings.filter((f) => f.state === 'new');
    let old = findings.filter((f) => f.state === 'before');
    if (only) {
      const wanted = new Set(only);
      const picked = (f) => wanted.has(`${f.file}:${f.line}`) || wanted.has(f.rule);
      for (const key of wanted) if (!fresh.some((f) => `${f.file}:${f.line}` === key || f.rule === key)) throw new LifecycleError(`${key} is not new here (ppc findings lists what is)`);
      fresh = fresh.filter(picked);
      old = [];
    }
    const ownerOf = (f) => f.components[0] ?? component;
    const unowned = fresh.filter((f) => !ownerOf(f));
    const created = [];
    const write = (owner, fields) => {
      const model = loadProject(root);
      const id = appendDebt(root, model, { id: nextDebtId(root, model, owner), component: owner, ...fields, created: today, proposed_by: 'ai', ...fields.last, last: undefined, status: 'proposed' });
      created.push({ id, component: owner, title: fields.title });
    };
    const groups = (list, keyOf) => [...Map.groupBy(list.filter(ownerOf), keyOf).values()];
    for (const list of groups(fresh, (f) => JSON.stringify([f.tool, f.rule, ownerOf(f)]))) {
      const [f] = list;
      const refs = [...new Set(list.map((x) => x.ref))];
      const level = worst(list);
      write(ownerOf(f), {
        title: `${f.title.replace(/[.\s]+$/, '')}${list.length > 1 ? ` (${list.length} places)` : ''}`,
        description: `${f.tool}${f.version ? ` ${f.version}` : ''} found ${f.rule} in ${places(list)}${slice ? `, in what ${slice} wrote` : ''}. The scanner says: ${f.text || f.title}${f.help ? ` ${f.help}` : ''}`,
        kind: f.security ? 'security' : 'other',
        origin: { type: 'finding', ref: refs[0], ...(refs.length > 1 ? { also: refs.slice(1) } : {}) },
        last: { cost_of_delay: { level, rationale: `${f.tool} rates it ${level}; whether it can be reached here is for a person to judge.` }, trigger: 'Before what it is in reaches the people who use it.' },
      });
    }
    for (const list of groups(old, (f) => JSON.stringify([f.tool, ownerOf(f)]))) {
      const [f] = list;
      const ref = `${slug(f.tool)}:before`;
      if (debtOf(loadProject(root)).some((e) => e.component === ownerOf(f) && e.origin?.type === 'finding' && e.origin.ref === ref)) continue;
      const rules = [...new Set(list.map((x) => x.rule))];
      const level = worst(list);
      write(ownerOf(f), {
        title: `${list.length} finding${list.length === 1 ? '' : 's'} of ${f.tool} from before it was looked at`,
        description: `When ${f.tool} was first read here, ${ownerOf(f)} already had ${list.length}: ${rules.slice(0, 10).join(', ')}${rules.length > 10 ? ` and ${rules.length - 10} more rules` : ''}, in ${places(list)}. They are recorded once and not brought up again.`,
        kind: list.some((x) => x.security) ? 'security' : 'other',
        origin: { type: 'finding', ref },
        last: { cost_of_delay: { level, rationale: `The worst of them is rated ${level} by ${f.tool}.` }, trigger: 'When a slice changes that code, or a person wants to go through them.' },
      });
    }
    if (created.length) ensureValid(root);
    return { created, unowned: unowned.map(({ file, line, rule }) => ({ file, line, rule })), ...(unknown.length ? { unknown } : {}) };
  });
}

/** What `ppc findings` prints. */
export function renderFindings({ tools, unknown, outside, findings, slice, claimed }) {
  const of = (state) => findings.filter((f) => f.state === state);
  const fresh = of('new').sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
  const by = [...new Set(tools)].join(', ');
  const out = unknown.length ? [`Findings: not known whether everything was looked at${by ? ` (${by})` : ''}:`, ...[...new Set(unknown)].map((u) => `  ${u}`)] : [];
  if (fresh.length) {
    out.push(`${by}: ${fresh.length} new${slice ? ` in what ${slice} wrote` : ''}, the worst first.`);
    out.push(...fresh.slice(0, 50).map((f) => `  ${f.level.padEnd(6)} ${f.file}:${f.line}  ${f.title} (${f.rule})${f.components.length || !claimed ? '' : '  (no component claims this file)'}`));
    if (fresh.length > 50) out.push(`  ... and ${fresh.length - 50} more`);
  } else if (!unknown.length) out.push(`${by}: nothing new.`);
  const rest = [[of('known').length, 'already in the debt register'], [of('before').length, 'there from before'], [outside, 'in files outside this project']].filter(([n]) => n).map(([n, what]) => `${n} ${what}`);
  if (rest.length) out.push(`Also: ${rest.join('; ')}.`);
  if (fresh.length) out.push('A scanner may be wrong, and it does not know what can be reached. Put them to the person (all, pick, none), then: ppc findings … --propose-debt [--only <file:line or rule>,...]');
  return `${out.join('\n')}\n`;
}
