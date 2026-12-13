// Where a maturity question applies (docs/maturity.md): regular expressions over the lines of a file, for JavaScript/TypeScript and
// Python. They find candidates; they decide nothing. A reviewer classifies each one, and ppc decides the level. The patterns come from the
// spike (2026-12-13), where they found every planted defect; they also miss what goes through a wrapper they do not know, which is why
// coverage is reported as "candidates classified" and never as "the file is safe". Pure: text in, candidates out.
import { createHash } from 'node:crypto';

const EXT = { js: ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'], py: ['.py'] };

/** 'js', 'py', or null for a file no detector reads. */
export function languageOf(file) {
  const dot = file.lastIndexOf('.');
  const ext = dot < 0 ? '' : file.slice(dot).toLowerCase();
  for (const [lang, exts] of Object.entries(EXT)) if (exts.includes(ext)) return lang;
  return null;
}

// a SELECT whose text up to the next quote has no LIMIT; a SQL write in upper case, so `updateTask(` is not one
const SELECT_UNBOUNDED = /SELECT\b(?![^'"`]*\bLIMIT\b)[^'"`]*\bFROM\b/i;
const SQL_WRITE = /\b(INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b/;

const RULES = {
  js: {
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
  py: {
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
};
const WRITE = {
  js: [/\b(writeFileSync|writeFile|renameSync|unlinkSync)\(/, SQL_WRITE],
  py: [/\.(write_text|write_bytes|unlink)\(/, /\bos\.(replace|rename|remove)\(/, SQL_WRITE],
};
const ATOMIC_WINDOW = 30; // two writes this close are treated as one multi-step write

const isComment = (line, lang) => (lang === 'py' ? /^\s*#/ : /^\s*(\/\/|\*|\/\*)/).test(line);
/** The code part of a line: a trailing comment is a claim, not code. */
export const codeOf = (line, lang) => (isComment(line, lang) ? '' : line.replace(lang === 'py' ? /\s+#.*$/ : /\s+\/\/.*$/, '').trim());

/**
 * The candidates in one file: `{ criterion, line, hash, code }`. The hash is of the criterion and the code of the line (comments left
 * out), and of how many times that same code came before in the file, so it survives the line moving and a comment changing, and two
 * identical lines are two candidates.
 */
export function detect(text, file) {
  const lang = languageOf(file);
  if (!lang) return { supported: false, candidates: [] };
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
    for (const [criterion, patterns] of Object.entries(RULES[lang])) if (patterns.some((re) => re.test(code))) add(criterion, i);
  });
  const writes = lines.map((code, i) => (code && WRITE[lang].some((re) => re.test(code)) ? i : -1)).filter((i) => i >= 0);
  let covered = -Infinity;
  for (let k = 0; k + 1 < writes.length; k++) {
    if (writes[k] <= covered || writes[k + 1] - writes[k] > ATOMIC_WINDOW) continue;
    add('M-ATOMIC', writes[k]);
    covered = writes[k] + ATOMIC_WINDOW;
  }
  candidates.sort((a, b) => a.line - b.line || a.criterion.localeCompare(b.criterion));
  return { supported: true, candidates };
}
