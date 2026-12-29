// Writing to the debt register (.sddpp/debt.yaml) without reformatting what a person already wrote there.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, parseDocument } from 'yaml';
import { lastDebtElsewhere, otherWorktrees } from './worktrees.mjs';

export const DEBT_FILE = '.sddpp/debt.yaml';

/** The debt id of a component after `floor` and after every one this register has: DEBT-<its code>-NNN. */
function debtIdAfter(floor, model, { id: component, code }) {
  const existing = model.debt.flatMap((d) => d.data?.entries ?? []).filter((e) => e?.component === component);
  const last = Math.max(floor, ...existing.map((e) => Number(/-(\d+)$/.exec(e.id)?.[1] ?? 0)));
  return `DEBT-${code}-${String(last + 1).padStart(3, '0')}`;
}

/** The next free debt id of a component, counting the other worktrees of the clone: two chats do not take the same one. */
export function nextDebtId(root, model, component) {
  const c = model.blueprint.data.components.find((x) => x.id === component);
  return debtIdAfter(lastDebtElsewhere(root, c.code), model, c);
}

/** The components whose next debt id is not the one this register suggests, because another worktree took it: [{ component, id }]. */
export function debtIdsTaken(root, model) {
  if (!otherWorktrees(root).length) return [];
  return (model.blueprint?.data?.components ?? [])
    .map((c) => ({ component: c.id, id: nextDebtId(root, model, c.id), alone: debtIdAfter(0, model, c) }))
    .filter((x) => x.id !== x.alone)
    .map(({ component, id }) => ({ component, id }));
}

/** Append one entry to the register, creating it if there is none, and return its id. */
export function appendDebt(root, model, fields) {
  const abs = join(root, DEBT_FILE);
  if (!existsSync(abs)) {
    writeFileSync(abs, new Document({ entries: [fields] }).toString({ lineWidth: 0 }));
    return fields.id;
  }
  const text = readFileSync(abs, 'utf8');
  // Follow the register's own style: some are written with `{ a: b }` maps.
  const flow = /^\s+origin: \{/m.test(text);
  const rendered = new Document([fields]);
  if (flow) for (const key of ['origin', 'cost_of_delay']) rendered.getIn([0, key], true).flow = true;
  // `entries` is the only key, so the new entry is appended as text: nothing already written is reformatted.
  if (model.debt[0].data.entries.length && !/\n[A-Za-z]/.test(text.slice(text.indexOf('entries:')))) {
    const block = rendered.toString({ lineWidth: 0 }).trimEnd().split('\n').map((line) => `  ${line}`).join('\n');
    writeFileSync(abs, `${text.trimEnd()}\n${block}\n`);
  } else {
    const doc = parseDocument(text);
    doc.get('entries').add(doc.createNode(fields));
    writeFileSync(abs, doc.toString({ lineWidth: 0 }));
  }
  return fields.id;
}
