// `ppc parallel run` (docs/parallel-plan.md, PAR-32): the automatic pace. A program decides who goes next, from git and the folders: it joins what
// is closed, launches a chat for each approved slice, and ends when it needs the person. It decides nothing that is theirs, and pushes nothing.

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bornAt, chatIn, end, hasClaude, isAlive, launch, processesOf, report } from './chats.mjs';
import { headSha } from './gitcheck.mjs';
import { git } from './gitmeasure.mjs';
import { dropLeft, gather, isLeft, leave, sliceOf } from './inboxall.mjs';
import { finishFolder, loose } from './join.mjs';
import { covers, listed, room, situation } from './autonomy.mjs';
import { LifecycleError } from './lifecycle.mjs';
import { loadProject } from './load.mjs';
import { lock } from './lock.mjs';
import { CHATS, paceFolder, readPace } from './pace.mjs';
import { propose, startFolders } from './parallel.mjs';
import { dirOf, fileOf, testsOf } from './runfile.mjs';
import { otherWorktrees } from './worktrees.mjs';

const fail = (message) => {
  throw new LifecycleError(message);
};
export const SESSIONS = 10;
const LEAST = 0.5; // starting a chat alone costs up to 0.19 USD (PAR-30): with less than this it would start and stop
const HOURS = 2;
const USD_A_MINUTE = 0.5; // for a chat that died with no report: a guess on the high side, not a measure
const TIMES = 4; // chats for one slice, before the person looks
const cents = (n) => Math.round(n * 100) / 100;

const stopFile = (root) => join(dirOf(root), 'stop');

function read(root) {
  try {
    return JSON.parse(readFileSync(fileOf(root), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') fail(`${fileOf(root)} cannot be read (${error.message}). It holds which chats were launched and what they spent: look at it before moving it away`);
    return { started: new Date().toISOString(), chats: [], held: {}, asked: [], joined: [], told: {} };
  }
}
function write(root, state) {
  writeFileSync(`${fileOf(root)}.new`, `${JSON.stringify(state, null, 1)}\n`, { mode: 0o600 });
  renameSync(`${fileOf(root)}.new`, fileOf(root));
}

/** Everything in a folder that a chat or a person can change: when it is the same, nothing happened there. */
const stateOf = (folder) => createHash('sha256').update([headSha(folder), git(folder, ['status', '--porcelain']), git(folder, ['diff', 'HEAD'])].join('\0')).digest('hex').slice(0, 16);

const running = (state) => state.chats.filter((c) => !c.ended);
const spentBy = (state) => state.chats.reduce((sum, c) => sum + (c.usd ?? 0), 0);

/** Look at each chat that ran: note how it ended, and end what it left running. */
async function reap(root, state) {
  let changed = false;
  for (const chat of running(state)) {
    if (!chat.pid) {
      // this program was killed between launching it and noting its number
      const [pid] = processesOf(chat.id).sort((a, b) => a - b);
      if (pid) Object.assign(chat, { pid, born: bornAt(pid) });
    }
    const hours = (Date.now() - Date.parse(chat.at)) / 3600000;
    const late = isAlive(chat) && hours > HOURS;
    if (isAlive(chat) && !late) continue;
    await end(chat);
    const { how, usd, words, asks } = late ? { how: 'died', words: `it was stopped after ${HOURS} hours` } : report(chat);
    Object.assign(chat, { ended: new Date().toISOString(), how, words, ...(asks ? { asks } : {}), ...(usd === undefined ? { usd: cents(Math.min(chat.cap, Math.max(0.25, hours * 60 * USD_A_MINUTE))), guess: true } : { usd }) });
    changed = true;
    write(root, state);
  }
  return changed;
}

/** Why the slice waits for the person after its last chat, or null when another chat may go on. */
function afterChat(state, s, folder) {
  const slice = s.id;
  // a decision of the person about its tests starts the count again: what stopped the chat before it is no reason now (PAR-36)
  const mine = state.chats.filter((c) => c.slice === slice && !c.over && c.how !== 'stopped' && c.tests === testsOf(s));
  const last = mine.at(-1);
  if (!last) return null;
  const words = last.words ? `: ${last.words}` : '';
  if (last.how === 'died') return mine.filter((c) => c.how === 'died').length > 1 ? `its chat died twice${words}` : null;
  if (last.how === 'budget') return `its chat reached the cost it had (${last.cap} USD) before closing the slice`;
  if (last.how === 'error') return `its chat ended with an error${words}`;
  if (last.mark === stateOf(folder)) return `its chat ended without changing anything${words}`;
  // what it left for the person is in the inbox, and it goes on after the answer; any other question, another chat would only ask again
  if (last.asks && !last.left) return `its chat ended with a question${words}`;
  return mine.length >= TIMES ? `${TIMES} chats did not close it${words}` : null;
}

/** The records a decision left in the folder of a closed slice, in a commit of their own. Anything else there is not touched. */
function commitRecords(folder, slice) {
  const dirty = loose(folder);
  const inside = git(folder, ['rev-parse', '--show-prefix']).trim();
  if (!dirty.length || !dirty.every((p) => p.startsWith(`${inside}.sddpp/`))) return;
  git(folder, ['add', '--', '.sddpp']);
  git(folder, ['commit', '-q', '-m', `chore(${slice}): record what was decided after the close`]);
}

const keyOf = ({ folder, decision: d, options }) => [d.type, d.id, d.type === 'red' ? headSha(folder) : '', options ? JSON.stringify(options) : ''].join(' ').trim();

/** One look at everything. Does what can be done, and says { again } when it did something, or what the person has to know. */
function look(root, state, setting) {
  const model = loadProject(root);
  const items = gather(root).filter((i) => i.slice && i.folder !== root);
  const hold = (slice, folder, kind, why, tests) => {
    state.held[slice] = { kind, why, folder, tests, at: `${stateOf(folder)} ${headSha(root)}` };
  };
  const busy = new Set(running(state).map((c) => c.slice));
  const ready = [];
  const asks = [];
  let unstarted = 0; // chats at work whose slice has not started yet: each will take a place of the list
  let open = 0;
  for (const { folder, main } of otherWorktrees(root)) {
    if (main || !existsSync(join(folder, '.sddpp/slices'))) continue;
    const there = loadProject(folder);
    const slice = sliceOf(folder, there);
    const s = there.slices.find((x) => x.data.id === slice)?.data;
    if (!s || s.status === 'dropped') continue;
    if (busy.has(slice)) {
      if (s.status === 'planned') unstarted += 1;
      open += 1;
      continue;
    }
    const pending = items.filter((i) => i.folder === folder);
    const fresh = pending.filter((i) => !state.asked.includes(keyOf(i)));
    const held = state.held[slice];
    if (s.status === 'done') {
      if (fresh.length) {
        asks.push(...fresh.map(keyOf));
        continue;
      }
      if (held?.kind === 'join' && held.at === `${stateOf(folder)} ${headSha(root)}`) continue;
      delete state.held[slice];
      try {
        commitRecords(folder, slice);
        // a folder is never taken from under a chat that is open in it, and where nobody can say, it stays
        const { text } = finishFolder(root, [slice], { keepFolder: chatIn(folder) !== false });
        if (!state.joined.includes(slice)) state.joined.push(slice);
        if (existsSync(folder)) hold(slice, folder, 'join', text);
      } catch (error) {
        if (!(error instanceof LifecycleError)) throw error;
        hold(slice, folder, 'join', error.message);
        if (error.words) leave(folder, slice, { changeTests: error.words }); // the person says whether its tests are reopened
      }
      return { again: true };
    }
    // a decision of the person about its tests lets it go on, whatever it had stopped for
    if (held && held.kind !== 'join' && (held.tests === undefined || held.tests === testsOf(s))) continue;
    delete state.held[slice];
    if (pending.length) {
      const last = state.chats.filter((c) => c.slice === slice).at(-1);
      if (last) last.left = true;
      open += 1;
      asks.push(...fresh.map(keyOf));
      continue;
    }
    const free = s.status === 'planned' ? covers(there, slice) : {};
    if (free.stopped) {
      // the list waits for the person to look; what its last chat did while it could not start says nothing about it
      for (const c of state.chats) if (c.slice === slice) c.over = true;
      open += 1;
      continue;
    }
    if (s.status === 'planned' && !free.list) hold(slice, folder, 'chat', 'its folder has errors of the contract (ppc validate), so it cannot be approved', testsOf(s));
    else if (s.status === 'in_progress' && !state.chats.some((c) => c.slice === slice) && !state.told[slice]) hold(slice, folder, 'chat', 'it is being built by a chat that ppc did not launch', testsOf(s));
    else {
      const why = afterChat(state, s, folder);
      if (why) hold(slice, folder, 'chat', why, testsOf(s));
      else if (chatIn(folder)) hold(slice, folder, 'open', 'a chat that ppc did not launch is open in its folder, and two would build the same slice: go on there, or close it and run this again');
      else {
        open += 1;
        ready.push({ slice, folder, tests: testsOf(s), listed: Boolean(free.list) });
      }
    }
  }

  const most = setting.chats ?? CHATS;
  const sessions = setting.sessions ?? SESSIONS;
  const left = setting.cost - spentBy(state) - running(state).reduce((sum, c) => sum + c.cap, 0);
  const limit = state.chats.length >= sessions ? `${sessions} ${sessions === 1 ? 'chat' : 'chats'} were launched, which is the most for one run (ppc pace --sessions <n>)`
    : left < LEAST && !running(state).length ? `${cents(spentBy(state))} USD spent of the ${setting.cost} of this run (ppc pace --cost <usd>)` : null;

  const list = listed(model);
  // while a list is in force, only its slices and those a person approved: anything else would be one more question
  const proposal = propose(model, list && ((s) => list.has(s.id) || s.status === 'ready'));
  // a folder for each slice that can go beside them, so that the person approves them together before anything is launched
  if (!limit && open < most) {
    const next = proposal.group.slice(0, most - open);
    if (next.length && !state.stuck) {
      try {
        const { problems } = startFolders(root, next);
        if (problems.length) state.stuck = problems.join('\n');
      } catch (error) {
        if (!(error instanceof LifecycleError)) throw error;
        state.stuck = error.message;
      }
      return { again: true };
    }
  }

  const places = room(model) - unstarted;
  const can = ready.filter((r) => !r.listed || places > 0);
  const now = situation(model);
  // once what was under way is joined too, so that the person looks at all of it together
  if (now?.state === 'stopped' && !busy.size) {
    const key = `delegate ${now.id} ${now.waiting.map((w) => w.id).join(' ')} ${now.why}`;
    if (!state.asked.includes(key)) asks.push(key);
  }
  const slots = Math.min(can.length, most - busy.size, sessions - state.chats.length);
  if (slots > 0 && left >= LEAST) {
    const { slice, folder, tests } = can[0];
    const cap = Math.floor((left / Math.min(slots, Math.floor(left / LEAST))) * 100) / 100;
    const id = randomUUID();
    const chat = { id, slice, folder, tests, cap, at: new Date().toISOString(), mark: stateOf(folder), out: join(dirOf(root), `${slice}-${id.slice(0, 8)}.json`) };
    state.chats.push(chat);
    write(root, state); // first: if this program is killed now, the chat is found by its mark
    Object.assign(chat, launch({ ...chat, usd: chat.cap }));
    return { again: true };
  }
  return { asks, limit: can.length || (!busy.size && limit) ? limit : null };
}

function summary(root, state, status, extra = {}) {
  const chat = (slice) => state.chats.filter((c) => c.slice === slice).at(-1);
  return {
    status, ...extra, joined: state.joined,
    running: running(state).map((c) => ({ slice: c.slice, folder: c.folder, minutes: Math.round((Date.now() - Date.parse(c.at)) / 60000) })),
    held: Object.entries(state.held).map(([slice, h]) => ({ slice, why: h.why, folder: h.folder, ...(h.kind === 'chat' && chat(slice) ? { open: `cd "${h.folder}" && claude --resume ${chat(slice).id}` } : {}) })),
    ...(state.stuck ? { stuck: state.stuck } : {}),
    chats: state.chats.length,
    spent: { usd: cents(spentBy(state)), estimated: state.chats.some((c) => c.guess) },
  };
}

function settings(root) {
  const main = paceFolder(root);
  if (main !== root) fail(`it runs from the project's main folder: ${main}`);
  const setting = readPace(root);
  if (setting.problem) fail(`the pace cannot be read: ${setting.problem}`);
  if (setting.pace !== 'automatic') fail(`the pace is ${setting.pace}, and only the automatic one launches chats. The person changes it: ppc ask pace`);
  if (setting.cost === undefined) fail('nobody has said how much a run may spend, and no chat is launched without that. The person decides it: ppc ask cost');
  if (!setting.test) fail('nobody has said which command runs all the tests, and nothing is joined without them. The person decides once: ppc ask test --command "<command>"');
  if (!bornAt(process.pid)) fail('this system does not say which programs are running (/proc or ps), so the chats could not be watched');
  return setting;
}

/** Work until the person is needed or nothing is left. Killed at any point, the same command goes on. */
export async function run(root, { retry = [] } = {}) {
  settings(root);
  if (!hasClaude()) fail('`claude` is not among the programs of this machine (PATH), so no chat can be launched');
  mkdirSync(dirOf(root), { recursive: true });
  const release = lock(root, 'run', (pid) => `ppc parallel run is already at work here (process ${pid}). To stop it: ppc parallel stop`);
  try {
    rmSync(stopFile(root), { force: true });
    const state = read(root);
    delete state.stuck;
    // a folder with a chat in it is looked at again each time, and so is a join that was refused
    for (const [slice, h] of Object.entries(state.held)) if (h.kind !== 'chat') delete state.held[slice];
    for (const slice of retry) {
      const folder = otherWorktrees(root).find((w) => !w.main && sliceOf(w.folder, loadProject(w.folder)) === slice && (state.held[slice] || isLeft(w.folder)))?.folder;
      if (!folder) fail(`${slice} is not waiting to be tried again`);
      delete state.held[slice];
      state.told[slice] = true;
      for (const c of state.chats) if (c.slice === slice) c.over = true;
      dropLeft(folder);
    }
    write(root, state);
    for (let changed = true; ; await new Promise((r) => setTimeout(r, 500))) {
      if (existsSync(stopFile(root))) {
        await endAll(root, state);
        return summary(root, state, 'stopped');
      }
      changed = (await reap(root, state)) || changed;
      if (!changed) continue;
      let seen;
      do {
        seen = look(root, state, settings(root));
        write(root, state);
      } while (seen.again && !existsSync(stopFile(root)));
      changed = false;
      if (seen.again) continue;
      if (seen.asks.length) {
        state.asked.push(...seen.asks);
        write(root, state);
        return summary(root, state, 'decide', { decisions: seen.asks.length });
      }
      if (running(state).length) continue;
      const unanswered = gather(root).filter((i) => i.slice && i.folder !== root).map((i) => ({ slice: i.slice, id: i.decision.id, what: i.what }));
      const list = situation(loadProject(root));
      const stopped = list?.state === 'stopped' ? list.why : undefined;
      const waits = stopped || unanswered.length || Object.keys(state.held).length || state.stuck || seen.limit;
      const told = summary(root, state, waits ? 'waiting' : 'finished', { ...(stopped ? { stopped } : {}), ...(unanswered.length ? { unanswered } : {}), ...(seen.limit ? { limit: seen.limit } : {}) });
      if (!waits) renameSync(fileOf(root), join(dirOf(root), 'last.json'));
      return told;
    }
  } finally {
    release();
  }
}

async function endAll(root, state) {
  for (const chat of running(state)) {
    await end(chat);
    const { usd } = report(chat);
    const minutes = (Date.now() - Date.parse(chat.at)) / 60000;
    Object.assign(chat, { ended: new Date().toISOString(), how: 'stopped', ...(usd === undefined ? { usd: cents(Math.min(chat.cap, Math.max(0.25, minutes * USD_A_MINUTE))), guess: true } : { usd }) });
    write(root, state);
  }
}

/** Launch nothing more and end the chats it launched. Their folders stay. */
export async function stop(root) {
  const main = paceFolder(root);
  if (!existsSync(fileOf(main))) return { text: 'Nothing was launched here.' };
  writeFileSync(stopFile(main), '');
  for (let i = 0; i < 100; i++) {
    let release;
    try {
      release = lock(main, 'run', () => 'busy');
    } catch (error) {
      if (!(error instanceof LifecycleError)) throw error;
      await new Promise((r) => setTimeout(r, 200)); // the program that launched them ends them
      continue;
    }
    try {
      const state = read(main);
      await endAll(main, state);
      return { text: render(summary(main, state, 'stopped')) };
    } finally {
      release();
    }
  }
  return { text: 'It is told to stop, and does so when what it is running now ends: a join runs all the tests.' };
}

export const status = (root) => {
  const main = paceFolder(root);
  if (existsSync(fileOf(main))) return summary(main, read(main), 'now');
  const last = join(dirOf(main), 'last.json');
  return existsSync(last) ? summary(main, JSON.parse(readFileSync(last, 'utf8')), 'finished') : null;
};

const HEAD = {
  decide: (s) => `${s.decisions} ${s.decisions === 1 ? 'decision waits' : 'decisions wait'} for you: ppc ask inbox --all. Then run ppc parallel run again.`,
  waiting: () => 'Nothing more goes on without you.',
  finished: () => 'Nothing is left to launch or to join.',
  stopped: () => 'Stopped. The folders stay, and ppc parallel run goes on from here.',
  now: () => 'As it is now:',
};
export function render(s) {
  const out = [HEAD[s.status](s)];
  if (s.joined.length) out.push(`Joined to the main branch, on this machine only: ${s.joined.join(', ')}`);
  for (const c of s.running) out.push(`At work: ${c.slice}, for ${c.minutes} min, in ${c.folder}`);
  for (const h of s.held) out.push(`${h.slice} waits for you: ${h.why}`, `  ${h.open ?? h.folder}`);
  if (s.stopped) out.push(`Nothing more starts until you look: ${s.stopped}. ppc ask delegate`);
  for (const u of s.unanswered ?? []) out.push(`${u.slice} waits for your answer${u.id === u.slice ? '' : ` on ${u.id}`}: ${u.what}`);
  if (s.unanswered) out.push('  ppc ask inbox --all, and then ppc parallel run again');
  if (s.stuck) out.push(`No folder could be made for the next slices: ${s.stuck}`);
  if (s.limit) out.push(`The limit was reached: ${s.limit}`);
  out.push(`${s.chats} ${s.chats === 1 ? 'chat' : 'chats'} launched, ${s.spent.usd} USD${s.spent.estimated ? ', partly estimated: a chat that died or was stopped gives no figure' : ''}.`);
  return out.join('\n');
}
