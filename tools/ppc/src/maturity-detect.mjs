// Where a maturity question applies (docs/maturity.md): regular expressions over the lines of a file, one profile per language. They
// find candidates; they decide nothing. A reviewer classifies each one, and ppc decides the level. The JavaScript and Python patterns come
// from the spike (2026-12-13), where they found every planted defect; they also miss what goes through a wrapper they do not know, which
// is why coverage is reported as "candidates classified" and never as "the file is safe". Pure: text in, candidates out.
import { createHash } from 'node:crypto';

// a SELECT whose text up to the next quote has no LIMIT; a SQL write in upper case, so `updateTask(` is not one
const SELECT_UNBOUNDED = /SELECT\b(?![^'"`]*\bLIMIT\b)[^'"`]*\bFROM\b/i;
const SQL_WRITE = /\b(INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b/;

// How a language writes comments: `full` is a line that is only a comment, `trailing` the comment at the end of a line of code.
const SLASH = { full: /^\s*(\/\/|\*|\/\*)/, trailing: /\s+\/\/.*$/ };
const HASH = { full: /^\s*#/, trailing: /\s+#.*$/ };

/**
 * A language: the extensions it is read in, its comments, the patterns of each criterion, and the writes that make a multi-step write
 * (`M-ATOMIC`) when two of them are close.
 */
const PROFILES = [
  {
    id: 'js',
    exts: ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'],
    comment: SLASH,
    rules: {
      'M-IN': [/\breq(uest)?\.(body|query|params)\b/, /\bprocess\.argv\b/, /\bsearchParams\.get\(/],
      'M-SQL': [/\b(query|exec|prepare|run|all|get|execute|raw)\(\s*`[^`]*\$\{/, /\b(query|exec|prepare|execute|raw)\([^)]*['"`]\s*\+/],
      'M-CMD': [/\bchild_process\b/, /\b(execSync|spawnSync|spawn|execFileSync|execFile)\(/],
      'M-HTML': [/\.(innerHTML|outerHTML)\s*=(?!\s*(''|""|``)\s*;?\s*$)/, /\binsertAdjacentHTML\(/, /\bdangerouslySetInnerHTML\b/, /\bdocument\.write\(/],
      'M-PATH': [/\b(readFile|readFileSync|createReadStream|writeFile|writeFileSync|unlink|unlinkSync|sendFile)\([^)]*\b(req|request|params|query|body|argv)\b/],
      'M-SECRET': [/(api[_-]?key|secret|password|passwd|token)\w*['"]?\s*[:=]\s*['"][A-Za-z0-9_\-./+]{12,}['"]/i],
      'M-FAIL': [/\bJSON\.parse\(/, /\b(readFileSync|writeFileSync|readFile|writeFile|renameSync|unlinkSync)\(/, /\.prepare\(/],
      'M-REMOTE': [/\bfetch\(/, /\baxios\b/, /\bhttps?\.(get|request)\(/],
      'M-BOUND': [SELECT_UNBOUNDED, /\.findMany\(\s*\)/],
    },
    writes: [/\b(writeFileSync|writeFile|renameSync|unlinkSync)\(/, SQL_WRITE],
  },
  {
    id: 'py',
    exts: ['.py'],
    comment: HASH,
    rules: {
      'M-IN': [/\brequest\.(json|args|form|body|get_json|files)\b/, /\bsys\.argv\b/, /\binput\(/, /@\w+\.tool\b/],
      'M-SQL': [/\.execute\(\s*f['"]/, /\.execute\([^)]*\.format\(/, /\.execute\([^)]*['"]\s*(\+|%)/],
      'M-CMD': [/\bsubprocess\b/, /\bos\.(system|popen)\(/, /\bshell\s*=\s*True\b/],
      'M-HTML': [/\bMarkup\(/, /\|\s*safe\b/],
      'M-PATH': [/\b(open|send_file)\([^)]*\b(request|argv)\b/],
      'M-SECRET': [/(api[_-]?key|secret|password|passwd|token)\w*\s*[:=]\s*['"][A-Za-z0-9_\-./+]{12,}['"]/i],
      'M-FAIL': [/\bjson\.loads?\(/, /\bopen\(/, /\.(read_text|write_text|read_bytes|write_bytes)\(/, /\.execute\(/],
      'M-REMOTE': [/\brequests\.(get|post|put|patch|delete|request)\(/, /\bhttpx\./, /\burllib\.request\b/],
      'M-BOUND': [SELECT_UNBOUNDED, /\.fetchall\(\)/, /\.(glob|rglob|iterdir)\(/, /\bos\.listdir\(/],
    },
    writes: [/\.(write_text|write_bytes|unlink)\(/, /\bos\.(replace|rename|remove)\(/, SQL_WRITE],
  },
];
const BY_ID = new Map(PROFILES.map((p) => [p.id, p]));
const ATOMIC_WINDOW = 30; // two writes this close are treated as one multi-step write

const extOf = (file) => {
  const name = file.slice(file.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

/** The id of the profile that reads a file, or null for a file no detector reads. */
export function languageOf(file) {
  const ext = extOf(file);
  return PROFILES.find((p) => p.exts.includes(ext))?.id ?? null;
}

/** The code part of a line: a trailing comment is a claim, not code. */
export function codeOf(line, lang) {
  const { comment } = BY_ID.get(lang) ?? { comment: SLASH };
  return comment.full.test(line) ? '' : line.replace(comment.trailing, '').trim();
}

/**
 * The candidates in one file: `{ criterion, line, hash, code }`. The hash is of the criterion and the code of the line (comments left
 * out), and of how many times that same code came before in the file, so it survives the line moving and a comment changing, and two
 * identical lines are two candidates.
 */
export function detect(text, file) {
  const lang = languageOf(file);
  if (!lang) return { supported: false, candidates: [] };
  const profile = BY_ID.get(lang);
  const lines = text.split('\n').map((l) => codeOf(l, lang));
  const candidates = [];
  const seen = new Map();
  const add = (criterion, i) => {
    if (candidates.some((c) => c.criterion === criterion && c.line === i + 1)) return;
    const norm = lines[i].replace(/\s+/g, ' ');
    const key = `${criterion}\0${norm}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const hash = createHash('sha1').update(`${key}\0${n}`).digest('hex').slice(0, 6);
    candidates.push({ criterion, line: i + 1, hash, code: lines[i] });
  };
  lines.forEach((code, i) => {
    if (!code) return;
    for (const [criterion, patterns] of Object.entries(profile.rules)) if (patterns.some((re) => re.test(code))) add(criterion, i);
  });
  const writes = lines.map((code, i) => (code && profile.writes.some((re) => re.test(code)) ? i : -1)).filter((i) => i >= 0);
  let covered = -Infinity;
  for (let k = 0; k + 1 < writes.length; k++) {
    if (writes[k] <= covered || writes[k + 1] - writes[k] > ATOMIC_WINDOW) continue;
    add('M-ATOMIC', writes[k]);
    covered = writes[k] + ATOMIC_WINDOW;
  }
  candidates.sort((a, b) => a.line - b.line || a.criterion.localeCompare(b.criterion));
  return { supported: true, candidates };
}
