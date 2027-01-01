// The pace of the parallel work (docs/parallel-plan.md, PAR-31): how much of it pp-suite does. One file, `.sddpp/parallel.yaml`, that only a
// person changes. No file is the manual pace, which is what pp-suite did before there were paces.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { howJoined, sliceBranch } from './standards.mjs';
import { schemaFindings } from './validate.mjs';
import { isAncestor, mainBranch, otherWorktrees } from './worktrees.mjs';

export const PACE_FILE = '.sddpp/parallel.yaml';
/** The chats of the automatic pace at once, when the person has not said. */
export const CHATS = 2;
/** The chats one run may open, when the person has not said. */
export const SESSIONS = 10;
export const PACES = {
  manual: 'You make the folders, open the chats, join the work and decide',
  assisted: 'pp-suite proposes the slices, prepares the folders and joins them when they close; you open the chats and decide',
  automatic: 'pp-suite also launches the chats and joins the work; you only decide',
};

/** The project in the repository's main folder: its file is the one that counts, so a slice's branch cannot give itself another pace. */
export function paceFolder(root) {
  const main = otherWorktrees(root).find((w) => w.main);
  return main && existsSync(join(main.folder, '.architect/blueprint.yaml')) ? main.folder : root;
}

/** { pace, chosen, decided_by, decided_on }, or the manual pace with the `problem` of a file that cannot be read. */
export function readPace(root) {
  const file = join(paceFolder(root), PACE_FILE);
  if (!existsSync(file)) return { pace: 'manual', chosen: false };
  let data;
  try {
    data = parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return { pace: 'manual', chosen: false, problem: `${file}: ${error.message}` };
  }
  const [found] = schemaFindings('parallel', data, file);
  if (found) return { pace: 'manual', chosen: false, problem: `${file}: ${found.message}` };
  return { chosen: true, ...data };
}

/** How the chat of a slice's own folder joins it: { main, command, joined }, or null when a person or a pull request does. */
export function joinFrom(root, list, id) {
  const main = paceFolder(root);
  if (main === root || howJoined(list) !== 'here' || readPace(root).pace === 'manual') return null;
  return { main, command: `cd "${main.replace(/["$`\\]/g, '\\$&')}" && ppc parallel finish ${id} --keep-folder`, joined: isAncestor(root, `refs/heads/${sliceBranch(id)}`, `refs/heads/${mainBranch(root)}`) };
}

const setting = (name, value) => (value === undefined ? '' : `${name}: ${value === false ? 'nothing to run' : value}\n`);

export const renderPace = ({ pace, install, prepare, test, chats, cost, sessions, decided_by: by, decided_on: on }) => `Pace: ${pace}${by ? ` (chosen by ${by}, ${on})` : ''}. ${PACES[pace]}.\n${setting('Dependencies of a new folder', install)}${setting('Port and database of a new folder', prepare)}${setting('All the tests', test)}${setting('Chats at once', chats)}${setting('Most a run may spend, in USD', cost)}${setting('Most chats in a run', sessions)}\nNo pace approves anything for you. To change it: ppc ask pace, or ppc pace <${Object.keys(PACES).join('|')}>\n`;

/** The question that changes it: the paces it does not have, each with its command. */
export function askPace(root) {
  const { pace } = readPace(root);
  return { questions: [{
    question: `How much of the work with several slices at once does pp-suite do? Now: ${pace}. Why: it decides who makes the folders, opens the chats and joins the work. You approve every slice, design change and debt in all three.`,
    header: 'Pace',
    multiSelect: false,
    options: [
      ...Object.entries(PACES).filter(([p]) => p !== pace).map(([p, does]) => ({ label: `${p[0].toUpperCase()}${p.slice(1)} — ppc pace ${p}`, description: `${does}` })),
      { label: `Leave it ${pace}`, description: 'Nothing changes' },
    ],
  }] };
}

/**
 * Why a command cannot be kept, or null. It travels between double quotes from the panel to a shell, which would change `$`, `` ` ``, `\\`, `!`
 * and `"` on the way: what needs them goes in a script of the project.
 */
export function commandProblem(command) {
  if (typeof command !== 'string' || !command.trim()) return 'it needs a command';
  return /^[^\r\n"$`\\!]{2,300}$/.test(command) ? null : 'a command is one line of 2 to 300 characters, without " $ ` \\ or !; put a longer one in a script of the project, such as sh scripts/prepare-folder.sh';
}

/** The project's own script for its tests, or null. */
export function testFromPackage(root) {
  try {
    const script = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts?.test;
    return script && !/no test specified/.test(script) ? 'npm test' : null;
  } catch {
    return null;
  }
}

/** How much one run of the automatic pace may spend. The figures are for the person to choose from, not an estimate of their slices. */
export const askCost = (named) => ({ questions: [{
  question: 'How much may one run of the automatic pace spend, at most? Why: it launches chats by itself and stops launching at this figure. A chat can pass its part a little before it stops, and with a subscription it is what the use would cost through the API.',
  header: 'Cost',
  multiSelect: false,
  options: [...(Number(named) > 0 ? [Number(named)] : [5, 10, 25]).map((usd) => ({ label: `${usd} USD — ppc pace --cost ${usd}`, description: `Two chats at once would get up to ${usd / 2} USD each` })), { label: 'Not yet', description: 'No chat is launched; to name another figure, choose Other, and say it' }],
}] });

/** What a folder needs, one question each. `command` is the one proposed: from the project's files for `install` and `test`, or from the agent. */
export function askFolder(id, command) {
  const words = {
    install: { question: 'How does a new folder of this project get its dependencies?', header: 'Dependencies', why: 'git does not copy them, so without them the tests fail there. The command runs in each folder that ppc parallel start makes.', none: 'Nothing to install' },
    prepare: { question: 'How does a new folder get a port and a local database of its own?', header: 'Folder setup', why: 'folders share them, so two copies of the app can clash. The command runs in each new folder, with PP_FOLDER_NUMBER (1 to 3), PP_SLICE and PP_MAIN_FOLDER to work from.', none: 'It needs none' },
    test: { question: 'Which command runs all the tests of this project?', header: 'All the tests', why: 'ppc finish runs it and closes a slice only if it ends well, instead of taking the agent\'s word; ppc parallel finish runs it again with the main branch in before it joins one.' },
  }[id];
  return { questions: [{
    question: `${words.question} Why: ${words.why}`,
    header: words.header,
    multiSelect: false,
    options: [
      ...(command ? [{ label: `Run this — ppc pace --${id} "${command}"`, description: 'Recorded in .sddpp/parallel.yaml with your name and the date' }] : []),
      words.none ? { label: `${words.none} — ppc pace --no-${id}`, description: 'Recorded, and it is not asked again' } : { label: 'None for now', description: 'Nothing is recorded: the agent says how the tests went, and ppc joins nothing by itself' },
      { label: 'Not yet', description: 'Nothing is decided; to name another command, choose Other' },
    ],
  }] };
}
