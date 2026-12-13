// Writing to the debt register (.sddpp/debt.yaml) without reformatting what a person already wrote there.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, parseDocument } from 'yaml';

export const DEBT_FILE = '.sddpp/debt.yaml';

/** The next free debt id of a component: DEBT-<its code>-NNN. */
export function nextDebtId(model, component) {
  const code = model.blueprint.data.components.find((c) => c.id === component).code;
  const existing = model.debt.flatMap((d) => d.data.entries).filter((e) => e.component === component);
  const last = Math.max(0, ...existing.map((e) => Number(e.id.split('-')[2])));
  return `DEBT-${code}-${String(last + 1).padStart(3, '0')}`;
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
