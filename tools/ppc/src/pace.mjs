// The pace of the parallel work (docs/parallel-plan.md, PAR-31): how much of it pp-suite does. One file, `.sddpp/parallel.yaml`, that only a
// person changes. No file is the manual pace, which is what pp-suite did before there were paces.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { schemaFindings } from './validate.mjs';
import { otherWorktrees } from './worktrees.mjs';

export const PACE_FILE = '.sddpp/parallel.yaml';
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
  return { pace: data.pace, chosen: true, decided_by: data.decided_by, decided_on: data.decided_on };
}

// what each later part of the plan builds takes its pace out of this note
const NOT_YET = 'pp-suite does not act on it yet: for now the work is as in the manual pace.';

export const renderPace = ({ pace, decided_by: by, decided_on: on }) => `Pace: ${pace}${by ? ` (chosen by ${by}, ${on})` : ''}. ${PACES[pace]}.\n${pace === 'manual' ? '' : `${NOT_YET}\n`}\nNo pace approves anything for you. To change it: ppc ask pace, or ppc pace <${Object.keys(PACES).join('|')}>\n`;

/** The question that changes it: the paces it does not have, each with its command. */
export function askPace(root) {
  const { pace } = readPace(root);
  return { questions: [{
    question: `How much of the work with several slices at once does pp-suite do? Now: ${pace}. Why: it decides who makes the folders, opens the chats and joins the work. You approve every slice, design change and debt in all three.`,
    header: 'Pace',
    multiSelect: false,
    options: [
      ...Object.entries(PACES).filter(([p]) => p !== pace).map(([p, does]) => ({ label: `${p[0].toUpperCase()}${p.slice(1)} — ppc pace ${p}`, description: `${does}${p === 'manual' ? '' : `. ${NOT_YET}`}` })),
      { label: `Leave it ${pace}`, description: 'Nothing changes' },
    ],
  }] };
}
