// The chats the coordinator launches (docs/parallel-plan.md, PAR-32): `claude -p`, one process each, apart from the program that launched it, so
// they go on if that one ends. This is the only place that knows Claude Code's options and the shape of its report.

import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readdirSync, readlinkSync, statSync } from 'node:fs';
import { basename } from 'node:path';

/** What every launched chat is told besides the skill. */
const RULES = (slice) => `You were launched by \`ppc parallel run\` to take ${slice} to its close, in this folder and no other. Nobody reads this chat while you work, and the question panel is not here.
- Work until the slice is closed and its records are committed.
- A decision of the person's (an approval, a design change, debt) already waits for them once ppc has it: say in one line what waits, and end your turn. Never decide it.
- Commit the red tests once all of them are written: what is committed is what the person is asked about. Their approval is one of those decisions.
- For an exception to a rule, one more component, or approved tests that have to change (--change-tests), run the same \`ppc ask ${slice} ...\` with --leave: it reaches the person. Then end your turn.
- For anything else you cannot settle, end your turn with the question, in one or two lines.
- Do not push, open or merge a pull request, join the slice to the main branch, or change files outside this folder.`;

// what says who and where the chat that launched this is: a launched one is not part of it. How to reach the model stays.
const KEEP = /^(CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_(USE|SKIP)_\w+)$/;
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('CLAUDE') || KEEP.test(k)));

const ps = (field, pid) => spawnSync('ps', ['-o', `${field}=`, '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).stdout?.trim() ?? '';
/** Git itself refuses to push to a server from a launched chat, however the command is written. A repository on this machine, as a test may use, still works. */
function noPush() {
  const n = Number(process.env.GIT_CONFIG_COUNT) || 0;
  const servers = ['https://', 'http://', 'ssh://', 'git://', 'git@'];
  return Object.fromEntries([['GIT_CONFIG_COUNT', String(n + servers.length)], ...servers.flatMap((s, i) => [[`GIT_CONFIG_KEY_${n + i}`, 'url.pp-no-push://.pushInsteadOf'], [`GIT_CONFIG_VALUE_${n + i}`, s]])]);
}
export const hasClaude = () => spawnSync('sh', ['-c', 'command -v claude'], { stdio: 'ignore' }).status === 0;

/** When a process was born, or '' when there is none: the system gives its number to another one later, above all after a restart. */
export function bornAt(pid) {
  try {
    // Linux: the ticks since this start of the machine, which a change of the clock does not move
    const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).split(' ');
    return fields[0] === 'Z' ? '' : `${readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()}:${fields[19]}`;
  } catch {
    return existsSync('/proc/self/stat') || ps('stat', pid).startsWith('Z') ? '' : ps('lstart', pid);
  }
}
export const isAlive = ({ pid, born }) => {
  const now = pid ? bornAt(pid) : '';
  return now !== '' && (!born || now === born);
};

/** Launch one. Its report goes to `out`, which only this user reads. */
export function launch({ id, slice, folder, usd, out }) {
  const file = openSync(out, 'w', 0o600);
  const errors = openSync(`${out}.err`, 'w', 0o600);
  try {
    const chat = spawn('claude', ['-p', '/pp', '--output-format', 'json', '--session-id', id, '--name', `pp ${slice}`, '--max-budget-usd', String(usd), '--permission-mode', 'auto',
      '--append-system-prompt', RULES(slice), '--disallowedTools', 'Bash(git push)', 'Bash(git push *)', 'Bash(gh *)'], {
      cwd: folder, detached: true, stdio: ['ignore', file, errors], env: { ...cleanEnv(), ...noPush(), PP_CHAT: id, PP_SLICE: slice },
    });
    chat.on('error', () => {}); // no `claude`: it has no pid, and counts as one that died
    chat.unref();
    return { pid: chat.pid, born: chat.pid ? bornAt(chat.pid) : '' };
  } finally {
    closeSync(file);
    closeSync(errors);
  }
}

/** Every process of a chat, by the mark it was launched with: Claude Code starts its commands apart, and they outlive it. Linux only; elsewhere, none. */
export function processesOf(id) {
  let all = [];
  try {
    all = readdirSync('/proc').filter((p) => /^\d+$/.test(p)).map(Number);
  } catch {
    return [];
  }
  return all.filter((pid) => {
    try {
      return pid !== process.pid && readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`PP_CHAT=${id}`) && isAlive({ pid });
    } catch {
      return false; // it ended, or it is not this user's
    }
  });
}

/** Whether a Claude Code chat is at work in a folder, whoever opened it; undefined where the system does not say (it is not Linux). */
export function chatIn(folder) {
  if (!existsSync('/proc/self/cwd')) return undefined;
  return readdirSync('/proc').filter((p) => /^\d+$/.test(p)).some((pid) => {
    try {
      const cwd = readlinkSync(`/proc/${pid}/cwd`);
      return (cwd === folder || cwd.startsWith(`${folder}/`)) && readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').slice(0, 2).some((a) => basename(a) === 'claude') && isAlive({ pid });
    } catch {
      return false;
    }
  });
}

const signal = (pid, name) => {
  try {
    process.kill(pid, name);
  } catch {
    // it had ended
  }
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** End a chat and what it left running, first asking and then not. Only processes with its mark, or itself. */
export async function end(chat) {
  const all = () => [...new Set([...(isAlive(chat) ? [chat.pid] : []), ...processesOf(chat.id)])];
  for (const pid of all()) signal(pid, 'SIGTERM');
  for (let i = 0; i < 30 && all().length; i++) await pause(100);
  for (const pid of all()) signal(pid, 'SIGKILL');
  for (let i = 0; i < 20 && all().length; i++) await pause(100);
}

/** How a chat that is no longer running ended: { how: 'done' | 'budget' | 'error' | 'died', usd, words, asks }. Anything not understood is 'died', never 'done'. */
export function report({ id, out }) {
  let data;
  try {
    data = JSON.parse(readFileSync(out, 'utf8'));
  } catch {
    let written = 0;
    try {
      written = statSync(out).size;
    } catch {
      // it never started
    }
    return { how: 'died', words: written ? 'its report was not understood' : '' };
  }
  if (data?.type !== 'result' || data.session_id !== id) return { how: 'died', words: 'its report was not understood' };
  const usd = Number.isFinite(data.total_cost_usd) && data.total_cost_usd >= 0 ? data.total_cost_usd : undefined;
  const all = typeof data.result === 'string' ? data.result.trim() : '';
  const words = all.length > 600 ? `${all.slice(0, 200)} … ${all.slice(-400)}` : all; // a question comes at the end
  const how = data.subtype === 'success' && data.is_error === false ? 'done' : data.subtype === 'error_max_budget_usd' ? 'budget' : 'error';
  return { how, usd, words, asks: /[?？]/.test(all) };
}
