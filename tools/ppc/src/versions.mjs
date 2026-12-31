// What the list of a tool leaves out and the same tool gives one by one (docs/incidents.md): in which versions an error was seen and, in some,
// what the error is. It is asked with the command line the person registered, only to read, and only when that command is a plain one:
// nothing here goes through the words of a stranger or a shell expression.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, resolve } from './gitmeasure.mjs';
import { SOURCES } from './sources/index.mjs';

const MOST = 20;
const AT_ONCE = 5;

/**
 * Adds to each entry what its tool knows of it. `commands`: the command that listed each `ref`. `versions_cut`: there are more versions than it
 * gives. What could not be asked is told, because without the versions an error looks as if no deploy had brought it.
 */
export function askDetails(root, commands, entries) {
  return SOURCES.filter((s) => s.detail).flatMap((source) => {
    const wanted = entries.filter((e) => e.source === source.name && e.kind === 'error').flatMap((e) => {
      const line = source.detail.asks(commands.get(e.ref) ?? '')?.(e.ref);
      return line ? [{ e, line }] : [];
    });
    return wanted.length ? askOne(root, source, wanted) : [];
  });
}

function askOne(root, { name, detail }, wanted) {
  const asked = [...wanted].sort((a, b) => b.e.times - a.e.times).slice(0, MOST);
  const dir = mkdtempSync(join(tmpdir(), 'ppc-details-'));
  try {
    const lines = asked.map(({ line }, i) => `${line} > "$PPC_OUT/${i}" 2>/dev/null &${(i + 1) % AT_ONCE === 0 ? '\nwait' : ''}`);
    spawnSync('sh', ['-c', `${lines.join('\n')}\nwait`], { cwd: root, stdio: 'ignore', timeout: 60_000, env: { ...process.env, PPC_OUT: dir } });
    let failed = 0;
    asked.forEach(({ e }, i) => {
      try {
        detail.takes(e, JSON.parse(readFileSync(join(dir, String(i)), 'utf8')));
      } catch {
        failed += 1;
      }
    });
    const many = (n) => `${n} ${n === 1 ? 'error' : 'errors'}`;
    return [
      ...(failed ? [`the ${detail.what} of ${many(failed)} of ${name} could not be read, so which deploy brought ${failed === 1 ? 'it' : 'them'} is not known`] : []),
      ...(wanted.length > MOST ? [`the ${detail.what} were asked only for the ${MOST} most frequent errors of ${name}, and not for the other ${wanted.length - MOST}`] : []),
    ];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The commit a version names: a commit or a tag, alone or as in `shop@1.4.0+4846982`. A branch is not one, because it moves. */
export function commitOf(root, version) {
  const bare = version.replace(/^[^@]*@/, '');
  for (const name of new Set([version, bare, bare.replace(/^.*\+/, ''), bare.replace(/\+.*$/, '')])) {
    const sha = resolve(root, name);
    if (sha) return sha;
    if (!/^\w[\w.-]*$/.test(name)) continue;
    for (const tag of [name, `v${name}`]) {
      try {
        return git(root, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`]).trim();
      } catch {
        // not a tag
      }
    }
  }
  return null;
}
