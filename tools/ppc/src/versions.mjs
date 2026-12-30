// In which versions an error was seen, when its source keeps them apart from the list (docs/incidents.md): `sentry issue list` does not say
// it and `sentry issue tags <issue> release` does. It is asked with the command line the person registered, only to read, and only when that
// command is a plain one: nothing here goes through the words of a stranger or a shell expression.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, resolve } from './gitmeasure.mjs';

const MOST = 20;
const AT_ONCE = 5;
const PLAIN = /^[\w@./:=,-]+$/;
const ID = /^[A-Za-z0-9][\w-]*$/;

/** How the registered command calls Sentry, or null when it is not a plain `sentry issue list`: { tool, org }. */
function sentryTool(command) {
  const m = /^((?:\S+\s+){0,3}?\S*?sentry(?:@[\w.]+)?)\s+issues?\s+list\b(.*)$/.exec(command.trim());
  if (!m || /[|&;<>$`\\\n]/.test(command)) return null;
  const tool = m[1].split(/\s+/);
  if (!tool.every((w) => PLAIN.test(w)) || /=/.test(tool[0]) || !/^sentry(@|$)/.test(tool.at(-1).split('/').at(-1))) return null;
  return { tool: tool.join(' '), org: m[2].split(/\s+/).map((w) => /^([a-z0-9][a-z0-9-]*)\/[\w-]*$/.exec(w)?.[1]).find(Boolean) ?? null };
}

/**
 * Adds to each entry the versions its source knows. `versions_cut`: there are more than it gives. What could not be asked is told in `blind`,
 * because without the versions an error looks as if no deploy had brought it.
 */
export function askVersions(root, command, entries) {
  const sentry = sentryTool(command ?? '');
  const wanted = sentry ? entries.filter((e) => e.source === 'Sentry' && ID.test(e.ref.slice('sentry:'.length))) : [];
  if (!wanted.length) return [];
  const asked = [...wanted].sort((a, b) => b.times - a.times).slice(0, MOST);
  const dir = mkdtempSync(join(tmpdir(), 'ppc-versions-'));
  try {
    const lines = asked.map((e, i) => `${sentry.tool} issue tags ${sentry.org ? `${sentry.org}/` : ''}${e.ref.slice('sentry:'.length)} release --fresh --json > "$PPC_OUT/${i}" 2>/dev/null &${(i + 1) % AT_ONCE === 0 ? '\nwait' : ''}`);
    spawnSync('sh', ['-c', `${lines.join('\n')}\nwait`], { cwd: root, stdio: 'ignore', timeout: 60_000, env: { ...process.env, PPC_OUT: dir } });
    let failed = 0;
    asked.forEach((e, i) => {
      try {
        const { topValues, uniqueValues } = JSON.parse(readFileSync(join(dir, String(i)), 'utf8'));
        e.versions = topValues.map((v) => v.value).filter((v) => typeof v === 'string' && v);
        e.version_seen = Object.fromEntries(topValues.filter((v) => typeof v.value === 'string' && Date.parse(v.firstSeen) > 0).map((v) => [v.value, new Date(v.firstSeen).toISOString()]));
        if (uniqueValues > topValues.length) e.versions_cut = true;
      } catch {
        failed += 1;
      }
    });
    const many = (n) => `${n} ${n === 1 ? 'error' : 'errors'}`;
    return [
      ...(failed ? [`the versions of ${many(failed)} of Sentry could not be read, so which deploy brought ${failed === 1 ? 'it' : 'them'} is not known`] : []),
      ...(wanted.length > MOST ? [`the versions were asked only for the ${MOST} most frequent errors of Sentry, and not for the other ${wanted.length - MOST}`] : []),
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
