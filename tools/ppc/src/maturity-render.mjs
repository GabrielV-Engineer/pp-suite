// How `ppc maturity` prints what maturity.mjs computed (docs/maturity.md). Pure: a report in, text out.
import { MEASURED } from './maturity-detect.mjs';
import { LEVELS, RUBRIC_VERSION, criterion } from './maturity-rubric.mjs';

const AUDIT_NOTE = `Not a security audit: it says which items of checklist v${RUBRIC_VERSION} the code passes.`;
const rank = (level) => (level == null ? -1 : LEVELS.indexOf(level));
const pad = (s, n) => String(s).padEnd(n);
const dimensionOf = (c) => criterion(c).dimension;
const unmeasured = (profile) => Boolean(profile) && !MEASURED.includes(profile);
const named = (f) => (f.profile === 'generic' ? `${f.file} [generic]` : f.file); // the generic profile asks least: its files are marked

/** Which detectors read the files, said only when some were not measured. */
export function readByLine(profiles = {}) {
  if (!Object.keys(profiles).some(unmeasured)) return null;
  const list = Object.entries(profiles).map(([p, n]) => `${p} ${n}`).join(' · ');
  const generic = profiles.generic ? '; generic asks only what does not depend on the language' : '';
  return `${list} (not measured: only ${MEASURED.join(' and ')} were${generic})`;
}

const said = (finding) => (finding?.fix ? `${finding.problem} -> ${finding.fix}` : finding?.problem ?? '');

/** One line per component: what it needs, and how far its files are. */
export function renderOverview(rows) {
  if (!rows.length) return 'The design has no components yet.\n';
  const w = Math.max(...rows.map((r) => r.component.length)) + 2;
  const lines = rows.map((r) => {
    let state;
    const left = r.unclassified ? `${r.unclassified} candidate${r.unclassified === 1 ? '' : 's'} to classify` : 'nothing to classify';
    if (!r.files) state = 'no files yet';
    else if (!r.reviewed) state = `not graded: ${r.files} file${r.files === 1 ? '' : 's'}, ${left}`;
    else if (r.graded < r.files || r.unclassified) state = `${r.graded} of ${r.files} files graded, ${left}`;
    else state = `${r.at_needed} of ${r.files} files at ${r.needed} or above`;
    if (r.stale_rubric) state += `; classified under checklist v${r.recorded.rubric_version}, so asked again`;
    return `${pad(r.component, w)}needed ${pad(r.needed, 12)}${state}`;
  });
  return `${lines.join('\n')}\n\nOne component: ppc maturity --component <id>. Grade one: /pp-maturity <id>.\n`;
}

/** The report of one component, as docs/maturity.md shows it. `list` prints every file below the level, not only the weakest five. */
export function renderReport(r, { paths = [], list = false } = {}) {
  const out = [];
  const roll = r.rollup;
  const graded = r.recorded ? `graded ${r.recorded.graded_on}${r.recorded.model ? ` (${r.recorded.model})` : ''}` : 'not graded';
  const title = `${r.component} · ${paths.join(', ') || 'no paths'}`;
  out.push(`${title}${' '.repeat(Math.max(2, 46 - title.length))}checklist v${RUBRIC_VERSION} · ${graded}`);
  out.push(`${pad('Needed', 10)}${pad(r.needed.level, 13)}${r.needed.reasons.join('; ')}`);
  for (const [id, why] of Object.entries(r.needed.notApplicable)) out.push(`${pad('', 10)}${id} is n/a here: ${why}`);
  if (!roll.files) {
    out.push(`${pad('Files', 10)}no files yet`);
    return `${out.join('\n')}\n`;
  }
  const extra = [roll.graded && roll.graded < roll.files ? `${roll.files - roll.graded} not graded` : null,
    roll.without_candidates ? `${roll.without_candidates} with no candidates, graded by size and history only` : null].filter(Boolean);
  const head = roll.graded ? `${roll.at_needed} of ${roll.graded} at ${r.needed.level} or above` : `0 of ${roll.files} files graded`;
  out.push(`${pad('Files', 10)}${head} · ${roll.classified} of ${roll.candidates} candidates classified${extra.length ? ` · ${extra.join(' · ')}` : ''}`);
  const readBy = readByLine(roll.profiles);
  if (readBy) out.push(`${pad('Read by', 10)}${readBy}`);
  if (roll.graded) out.push(`${pad('', 10)}${LEVELS.slice().reverse().filter((l) => roll.distribution[l]).map((l) => `${l} ${roll.distribution[l]}`).join(' · ')}`);
  if (r.stale_rubric) out.push(`${pad('', 10)}classified under checklist v${r.recorded.rubric_version}: every candidate is asked again`);
  if (r.obsolete) out.push(`${pad('', 10)}${r.obsolete} stored answer${r.obsolete === 1 ? ' is' : 's are'} about code that is gone; the next record drops them`);
  for (const tie of r.ties) out.push(`Warning: ${tie}`);

  if (roll.graded && roll.modules.length > 1) {
    const w = Math.max(16, ...roll.modules.map((m) => m.module.length + 2));
    out.push('', `${pad('module', w)}${pad('files', 7)}${pad('below needed', 14)}weakest`);
    for (const m of roll.modules) out.push(`${pad(`${m.module}/`, w)}${pad(m.files, 7)}${pad(m.below_needed, 14)}${m.weakest ?? '-'}`);
  }
  if (Object.keys(roll.dimensions).length) {
    out.push('', `${pad('dimension', 16)}fails`);
    for (const [d, n] of Object.entries(roll.dimensions).sort()) out.push(`${pad(d, 16)}${n}`);
  }
  const below = list ? r.files.filter((f) => f.status === 'graded' && rank(f.level) < rank(r.needed.level)).sort((a, b) => rank(a.level) - rank(b.level)) : roll.weakest;
  if (below.length) {
    const w = Math.max(...below.map((f) => named(f).length)) + 2;
    out.push('', `Below ${r.needed.level}`);
    for (const f of below) f.fails.forEach((x, i) => out.push(`  ${pad(i ? '' : named(f), w)}${pad(i ? '' : f.level, 12)}${pad(dimensionOf(x.criterion), 13)}${pad(`:${x.line}`, 6)}${said(x.finding)}`));
    if (!list && roll.graded - roll.at_needed > below.length) out.push(`  and ${roll.graded - roll.at_needed - below.length} more: ppc maturity --component ${r.component} --list`);
  }
  if (roll.classified < roll.candidates) out.push('', `Grade it: /pp-maturity ${r.component} (${roll.candidates - roll.classified} candidates to classify)`);
  if (roll.graded) out.push('', AUDIT_NOTE);
  return `${out.join('\n')}\n`;
}

const CHECK = (v) => (v === true ? 'yes' : v === false ? 'no' : 'not checked');

/** One file: each candidate with its answer, the computed checks, and what it takes to reach the next level. */
export function renderFile(r, file) {
  const f = r.files.find((x) => x.file === file);
  if (!f) return null;
  const out = [`${pad(f.file, 30)}${pad(f.level ?? f.status, 12)}(needed ${r.needed.level})${unmeasured(f.profile) ? ` · read by the ${f.profile} detectors, not measured` : ''}`];
  for (const it of f.items) {
    let what;
    if (it.verdict === null) what = 'not classified';
    else if (it.by === 'rule') what = `n/a (${it.why})`;
    else if (it.verdict === 'fail') what = `fail   ${said(it.finding)}`;
    else what = `${pad(it.verdict, 7)}${it.quote}`;
    out.push(`  ${pad(it.criterion, 10)}${pad(`:${it.line}`, 6)}${what}`);
  }
  if (!f.items.length) out.push('  no candidates found: only the computed checks apply');
  out.push(`${pad('Checks', 10)}${f.checks.size.lines} lines (${f.checks.size.ok ? 'under' : 'over'} 500) · the last slice changed tests: ${CHECK(f.checks.tests)} · it recorded a mutation score: ${CHECK(f.checks.mutation)}`);
  const next = f.level ? LEVELS[rank(f.level) + 1] : null;
  if (next) {
    const blockers = f.fails.filter((x) => criterion(x.criterion).level === next).map((x) => `${x.criterion} :${x.line}`);
    if (next === 'production' && !f.checks.size.ok) blockers.push('split the file under 500 lines');
    if (next === 'production' && f.checks.tests === false) blockers.push('a slice that changes it with tests');
    if (next === 'hardened' && f.checks.mutation === false) blockers.push('a slice that records a mutation score');
    out.push(`To reach ${next}: ${blockers.join(', ')}`);
  }
  return `${out.join('\n')}\n`;
}
