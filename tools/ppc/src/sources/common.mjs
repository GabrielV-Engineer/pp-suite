// What the readers of each monitoring tool share (docs/incidents.md, "To add a tool").
import { createHash } from 'node:crypto';
import { LifecycleError } from '../lifecycle.mjs';

export const LINE = /^[^\p{Cc}\u2028\u2029]{1,300}$/u;
export const STATES = ['new', 'ongoing', 'escalating', 'regressed', 'archived', 'resolved', 'firing', 'acknowledged', 'silenced'];
const EXPECTED = 'Expected what one of the commands of docs/incidents.md prints (Sentry, Grafana, Datadog, Prometheus, PagerDuty, CloudWatch, Elastic, Google Cloud, Oracle Cloud, Azure, Cloudflare, Vercel), or a list of { "ref": "<what failed and where, on one line>", "times": 3, "kind": "error" or "alert", "state", "title", "users", "first_seen", "last_seen", "versions": ["<commit>"], "url" }; only ref and, for an error, times are required';
/** Why it cannot be read. What it holds is never repeated: it can carry somebody's data. */
export const bad = (why) => {
  throw Object.assign(new LifecycleError(`The errors could not be read: ${why}. ${EXPECTED}`), { why });
};

export const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
export const oneLine = (x, max = 200) => (typeof x === 'string' || typeof x === 'number' ? String(x).replace(/[\p{Cc}\u2028\u2029\s]+/gu, ' ').trim().slice(0, max) || null : null);
export const link = (x) => (typeof x === 'string' && /^https?:\/\/[^\s]{1,500}$/.test(x) ? x : null);
/** A date (text, or milliseconds), or null when there is none; Go writes a missing one as the year 1. */
export const day = (x) => {
  const at = typeof x === 'number' ? x : typeof x === 'string' ? Date.parse(x) : NaN;
  return at > 0 && at < 8.64e15 ? new Date(at).toISOString() : null;
};
/** The same for a number that can be in seconds or in milliseconds. */
export const instant = (x) => day(typeof x === 'number' && x < 1e12 ? x * 1000 : x);
export const earliest = (dates) => dates.filter(Boolean).sort()[0] ?? null;
export const signal = (fields) => ({ kind: 'error', source: null, source_state: null, title: null, times: null, users: null, series: null, value: null, severity: null, first_seen: null, last_seen: null, versions: [], url: null, runbook: null, ...fields });

/** A code for what is too long, or too personal, to be written in a ref. */
export const code = (text) => createHash('sha256').update(text).digest('hex').slice(0, 8);

// what is said of several alerts of one rule: the first of these that any of them has
const WEIGHT = ['firing', 'acknowledged', 'silenced', 'resolved'];
/** One signal for each ref: how many there are, since the earliest, and taken or silenced only when none of them still fires. */
export function together(alerts) {
  const out = new Map();
  for (const a of alerts) {
    const b = out.get(a.ref);
    out.set(a.ref, b ? { ...b, series: b.series + 1, first_seen: earliest([b.first_seen, a.first_seen]), source_state: WEIGHT.find((s) => s === a.source_state || s === b.source_state) } : { ...a, series: 1 });
  }
  return [...out.values()];
}

/** The value of `--name 5` or `--name=5` in a command, or null. */
export const optionOf = (command, name) => new RegExp(`\\s--${name}[ =]([^\\s'"]+)`).exec(command)?.[1] ?? null;

const PLAIN = /^[\w@./:=,-]+$/;
/**
 * How a registered command calls its tool, when it is a plain one: the words before `sub`, or null. Nothing here goes through a pipe, a
 * variable or the words of a stranger, because it is used to ask the same tool for more.
 */
export function plainTool(command, name, sub) {
  if (/[|&;<>$`\\\n]/.test(command)) return null;
  const m = sub.exec(command.trim());
  const words = m && command.trim().slice(0, m.index).trim().split(/\s+/);
  if (!words?.[0] || words.length > 8 || !words.every((w) => PLAIN.test(w)) || /=/.test(words[0])) return null;
  const at = words.findIndex((w) => w.split('/').at(-1).split('@')[0] === name);
  return at !== -1 && at <= 3 && words.slice(at + 1).every((w) => w.startsWith('--')) ? { tool: words.join(' '), rest: command.trim().slice(m.index + m[0].length) } : null;
}
