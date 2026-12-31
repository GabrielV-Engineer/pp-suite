// What the coordinator keeps about the chats it launched (docs/parallel-plan.md, PAR-32), and what the inbox reads of it (PAR-36).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isAlive, processesOf, report } from './chats.mjs';
import { git } from './gitmeasure.mjs';

export const dirOf = (root) => join(git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim(), 'sddpp/run');
export const fileOf = (root) => join(dirOf(root), 'run.json');

/** Which tests of a slice a chat worked with: another value says that the person approved, sent back or reopened them since. The same always for a light slice. */
export const testsOf = (s) => `${s.red_approved_at ?? ''}/${s.tests_changes?.length ?? 0}`;

/** The last chat launched for a slice, with these same tests: { working } or { how } it ended. Null when there is none, or nothing was ever launched here. */
export function lastChat(root, s) {
  let chats;
  try {
    chats = JSON.parse(readFileSync(fileOf(root), 'utf8')).chats;
  } catch {
    return null;
  }
  const chat = chats.filter((c) => c.slice === s.id && c.tests === testsOf(s)).at(-1);
  if (!chat) return null;
  if (chat.ended) return { how: chat.how };
  // nobody has noted its end yet: the program that launched it may not be running
  return (chat.pid ? isAlive(chat) : processesOf(chat.id).length) ? { working: true } : { how: report(chat).how };
}
