// Cosmic Ray, for Python: https://github.com/sixty-north/cosmic-ray. It writes each fault into the file itself, which is why keep.mjs exists.

import { existsSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { findUp, foldersUp, onBazel, onPath, read, run, tail } from './common.mjs';

const CONFIG = 'cosmic-ray.toml';
const PROJECT = [CONFIG, 'pyproject.toml', 'setup.cfg', 'setup.py', 'pytest.ini', 'tox.ini'];
/** The program, in the environment of the project before the one of the machine. */
const program = (dir) => findUp(dir, '.venv/bin/cosmic-ray') ?? findUp(dir, 'venv/bin/cosmic-ray') ?? (process.env.VIRTUAL_ENV && existsSync(join(process.env.VIRTUAL_ENV, 'bin/cosmic-ray')) ? join(process.env.VIRTUAL_ENV, 'bin/cosmic-ray') : null) ?? onPath('cosmic-ray');
const named = (dir) => ['pyproject.toml', 'requirements-dev.txt', 'requirements.txt', 'setup.cfg'].some((f) => /cosmic[-_]ray/i.test(read(join(dir, f)) ?? ''));
/** Poetry keeps the environment out of the project, so the program is called through it. */
const poetry = (dir) => Boolean(findUp(dir, 'poetry.lock') && onPath('poetry') && named(dir));

/** The configuration of the project with the files of this run: whatever it says of `module-path` is changed. */
export function configFor(text, files) {
  const rest = text.replace(/^[ \t]*module-path[ \t]*=[ \t]*(\[[\s\S]*?\]|.*)[ \t]*$/m, '');
  if (!/^\[cosmic-ray\][ \t]*$/m.test(rest)) throw new Error(`${CONFIG} has no [cosmic-ray] part`);
  return rest.replace(/^\[cosmic-ray\][ \t]*$/m, (head) => `${head}\nmodule-path = ${JSON.stringify(files)}`);
}

/** What `cosmic-ray dump` prints, one change per line, in the common format. */
export function fromCosmicRay(text) {
  const files = {};
  for (const line of text.split('\n').filter((l) => l.startsWith('['))) {
    const [item, result] = JSON.parse(line);
    for (const m of item.mutations) {
      const worker = result?.worker_outcome;
      const status = !result ? 'Pending' : worker === 'skipped' ? 'Ignored' : worker === 'no-test' ? 'NoCoverage' : worker !== 'normal' ? 'RuntimeError' : { killed: /^timeout$/i.test((result.output ?? '').trim()) ? 'Timeout' : 'Killed', survived: 'Survived', incompetent: 'CompileError' }[result.test_outcome] ?? String(result.test_outcome);
      // a mutation is a piece of a patch: the line it writes says more than the name of the operator
      const now = /^\+(?!\+\+)(.*)$/m.exec(result?.diff ?? '')?.[1].trim();
      (files[m.module_path] ??= { mutants: [] }).mutants.push({ status, mutatorName: m.operator_name.replace(/^core\//, ''), replacement: now ?? '', location: { start: { line: m.start_pos[0], column: m.start_pos[1] + 1 } } });
    }
  }
  return { files };
}

export default {
  id: 'cosmic-ray',
  name: 'Cosmic Ray',
  version: '8.10.0',
  licence: 'MIT',
  home: 'https://github.com/sixty-north/cosmic-ray',
  languages: ['Python'],
  extensions: ['.py'],

  /** The Python project a file belongs to. */
  place(root, file) {
    const up = foldersUp(file);
    return up.find((d) => existsSync(join(root, d, CONFIG))) ?? up.find((d) => PROJECT.some((f) => existsSync(join(root, d, f)))) ?? '';
  },

  ready(dir) {
    if (!program(dir) && !poetry(dir)) return named(dir) ? 'Cosmic Ray is a dependency of the project and is not installed here: install them' : 'Cosmic Ray is not in this project';
    return existsSync(join(dir, CONFIG)) ? null : `Cosmic Ray has no ${CONFIG} here, which says how the tests run`;
  },

  run(dir, files, out) {
    const bin = program(dir);
    const config = join(out, CONFIG);
    const session = join(out, 'session.sqlite');
    writeFileSync(config, configFor(read(join(dir, CONFIG)), files));
    // a fault of the same length written in the same second as the last would run with the compiled code of that one
    const env = { PYTHONDONTWRITEBYTECODE: '1', ...(bin ? { PATH: `${dirname(bin)}${delimiter}${process.env.PATH ?? ''}` } : {}) };
    const step = (...args) => {
      const done = bin ? run(dir, bin, args, { env }) : run(dir, 'poetry', ['run', 'cosmic-ray', ...args], { env });
      if (done.status !== 0) throw new Error(`${args[0] === 'baseline' ? 'the tests already fail, or take longer than its "timeout"' : `"${args[0]}" failed (exit ${done.status})`}.\n${tail(done.text)}`);
      return done.stdout;
    };
    step('baseline', config);
    step('init', config, session);
    step('exec', config, session);
    return fromCosmicRay(step('dump', session));
  },

  setup(dir, { installed }) {
    const uv = findUp(dir, 'uv.lock');
    const add = uv ? 'uv add --dev' : findUp(dir, 'poetry.lock') ? 'poetry add --group dev' : 'python3 -m pip install';
    const pytest = PROJECT.some((f) => /pytest/.test(read(join(dir, f)) ?? '')) || ['requirements.txt', 'requirements-dev.txt', 'uv.lock', 'poetry.lock'].some((f) => /pytest/.test(read(join(dir, f)) ?? ''));
    const command = onBazel(dir) ? 'bazel test <the targets that test this code>' : pytest ? 'python -m pytest -x -q' : 'python -m unittest -f';
    const has = existsSync(join(dir, CONFIG));
    const there = Boolean(program(dir)) || poetry(dir);
    return {
      install: installed || there ? [] : [`${add} cosmic-ray==${this.version}`],
      write: has ? [] : [{ path: CONFIG, content: `[cosmic-ray]\ntimeout = 60.0\nexcluded-modules = []\ntest-command = ${JSON.stringify(command)}\n\n[cosmic-ray.distributor]\nname = "local"\n` }],
      notes: [
        ...(add.includes('pip') && !there ? ['install it in the environment of the project (.venv), and write it down in its development requirements'] : []),
        '"timeout" is in seconds, for one run of the tests: several times what they take. Each fault runs "test-command" once, so one that runs only the tests of this code is faster',
        'it writes each fault into the file itself: do not edit those files while it works. ppc puts them back, also after a cut',
      ],
    };
  },
};
