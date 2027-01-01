// Run with: claude plugin test sdd-pp/mods/pp-settings (it needs Claude Code, so the CI of pp-suite does not run it)
import { expect, test } from 'claude-code/testing'

const option = (value: string, label: string) => ({ value, label, text: `${label} text` })
const row = (id: string, section: string, title: string, value: string, options = [option('basic', 'Basic'), option('strict', 'Strict')]) => ({
  id, section, title, kind: 'choice', source: 'you', options, ...options.find(o => o.value === value),
})
const yes = [option('off', 'Off'), option('on', 'On')]
const SETTINGS = {
  project: 'Shop', seen: 'abc', profile: 'basic', own: ['security'],
  profiles: {
    basic: { label: 'Basic', about: 'Recommended.', values: { security: option('basic', 'Basic') } },
    strict: { label: 'Strict', about: 'More checks.', values: { security: option('strict', 'Strict') } },
  },
  leads: { value: 'you' },
  auto: { cannot: null, most: 10, proposed: ['SL-001', 'SL-002'], slices: ['SL-001', 'SL-002'].map(id => ({ id, title: `Slice ${id}`, text: id })) },
  sections: [{ id: 'work', title: 'Work' }, ...[['code', 'Code'], ['tests', 'Tests'], ['security', 'Security'], ['git', 'Git & CI'], ['deploy', 'Deploy'], ['monitoring', 'Monitoring']].map(([id, title]) => ({ id, title, area: true, used: id !== 'monitoring' }))], needs: [],
  settings: [
    row('parallel', 'work', 'Build several slices at once', 'off', yes),
    { id: 'test', section: 'tests', kind: 'text', title: 'Command that runs them all', value: 'npm test', label: 'npm test', text: '', source: null },
    row('security', 'security', 'Security', 'basic'), row('git', 'git', 'Git', 'trunk', [option('trunk', 'Main branch')]), row('ci', 'git', 'CI', 'local', [option('local', 'Local')]),
    { id: 'size-limit', section: 'work', kind: 'text', design: true, unit: 'lines', title: 'Size limit', value: '150', label: '150 lines', text: '', source: null },
    { ...row('cycle', 'tests', 'Cycle', 'light', [option('light', 'Light testing'), option('strict', 'Strict testing')]), design: true, source: null },
    { ...row('observability', 'monitoring', 'Observability', 'errors', [option('errors', 'Errors'), option('later', 'Later'), option('custom', 'Your own rule')]), later: [{ value: 'git_remote', label: 'The repository gets a remote' }, { value: 'infra_component', label: 'The design gets an infra component' }] },
    { id: 'tool:lean-code', section: 'code', kind: 'tool', title: 'Lean code', value: 'undecided', label: 'None yet', text: 'Small changes.', tools: [], asked: true, source: null,
      known: { name: 'ponytail', kind: 'plugin', text: '', install: ['/plugin install ponytail'] } },
    { id: 'tool:monitoring', section: 'monitoring', kind: 'tool', title: 'Look at errors and metrics', value: 'skill:s1', label: 's1', text: 'Errors.', tools: [{ kind: 'skill', name: 's1' }], asked: false, source: 'you' },
    { ...row('production', 'deploy', 'Production', 'undecided', [option('undecided', 'Not decided'), option('platform', 'The platform deploys'), option('on-approval', 'You deploy')]), source: null },
    { id: 'rollback', section: 'deploy', kind: 'text', optional: true, title: 'Command that goes back', value: '', label: 'Not set', text: '', when: { production: ['platform', 'on-approval'] }, source: null },
    { id: 'errors', section: 'monitoring', kind: 'source', optional: true, title: 'Where errors come from', value: '', label: 'Not set', text: '', when: { production: ['platform', 'on-approval'] }, source: null,
      recipes: [{ name: 'Sentry', command: 'sentry issue list <org>/x --json', sign: 'Sign in with: sentry auth login --read-only', used: true }] },
    { id: 'sources-first', section: 'monitoring', kind: 'area', area: 'deploy', title: 'Errors and alerts', value: '', label: '', text: 'First say in Deploy.', when: { production: ['undecided'] }, source: null },
    { id: 'instructions:tests', section: 'tests', kind: 'instructions', title: 'Instructions', value: 'default', label: "pp-suite's", text: 'Which tests.', placeholder: 'Integration first.', texts: { project: '', personal: '' }, hasDefault: true, source: null },
    row('map', 'work', 'Keep a map', 'on', yes),
  ],
  have: [...Array.from({ length: 12 }, (_, i) => ({ kind: 'skill', name: `s${i}`, type: 'Skill', text: i === 7 ? 'Writes less code' : 'Other', fits: i < 3 ? ['lean-code'] : [] })), { kind: 'mcp', name: 'db', type: 'MCP server', text: '', fits: [] }],
  found: [{ role: 'monitoring', proof: '@sentry/node is in package.json', plugin: { name: 'sentry', text: 'Errors.', category: 'monitoring', by: 'Sentry', from: 'github.com/getsentry/x', version: 'abc123', installs: 42330, tokens: 300 } }],
  mostTools: 10,
}
const pane = (placement: 'dock' | 'inline', surface: 'terminal' | 'vscode') => ({
  plugin: 'pp-settings', component: 'Pane', requestId: 'pp-settings', surface,
  props: { title: 'pp-suite settings', isFocused: false, bodyColumns: 44, placement, scroll: { offset: 0, bodyRows: 20 }, view: {} },
}) as const

type Body = Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>
type Call = string[]
/** Stand for the engine: what ppc answers, the prompt and the store. */
function engine(on: Parameters<Body>[1], answers: Record<string, { code: number; out?: unknown; err?: string }> = {}, prompt = '') {
  const calls: Call[] = []
  const store = new Map<string, unknown>()
  const filled: string[] = []
  const toasts: string[] = []
  const opened: string[] = []
  on('command.register', () => ({ value: { command: 'pp-settings' } }))
  on('ui.open', (_, e) => { opened.push(JSON.stringify(e)); return { value: { isPlaced: true } } })
  on('ui.focus', () => ({}) as never)
  on('ui.toast', (_, e) => { toasts.push(JSON.stringify(e)); return { value: undefined } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.usage', () => ({ value: { rateLimits: [{ kind: 'five_hour', percentUsed: 20, resetsAt: 'noon' }] } }) as never)
  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.set', (_, e) => { store.set(e.key, e.value); return { value: undefined } as never })
  on('prompt.read', () => ({ value: { text: prompt, cursor: 0 } }) as never)
  on('prompt.fill', (_, e) => { filled.push(e.text); return { isFilled: true } as never })
  on('process.run', (_, e) => {
    const argv = [...e.argv] as string[]
    calls.push(argv)
    const a = answers[argv.slice(1, 3).join(' ')] ?? (argv[1] === 'delegate' ? { code: 0, out: { state: 'off', folder: '/shop' } } : { code: 0, out: SETTINGS })
    return { value: { exitCode: a.code, stdout: a.out ? JSON.stringify(a.out) : '', stderr: a.err ?? '' } } as never
  })
  return { calls, store, filled, toasts, opened }
}
/** From anywhere in the panel, open an area. */
const area = async (ui: { press: (at: { key: string }) => Promise<unknown> }, id: string) => { await ui.press({ key: 'tab-overview' }).catch(() => null); await ui.press({ key: 'tab-areas' }); await ui.press({ key: `area-${id}` }) }
const open = async ($: Parameters<Body>[0]) => {
  await $.session.start({ cwd: '/shop', surface: 'vscode', isInteractive: true })
  await $.command.run({ command: 'pp-settings', args: '' } as never)
}

test('it draws every tab in both shapes and on both surfaces', async ($, on) => {
  engine(on)
  await open($)
  for (const placement of ['dock', 'inline'] as const) for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount(pane(placement, surface))
    for (const [tab, text] of [['work', /Size limit/], ['areas', /Monitoring/], ['overview', /Who leads/]] as const) {
      await ui.press({ key: `tab-${tab}` })
      expect(Boolean(await ui.find({ text }))).toBe(true)
    }
    for (const [id, text] of [['code', /Lean code/], ['tests', /Command that runs/], ['security', /Security/], ['git', /CI/], ['deploy', /Production/], ['monitoring', /Observability/]] as const) {
      await area(ui, id)
      expect(Boolean(await ui.find({ text }))).toBe(true)
    }
    await ui.press({ key: 'tab-overview' })
    await ui.unmount()
  }
})

test('a change waits for the review, is saved with the mark that was seen, and the draft is empty after', async ($, on) => {
  const { calls } = engine(on, {
    'settings --preview': { code: 0, out: { changes: [{ id: 'security', title: 'Security', fromLabel: 'Basic', toLabel: 'Strict', text: '' }], kept: [], relabelled: [], warnings: [] } },
    'settings --apply': { code: 0, out: { changes: [{}], left: ['Write the workflow'] } },
  })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'security')
  await ui.select({ key: 'set-security', value: 'strict' })
  expect(Boolean(await ui.find({ text: /1 change not saved/ }))).toBe(true)
  expect(calls.some(c => c.includes('--apply'))).toBe(false)
  await ui.press({ key: 'review' })
  expect(Boolean(await ui.find({ text: /Nothing changes until you save/ }))).toBe(true)
  await ui.press({ key: 'save' })
  const saved = calls.find(c => c.includes('--apply'))
  expect(saved?.slice(1)).toEqual(['settings', '--apply', '{"set":{"security":"strict"}}', '--seen', 'abc', '--json'])
  expect(Boolean(await ui.find({ text: /Saved 1 change\./ }))).toBe(true)
  expect(Boolean(await ui.find({ text: /Write the workflow/ }))).toBe(true)
  expect(Boolean(await ui.find({ text: /Everything is saved/ }))).toBe(true)
  await ui.unmount()
})

test('a profile that would change nothing says so and has nothing to save', async ($, on) => {
  engine(on, { 'settings --preview': { code: 0, out: { changes: [], kept: [{ id: 'security', title: 'Security', label: 'Basic', value: 'basic', profileValue: 'strict', profileLabel: 'Strict' }], relabelled: [], warnings: [] } } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await ui.press({ key: 'profile-strict' })
  await ui.press({ key: 'review' })
  expect(Boolean(await ui.find({ text: /It would change nothing/ }))).toBe(true)
  expect(Boolean(await ui.find({ key: 'save' }))).toBe(false)
  expect(Boolean(await ui.find({ key: 'use-security' }))).toBe(true)
  await ui.unmount()
})

test('something that changed in another chat is not overwritten, and the draft stays', async ($, on) => {
  engine(on, { 'settings --preview': { code: 0, out: { changes: [{ id: 'security', title: 'Security', fromLabel: 'Basic', toLabel: 'Strict', text: '' }], kept: [], relabelled: [], warnings: [] } }, 'settings --apply': { code: 3, err: 'old' } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'security')
  await ui.select({ key: 'set-security', value: 'strict' })
  await ui.press({ key: 'review' })
  await ui.press({ key: 'save' })
  expect(Boolean(await ui.find({ text: /nothing was saved/ }))).toBe(true)
  expect(Boolean(await ui.find({ text: /1 change not saved/ }))).toBe(true)
  await ui.unmount()
})

test('what belongs to the chat goes to the chat, and never over what the person writes', async ($, on) => {
  const { filled } = engine(on, { 'settings --json': { code: 0, out: { noDesign: true, settings: [] } } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await ui.press({ key: 'design' })
  expect(filled).toEqual(['/pp-design'])
  await ui.unmount()
})

test('a prompt with text in it is left alone', async ($, on) => {
  const { filled } = engine(on, { 'settings --json': { code: 0, out: { noDesign: true, settings: [] } } }, 'half a sentence')
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await ui.press({ key: 'design' })
  expect(filled).toEqual([])
  expect(Boolean(await ui.find({ text: /Send this in the chat: \/pp-design/ }))).toBe(true)
  await ui.unmount()
})

test('deploying and the errors in service are set up in the panel, and a command is tried before it is added', async ($, on) => {
  const { calls, filled, opened } = engine(on, {
    'settings --try': { code: 0, out: { works: true, total: 2, first: ['GET /x fails'], blind: [] } },
    'settings --preview': { code: 0, out: { changes: [], kept: [], relabelled: [], warnings: [] } },
  })
  await open($)
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount(pane('dock', surface))
    await area(ui, 'monitoring')
    expect(Boolean(await ui.find({ key: 'source-errors' }))).toBe(false)
    await ui.press({ key: 'go-sources-first' })
    await ui.select({ key: 'set-production', value: 'platform' })
    await ui.press({ key: 'change-rollback' })
    await ui.input({ key: 'field-rollback', text: 'sh back.sh' })
    await area(ui, 'monitoring')
    await ui.press({ key: 'source-errors' })
    const before = opened.length
    await ui.press({ key: 'recipe-Sentry' })
    expect(opened.slice(before).join()).toContain('"focus":true')
    expect(Boolean(await ui.find({ text: /sentry auth login --read-only/ }))).toBe(true)
    await ui.press({ key: 'try-typed' })
    expect(Boolean(await ui.find({ text: /in place of <org>/ }))).toBe(true)
    expect(calls.some(c => c.includes('--try') && c.join().includes('<org>'))).toBe(false)
    await ui.input({ key: 'field-source', text: 'sentry issue list shop/x --json', kind: 'change' })
    await ui.press({ key: 'try-typed' })
    expect(calls.at(-1)?.slice(1)).toEqual(['settings', '--try', 'sentry issue list shop/x --json', '--json'])
    expect(Boolean(await ui.find({ text: /It works: 2 now/ }))).toBe(true)
    await ui.press({ key: 'source-add' })
    await ui.press({ key: 'source-done' })
    await ui.press({ key: 'review' })
    expect(calls.at(-1)?.[3]).toBe('{"set":{"production":"platform","rollback":"sh back.sh","errors":"sentry issue list shop/x --json"}}')
    expect(filled).toEqual([])
    await ui.press({ key: 'back' })
    await ui.press({ key: 'discard' })
    await ui.unmount()
  }
})

test('Auto: the slices are chosen, reviewed and saved', async ($, on) => {
  const { calls, filled } = engine(on, {
    'settings --preview': { code: 0, out: { changes: [], kept: [], relabelled: [], warnings: [], auto: { slices: [], stop_after: 2 } } },
    'settings --apply': { code: 0, out: { changes: [], left: [] } },
  })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await ui.press({ key: 'leads-auto' })
  await ui.press({ key: 'choose-slices' })
  await ui.press({ key: 'slice-SL-002' })
  expect(Boolean(await ui.find({ text: /at least two/ }))).toBe(true)
  await ui.press({ key: 'slice-SL-002' })
  await ui.press({ key: 'slices-done' })
  await ui.press({ key: 'review' })
  await ui.press({ key: 'save' })
  expect(calls.find(c => c.includes('--apply'))?.[3]).toBe('{"auto":{"slices":[{"id":"SL-001","text":"SL-001"},{"id":"SL-002","text":"SL-002"}],"stop_after":2}}')
  expect(filled).toEqual(['/pp'])
  await ui.unmount()
})

const measure = (percentUsed: number, usd: number) => ({ context: {}, rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt: 'noon' }], cost: { usd }, changed: ['rateLimits'] }) as never

test('a limit pauses the list once for each window, with the panel closed', async ($, on) => {
  const { calls, store, toasts } = engine(on, { 'delegate --json': { code: 0, out: { state: 'building', id: 'DEL-001', folder: '/shop' } }, 'delegate --pause': { code: 0, out: {} } })
  store.set('limits:/shop', { five_hour: '80', seven_day: '', usd: '' })
  await $.session.start({ cwd: '/shop/.worktrees/SL-001', surface: 'terminal', isInteractive: true })
  const pauses = () => calls.filter(c => c.includes('--pause')).length
  await $.session.measure(measure(79, 1))
  expect(pauses()).toBe(0)
  await $.session.measure(measure(80, 1))
  expect(pauses()).toBe(1)
  expect(toasts.length).toBe(1)
  await $.session.measure(measure(85, 1))
  expect(pauses()).toBe(1)
})

test('dollars count from the start of the list', async ($, on) => {
  const { calls, store } = engine(on, { 'delegate --json': { code: 0, out: { state: 'building', id: 'DEL-001', folder: '/shop' } }, 'delegate --pause': { code: 0, out: {} } })
  store.set('limits:/shop', { five_hour: '', seven_day: '', usd: '2' })
  await $.session.start({ cwd: '/shop', surface: 'terminal', isInteractive: true })
  const pauses = () => calls.filter(c => c.includes('--pause')).length
  await $.session.measure(measure(1, 10))
  await $.session.measure(measure(1, 11))
  expect(pauses()).toBe(0)
  await $.session.measure(measure(1, 12.5))
  expect(pauses()).toBe(1)
})

test('without limits nothing is watched', async ($, on) => {
  const { calls } = engine(on)
  await $.session.start({ cwd: '/shop', surface: 'terminal', isInteractive: true })
  await $.session.measure(measure(99, 99))
  expect(calls.some(c => c.includes('--pause'))).toBe(false)
})

test('without ppc, without a design and in the folder of a slice it says so', async ($, on) => {
  engine(on, { 'settings --json': { code: 0, out: { ...SETTINGS, readOnly: '/shop' } } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  expect(Boolean(await ui.find({ text: /main folder: \/shop/ }))).toBe(true)
  await area(ui, 'security')
  expect(Boolean(await ui.find({ type: 'Select' }))).toBe(false)
  await ui.unmount()
})

test('a draft that another version left in the chat is dropped, and the panel is drawn', async ($, on) => {
  engine(on)
  // what the trial panel of 2026-12-31 kept under the same key
  on('state.get', (_, e, next) => (e.key === 'draft' ? { value: { value: { shape: 'draft-1', value: { tab: 'Overview', profile: 'Basic', limit: 'off', command: 'npm test', clicks: 0 } }, version: 1 } } as never : next(e)))
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  expect(Boolean(await ui.find({ text: /Who leads/ }))).toBe(true)
  await ui.unmount()
})

const designPreview = { changes: [{ id: 'cycle', title: 'Cycle', fromLabel: 'Light testing', toLabel: 'Strict testing', text: '' }], kept: [], relabelled: [], warnings: [], design: { changes: ['cycle'], planned: [{ id: 'SL-003', title: 'Pay' }], commits: true } }

test('a part of the design is chosen like the rest, and the review asks about the planned slices', async ($, on) => {
  const { calls } = engine(on, { 'settings --preview': { code: 0, out: designPreview }, 'settings --apply': { code: 0, out: { changes: [{}], left: [] } } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'tests')
  expect(Boolean(await ui.find({ text: /Light testing text/ }))).toBe(true)
  expect(Boolean(await ui.find({ text: /Strict testing text/ }))).toBe(false)
  await ui.select({ key: 'set-cycle', value: 'strict' })
  expect(Boolean(await ui.find({ text: /Strict testing text/ }))).toBe(true)
  await ui.press({ key: 'review' })
  expect(Boolean(await ui.find({ text: /SL-003 Pay/ }))).toBe(true)
  await ui.press({ key: 'fits' })
  await ui.press({ key: 'save' })
  expect(calls.find(c => c.includes('--apply'))?.[3]).toBe('{"set":{"cycle":"strict"},"reread":["SL-003"]}')
  await ui.unmount()
})

test('nobody says that the planned slices fit unless the person does', async ($, on) => {
  const { calls } = engine(on, { 'settings --preview': { code: 0, out: designPreview }, 'settings --apply': { code: 0, out: { changes: [{}], left: [] } } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'tests')
  await ui.select({ key: 'set-cycle', value: 'strict' })
  await ui.press({ key: 'review' })
  await ui.press({ key: 'fits' })
  await ui.press({ key: 'back' })
  await ui.press({ key: 'review' })
  await ui.press({ key: 'save' })
  expect(calls.find(c => c.includes('--apply'))?.[3]).toBe('{"set":{"cycle":"strict"}}')
  await ui.unmount()
})

const CATALOG = { here: true, total: 30, plugins: [{ name: 'wall', text: 'Finds faults', category: 'security', by: 'Somebody', from: 'github.com/somebody/wall', version: 'def456', installs: 900 }] }
const withCatalog = { 'tools --catalog': { code: 0, out: CATALOG } }

test('a role takes several tools, found by what fits it or by words, and gives them back', async ($, on) => {
  const { calls } = engine(on, { ...withCatalog, 'settings --preview': { code: 0, out: { changes: [], kept: [], relabelled: [], warnings: [] } } })
  await open($)
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount(pane('dock', surface))
    await area(ui, 'code')
    await ui.press({ key: 'add-tool:lean-code' })
    expect(Boolean(await ui.find({ key: 'tool-skill:s1' }))).toBe(true)
    expect(Boolean(await ui.find({ key: 'tool-skill:s7' }))).toBe(false)
    expect(Boolean(await ui.find({ text: /plugin install ponytail/ }))).toBe(true)
    expect(calls.at(-1)?.slice(1)).toEqual(['tools', '--catalog', '--for', 'lean-code', '--json'])
    await ui.input({ key: 'field-find', text: 'less CODE', kind: 'change' })
    expect(calls.at(-1)?.slice(1)).toEqual(['tools', '--catalog', '--search', 'less CODE', '--json'])
    await ui.press({ key: 'tool-skill:s7' })
    await ui.press({ key: 'add-tool:lean-code' })
    await ui.press({ key: 'tool-skill:s1' })
    expect(Boolean(await ui.find({ text: /1 change not saved/ }))).toBe(true)
    await ui.press({ key: 'review' })
    expect(calls.at(-1)?.[3]).toBe('{"tools":{"lean-code":[{"kind":"skill","name":"s7"},{"kind":"skill","name":"s1"}]}}')
    await ui.press({ key: 'back' })
    await ui.press({ key: 'remove-tool:lean-code-skill:s7' })
    await ui.press({ key: 'remove-tool:lean-code-skill:s1' })
    expect(Boolean(await ui.find({ text: /Everything is saved/ }))).toBe(true)
    await ui.press({ key: 'none-tool:lean-code' })
    expect(Boolean(await ui.find({ text: /1 change not saved/ }))).toBe(true)
    await ui.press({ key: 'discard' })
    await ui.unmount()
  }
})

test('an MCP server is added with what it may do, and changing things needs a reason', async ($, on) => {
  const { calls, opened } = engine(on, { ...withCatalog, 'settings --preview': { code: 0, out: { changes: [], kept: [], relabelled: [], warnings: [] } } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'code')
  await ui.press({ key: 'add-tool:lean-code' })
  await ui.press({ key: 'scope-all' })
  await ui.input({ key: 'field-find', text: 'db', kind: 'change' })
  await ui.press({ key: 'tool-mcp:db' })
  const asked = opened.length
  await ui.press({ key: 'access-write' })
  expect(opened.slice(asked).join()).toContain('"focus":true')
  await ui.press({ key: 'hand-add' })
  expect(Boolean(await ui.find({ text: /Say why/ }))).toBe(true)
  await ui.input({ key: 'field-why', text: 'It writes the migrations' })
  await ui.press({ key: 'review' })
  expect(calls.at(-1)?.[3]).toBe('{"tools":{"lean-code":[{"kind":"mcp","name":"db","access":"read-write","access_reason":"It writes the migrations"}]}}')
  await ui.press({ key: 'back' })
  await ui.press({ key: 'add-tool:lean-code' })
  const before = opened.length
  await ui.press({ key: 'by-hand' })
  expect(opened.slice(before).join()).toContain('"focus":true')
  await ui.press({ key: 'kind-cli' })
  await ui.input({ key: 'field-name', text: 'psql' })
  expect(Boolean(await ui.find({ text: /psql/ }))).toBe(true)
  await ui.unmount()
})

test('a plugin is installed only from its button, after saying whose it is, and waits to be saved', async ($, on) => {
  const { calls } = engine(on, { ...withCatalog, 'plugin install': { code: 0, out: {} } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'monitoring')
  expect(Boolean(await ui.find({ text: /@sentry\/node is in package.json/ }))).toBe(true)
  await ui.press({ key: 'look-sentry' })
  for (const text of [/github.com\/getsentry\/x/, /abc123/, /42k installs/, /about 300 tokens/, /pp-suite has not read it/]) expect(Boolean(await ui.find({ text }))).toBe(true)
  expect(calls.some(c => c[0] === 'claude')).toBe(false)
  await ui.press({ key: 'who-project' })
  await ui.press({ key: 'install' })
  expect(calls.find(c => c[0] === 'claude')).toEqual(['claude', 'plugin', 'install', 'sentry@claude-plugins-official', '--scope', 'project'])
  expect(Boolean(await ui.find({ text: /sentry is installed/ }))).toBe(true)
  expect(Boolean(await ui.find({ text: /1 change not saved/ }))).toBe(true)
  expect(calls.some(c => c.includes('--apply'))).toBe(false)
  await ui.unmount()
})

test('an install that fails adds nothing and says what to type', async ($, on) => {
  engine(on, { ...withCatalog, 'plugin install': { code: 1, err: 'it runs a command that a person has to accept' } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'code')
  await ui.press({ key: 'add-tool:lean-code' })
  await ui.press({ key: 'plugin-wall' })
  await ui.press({ key: 'install' })
  expect(Boolean(await ui.find({ text: /a person has to accept.*claude plugin install wall@claude-plugins-official --scope local/ }))).toBe(true)
  await ui.press({ key: 'install-back' })
  await ui.press({ key: 'tool-back' })
  expect(Boolean(await ui.find({ text: /Everything is saved/ }))).toBe(true)
  await ui.unmount()
})

test('a standard takes the rule of the person, or waits for something', async ($, on) => {
  const { calls } = engine(on, { 'settings --preview': { code: 0, out: { changes: [], kept: [], relabelled: [], warnings: [] } } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'monitoring')
  await ui.select({ key: 'set-observability', value: 'later' })
  await ui.select({ key: 'wait-observability', value: 'later:infra_component' })
  await ui.press({ key: 'review' })
  expect(calls.filter(c => c.includes('--preview')).at(-1)?.[3]).toBe('{"set":{"observability":"later:infra_component"}}')
  await ui.press({ key: 'back' })
  await ui.select({ key: 'set-observability', value: 'custom' })
  await ui.input({ key: 'field-observability', text: 'Follow our guide' })
  await ui.press({ key: 'review' })
  expect(calls.filter(c => c.includes('--preview')).at(-1)?.[3]).toBe('{"set":{"observability":"custom:Follow our guide"}}')
  await ui.unmount()
})

test('in VS Code what is chosen is an orange box, since a button there loses the color of its words', async ($, on) => {
  engine(on)
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  expect(Boolean(await ui.find({ key: 'profile-basic' }))).toBe(false)
  expect(Boolean(await ui.find({ text: /✓ Basic/ }))).toBe(true)
  await ui.press({ key: 'profile-strict' })
  expect(Boolean(await ui.find({ key: 'profile-basic' }))).toBe(true)
  await ui.unmount()
})

test('instructions are written in the panel, for the project or for the person, and saved with the rest', async ($, on) => {
  const { calls, filled, opened } = engine(on, {
    'settings --preview': { code: 0, out: { changes: [{ id: 'instructions:tests', title: 'Tests: instructions', fromLabel: "pp-suite's", toLabel: "This project's", text: 'Written in x.' }], kept: [], relabelled: [], warnings: [] } },
    'settings --apply': { code: 0, out: { changes: [{}], left: [] } },
    'practices tests': { code: 0, out: { text: 'Watch it fail first.' } },
  })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await area(ui, 'tests')
  await ui.press({ key: 'write-instructions:tests' })
  // without it, what a person types in a terminal goes to the chat
  expect(opened.at(-1)).toContain('"focus":true')
  await ui.press({ key: 'ours' })
  expect(Boolean(await ui.find({ text: /Watch it fail first/ }))).toBe(true)
  await ui.press({ key: 'place-personal' })
  await ui.input({ key: 'field-text-personal', text: 'Mine.', kind: 'change' })
  await ui.press({ key: 'place-project' })
  await ui.input({ key: 'field-text-project', text: 'Given/When/Then.\nNo mocks.', kind: 'change' })
  await ui.press({ key: 'place-personal' })
  expect(Boolean(await ui.find({ text: /This project has its own/ }))).toBe(true)
  await ui.press({ key: 'text-clear' })
  await ui.press({ key: 'text-done' })
  expect(Boolean(await ui.find({ text: /1 change not saved/ }))).toBe(true)
  await ui.press({ key: 'review' })
  await ui.press({ key: 'save' })
  expect(calls.find(c => c.includes('--apply'))?.[3]).toBe('{"instructions":{"tests":{"project":"Given/When/Then.\\nNo mocks."}}}')
  expect(filled).toEqual([])
  await ui.unmount()
})

test('the map is opened from Work, and a failure is said', async ($, on) => {
  const { calls } = engine(on, { 'map --open': { code: 1, err: 'no map' } })
  await open($)
  const ui = await $.ui.mount(pane('dock', 'vscode'))
  await ui.press({ key: 'tab-work' })
  await ui.press({ key: 'open-map' })
  expect(calls.at(-1)?.slice(1)).toEqual(['map', '--open', '--page-only'])
  expect(Boolean(await ui.find({ text: /no map/ }))).toBe(true)
  await ui.unmount()
})
