import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { matchesGlob } from './globs.mjs';
import { modeOf, testPolicy, PAYERS, touchesDebt, testsOpen, redrawFirst } from './policy.mjs';
import { ASKED, STANDARDS, TRIGGERS, triggerFired } from './standards.mjs';
import { keyOf, ownerOf } from './maturity.mjs';
import { RUBRIC_VERSION } from './maturity-rubric.mjs';
import { ROLES, TRIGGERS as TOOL_TRIGGERS, undecidedRoles, rolesFor, roleFacts, triggerFired as toolTriggerFired, sameTool, toolsIn } from './tools.mjs';

const SCHEMA_DIR = new URL('../../../contract/v0.1/schemas/', import.meta.url);
const SCHEMA_NAMES = ['blueprint', 'slice', 'debt', 'adr', 'evidence', 'change-request', 'active', 'additions', 'ui', 'standards', 'tools', 'review', 'maturity', 'parallel', 'autonomy'];
const WORK_TYPES = ['skeleton', 'feature', 'fix'];
/** Heuristic budgets by declared level, a guard against over-engineering. They are defaults, not findings of any study. */
const LEVEL_LIMITS = {
  lite: { components: 4, capabilities: 8, quality_attributes: 5 },
  standard: { components: 8, capabilities: 20, quality_attributes: 8 },
};
const ADR_HEADINGS = ['Context', 'Decision', 'Rejected alternatives', 'Consequences'];
const UI_SECTIONS = ['Navigation', 'Flows', 'States', 'Visual system', 'Accessibility', 'Sizes'];

/** Every rule the validator can emit. docs/contract-v0.1.md mirrors this table. */
export const RULES = {
  PARSE: 'A file could not be parsed.',
  SCHEMA: 'An artifact does not match its JSON Schema.',
  R00: 'A required file is missing.',
  T01: 'The plan references something that does not exist: a slice or a change request naming a capability, component, quality attribute, slice or ADR.',
  T05: 'Slice dependencies contain a cycle.',
  T06: 'A capability has no slice (no requirement without a slice).',
  T07: 'The design references something that does not exist: a component or an ADR naming a requirement, component or evidence, or an ADR naming another ADR.',
  D01: 'Components depend on each other in a circle.',
  D02: 'A dependency between components points the wrong way for their kind (a frontend reaching the database, or a database depending on the layers above it).',
  D03: 'The design is larger than the complexity budget of its declared level.',
  T09: 'A debt entry is inconsistent with its component, origin or paying slice (a feature, fix or refactor slice that touches its component).',
  T10: 'A slice pays a debt entry that does not point back at it.',
  T12: 'An id is duplicated, or a file name does not match its id.',
  T13: 'A slice audit references unknown decisions or debt, or debt with the wrong origin.',
  T14: 'A slice was planned against a blueprint revision that does not exist yet.',
  T17: 'A change request is marked applied but the design revision has not risen since it was opened.',
  T16: 'A closed work slice changed no test files although its test policy is required.',
  L01: 'A slice has a phase while it is not in progress.',
  L02: 'The audit commits of a strict slice are not ordered red before green.',
  L06: 'The phase of a slice does not belong to its mode (build is for light slices, red and green for strict ones).',
  L03: 'active.json is missing or does not match the slice in progress.',
  L04: 'More than one slice is in progress.',
  L07: 'A slice says it started under a list of .sddpp/autonomy.yaml that does not have it, or that another person handed over.',
  L05: 'A debt entry is marked paid but its paying slice is not done.',
  B01: 'A slice exceeded the production-code budget without a recorded reason.',
  B02: 'A slice still to be built is estimated over the production-code budget.',
  M01: 'A slice mutation score is below the blueprint gate without a recorded reason.',
  C01: 'An audit commit does not exist in the git history.',
  C02: 'A green, refactor or structural commit touches a test file.',
  C03: 'A red commit touches production code.',
  C04: 'The audit production_lines or test_lines do not match what the commits changed.',
  C05: 'The red commit is not an ancestor of the green commit.',
  C06: 'A test file changed between the approved red commit (the one ppc approve-red recorded, else the last listed as red) and the end of the slice, whether or not the audit lists the commit that changed it; tests that only other closed slices changed do not count, unless this slice wrote them.',
  C07: 'The test script in package.json changed between the approved red commit and the end of the slice.',
  C08: 'A commit of a slice changes the design (.architect/), or the design changed while the slice was in progress and no change request raised its revision; the design is read-only for a build.',
  C09: 'A commit of a slice changes files that belong to a component the slice does not list.',
  C10: 'A commit named for a slice (build, red, green, refactor or structural) changes hand-written code and is not in its audit.',
  C11: 'A commit of a slice changes source code in a folder that no component claims, when the components declare paths.',
  C12: 'An audited commit is listed under a kind its subject does not name for the slice (red, green, refactor, build or structural).',
  C15: 'A commit moves an existing slice to a newer design revision without the signature ppc reread writes.',
  C14: 'After a slice has started, a commit changes the blueprint without raising its revision, or raises it with no change request or cut a person decided.',
  C13: 'A light-cycle fix slice changes production code before a commit of its own that adds the test reproducing the bug.',
  C16: 'A commit says a slice is closed (chore(SL-…): close slice) and the slice is not done.',
  C17: 'The approved tests of a closed strict slice changed on its way to the main branch, in a merge settled by hand or a commit no slice answers for.',
  A01: 'An ADR lacks a required section.',
  W01: 'A work slice does not state what it leaves out of scope.',
  W02: 'Evidence has expired and must be re-checked.',
  W03: 'Unfinished slices were planned against an older blueprint revision (one warning for all of them).',
  W04: 'A slice has many acceptance criteria and probably needs splitting.',
  W05: 'A quality attribute is not referenced by any live slice, so nothing plans to deliver or verify it.',
  W06: 'A closed work slice changed no test files and no test debt entry is open about it, under an optional test policy.',
  W07: 'The first slice of a capability does not reach every component the design gives that capability.',
  W08: 'An unfinished slice depends on a slice it shares no component with, so the dependency may be only the planning order.',
  W09: 'An open debt entry was to be paid by a slice that closed without paying it, and no slice is to pay it now.',
  X01: 'An addition is still undecided (a warning while the design is drafted, an error once slices exist).',
  X02: 'A cut addition was applied but something that only it justified is still in the design, and no accepted change request brought it back.',
  X03: 'A cut addition was applied but the non-goal it becomes is not among the non-goals, and no accepted change request brought it back.',
  X04: 'An addition was decided to be cut but the cut was not applied (a warning while the design is drafted, an error once slices exist).',
  U01: 'The design has a frontend component and no interface document (.architect/ui.md).',
  U02: 'A capability the design puts in a frontend component has no screen in the interface document.',
  U03: 'The interface document lacks a section a builder reads (Navigation, Flows, States, Visual system, Accessibility, Sizes).',
  U04: 'A screen names a capability or a file that does not exist.',
  U05: 'A screen\'s mockup is not approved, or changed after a person approved it.',
  U06: 'An unfinished work slice on a frontend component names no screen, or names a screen that does not exist.',
  U07: 'Slices build to screens and the interface document names no command that opens the real app (app.check).',
  W10: 'A command that measures the quality targets is declared, and a slice closed after that did not record what it measured.',
  S04: 'The experience standard is adopted, a slice closed that meets a performance or usability target, and no command that measures is declared.',
  R01: 'A review is of a capability the design does not have.',
  R02: 'A finding a review lists is not in the debt register, or that entry does not name this review as its origin.',
  S01: 'A standard (security, observability, git, CI, experience, code review) is undecided, or there is no standards file (always a warning).',
  S02: 'A standard decided "later" has a trigger that has now happened, so it should be decided again.',
  S03: 'Security, observability or experience is adopted and the design has no quality attribute of that kind (security, operability, usability).',
  K01: 'A role in the tools file is not one pp-suite knows, or is listed twice, or has the same tool twice.',
  K02: 'A role decided "later" has a trigger that has now happened, so it should be decided again.',
  U08: 'A slice still to be built names a screen whose approved mockup must be redrawn first (redraw_before in ui.md).',
  W12: 'A fix slice still to be built has no "## Reproduction" section with Severity, Seen by and How to reproduce.',
  W13: 'A component declares data contracts and, though one of its slices has closed, no file in git matches one of them.',
  W14: 'A component that a closed slice reaches declares no paths, so ppc check-git cannot tell a slice that changes its files without listing it (C09).',
  W11: 'A slice closed after a tool was adopted for a role it called for, and its audit says that none of its tools was used with no reason, or has no account of one.',
  K03: 'The tools file exists, a role applies to a slice that is not closed (by what it touches), and the role has no decision.',
  X05: 'An addition points at something that does not exist (a design id, another addition it overlaps, or the accepted change request that brought it back), or its id is duplicated.',
  V01: 'A maturity file names a component the design does not have or is not named after its component, lists a candidate twice or in a file another component owns, or was written under a rubric version newer than this ppc.',
};

/** The rules that judge a design on its own, before any slice or debt register exists. */
const DESIGN_RULES = new Set(['PARSE', 'SCHEMA', 'R00', 'T07', 'A01', 'W02', 'D01', 'D02', 'D03', 'X01', 'X02', 'X03', 'X04', 'X05', 'U01', 'U02', 'U03', 'U04', 'U05']);

/** Keep only the findings about `.architect/`, from the rules that concern the design. */
export function designFindings(findings) {
  return findings.filter((f) => DESIGN_RULES.has(f.rule) && String(f.file).startsWith('.architect/'));
}

let compiled;
function validators() {
  if (compiled) return compiled;
  // strictRequired is off because `if/then` branches require properties declared on the parent schema.
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true });
  addFormats(ajv);
  compiled = Object.fromEntries(
    SCHEMA_NAMES.map((n) => [n, ajv.compile(JSON.parse(readFileSync(new URL(`${n}.schema.json`, SCHEMA_DIR), 'utf8')))]),
  );
  return compiled;
}

export function schemaFindings(name, data, file) {
  const validate = validators()[name];
  if (validate(data)) return [];
  return validate.errors
    .filter((e) => e.keyword !== 'if')
    .map((e) => {
      const extra = e.params?.missingProperty ?? e.params?.additionalProperty ?? '';
      return { rule: 'SCHEMA', severity: 'error', file, message: `${e.instancePath || '/'} ${e.message}${extra ? ` (${extra})` : ''}` };
    });
}

const hasHeading = (body, title) => new RegExp(`^##\\s+${title}\\s*$`, 'mi').test(body);

export function validateModel(model, { now = new Date() } = {}) {
  const out = [...model.errors];
  const add = (rule, severity, file, message) => out.push({ rule, severity, file, message });
  const error = (rule, file, message) => add(rule, 'error', file, message);
  const warn = (rule, file, message) => add(rule, 'warning', file, message);

  for (const f of model.missingFiles ?? []) error('R00', f, 'required file is missing');
  if (!model.blueprint) return out;

  // ── schema pass ───────────────────────────────────────────────
  const bpFindings = schemaFindings('blueprint', model.blueprint.data, model.blueprint.file);
  out.push(...bpFindings);
  if (bpFindings.length) return out; // cross-reference rules need a valid blueprint

  const checked = (items, schema) =>
    items.filter((item) => {
      const found = schemaFindings(schema, item.data, item.file);
      out.push(...found);
      return found.length === 0;
    });
  const slices = checked(model.slices, 'slice');
  const adrs = checked(model.adrs, 'adr');
  const evidence = checked(model.evidence, 'evidence');
  const crs = checked(model.changeRequests, 'change-request');
  const reviews = checked(model.reviews ?? [], 'review');
  const debtFiles = checked(model.debt, 'debt');
  const active = model.active ? checked([model.active], 'active')[0] : null;

  const bp = model.blueprint.data;
  const comps = new Map(bp.components.map((c) => [c.id, c]));
  const caps = new Set(bp.capabilities.map((c) => c.id));
  const qas = new Set(bp.quality_attributes.map((q) => q.id));
  const requirementIds = new Set([...caps, ...qas, ...bp.constraints.map((c) => c.id)]);
  const sliceById = new Map(slices.map((s) => [s.data.id, s]));
  const adrIds = new Set(adrs.map((a) => a.data.id));
  const evidenceIds = new Set(evidence.map((e) => e.data.id));
  const debtById = new Map();
  for (const df of debtFiles) for (const entry of df.data.entries) debtById.set(entry.id, { entry, component: entry.component, file: df.file });

  // ── T12: ids unique, file names match ids ─────────────────────
  const checkIds = (items, kind, idOf) => {
    const seen = new Map();
    for (const item of items) {
      const id = idOf(item);
      if (seen.has(id)) error('T12', item.file, `duplicate ${kind} id ${id} (also in ${seen.get(id)})`);
      seen.set(id, item.file);
      const name = basename(item.file);
      if (!name.startsWith(`${id}-`) && !name.startsWith(`${id}.`)) error('T12', item.file, `file name must start with ${id}`);
    }
  };
  checkIds(slices, 'slice', (s) => s.data.id);
  checkIds(adrs, 'ADR', (a) => a.data.id);
  checkIds(evidence, 'evidence', (e) => e.data.id);
  checkIds(crs, 'change request', (c) => c.data.id);
  const seenDebt = new Map();
  for (const df of debtFiles) {
    for (const e of df.data.entries) {
      if (seenDebt.has(e.id)) error('T12', df.file, `duplicate debt id ${e.id} (also in ${seenDebt.get(e.id)})`);
      seenDebt.set(e.id, df.file);
    }
  }

  // ── T07: components ───────────────────────────────────────────
  for (const c of bp.components) {
    for (const ref of c.justified_by) if (!requirementIds.has(ref)) error('T07', model.blueprint.file, `component ${c.id} is justified by unknown ${ref}`);
    for (const dep of c.may_depend_on) {
      if (!comps.has(dep)) error('T07', model.blueprint.file, `component ${c.id} may depend on unknown component ${dep}`);
      if (dep === c.id) error('T07', model.blueprint.file, `component ${c.id} cannot depend on itself`);
    }
  }

  // ── D01, D02: the dependency structure of the design must make sense ──
  const componentById = new Map(bp.components.map((c) => [c.id, c]));
  {
    const state = new Map();
    const visit = (id, path) => {
      if (state.get(id) === 2 || !componentById.has(id)) return;
      if (state.get(id) === 1) {
        error('D01', model.blueprint.file, `components depend on each other in a circle: ${[...path.slice(path.indexOf(id)), id].join(' → ')}`);
        return;
      }
      state.set(id, 1);
      for (const next of componentById.get(id).may_depend_on) if (next !== id) visit(next, [...path, id]);
      state.set(id, 2);
    };
    for (const c of bp.components) visit(c.id, []);
  }
  for (const c of bp.components) {
    for (const depId of c.may_depend_on) {
      const dep = componentById.get(depId);
      if (!dep || depId === c.id) continue;
      if (c.kind === 'frontend' && dep.kind === 'database') error('D02', model.blueprint.file, `${c.id} (frontend) depends directly on ${depId} (database); it should go through a backend`);
      if (c.kind === 'database' && ['frontend', 'backend'].includes(dep.kind)) error('D02', model.blueprint.file, `${c.id} (database) depends on ${depId} (${dep.kind}), which sits above it`);
    }
  }

  // ── W13: the data contracts a component declares exist once it has a closed slice (layer 4). Unknown outside git: nothing said ──
  if (Array.isArray(model.trackedFiles)) {
    for (const c of bp.components.filter((x) => Array.isArray(x.contracts))) {
      const closed = model.slices.map((e) => e.data).find((s) => s?.status === 'done' && (s.components ?? []).includes(c.id));
      if (!closed) continue;
      const missing = c.contracts.filter((glob) => !model.trackedFiles.some((f) => matchesGlob(glob, f)));
      if (missing.length) warn('W13', model.blueprint.file, `${c.id} declares the contract ${missing.join(', ')} and no file in git matches it, though ${closed.id} has closed: write it in the next slice of ${c.id}, or change the design through a change request`);
    }
  }

  // ── W14: a component reached by a closed slice says which files it owns; without paths C09 has nothing to read for it ──
  for (const c of bp.components.filter((x) => !Array.isArray(x.paths) || x.paths.length === 0)) {
    const closed = model.slices.map((e) => e.data).find((s) => s?.status === 'done' && (s.components ?? []).includes(c.id));
    if (closed) warn('W14', model.blueprint.file, `${c.id} declares no paths, though ${closed.id} has closed, so ppc check-git cannot tell a slice that changes its files without listing it (C09): say where its files live (paths on the component) through a change request`);
  }

  // ── D03: a complexity budget ──────────────────────────────────
  const limits = LEVEL_LIMITS[bp.project.level];
  if (limits) {
    // A quality attribute an adopted standard calls for (S03) is the person's decision, not scope the design chose: following S03's
    // advice must not be what trips the limit (found in the first real project, QA-009 at level standard). One per standard.
    const adopted = (Array.isArray(model.standards?.data?.standards) ? model.standards.data.standards : []).filter((s) => s.decision === 'adopt');
    const asked = STANDARDS.filter((s) => s.product && adopted.some((x) => x.id === s.id) && bp.quality_attributes.some((q) => q.attribute === s.attribute)).length;
    const sizes = { components: bp.components.length, capabilities: bp.capabilities.length, quality_attributes: bp.quality_attributes.length - asked };
    const over = Object.entries(sizes).filter(([key, n]) => n > limits[key]).map(([key, n]) => `${n} ${key.replace('_', ' ')} (limit ${limits[key]})${key === 'quality_attributes' && asked ? `, not counting the ${asked} that adopted standards ask for` : ''}`);
    if (over.length) warn('D03', model.blueprint.file, `a ${bp.project.level} project has ${over.join(', ')}; cut scope or declare a larger level`);
  }

  // ── the interface: U01-U05 ────────────────────────────────────
  const frontends = bp.components.filter((c) => c.kind === 'frontend');
  if (frontends.length && !model.ui) warn('U01', model.blueprint.file, `${frontends.map((c) => c.id).join(', ')} is a frontend and there is no .architect/ui.md; run /pp-design ui to design its screens`);
  if (model.ui && checked([model.ui], 'ui').length) {
    const ui = model.ui;
    const screens = ui.data.screens;
    for (const cap of new Set(frontends.flatMap((c) => c.justified_by ?? []).filter((r) => r.startsWith('CAP-')))) {
      if (!screens.some((s) => s.capabilities.includes(cap))) error('U02', ui.file, `${cap} is in a frontend component but no screen shows it`);
    }
    for (const section of UI_SECTIONS) if (!hasHeading(ui.body, section)) error('U03', ui.file, `the interface document has no "## ${section}" section`);
    for (const s of screens) {
      for (const cap of s.capabilities) if (!caps.has(cap)) error('U04', ui.file, `${s.id} names unknown capability ${cap}`);
      for (const [what, file] of [['mockup', s.mockup], ['image', s.image]]) {
        if (file !== undefined && !model.uiFiles?.[file]) error('U04', ui.file, `${s.id}: its ${what} ${file} does not exist`);
      }
      if (!s.approved_by) warn('U05', ui.file, `${s.id} "${s.name}" is not approved; put it to the person: ppc ask ${s.id}`);
      else if (model.uiFiles?.[s.mockup] && model.uiFiles[s.mockup] !== s.mockup_sha256) warn('U05', ui.file, `${s.id} "${s.name}": its mockup changed after ${s.approved_by} approved it; ask again: ppc ask ${s.id}`);
      else if (s.image && model.uiFiles?.[s.image] && s.image_sha256 && model.uiFiles[s.image] !== s.image_sha256) warn('U05', ui.file, `${s.id} "${s.name}": its image changed after ${s.approved_by} approved it; ask again: ppc ask ${s.id}`);
    }
  }

  // U07: once slices build to screens, the check of the real app is one command of the project, not a script per audit
  if (model.ui && !model.ui.data?.app?.check && slices.some(({ data: s }) => (s.screens ?? []).length)) {
    warn('U07', model.ui.file, 'slices build to screens but there is no app.check: write, in the project, a command that opens the real app and saves a screenshot of each screen, and name it in app.check');
  }

  // U08: ui.md says a mockup must be redrawn before the slices that build it are approved; `ppc next` and the card read the same field
  if (model.ui) {
    for (const { file, data: s } of slices) {
      if (['done', 'dropped'].includes(s.status)) continue;
      for (const r of redrawFirst(model, s)) warn('U08', file, `${s.id} builds to ${r.id} "${r.name}", whose mockup must be redrawn and approved again first: ${r.lacks}. Run /pp-design ui, then ask for the mockup again (ppc ask ${r.id})`);
    }
  }

  // U06: a work slice on the interface names the screens it builds to
  if (model.ui) {
    const screenIds = new Set((Array.isArray(model.ui.data?.screens) ? model.ui.data.screens : []).map((s) => s?.id));
    const frontendIds = new Set(frontends.map((c) => c.id));
    for (const { file, data: s } of slices) {
      if (!WORK_TYPES.includes(s.type) || ['done', 'dropped'].includes(s.status)) continue;
      for (const id of s.screens ?? []) if (!screenIds.has(id)) error('U06', file, `${s.id} names unknown screen ${id}`);
      if (s.components.some((c) => frontendIds.has(c)) && !(s.screens ?? []).length) warn('U06', file, `${s.id} touches the frontend but names no screen; list the screens of .architect/ui.md it builds to in "screens"`);
    }
  }

  // ── slices: T01, T14, L01, L06, W01, W04 ──────────────────────
  for (const { file, data: s, body } of slices) {
    if (s.capability && !caps.has(s.capability)) error('T01', file, `${s.id} references unknown capability ${s.capability}`);
    for (const c of s.components) if (!comps.has(c)) error('T01', file, `${s.id} references unknown component ${c}`);
    for (const q of s.quality_attributes ?? []) if (!qas.has(q)) error('T01', file, `${s.id} references unknown quality attribute ${q}`);
    for (const d of s.depends_on ?? []) if (!sliceById.has(d)) error('T01', file, `${s.id} depends on unknown slice ${d}`);
    if (s.blueprint_revision > bp.revision) error('T14', file, `${s.id} targets revision ${s.blueprint_revision}, blueprint is at ${bp.revision}`);
    if (s.phase && WORK_TYPES.includes(s.type)) {
      const mode = modeOf(bp, s);
      if (mode === 'light' && s.phase !== 'build') error('L06', file, `${s.id} is a light slice, so its phase is build, not ${s.phase}`);
      if (mode === 'strict' && s.phase === 'build') error('L06', file, `${s.id} is a strict slice, so it has no build phase`);
    }
    if (s.phase && s.status !== 'in_progress') error('L01', file, `${s.id} has phase "${s.phase}" but status is ${s.status}`);
    if (WORK_TYPES.includes(s.type) && !hasHeading(body, 'Out of scope')) warn('W01', file, `${s.id} should state what it leaves out under "## Out of scope"`);
    // B02: the size is found when it is planned, not at the close (first real project: six slices over budget, each by an exception at finish)
    const budget = bp.budgets.max_slice_production_lines;
    if (['planned', 'ready'].includes(s.status) && s.estimate && s.estimate.production_lines > budget) {
      warn('B02', file, `${s.id} is estimated at ${s.estimate.production_lines} production lines, budget is ${budget}: split it by behavior before it is approved, or the person approves it knowing its close will need an exception`);
    }
    // W12: a fix carries its bug (/pp-plan writes it, /pp-build starts from it); closed ones were built before the rule, so only what is still to do
    if (s.type === 'fix' && !['done', 'dropped'].includes(s.status)) {
      const section = new RegExp('^##\\s+Reproduction\\s*$([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))', 'mi').exec(body)?.[1];
      if (section === undefined) warn('W12', file, `${s.id} is a fix and has no "## Reproduction" section: write Severity, Seen by and How to reproduce (or "not reproduced yet"; do not invent steps)`);
      else {
        const lacking = ['Severity', 'Seen by', 'How to reproduce'].filter((label) => !new RegExp(`^\\s*${label}:\\s*\\S`, 'mi').test(section));
        if (lacking.length) warn('W12', file, `${s.id}: its "## Reproduction" lacks ${lacking.map((l) => `${l}:`).join(', ')}`);
      }
    }
    if ((s.acceptance?.length ?? 0) > 5) warn('W04', file, `${s.id} has ${s.acceptance.length} acceptance criteria; consider splitting it`);
  }

  // W03: one warning for a design change, not one per slice (19 planned slices gave 19 lines for every change request)
  const outdated = slices.filter(({ data: s }) => !['done', 'dropped'].includes(s.status) && s.blueprint_revision < bp.revision).map(({ data: s }) => s.id);
  if (outdated.length) {
    const shown = outdated.length > 6 ? `${outdated.slice(0, 6).join(', ')} and ${outdated.length - 6} more` : outdated.join(', ');
    warn('W03', model.blueprint.file, `${outdated.length} unfinished slice${outdated.length === 1 ? ' was' : 's were'} planned against an older revision than ${bp.revision} (${shown}); read what changed in the design, then run ppc reread`);
  }

  // T05: dependency cycles
  const graph = new Map(slices.map(({ data: s }) => [s.id, (s.depends_on ?? []).filter((d) => sliceById.has(d))]));
  const mark = new Map();
  const visit = (id, path) => {
    if (mark.get(id) === 2) return;
    if (mark.get(id) === 1) {
      error('T05', sliceById.get(id).file, `dependency cycle: ${[...path.slice(path.indexOf(id)), id].join(' → ')}`);
      return;
    }
    mark.set(id, 1);
    for (const next of graph.get(id)) visit(next, [...path, id]);
    mark.set(id, 2);
  };
  for (const id of graph.keys()) visit(id, []);

  // W07: a capability opens end to end. The slices that open it are its feature slices that follow no other feature slice of
  // it, directly or through other slices; they reach every component the design justifies with it. A spike may prove a
  // risk first, and a closed slice is history.
  const unfinished = (s) => !['done', 'dropped'].includes(s.status);
  const follows = (id, target, seen = new Set()) => {
    for (const d of graph.get(id) ?? []) {
      if (seen.has(d)) continue;
      seen.add(d);
      if (target(sliceById.get(d).data) || follows(d, target, seen)) return true;
    }
    return false;
  };
  for (const { file, data: s } of slices) {
    if (s.type !== 'feature' || !s.capability || !unfinished(s)) continue;
    const needed = bp.components.filter((c) => (c.justified_by ?? []).includes(s.capability)).map((c) => c.id);
    const missing = needed.filter((c) => !s.components.includes(c));
    if (!missing.length || follows(s.id, (d) => d.type === 'feature' && d.capability === s.capability && d.status !== 'dropped')) continue;
    warn('W07', file, `${s.id} opens ${s.capability} but does not reach ${missing.join(', ')}; plan it through them, or make it a spike that says which risk it proves first`);
  }

  // W08: a dependency the slices share nothing through is probably only the order they were planned in
  for (const { file, data: s } of slices) {
    if (!unfinished(s)) continue;
    for (const d of s.depends_on ?? []) {
      const dep = sliceById.get(d)?.data;
      if (dep && !dep.components.some((c) => s.components.includes(c))) {
        warn('W08', file, `${s.id} depends on ${d} but shares no component with it; keep the dependency only if ${s.id} cannot be built or tested without ${d}'s code or data`);
      }
    }
  }

  // T06: every capability is covered by a live slice that delivers it (a spike only learns)
  for (const cap of bp.capabilities) {
    if (!slices.some(({ data: s }) => s.capability === cap.id && s.status !== 'dropped' && s.type !== 'spike')) error('T06', model.blueprint.file, `capability ${cap.id} has no slice`);
  }

  // W05: every quality attribute is delivered or verified by some live slice
  for (const qa of bp.quality_attributes) {
    if (!slices.some(({ data: s }) => s.status !== 'dropped' && (s.quality_attributes ?? []).includes(qa.id))) warn('W05', model.blueprint.file, `quality attribute ${qa.id} is not referenced by any slice`);
  }

  // ── ADRs and evidence: T07, A01, W02 ──────────────────────────
  for (const { file, data: a, body } of adrs) {
    for (const d of a.drivers) if (!requirementIds.has(d)) error('T07', file, `${a.id} has unknown driver ${d}`);
    for (const e of a.evidence ?? []) if (!evidenceIds.has(e)) error('T07', file, `${a.id} cites unknown evidence ${e}`);
    for (const s of a.supersedes ?? []) if (!adrIds.has(s)) error('T07', file, `${a.id} supersedes unknown ${s}`);
    const missing = ADR_HEADINGS.filter((h) => !hasHeading(body, h));
    if (missing.length) (a.status === 'accepted' ? error : warn)('A01', file, `${a.id} lacks section(s): ${missing.join(', ')}`);
  }
  for (const { file, data: e } of evidence) {
    if (new Date(e.expires) < now) warn('W02', file, `${e.id} expired on ${e.expires}; re-check the source`);
  }

  // ── debt: T09, L05 ────────────────────────────────────────────
  const originOk = { slice: (r) => sliceById.has(r), decision: (r) => adrIds.has(r), blueprint: (r) => requirementIds.has(r), audit: () => true, review: (r) => reviews.some((x) => x.data.id === r), shortcut: (r) => sliceById.has(r), maturity: (r) => comps.has(r), incident: () => true, finding: () => true, lesson: (r) => debtFiles.some((d) => d.data.entries.some((x) => x.id === r && x.origin.type === 'incident')) };
  const unsettled = new Map(); // an incident is one thing to decide, so it has one entry that is not settled
  for (const df of debtFiles) {
    for (const e of df.data.entries) {
      const comp = comps.get(e.component);
      if (!comp) {
        error('T09', df.file, `${e.id} belongs to unknown component ${e.component}`);
        continue;
      }
      if (!new RegExp(`^DEBT-${comp.code}-\\d{3,}$`).test(e.id)) error('T09', df.file, `${e.id} must use prefix DEBT-${comp.code}-, the code of its component ${comp.id}`);
      if (!originOk[e.origin.type](e.origin.ref)) error('T09', df.file, `${e.id} has unknown ${e.origin.type} origin "${e.origin.ref}"`);
      if (e.origin.type === 'incident' && ['proposed', 'open', 'scheduled'].includes(e.status)) {
        const same = [e.origin.ref, ...(e.origin.also ?? [])].map((ref) => unsettled.get(ref)).find(Boolean);
        if (same) error('T09', df.file, `${e.id} is about the same incident as ${same}, which is not settled`);
        else for (const ref of [e.origin.ref, ...(e.origin.also ?? [])]) unsettled.set(ref, e.id);
      }
      for (const only of ['also', 'began', 'noticed']) if (e.origin[only] && e.origin.type !== 'incident' && !(only === 'also' && e.origin.type === 'finding')) error('T09', df.file, `${e.id} has "${only}" in an origin that is not an incident`);
      for (const other of e.also_affects ?? []) if (!comps.has(other) || other === comp.id) error('T09', df.file, `${e.id} also_affects invalid component ${other}`);
      if (e.paid_by) {
        const payer = sliceById.get(e.paid_by)?.data;
        if (!payer) error('T09', df.file, `${e.id} is paid by unknown slice ${e.paid_by}`);
        else {
          if (!PAYERS.includes(payer.type)) error('T09', df.file, `${e.id} must be paid by a feature, fix or refactor slice, ${payer.id} is ${payer.type}`);
          else if (!touchesDebt(payer, e)) error('T09', df.file, `${e.id} is paid by ${payer.id}, but ${payer.id} does not touch ${e.component}`);
          if (!(payer.pays ?? []).includes(e.id)) error('T09', df.file, `${payer.id} does not list ${e.id} in "pays"`);
          if (e.status === 'paid' && payer.status !== 'done') error('L05', df.file, `${e.id} is paid but ${payer.id} is ${payer.status}`);
        }
      }
    }
  }

  // ── T10: paying slices point at scheduled debt ────────────────
  for (const { file, data: s } of slices) {
    for (const id of s.pays ?? []) {
      const d = debtById.get(id);
      if (!d) error('T10', file, `${s.id} pays unknown debt ${id}`);
      else if ((s.audit?.debt_unpaid ?? []).some((u) => u.id === id)) continue; // it was to pay it and its audit says it did not
      else if (!['scheduled', 'paid'].includes(d.entry.status) || d.entry.paid_by !== s.id) error('T10', file, `${s.id} pays ${id}, but that debt is ${d.entry.status} with paid_by ${d.entry.paid_by ?? 'none'}`);
    }
  }

  // ── change requests: T11 ──────────────────────────────────────
  for (const { file, data: c } of crs) {
    if (c.status === 'applied' && c.blueprint_revision !== undefined && bp.revision <= c.blueprint_revision) error('T17', file, `${c.id} is applied, but the design is still at revision ${bp.revision}, where it was opened`);
    if (c.raised_by.startsWith('standard:')) {
      if (!STANDARDS.some((x) => `standard:${x.id}` === c.raised_by)) error('T01', file, `${c.id} raised by unknown standard ${c.raised_by.slice(9)}`);
    } else if (c.raised_by !== 'design' && !sliceById.has(c.raised_by)) error('T01', file, `${c.id} raised by unknown slice ${c.raised_by}`);
    for (const x of c.affects.components ?? []) if (!comps.has(x)) error('T01', file, `${c.id} affects unknown component ${x}`);
    for (const x of c.affects.adrs ?? []) if (!adrIds.has(x)) error('T01', file, `${c.id} affects unknown ${x}`);
    for (const x of c.affects.quality_attributes ?? []) if (!qas.has(x)) error('T01', file, `${c.id} affects unknown quality attribute ${x}`);
  }

  // W09: debt a closed slice did not pay, which no slice is to pay now (the latest account is the one named)
  const leftUnpaid = new Map();
  for (const { data: s } of slices) for (const u of s.audit?.debt_unpaid ?? []) leftUnpaid.set(u.id, { slice: s.id, reason: u.reason });
  for (const [id, { slice, reason }] of leftUnpaid) {
    const d = debtById.get(id);
    if (d?.entry.status === 'open' && !d.entry.paid_by) warn('W09', d.file, `${id} was to be paid by ${slice}, which closed without it (${reason}); put it to the person with \`ppc ask ${id} --pay-in <slice>\` for the next slice that touches ${d.entry.component}`);
  }

  const testDebtAbout = new Set([...debtById.values()].filter(({ entry: e }) => e.kind === 'test' && e.origin.type === 'slice').map(({ entry: e }) => e.origin.ref));

  // ── audits: T13, L02, B01, T16, W06 ─────────────────────────────────────
  for (const { file, data: s } of slices) {
    const audit = s.audit;
    if (!audit) continue;
    for (const d of audit.decisions) if (!adrIds.has(d)) error('T13', file, `${s.id} audit cites unknown ${d}`);
    for (const id of [...(audit.debt_paid ?? []), ...(audit.debt_unpaid ?? []).map((u) => u.id)]) if (!debtById.has(id)) error('T13', file, `${s.id} audit accounts for unknown debt ${id}`);
    for (const id of audit.debt_created) {
      const d = debtById.get(id);
      if (!d) error('T13', file, `${s.id} audit lists unknown debt ${id}`);
      else if (d.entry.origin.type !== 'finding' && (!['slice', 'shortcut'].includes(d.entry.origin.type) || d.entry.origin.ref !== s.id)) error('T13', file, `${id} should have origin slice ${s.id} (or shortcut ${s.id}, for the shortcuts it left)`);
    }
    if (WORK_TYPES.includes(s.type) && modeOf(bp, s) === 'strict') {
      const red = audit.commits.findIndex((c) => c.kind === 'red');
      const green = audit.commits.findIndex((c) => c.kind === 'green');
      if (red === -1 || green === -1 || red > green) error('L02', file, `${s.id} audit needs a red commit before a green commit`);
    }
    const gate = bp.budgets.min_mutation_score;
    if (gate !== undefined && audit.mutation_score !== null && audit.mutation_score < gate && !audit.mutation_override_reason) {
      error('M01', file, `${s.id} has a mutation score of ${audit.mutation_score}, the gate is ${gate}, and no mutation_override_reason is recorded`);
    }
    if (WORK_TYPES.includes(s.type) && audit.test_lines === 0) {
      const policy = testPolicy(bp, s);
      if (policy === 'required') error('T16', file, `${s.id} changed no test files, and the test policy for it is required`);
      else if (policy === 'optional' && !testDebtAbout.has(s.id)) warn('W06', file, `${s.id} changed no test files and no test debt is recorded for it (policy optional: it should at least be visible)`);
    }
    if (audit.production_lines > bp.budgets.max_slice_production_lines && !audit.budget_override_reason) {
      error('B01', file, `${s.id} changed ${audit.production_lines} production lines, budget is ${bp.budgets.max_slice_production_lines}, and no budget_override_reason is recorded`);
    }
  }

  // ── additions: X01 to X05 ─────────────────────────────────────
  if (model.additions) {
    const found = schemaFindings('additions', model.additions.data, model.additions.file);
    out.push(...found);
    if (!found.length) {
      const file = model.additions.file;
      const planned = model.slices.length > 0;
      const standing = new Set([...bp.capabilities.map((c) => c.id), ...bp.quality_attributes.map((q) => q.id), ...bp.constraints.map((c) => c.id), ...adrs.map((a) => a.data.id)]);
      const ids = new Set();
      for (const a of model.additions.data.additions) {
        if (ids.has(a.id)) error('X05', file, `${a.id} is duplicated`);
        ids.add(a.id);
        for (const other of a.overlaps ?? []) if (other === a.id || !model.additions.data.additions.some((x) => x.id === other)) error('X05', file, `${a.id} overlaps ${other}, which is not another addition`);
        const applied = a.decision === 'cut' && a.applied === true;
        // a person cut it, and later accepted a design change that brings it back: the request is that second decision
        const restored = a.restored_by !== undefined && crs.some((c) => c.data.id === a.restored_by && ['accepted', 'applied'].includes(c.data.status));
        if (a.restored_by !== undefined && !restored) error('X05', file, `${a.id} says ${a.restored_by} brought it back, which is not a change request a person accepted`);
        if (a.decision === 'pending') (planned ? error : warn)('X01', file, `${a.id} is undecided: ${a.what}`);
        if (a.decision === 'cut' && !applied) (planned ? error : warn)('X04', file, `${a.id} was decided to be cut but the cut was not applied`);
        if (applied && !restored) {
          const left = (a.affects ?? []).filter((id) => standing.has(id));
          if (left.length) error('X02', file, `${a.id} is cut but ${left.join(', ')} is still in the design`);
          if (!bp.non_goals.some((g) => g.trim() === a.non_goal.trim())) error('X03', file, `${a.id} is cut but its non-goal "${a.non_goal}" is not among the non-goals`);
        } else if (!applied) {
          for (const id of a.affects ?? []) if (!standing.has(id)) error('X05', file, `${a.id} points at ${id}, which does not exist`);
        }
      }
    }
  }

  // ── reviews: R01 and R02 (docs/standards.md, "Experience"). A finding is a debt entry, so the review and the register must agree.
  for (const { file, data: r } of reviews) {
    if (r.scope.type === 'capability' && !caps.has(r.scope.ref)) error('R01', file, `${r.id} reviews ${r.scope.ref}, which the design does not have`);
    for (const f of r.findings ?? []) {
      const entry = debtById.get(f)?.entry;
      if (!entry) error('R02', file, `${r.id} lists the finding ${f}, which is not in the debt register`);
      else if (entry.origin.type !== 'review' || entry.origin.ref !== r.id) error('R02', file, `${r.id} lists the finding ${f}, but that entry's origin is not ${r.id}`);
    }
  }

  // ── standards: S01 to S03 (all warnings: deciding them never holds the work up) ──
  const standardsFile = '.sddpp/standards.yaml';
  if (!model.standards) warn('S01', standardsFile, 'no standards are decided (security, observability, git, CI, experience, code review); see them with `ppc standards` and decide them with `ppc ask standards`');
  else {
    const found = schemaFindings('standards', model.standards.data, standardsFile);
    out.push(...found);
    if (!found.length) {
      const list = model.standards.data.standards;
      const seen = new Set();
      for (const s of list) {
        if (seen.has(s.id)) error('T12', standardsFile, `standard ${s.id} is listed twice`);
        seen.add(s.id);
      }
      const undecided = ASKED.filter((s) => !list.some((x) => x.id === s.id && x.decision !== 'pending')).map((s) => s.id);
      if (undecided.length) warn('S01', standardsFile, `undecided: ${undecided.join(', ')}; decide with \`ppc ask standards\` (later is a valid answer)`);
      const attributes = new Set(bp.quality_attributes.map((q) => q.attribute));
      for (const s of list) {
        if (s.decision === 'later' && triggerFired(s.trigger, bp, model.facts ?? {})) warn('S02', standardsFile, `${s.id} waited until ${TRIGGERS[s.trigger]}, and that has happened; decide it again with \`ppc ask ${s.id}\``);
        const spec = STANDARDS.find((x) => x.id === s.id);
        if (s.id === 'experience' && s.decision === 'adopt' && ['glance', 'review', 'external'].includes(s.choice)) {
          // measuring (docs/standards.md, "Experience"): the targets are declared; a command that measures them is the person's to decide
          const measurable = new Set(bp.quality_attributes.filter((q) => ['performance', 'usability'].includes(q.attribute)).map((q) => q.id));
          const closed = slices.filter(({ data: sl }) => sl.status === 'done' && (sl.quality_attributes ?? []).some((q) => measurable.has(q)));
          if (!s.measure_command && !s.measure_declined && closed.length) warn('S04', standardsFile, `${closed.map(({ data: sl }) => sl.id).join(', ')} closed against quality targets that can be measured (performance, usability), and no command measures them: the targets are declared, not measured. Give one with \`ppc ask experience --measure "<command>"\` (an agent in delegate mode may propose it; you decide), or decide that none does: \`ppc ask experience --no-measure\``);
          if (s.measure_command) {
            for (const { file, data: sl } of closed) {
              if (!sl.closed_on || String(sl.closed_on) < String(s.measure_on ?? s.decided_on)) continue;
              for (const q of (sl.quality_attributes ?? []).filter((x) => measurable.has(x))) {
                if (!(sl.audit?.measurements ?? []).some((m) => m.qa === q)) warn('W10', file, `${sl.id} closed against ${q}, and the project measures with \`${s.measure_command}\`, but its audit records no measurement of ${q}`);
              }
            }
          }
        }
        if (s.decision === 'adopt' && spec.product && !attributes.has(spec.attribute)) warn('S03', standardsFile, `${s.id} is adopted but the design has no ${spec.attribute} quality attribute; open a change request so the design carries it (\`ppc change-request --standard ${s.id}\`; it needs no slice)`);
      }
    }
  }

  // ── maturity: V01. Optional, one file per component (docs/maturity.md). The level is computed when it is read, never checked here: this
  // only keeps the classifications pointing at the design. A file under an older rubric is stale, which `ppc maturity` says; not an error.
  for (const { file, data } of model.maturity ?? []) {
    const found = schemaFindings('maturity', data, file);
    out.push(...found);
    if (found.length) continue;
    const components = bp.components ?? [];
    const name = file.slice(file.lastIndexOf('/') + 1).replace(/\.yaml$/, '');
    if (!components.some((c) => c.id === data.component)) error('V01', file, `${data.component} is not a component of the design (${components.map((c) => c.id).join(', ')})`);
    else if (name !== data.component) error('V01', file, `the classifications of ${data.component} belong in .sddpp/maturity/${data.component}.yaml, not ${name}.yaml`);
    if (data.rubric_version > RUBRIC_VERSION) error('V01', file, `written under rubric version ${data.rubric_version}; this ppc knows version ${RUBRIC_VERSION}, so update pp-suite`);
    const seen = new Set();
    for (const c of data.candidates) {
      const key = keyOf(c);
      if (seen.has(key)) error('V01', file, `${key} is listed twice`);
      seen.add(key);
      const owner = ownerOf(c.file, components).component;
      if (owner && owner !== data.component) error('V01', file, `${c.file} belongs to ${owner}, not ${data.component}: its candidates go in .sddpp/maturity/${owner}.yaml`);
    }
  }

  if (model.parallel) out.push(...schemaFindings('parallel', model.parallel.data, model.parallel.file));

  // ── the lists handed over with `ppc delegate`: L07
  const listsFound = model.autonomy ? schemaFindings('autonomy', model.autonomy.data, model.autonomy.file) : [];
  out.push(...listsFound);
  if (!listsFound.length) {
    for (const { file, data: s } of model.slices) {
      if (!s?.approved_under) continue;
      const list = model.autonomy?.data.lists.find((l) => l.id === s.approved_under);
      if (!list?.slices.some((x) => x.id === s.id)) error('L07', file, `${s.id} says it started under ${s.approved_under}, ${list ? 'which does not have it' : 'which .sddpp/autonomy.yaml does not have'}`);
      else if (list.decided_by !== s.approved_by) error('L07', file, `${s.id} says ${s.approved_by ?? 'nobody'} approved it, and ${list.decided_by} handed over ${list.id}`);
    }
    for (const { file, data } of model.debt) {
      for (const e of data?.entries ?? []) {
        if (!e?.settled_by_rule) continue;
        const list = model.autonomy?.data.lists.find((l) => l.id === e.settled_by_rule);
        if (e.origin?.type !== 'slice' || !list?.slices.some((x) => x.id === e.origin.ref)) error('L07', file, `${e.id} says it was written down under ${e.settled_by_rule}, which does not have the slice it comes from`);
        else if (e.kind === 'security') error('L07', file, `${e.id} is about security, and was written down without asking; put it to the person: ppc ask ${e.id}`);
        else if (e.cost_of_delay?.level !== 'low') warn('L07', file, `${e.id} was written down as small and is ${e.cost_of_delay?.level} now; put it to the person: ppc ask ${e.id}`);
      }
    }
  }

  // ── tools: K01 to K03 (warnings, but K01). The file is optional: a project that never made one gets nothing. Whether a tool is
  // installed on this machine is not judged here: CI runs this on machines that are not the person's.
  if (model.tools) {
    const toolsFile = model.tools.file;
    const found = schemaFindings('tools', model.tools.data, toolsFile);
    out.push(...found);
    if (!found.length) {
      const list = model.tools.data.tools;
      const known = new Set(ROLES.map((r) => r.id));
      const seen = new Set();
      for (const e of list) {
        if (!known.has(e.role)) error('K01', toolsFile, `${e.role} is not a role pp-suite knows (${[...known].join(', ')})`);
        else if (seen.has(e.role)) error('K01', toolsFile, `role ${e.role} is listed twice`);
        seen.add(e.role);
        const twice = toolsIn(e).find((t, i, all) => all.findIndex((x) => sameTool(x, t)) !== i);
        if (twice) error('K01', toolsFile, `${e.role} has ${twice.name} twice`);
        if (e.decision === 'later' && toolTriggerFired(e.trigger, bp)) warn('K02', toolsFile, `${e.role} waited until ${TOOL_TRIGGERS[e.trigger]}, and that has happened; decide it again in ${toolsFile}`);
      }
      // W11: the audit of a slice closed after a tool was adopted says whether it was used (ppc finish writes it from the hook's record; the rule
      // reads only the audit, which is in git, because the record is local and CI has none)
      for (const { file, data: sl } of slices.filter(({ data }) => data.status === 'done' && data.audit)) {
        for (const role of rolesFor(roleFacts(model, sl)).filter((r) => r.asked !== false)) {
          const chosen = list.find((e) => e.role === role.id && e.decision === 'adopt');
          if (!chosen || String(chosen.decided_on) > String(sl.closed_on ?? '')) continue;
          const account = (sl.audit.tools ?? []).filter((a) => a.role === role.id);
          const names = toolsIn(chosen).map((t) => t.name).join(' and ');
          if (!account.length) warn('W11', file, `${sl.id} closed after ${names} was adopted for ${role.id} (${role.title}), and its audit has no account of it: ppc finish writes one when the slice calls for a role that has a tool`);
          else if (account.every((a) => a.used === false && !a.reason)) warn('W11', file, `${sl.id} closed calling for ${role.id} (${role.title}), and its audit says ${names} was not used and gives no reason (tools_unused in the audit input)`);
        }
      }
      for (const { role, slices: ids } of undecidedRoles(model)) {
        warn('K03', toolsFile, `${role.id} (${role.title}) applies to ${ids.slice(0, 8).join(', ')}${ids.length > 8 ? ` and ${ids.length - 8} more` : ''} because ${role.why}, and has no decision: adopt a tool, decide it later, or say it is not needed`);
      }
    }
  }

  // ── execution state: L03, L04 ─────────────────────────────────
  const inProgress = slices.filter(({ data: s }) => s.status === 'in_progress');
  if (inProgress.length > 1) error('L04', inProgress[1].file, `only one slice may be in progress, found ${inProgress.map((s) => s.data.id).join(', ')}`);
  if (inProgress.length >= 1) {
    const s = inProgress[0].data;
    if (!active) error('L03', '.sddpp/active.json', `${s.id} is in progress but active.json is missing, so the test lock cannot work`);
    else if (active.data.slice !== s.id || active.data.phase !== s.phase) error('L03', active.file, `active.json says ${active.data.slice}/${active.data.phase}, slice file says ${s.id}/${s.phase}`);
    else if (active.data.tests_open && !(s.phase === 'refactor' && testsOpen(model, s))) error('L03', active.file, `active.json opens the tests, but ${s.id} is not a refactor slice that pays test debt alone`);
  } else if (active && active.data.slice !== null) {
    error('L03', active.file, `active.json points at ${active.data.slice} but no slice is in progress`);
  }

  return out;
}
