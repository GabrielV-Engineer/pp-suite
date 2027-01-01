// The tools a person chose for a project (`.sddpp/tools.yaml`): a role (what the tool is for) bound to one or several skills,
// plugins, MCP servers or programs of the terminal. pp-suite makes sure a role that applies to the slices ahead is decided, and says which roles a slice calls for. A role
// applies from facts the project already records, never from a model's reading of text. pp-suite may name one known tool for a role,
// read at a pinned version (decided 2026-12-13); it never installs one and never decides: the person does.
// See docs/tools.md.

import { hasTool } from './inventory.mjs';
import { isOwnSkill } from './skills.mjs';

/** What asks a deferred role again: the design gets a component of this kind. */
export const TRIGGERS = {
  frontend_component: 'the design gets a frontend component',
  backend_component: 'the design gets a backend component',
  database_component: 'the design gets a database component',
  infra_component: 'the design gets an infrastructure component',
};

const adopted = (standards, id) => standards.some((s) => s.id === id && s.decision === 'adopt');

/**
 * The fixed list. `for` says what a tool in the role does, in the words the panel question uses. `applies` reads the facts of one slice: the kinds of the components it touches, its screens and the standards
 * of the project. A first guess from one project and one person: short on purpose, and revised when a second project asks.
 */
export const ROLES = [
  {
    id: 'ui-design',
    title: 'Interface design',
    for: 'a skill that guides layout, type, colour and polish while the screens are built',
    why: 'it touches a frontend component or builds screens',
    applies: (f) => f.kinds.has('frontend') || f.screens.length > 0,
  },
  {
    id: 'ui-capture',
    title: 'Capture the real interface',
    for: 'something that opens the real app and saves screenshots, so the audit and your glance see what was built',
    why: 'it builds screens, and the real app has to be seen',
    applies: (f) => f.screens.length > 0,
  },
  {
    id: 'security-review',
    title: 'Security review',
    for: 'a reviewer that reads the changed code for security flaws before the slice closes',
    why: 'the security standard is adopted and it touches a backend or a database',
    applies: (f) => adopted(f.standards, 'security') && (f.kinds.has('backend') || f.kinds.has('database')),
    // read by pp-suite at this version (plugins/security-guidance at c9308d8); docs/tools.md says what it sends and installs. It works through
    // its own hooks and brings no skill, so the record of what a slice used cannot see it (`hooksOnly`).
    known: {
      name: 'security-guidance', kind: 'plugin', source: 'anthropics/claude-plugins-official', pinned: '2.0.27', install: ['/plugin install security-guidance@claude-plugins-official'], hooksOnly: true,
      about: 'It works by itself while Claude writes: it warns and does not block, and it asks a model to read the changes after each turn and at each commit, which uses extra tokens.',
    },
  },
  {
    id: 'db-inspect',
    title: 'Look at the database',
    for: 'something that reads the stored data directly, to check what a slice wrote',
    why: 'it touches a database',
    applies: (f) => f.kinds.has('database'),
  },
  {
    id: 'lean-code',
    title: 'Lean code',
    for: 'a skill that makes the agent write the smallest change that works and reuse what exists, never cutting validation, error handling or security',
    why: 'it adds code to a frontend, a backend or a library',
    applies: (f) => f.kinds.has('frontend') || f.kinds.has('backend') || f.kinds.has('library'),
    // read by pp-suite at this version (skills/ponytail, ponytail-debt, ponytail-review at 5cc6136); docs/tools.md says what it installs
    known: { name: 'ponytail', kind: 'plugin', source: 'DietrichGebert/ponytail', pinned: '5.4.0', install: ['/plugin marketplace add DietrichGebert/ponytail', '/plugin install ponytail@ponytail'] },
  },
  // The rest were added on 2027-01-01 (docs/tools.md, "Several tools for a role"). `asked: false`: a person may choose a tool for it, and nobody is
  // asked or warned when there is none. `when`: no slice calls for it, or not only a slice, so the project rules say when it is used.
  {
    id: 'code-help',
    title: 'Help while coding',
    for: 'something that helps to write the code, such as the documentation of the libraries or a guide to a framework',
    why: 'it adds code to a frontend, a backend or a library',
    asked: false,
    applies: (f) => f.kinds.has('frontend') || f.kinds.has('backend') || f.kinds.has('library'),
  },
  {
    id: 'test-help',
    title: 'Help with the tests',
    for: 'something that writes or runs tests, such as a browser for end-to-end tests',
    why: 'it adds code to a frontend, a backend or a library',
    asked: false,
    applies: (f) => f.kinds.has('frontend') || f.kinds.has('backend') || f.kinds.has('library'),
  },
  {
    id: 'review-help',
    title: 'Help with the review',
    for: 'a reviewer besides the one that runs when a slice closes',
    why: 'it adds code to a frontend, a backend or a library',
    asked: false,
    applies: (f) => f.kinds.has('frontend') || f.kinds.has('backend') || f.kinds.has('library'),
  },
  {
    id: 'plan-tracker',
    title: 'Where the work is written down',
    for: 'the tracker or the documents of the team, to read what was asked before slices are planned',
    why: 'slices are planned',
    asked: false,
    when: 'while planning',
    applies: () => false,
  },
  {
    id: 'git-host',
    title: 'The repository',
    for: 'something that reads and opens pull requests and looks at the CI',
    why: 'work is pushed',
    asked: false,
    when: 'for pull requests and the CI',
    applies: () => false,
  },
  {
    id: 'cloud',
    title: 'Cloud and infrastructure',
    for: 'something that knows the cloud where the project runs, or its infrastructure files',
    why: 'it touches an infrastructure component',
    asked: false,
    when: 'for the infrastructure and a release',
    applies: (f) => f.kinds.has('infra'),
  },
  {
    id: 'monitoring',
    title: 'Look at errors and metrics',
    for: 'something that looks at errors, logs and metrics while a problem in service is studied',
    why: 'there is an error in service',
    asked: false,
    when: 'while looking at errors in service',
    applies: () => false,
  },
];

/** The roles that call for a tool in a slice with these facts (`{ kinds: Set, screens: [], standards: [] }`). */
export const rolesFor = (facts) => ROLES.filter((r) => r.applies(facts));

/** What a slice touches, read from the design, the slice and the project's standards. */
export function roleFacts(model, slice) {
  const kindOf = new Map((model.blueprint?.data.components ?? []).map((c) => [c.id, c.kind]));
  return {
    kinds: new Set((slice.components ?? []).map((c) => kindOf.get(c)).filter(Boolean)),
    screens: slice.screens ?? [],
    standards: model.standards?.data?.standards ?? [],
  };
}

/** Whether the design now has a component of the kind a trigger names. */
export const triggerFired = (trigger, bp) => (bp?.components ?? []).some((c) => `${c.kind}_component` === trigger);

/** The characters a tool's name may have (the schema says the same): letters, digits and `_ . : @ / -`, 2 to 80, no spaces. */
export const TOOL_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{1,79}$/;
export const TOOL_KINDS = ['skill', 'plugin', 'mcp', 'cli'];
/** The most tools of one role. Far fewer work better: the more there are, the more often an agent takes the wrong one (docs/tools.md). */
export const MOST_TOOLS = 10;

/** The tools a person chose in an entry: none unless it is adopted. One is written as `tool` and several as `tools`. */
export const toolsIn = (entry) => (entry?.decision === 'adopt' ? entry.tools ?? [entry.tool] : []);
export const adoptAnswer = (tools) => ({ decision: 'adopt', ...(tools.length === 1 ? { tool: tools[0] } : { tools }) });
export const sameTool = (a, b) => a.kind === b.kind && a.name === b.name;
export const toolWords = (t) => `${t.name} (${t.kind}${t.access ? `, ${t.access}` : ''})`;
const isAsked = (role) => role.asked !== false;
/** One decision in words, the same in the list, the question and the record. */
export const decisionWords = (e) => (e.decision === 'adopt' ? toolsIn(e).map(toolWords).join(', ') : e.decision === 'later' ? `later, when ${TRIGGERS[e.trigger]}` : e.decision === 'not_needed' ? `not needed: ${e.reason}` : 'no decision');

/**
 * The tool a person is asked to adopt, checked as the contract would check it, with a refusal that says what is missing (the schema
 * alone answers "must not be valid"). Shared by `ppc decide-tool` and by the panel question, so the person is never offered an option
 * that would fail. `fail` throws whatever error type the caller uses.
 */
export function toolFromFlags({ adopt, kind, source, pinned, access, accessReason, check }, fail) {
  if (!kind) fail(`--adopt needs --kind: skill, plugin, mcp or cli (what is ${adopt}?)`);
  if (!TOOL_KINDS.includes(kind)) fail(`${kind} is not a kind of tool; the kinds are ${TOOL_KINDS.join(', ')}`);
  if (!TOOL_NAME.test(adopt)) fail(`${adopt} is not a name a tool can have here: letters, digits and _ . : @ / -, 2 to 80 characters, no spaces`);
  if (kind === 'mcp' && !access) fail('an MCP server needs --access read-only or read-write: it reaches data and credentials, so say whether it may change anything');
  if (kind !== 'mcp' && access) fail('--access is for an MCP server only');
  if (access === 'read-write' && !accessReason?.trim()) fail('--access read-write needs --access-reason <why the server has to change things>');
  if (access && access !== 'read-write' && accessReason) fail('--access-reason goes with --access read-write only');
  if (check !== undefined && (!/^[^\r\n"]{3,300}$/.test(String(check).trim()))) fail('--check-command is one line of 3 to 300 characters, without a double quote: the command that shows the tool can do its job here');
  return { name: adopt, kind, ...(source ? { source } : {}), ...(pinned ? { pinned } : {}), ...(access ? { access } : {}), ...(accessReason ? { access_reason: accessReason } : {}), ...(check !== undefined ? { check: String(check).trim() } : {}) };
}

/**
 * `ppc tools`: each role, what a person decided, and the slices not yet closed that call for it. With an `inventory` (what the machine
 * has), a chosen tool is also said to be on it or not; without one nothing is claimed about the machine.
 */
export function renderTools(model, inventory) {
  const list = model.tools?.data?.tools ?? [];
  const ahead = (model.slices ?? []).map((s) => s.data).filter((sl) => ['planned', 'ready', 'in_progress'].includes(sl.status));
  const out = ['Tools for this project (.sddpp/tools.yaml)', ''];
  if (!model.tools) out.push('No tools are decided yet: the file does not exist yet. Decide one in the question panel with `ppc ask <role>`.', '');
  let missing = false;
  for (const role of ROLES) {
    const entry = list.find((e) => e.role === role.id);
    const calls = ahead.filter((sl) => rolesFor(roleFacts(model, sl)).some((r) => r.id === role.id)).map((sl) => sl.id);
    const where = calls.length ? `called for by ${calls.slice(0, 6).join(', ')}${calls.length > 6 ? ` and ${calls.length - 6} more` : ''}` : role.when ? `used ${role.when}` : 'no slice calls for it';
    const words = (tool) => {
      if (!inventory) return toolWords(tool);
      const found = hasTool(inventory, tool.kind, tool.name);
      missing ||= !found;
      return `${toolWords(tool)}${found ? ' — on this machine' : ' — not found on this machine'}${tool.check ? `, checked by \`${tool.check}\` (ppc tools --run-checks)` : ', no check recorded'}`;
    };
    const chosen = toolsIn(entry).map(words).join('; ');
    out.push(`${role.id.padEnd(16)}${role.title}: ${chosen || (entry ? decisionWords(entry) : isAsked(role) ? 'no decision' : 'none, and it is not asked')} — ${where}`);
  }
  if (missing) out.push('', 'A tool that was not found has to be installed first, and the session restarted to load it: one installed during a session does not load in it.');
  return `${out.join('\n')}\n`;
}

/**
 * Run the check of each adopted tool (`run(command)` returns `{ status, stderr }`, or null when it could not start), so a tool that is
 * installed but cannot do its job shows before a slice needs it (first real project, F-T16). A tool with no check is said to have none.
 */
export function checkTools(model, run) {
  const list = model.tools?.data?.tools ?? [];
  return ROLES.map((role) => list.find((e) => e.role === role.id)).flatMap((e) => toolsIn(e).map((tool) => ({ role: e.role, tool }))).map(({ role, tool }) => {
    if (!tool.check) return { role, tool: tool.name, state: 'no-check' };
    const r = run(tool.check);
    if (r && r.status === 0) return { role, tool: tool.name, state: 'works', command: tool.check };
    const lines = String(r?.stderr ?? r?.stdout ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    return { role, tool: tool.name, state: 'failed', command: tool.check, status: r?.status ?? null, detail: lines.at(-1) ?? (r ? '' : 'it could not be started') };
  });
}

/** What `ppc tools --run-checks` prints. */
export function renderChecks(results) {
  if (!results.length) return 'No tool is adopted, so there is nothing to check.\n';
  const line = (x) => `${x.role.padEnd(16)}${x.tool}: ${x.state === 'works' ? `works (${x.command})`
    : x.state === 'no-check' ? 'no check recorded: nothing shows it can do its job here (decide it again with --check-command "<command>")'
    : `failed (${x.status === null ? 'did not start' : `exit ${x.status}`}): ${x.detail || 'no message'}  [${x.command}]`}`;
  const failed = results.filter((x) => x.state === 'failed').length;
  return `${results.map(line).join('\n')}\n${failed ? '\nA tool whose check fails cannot do its job here yet: fix what the message says, or decide the role again.\n' : ''}`;
}

const LIVE = ['planned', 'ready', 'in_progress'];

/** The roles a slice calls for, each with the decision that stands (or none): what the slice's card shows. Empty when the project has no tools file. */
export function toolsFor(model, slice) {
  if (!model.tools || !Array.isArray(model.tools.data?.tools)) return [];
  const entryOf = (role) => model.tools.data.tools.find((e) => e.role === role.id);
  return rolesFor(roleFacts(model, slice)).filter((role) => isAsked(role) || toolsIn(entryOf(role)).length).map((role) => {
    const entry = entryOf(role);
    const text = !entry || entry.decision === 'pending' ? 'no decision yet'
      : entry.decision === 'adopt' ? `use ${toolsIn(entry).map(toolWords).join(' and ')}`
      : entry.decision === 'later' ? `deferred until ${TRIGGERS[entry.trigger]}`
      : `not needed (${entry.reason})`;
    return { id: role.id, title: role.title, text };
  });
}

/** The roles with no decision (none, or pending) that slices not yet closed call for, each with those slices: `[{ role, slices }]`. */
export function undecidedRoles(model) {
  const list = model.tools?.data?.tools ?? [];
  const decided = new Set(list.filter((e) => e.decision !== 'pending').map((e) => e.role));
  const ahead = (model.slices ?? []).map((s) => s.data).filter((sl) => LIVE.includes(sl.status));
  return ROLES.filter((r) => isAsked(r) && !decided.has(r.id))
    .map((role) => ({ role, slices: ahead.filter((sl) => rolesFor(roleFacts(model, sl)).some((r) => r.id === role.id)).map((sl) => sl.id) }))
    .filter((x) => x.slices.length);
}

/** The roles decided `later` whose trigger has happened: the person decides them again. */
export const dueRoles = (model) => (model.tools?.data?.tools ?? []).filter((e) => e.decision === 'later' && triggerFired(e.trigger, model.blueprint?.data)).map((e) => ROLES.find((r) => r.id === e.role)).filter(Boolean);

/** The one line of the project rules that names the tools the person adopted, or null. */
export function toolsLine(list = []) {
  const adopted = ROLES.map((role) => ({ role, tools: toolsIn(list.find((e) => e.role === role.id)) })).filter((x) => x.tools.length);
  if (!adopted.length) return null;
  const word = (t) => (t.kind === 'mcp' ? `${t.name} (mcp, ${t.access})` : t.kind === 'cli' ? `${t.name} (cli)` : t.name);
  const words = adopted.map(({ role, tools }) => `${role.id} ${tools.map(word).join(', ')}${role.when ? ` (${role.when})` : ''}`).join('; ');
  return `- Tools the person chose (\`ppc tools\`; \`ppc show <id>\` says which a slice calls for): ${words}. Use only those on a slice's card, or at the time said.`;
}

/**
 * What the agent proposes for several roles at once, as the panel carries it: `role=kind:name[,...]`, with an MCP server's access last
 * (`db-inspect=mcp:postgres:read-only`). A role named twice gets both tools. A plugin skill's name may hold colons (`designer:frontend-design`), so only an MCP server's last
 * part is its access. A server that may change things is not decided here: it needs its reason, so it is decided on its own.
 */
export function parseUse(text, fail) {
  const parts = String(text ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) fail('--use needs at least one role=kind:name, for example ui-design=skill:frontend-design');
  const seen = [];
  return parts.map((part) => {
    const m = /^([a-z][a-z0-9-]*)=([a-z]+):(.+)$/.exec(part) ?? fail(`"${part}" is not role=kind:name, for example ui-design=skill:frontend-design`);
    const [, role, kind, rest] = m;
    if (!ROLES.some((r) => r.id === role)) fail(`unknown role ${role}; the roles are ${ROLES.map((r) => r.id).join(', ')}`);
    let name = rest;
    let access;
    if (kind === 'mcp') {
      const i = rest.lastIndexOf(':');
      if (i < 0) fail(`${role}: an MCP server needs its access, as mcp:<name>:read-only`);
      name = rest.slice(0, i);
      access = rest.slice(i + 1);
      if (access === 'read-write') fail(`${role}: a server that may change things is decided on its own, with its reason: ppc ask ${role} --tool ${name} --kind mcp --access read-write --access-reason "<why>"`);
      if (access !== 'read-only') fail(`${role}: here an MCP server's access is read-only (found "${access}")`);
    }
    const tool = toolFromFlags({ adopt: name, kind, access }, fail);
    if (seen.some((x) => x.role === role && sameTool(x.tool, tool))) fail(`${role} is given ${name} twice`);
    seen.push({ role, tool });
    return { role, tool };
  });
}

/**
 * `ppc tools --have`: everything the person has, by name and where it comes from, so an agent can propose a tool from it. Names only
 * (never a server's command, url or environment), read from this machine and never written to the project. Not cut: the agent needs all of it.
 */
export function renderHave(inventory) {
  const skills = [...inventory.skills.filter((s) => !isOwnSkill(s.name)), ...(inventory.builtIn ?? [])];
  const group = (label, items, words) => `${label} (${items.length})${items.length ? `: ${[...items].sort((a, b) => a.name.localeCompare(b.name)).map(words).join(', ')}` : ''}`;
  return [
    'What you have (names only, read from this machine; nothing here is written to the project)',
    '',
    group('skills', skills, (s) => `${s.name} (${s.from})`),
    group('plugins', inventory.plugins, (p) => p.name),
    group('MCP servers', inventory.mcp, (m) => `${m.name} (${m.scope})`),
    group('programs of the terminal', inventory.cli ?? [], (c) => c.name),
    ...inventory.problems.map((p) => `note: ${p}`),
    '',
  ].join('\n');
}
