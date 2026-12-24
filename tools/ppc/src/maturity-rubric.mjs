// The questions a maturity review asks about a spot in the code (docs/maturity.md). The same shape as rubric.mjs: a criterion cites its
// source with the words the source uses (`source.quote`, copied from the page on the day in `source.read`), or says it is pp-suite's own
// question (`ours: true`, `source: null`). The OWASP Secrets Management Cheat Sheet and SQLite's page on transactions were read and say
// nothing that fits their criterion, so those are pp-suite's own.
//
// `level` is the lowest level of the ladder that needs the criterion to pass; `guide`, where there is one, is what the spike showed a
// reviewer needs to answer the same way every time (docs/maturity.md, v2 of the questions). A new wording is a new RUBRIC_VERSION: the classifications
// stored under the old one are shown as stale, not as errors.

export const RUBRIC_VERSION = 1;

/** The ladder, lowest first. A file with a candidate not yet classified is "not graded", below all of them. */
export const LEVELS = ['prototype', 'mvp', 'production', 'hardened'];

const OWASP = (sheet, page, quote) => ({ name: `OWASP Cheat Sheet Series, "${sheet}"`, url: `https://cheatsheetseries.owasp.org/cheatsheets/${page}.html`, read: '2026-12-13', quote });
const OURS = { source: null, ours: true };

export const CRITERIA = [
  { id: 'M-SQL', dimension: 'security', level: 'mvp', name: 'SQL is bound as parameters',
    ask: 'Is the SQL here bound as parameters, with no value joined into the text of the query?',
    source: OWASP('SQL Injection Prevention Cheat Sheet', 'SQL_Injection_Prevention_Cheat_Sheet', ['use parameterized queries for dynamic data values;']) },
  { id: 'M-CMD', dimension: 'security', level: 'mvp', name: 'No shell command built from text',
    ask: 'Is no shell command built from text here: a library call, or a program run with an argument list and no shell?',
    source: OWASP('OS Command Injection Defense Cheat Sheet', 'OS_Command_Injection_Defense_Cheat_Sheet', ['The primary defense is to avoid calling OS commands directly.']) },
  { id: 'M-HTML', dimension: 'security', level: 'mvp', name: 'Text reaches the page through a safe sink',
    ask: 'Does text reach the page through a safe sink (textContent, value, an escaping template), never as HTML?',
    source: OWASP('Cross Site Scripting Prevention Cheat Sheet', 'Cross_Site_Scripting_Prevention_Cheat_Sheet', ['Try to refactor your code to remove references to unsafe sinks like innerHTML, and instead use textContent or value.']) },
  { id: 'M-PATH', dimension: 'security', level: 'mvp', name: 'A path from input stays in its folder',
    ask: 'If a file path here comes from input, is it confined to the folder it belongs in (a base name, or a check that the resolved path stays inside)?', ...OURS },
  { id: 'M-SECRET', dimension: 'security', level: 'mvp', name: 'No secret in the code',
    ask: 'Is this value free of a hardcoded secret (a key, token or password), which must come from the environment or a secret store?', ...OURS },
  { id: 'M-IN', dimension: 'security', level: 'production', name: 'Untrusted input is checked before use',
    ask: 'Is this untrusted input checked (type, size, allowed values) before it is used?',
    source: OWASP('Input Validation Cheat Sheet', 'Input_Validation_Cheat_Sheet', ["Input validation checks whether data meets an application's requirements before the application uses it."]) },
  { id: 'M-FAIL', dimension: 'reliability', level: 'production', name: 'A failure reaches someone',
    ask: 'If this operation fails (a missing file, bad JSON, an I/O or database error), does the failure reach someone as a clear error?',
    guide: 'Pass: it is caught and turned into a clear error or a deliberate fallback here, or it propagates unchanged to the caller. Fail: it is swallowed, logged and ignored, turned into wrong or empty data, or leaves partial state behind.', ...OURS },
  { id: 'M-REMOTE', dimension: 'reliability', level: 'production', name: 'A call to another system has a timeout',
    ask: 'Does this call to another system have a timeout, and handle a failed or non-OK answer?',
    source: { name: 'AWS Builders\' Library, "Timeouts, retries, and backoff with jitter" (Marc Brooker)', url: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/', read: '2026-12-13',
      quote: ['A best practice in Amazon is to set a timeout on any remote call'] } },
  { id: 'M-ATOMIC', dimension: 'reliability', level: 'production', name: 'A multi-step write is atomic',
    ask: 'Is this multi-step write atomic (a transaction, or write-then-rename), so a failure halfway leaves no partial state?', ...OURS },
  { id: 'M-BOUND', dimension: 'scalability', level: 'hardened', name: 'What is read or returned is bounded',
    ask: 'Is the amount of data read or returned here bounded?',
    guide: 'Pass: a LIMIT, pagination or a cap, or it reads one fixed item. Fail: it reads or returns everything that matches, all at once, from a set that grows as the system is used. Do not guess how big the data will be.',
    source: { name: 'OWASP API Security Top 10 2023, "API4:2023 Unrestricted Resource Consumption"', url: 'https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/', read: '2026-12-13',
      quote: ['Number of records per page to return in a single request-response'] } },
];

export const criterion = (id) => CRITERIA.find((c) => c.id === id);
