// The official catalog of plugins of Claude Code, read from the copy that it keeps on this computer, so that a person can find a tool for a role
// without leaving the panel (docs/tools.md, "The catalog"). pp-suite keeps no list of its own, downloads nothing and installs nothing here:
// what a plugin says about itself is its author's word. What can be found in the project (a library, a file) is said as a fact, never guessed.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ROLES } from './tools.mjs';

export const CATALOG = 'claude-plugins-official';
const ABOUT_MOST = 240;
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = (x) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');

function readJson(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return isObject(data) ? data : {};
  } catch {
    return {};
  }
}

/** What fits each role: a category of the catalog, or words in the name or the description. It orders what is shown first; *All* shows the rest. */
const FITS = {
  'ui-design': { categories: ['design'], words: /\b(design|figma|css|tailwind|typography|ui|ux)\b/i },
  'ui-capture': { categories: [], words: /\b(browser|screenshots?|playwright|puppeteer)\b/i },
  'security-review': { categories: ['security'], words: /\b(security|vulnerabilit\w+|owasp|sast)\b/i },
  'db-inspect': { categories: ['database'], words: /\b(databases?|sql|postgres\w*|mysql|mongodb|sqlite|redis)\b/i },
  'lean-code': { categories: [], words: /\b(simplif\w+|simplest|minimal|smallest|over-?engineer\w*|dead code)\b/i },
  'code-help': { categories: [], words: /\b(documentation|docs|frameworks?|sdk|language server|lsp|refactor\w*)\b/i },
  'test-help': { categories: ['testing'], words: /\b(tests?|testing|tdd|end-to-end|e2e|coverage)\b/i },
  'review-help': { categories: [], words: /\b(code reviews?|code-review|reviewers?|code quality)\b/i },
  'plan-tracker': { categories: [], words: /\b(issue track\w*|issues|tickets?|project management|linear|jira|notion|asana|backlog)\b/i },
  'git-host': { categories: [], words: /\b(github|gitlab|bitbucket|pull requests?|merge requests?|git)\b/i },
  cloud: { categories: ['deployment'], words: /\b(aws|azure|google cloud|gcp|cloudflare|vercel|netlify|kubernetes|terraform|docker|deploy\w*|infrastructure|helm)\b/i },
  monitoring: { categories: ['monitoring'], words: /\b(monitoring|observability|errors? track\w*|incidents?|alerts?|on-call|sentry|datadog|grafana|telemetry)\b/i },
};
/** The roles that a tool fits by what it says of itself. */
export const fitsOf = ({ name, text: about = '', category }) => ROLES.map((r) => r.id).filter((id) => FITS[id].categories.includes(category) || FITS[id].words.test(`${name} ${about}`));

/** The plugins of the catalog, or `null` when this computer has no copy of it. The installs and the tokens are there when Claude Code kept them. */
export function readCatalog({ home }) {
  const file = home && join(home, '.claude/plugins/marketplaces', CATALOG, '.claude-plugin/marketplace.json');
  if (!file || !existsSync(file)) return null;
  const { plugins } = readJson(file);
  const kept = readJson(join(home, '.claude/plugins/plugin-catalog-cache.json')).catalog?.plugins;
  return (Array.isArray(plugins) ? plugins : []).filter((p) => isObject(p) && /^[A-Za-z0-9][A-Za-z0-9_.-]{1,79}$/.test(p.name)).map((p) => {
    const more = isObject(kept) ? kept[`${p.name}@${CATALOG}`] : undefined;
    const always = Object.values(isObject(more?.tokens) ? more.tokens : {}).map((t) => t?.always_on).filter(Number.isFinite);
    const about = text(p.description);
    // one that the catalog carries itself is read there
    const url = typeof p.source === 'string' ? `https://github.com/anthropics/${CATALOG}/tree/main/${p.source.replace(/^\.\//, '')}` : p.source?.url ?? (p.source?.repo && `https://github.com/${p.source.repo}`) ?? p.homepage;
    const item = {
      name: p.name, category: text(p.category), text: about.length > ABOUT_MOST ? `${about.slice(0, ABOUT_MOST).replace(/\s+\S*$/, '')}…` : about, by: text(p.author?.name),
      from: text(url).replace(/^https?:\/\//, '').replace(/\.git$/, ''), version: text(p.source?.sha).slice(0, 12) || text(more?.version ?? p.version),
      ...(Number.isFinite(more?.unique_installs) ? { installs: more.unique_installs } : {}), ...(always.length ? { tokens: Math.max(...always) } : {}),
    };
    return { ...item, fits: fitsOf({ ...item, text: about }) };
  });
}

const MOST = 12;
/** The plugins for a role, or all of them, that hold every word, the most installed first: `{ total, plugins }`, with 12 at most. */
export function searchCatalog(catalog, { role, words = '' } = {}) {
  const asked = words.toLowerCase().split(/\s+/).filter(Boolean);
  const all = catalog.filter((p) => (!role || p.fits.includes(role)) && asked.every((w) => `${p.name} ${p.text} ${p.category} ${p.by}`.toLowerCase().includes(w)));
  // what has the word in its name comes before what only mentions it
  const named = (p) => (asked.length && asked.every((w) => p.name.toLowerCase().includes(w)) ? 1 : 0);
  all.sort((a, b) => named(b) - named(a) || (b.installs ?? 0) - (a.installs ?? 0) || a.name.localeCompare(b.name));
  return { total: all.length, plugins: all.slice(0, MOST) };
}

/** What a library or a file of the project says it works with, and the plugin of the catalog for it. */
const SIGNS = [
  { name: 'sentry', role: 'monitoring', library: /^(@sentry\/|sentry-sdk$)/ },
  { name: 'datadog', role: 'monitoring', library: /^(dd-trace|ddtrace|@datadog\/.*)$/ },
  { name: 'honeycomb', role: 'monitoring', library: /^(@honeycombio\/|honeycomb-)/ },
  { name: 'posthog', role: 'monitoring', library: /^posthog(-js|-node)?$/ },
  { name: 'supabase', role: 'db-inspect', library: /^(@supabase\/|supabase$)/ },
  { name: 'neon', role: 'db-inspect', library: /^@neondatabase\// },
  { name: 'prisma', role: 'db-inspect', library: /^(@prisma\/client|prisma)$/ },
  { name: 'mongodb', role: 'db-inspect', library: /^(mongodb|mongoose|pymongo)$/ },
  { name: 'playwright', role: 'test-help', library: /^(@playwright\/test|playwright|pytest-playwright)$/ },
  { name: 'aws-core', role: 'cloud', library: /^(@aws-sdk\/|aws-cdk-lib$|boto3$)/ },
  { name: 'azure', role: 'cloud', library: /^(@azure\/|azure-)/ },
  { name: 'terraform', role: 'cloud', file: /\.tf$/ },
  { name: 'vercel', role: 'cloud', file: /^vercel\.json$/ },
  { name: 'cloudflare', role: 'cloud', file: /^wrangler\.(toml|jsonc?)$/ },
];
const LISTS = /^(package\.json|requirements[\w.-]*\.txt|pyproject\.toml)$/;
const LISTS_MOST = 30;

/** The libraries a dependency file names. A Python file is read by its lines: a name at the start of one, or of a text in quotes. */
function librariesOf(root, file) {
  if (basename(file) === 'package.json') {
    const data = readJson(join(root, file));
    return [data.dependencies, data.devDependencies].filter(isObject).flatMap(Object.keys);
  }
  try {
    return [...readFileSync(join(root, file), 'utf8').matchAll(/^\s*["']?([A-Za-z0-9][\w.-]*)/gm)].map((m) => m[1].toLowerCase());
  } catch {
    return [];
  }
}

/** What git tracks in the project that names a tool of the catalog: `[{ role, name, proof }]`, one for each name. */
export function signsIn(root) {
  let files;
  try {
    files = execFileSync('git', ['ls-files', '-z', '--', '.'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
  } catch {
    return [];
  }
  const libraries = files.filter((f) => LISTS.test(basename(f))).slice(0, LISTS_MOST).flatMap((file) => librariesOf(root, file).map((library) => ({ library, file })));
  return SIGNS.flatMap(({ name, role, library, file }) => {
    const used = library && libraries.find((x) => library.test(x.library));
    const found = file && files.find((f) => file.test(basename(f)));
    return used ? [{ role, name, proof: `${used.library} is in ${used.file}` }] : found ? [{ role, name, proof: `${found} is in the project` }] : [];
  });
}

/** `ppc tools --catalog`, as text. */
export function renderCatalog(found) {
  if (!found) return `This computer has no copy of the official catalog. Claude Code makes it with: /plugin marketplace add anthropics/${CATALOG}\n`;
  const lines = found.plugins.map((p) => `${p.name}${p.installs ? ` (${p.installs} installs)` : ''}: ${p.text}`);
  return `${found.plugins.length} of ${found.total} plugins of ${CATALOG}. Each says this of itself; pp-suite did not read them.\n\n${lines.join('\n')}${lines.length ? '\n' : ''}`;
}
