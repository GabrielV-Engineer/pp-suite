// The settings panel of pp-suite, opened with /pp-settings (docs/settings-plan.md in pp-suite). It draws what `ppc settings --json` says and
// saves with `ppc settings --apply`: no rule about a setting lives here. `ppc init` copies this folder into a project; do not edit it there.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { Catalog, Data, Draft, Limits, Place, Plugin, Row, Settings, Tool, Tried, View, Watch } from '../types'
import type { Shown } from './logic.mjs'
import {
  addSource, addTool, areaLine, areasOf, asksToClose, autoProblem, changesOf, choiceOf, choose, chooseProfile, commandsIn, countChanges, draftProblem, EMPTY, foundFor, giveAllBack, giveBack, handProblem, haveFor, installsWords,
  isHere, leadsOf, leaveAuto, limitProblem, limitsChanged, MANY_TOOLS, NO_LIMITS, notNeeded, plural, profileWords, reached, removeSource, removeTool, rowsOf, shown, SOURCES_MOST, sourceProblem, spentMore, startAuto, startOf, summary, TABS, titleOf,
  toggle, waiting, write, writtenOf,
} from './logic.mjs'

/** How wide a list is, in characters: the longest choice fits, and every list of a tab ends at the same place. */
const SELECT = 26
/** The orange of Claude Code's own buttons: white text reads on it in a dark and in a light theme. */
const ORANGE = '#c6613f'
const ID = 'pp-settings'
const TITLE = 'pp-suite settings'
const HAND: View['hand'] = { kind: 'skill', name: '', access: 'read-only', access_reason: '', isGiven: false }
const VIEW: View = { tab: 'overview', screen: 'main', area: null, place: 'project', ours: null, choosing: null, find: '', scope: 'role', catalog: null, hand: HAND, installing: null, who: 'local', typed: '', sign: '', tried: null, fits: false, editing: null, busy: false, note: null, isBad: false, left: [], preview: null }
// A chat keeps these values when the panel is updated: change the shape's number whenever a type changes, or the old value breaks the drawing.
const draft = atom({ plugin: 'pp-settings', key: 'draft' } as const, EMPTY as Draft, { shape: 'settings-draft-4' })
const view = atom({ plugin: 'pp-settings', key: 'view' } as const, VIEW, { shape: 'settings-view-6' })
const data = atom({ plugin: 'pp-settings', key: 'data' } as const, { settings: null, problem: null, error: '', limits: NO_LIMITS, windows: [] } as Data, { shape: 'settings-data-5' })
const watch = atom({ plugin: 'pp-settings', key: 'watch' } as const, { cwd: '', main: null, list: null, lastCost: null } as Watch, { shape: 'settings-watch-1' })

type Ran = { code: number; out: string; err: string }

/** Run ppc in the project. VS Code opened from the desktop may not have the folder where `ppc init --shim` puts it. */
async function ppc($: EngineInterface, args: string[], timeoutMs = 60000): Promise<Ran | null> {
  const { cwd } = await read($, watch)
  const init = { timeoutMs, ...(cwd ? { cwd } : {}) }
  const ran = await $.process.run(['ppc', ...args], init)
    .catch(() => $.process.run(['sh', '-c', 'exec "$HOME/.local/bin/ppc" "$@"', 'ppc', ...args], init))
    .catch(() => null)
  return !ran || ran.exitCode === 127 ? null : { code: ran.exitCode, out: ran.stdout, err: ran.stderr.trim() }
}

/** The main folder of the project: the folder of a slice has the same list, so it has the same limits. */
async function mainOf($: EngineInterface): Promise<string> {
  const known = await read($, watch)
  if (known.main) return known.main
  const ran = await ppc($, ['delegate', '--json'])
  if (ran?.code !== 0) return known.cwd
  const { folder } = JSON.parse(ran.out) as { folder?: string }
  await update($, watch, w => ({ ...w, main: folder ?? w.cwd }))
  return folder ?? known.cwd
}

const keyOf = (kind: string, folder: string) => `${kind}:${folder}`

async function limitsOf($: EngineInterface): Promise<Limits> {
  const kept = (await $.store.get(keyOf('limits', await mainOf($)))) as Partial<Limits> | undefined
  return { ...NO_LIMITS, ...(kept ?? {}) }
}

/** Read everything again. The draft stays. */
async function load($: EngineInterface) {
  const ran = await ppc($, ['settings', '--json'])
  const limits = await limitsOf($)
  const windows = await $.session.usage().then(u => [...u.rateLimits], () => [])
  let settings: Settings | null = null
  let error = ran?.err ?? ''
  if (ran?.code === 0) {
    try {
      settings = JSON.parse(ran.out) as Settings
    } catch {
      error = 'ppc answered something that is not the settings. Update pp-suite: ppc init --apply --update'
    }
  }
  await update($, data, () => ({ settings, problem: settings ? null : ran ? 'failed' : 'missing', error, limits, windows }))
}

/** Leave a command in the prompt for the person to send. What they were writing is never replaced. */
async function toChat($: EngineInterface, text: string, before = '') {
  const box = await $.prompt.read().catch(() => ({ text: '', cursor: 0 }))
  const isFree = !box.text.trim()
  const done = isFree ? await $.prompt.fill({ text }).catch(() => null) : null
  const note = done?.isFilled ? `${before}${text} is in your prompt. Press Enter there to send it.` : `${before}Send this in the chat: ${text}`
  await update($, view, v => ({ ...v, note, isBad: false }))
}

/** Show the field of a setting and give it the keyboard: in a terminal, what a person types next would go to the chat otherwise. */
async function startEditing($: EngineInterface, id: string) {
  await update($, view, v => ({ ...v, editing: id }))
  await typeIn($, `field-${id}`)
}
async function typeIn($: EngineInterface, key: string) {
  await $.ui.open({ id: ID, title: TITLE, focus: true }).catch(() => null)
  await $.ui.focus({ requestId: ID, key }).catch(() => null)
}

/** Open the screen that adds a tool to a role, with the keyboard in its search. */
async function chooseTool($: EngineInterface, id: string) {
  await update($, view, v => ({ ...v, screen: 'tool' as const, choosing: id, find: '', scope: 'role' as const, catalog: null, editing: null, note: null, left: [] }))
  await typeIn($, 'field-find')
  await lookInCatalog($)
}

/** Say of a tool what the list does not: its name and kind, or what an MCP server may do. The field that is shown gets the keyboard. */
async function byHand($: EngineInterface, part: Partial<View['hand']>, field?: 'field-name' | 'field-why') {
  await update($, view, v => ({ ...v, screen: 'hand' as const, hand: { ...v.hand, ...part }, note: null, left: [] }))
  if (field) await typeIn($, field)
}

/** Look for the words in the official catalog. An answer to words that the person changed meanwhile is left out. */
async function lookInCatalog($: EngineInterface) {
  const { choosing, find, scope } = await read($, view)
  if (!choosing) return
  const ran = await ppc($, ['tools', '--catalog', ...(scope === 'role' ? ['--for', choosing.slice('tool:'.length)] : []), ...(find.trim() ? ['--search', find.trim()] : []), '--json'])
  const catalog = ran?.code === 0 ? (JSON.parse(ran.out) as Catalog) : null
  await update($, view, v => (v.choosing === choosing && v.find === find && v.scope === scope ? { ...v, catalog } : v))
}

async function search($: EngineInterface, part: { find?: string; scope?: View['scope'] }) {
  await update($, view, v => ({ ...v, ...part }))
  await lookInCatalog($)
}

/** Put the command of a tool in the field, for the person to fill in what is theirs. */
async function writeSource($: EngineInterface, typed: string, sign: string) {
  await update($, view, v => ({ ...v, typed, sign, tried: null, note: null }))
  await typeIn($, 'field-source')
}

/** Run a command once, because the person pressed the button, and say what it reads. */
async function trySource($: EngineInterface, command: string) {
  if ((await read($, view)).busy) return
  await update($, view, v => ({ ...v, busy: true, note: null, tried: null }))
  const ran = await ppc($, ['settings', '--try', command, '--json'], 400000)
  const said = ran?.code === 0 ? (JSON.parse(ran.out) as Omit<Tried, 'command'>) : { works: false, why: ran?.err || 'ppc could not be run.' }
  await update($, view, v => ({ ...v, busy: false, tried: { command, ...said } }))
}

const installArgs = (plugin: Plugin, who: View['who']) => ['plugin', 'install', `${plugin.name}@claude-plugins-official`, '--scope', who]

/** Install a plugin of the official catalog: only from the button that a person presses, after they saw whose it is. Nothing is accepted for them. */
async function install($: EngineInterface) {
  const { installing, choosing, who, busy } = await read($, view)
  if (!installing || !choosing || busy) return
  await update($, view, v => ({ ...v, busy: true, note: null }))
  const { cwd } = await read($, watch)
  const args = installArgs(installing, who)
  const init = { timeoutMs: 180000, ...(cwd ? { cwd } : {}) }
  const ran = await $.process.run(['claude', ...args], init)
    .catch(() => $.process.run(['sh', '-c', 'exec "$HOME/.local/bin/claude" "$@"', 'claude', ...args], init))
    .catch(() => null)
  if (ran?.exitCode !== 0) {
    const why = ran && ran.exitCode !== 127 ? (ran.stderr.trim() || ran.stdout.trim()).slice(-400) : 'Claude Code was not found from here.'
    return void (await update($, view, v => ({ ...v, busy: false, note: `It was not installed. ${why} In a terminal: claude ${args.join(' ')}`, isBad: true })))
  }
  await load($)
  const { settings } = await read($, data)
  if (settings) await update($, draft, now => addTool(settings, now, choosing, { kind: 'plugin', name: installing.name }))
  await update($, view, v => ({ ...v, busy: false, screen: 'main' as const, choosing: null, installing: null, note: `${installing.name} is installed. Save to keep it here.`, isBad: false, left: ['Open a new chat, or type /reload-plugins, so that Claude can use it. If it needs you to sign in, /mcp asks you.'] }))
}

/** Open the instructions of an area, in the place whose text is followed: the person's own only when the project has none. */
async function openInstructions($: EngineInterface, id: string, place: Place) {
  await update($, view, v => ({ ...v, screen: 'instructions' as const, choosing: id, place, ours: null, editing: null, note: null, left: [] }))
  await typeIn($, `field-text-${place}`)
}

/** pp-suite's own instructions for an area, read when somebody asks for them. */
async function showOurs($: EngineInterface, id: string) {
  const ran = await ppc($, ['practices', id.slice('instructions:'.length), '--default', '--json'])
  const text = ran?.code === 0 ? (JSON.parse(ran.out) as { text: string }).text : null
  await update($, view, v => ({ ...v, ours: text, ...(text === null ? { note: ran?.err || 'ppc could not be run.', isBad: true } : {}) }))
}

async function openMap($: EngineInterface) {
  await update($, view, v => ({ ...v, busy: true, note: 'Drawing the map...', isBad: false }))
  const ran = await ppc($, ['map', '--open', '--page-only'])
  const isGood = ran?.code === 0
  const note = !isGood ? ran?.err || 'ppc could not be run.' : ran.out.includes('(opened in the browser)') ? 'The map is open in your browser.' : 'The map is drawn: floorplan/index.html'
  await update($, view, v => ({ ...v, busy: false, note, isBad: !isGood }))
}

async function review($: EngineInterface) {
  const [d, { settings }] = [await read($, draft), await read($, data)]
  if (!settings) return
  const problem = draftProblem(settings, d)
  if (problem) return void (await update($, view, v => ({ ...v, note: problem, isBad: true })))
  const changes = changesOf(settings, d)
  await update($, view, v => ({ ...v, busy: true, note: null, left: [] }))
  const ran = changes ? await ppc($, ['settings', '--preview', JSON.stringify(changes), '--json']) : null
  const isGood = !changes || ran?.code === 0
  await update($, view, v => ({
    ...v,
    busy: false,
    editing: null,
    ...(isGood
      ? { screen: 'review' as const, preview: ran ? JSON.parse(ran.out) : { changes: [], kept: [], relabelled: [], warnings: [] } }
      : { note: ran?.err || 'ppc could not be run.', isBad: true }),
  }))
}

async function save($: EngineInterface) {
  const [d, { settings, limits }, v] = [await read($, draft), await read($, data), await read($, view)]
  if (!settings || v.busy) return
  const planned = v.preview?.design?.planned.map(x => x.id) ?? []
  if (d.auto && planned.length && !v.fits) {
    return void (await update($, view, now => ({ ...now, note: 'Auto starts only slices that fit the design. Say that they still fit, or take the change to the design out.', isBad: true })))
  }
  const asked = changesOf(settings, d)
  const changes = asked && { ...asked, ...(planned.length && v.fits ? { reread: planned } : {}) }
  await update($, view, now => ({ ...now, busy: true, note: null }))
  const ran = changes ? await ppc($, ['settings', '--apply', JSON.stringify(changes), '--seen', settings.seen, '--json']) : null
  if (changes && ran?.code !== 0) {
    const isOld = ran?.code === 3
    if (isOld) await load($)
    const note = isOld ? 'Something changed in another chat, so nothing was saved. Your changes are still here: review them again.' : ran?.err || 'ppc could not be run. Nothing was saved.'
    await update($, view, now => ({ ...now, busy: false, note, isBad: true, ...(isOld ? { screen: 'main' as const } : {}) }))
    return
  }
  if (d.limits && limitsChanged(settings, limits, d)) await $.store.set(keyOf('limits', await mainOf($)), d.limits)
  const done = ran ? (JSON.parse(ran.out) as { changes: unknown[]; left?: string[] }) : { changes: [] }
  const count = done.changes.length + (d.auto ? 1 : 0) + (limitsChanged(settings, limits, d) ? 1 : 0)
  // read first: what was saved stays on the screen while the draft is emptied
  await load($)
  await update($, draft, () => EMPTY as Draft)
  await update($, view, now => ({ ...now, busy: false, screen: 'main' as const, preview: null, fits: false, note: count ? `Saved ${plural(count, 'change')}.` : 'The profile is saved.', isBad: false, left: done.left ?? [] }))
  if (d.auto) await toChat($, '/pp', `Saved ${plural(count, 'change')}. `)
}

async function stopAuto($: EngineInterface) {
  const ran = await ppc($, ['delegate', '--off'])
  await load($)
  const isGood = ran?.code === 0
  await update($, view, v => ({ ...v, note: isGood ? 'Stopped. You are asked before each slice again.' : ran?.err || 'ppc could not be run.', isBad: !isGood }))
}

/** Pause the list when a limit of the person is reached: the slice under way is finished, and no other starts. */
async function guardLimits($: EngineInterface, windows: Data['windows'], cost: number | null) {
  const limits = await limitsOf($)
  if (!Object.values(limits).some(Boolean)) return
  const ran = await ppc($, ['delegate', '--json'])
  if (ran?.code !== 0) return
  const now = JSON.parse(ran.out) as { state: string; id?: string }
  const before = await read($, watch)
  const main = await mainOf($)
  const list = now.id && now.state !== 'off' && now.state !== 'ended' ? now.id : null
  if (!list) return void (await update($, watch, w => ({ ...w, list: null, lastCost: cost })))
  const key = keyOf('spent', main)
  const kept = (await $.store.get(key)) as { list: string; spent: number } | undefined
  const spent = spentMore(kept?.list === list ? kept.spent : 0, before.list === list || kept?.list === list ? before.lastCost : cost, cost ?? before.lastCost ?? 0)
  await $.store.set(key, { list, spent })
  await update($, watch, w => ({ ...w, list, lastCost: cost ?? w.lastCost }))
  const hit = now.state === 'building' ? reached(limits, { list, windows, spent }) : null
  // a person who said to go on is not stopped again by the same window
  if (!hit || (await $.store.get(keyOf('paused', main))) === hit.key) return
  const done = await ppc($, ['delegate', '--pause'])
  if (done?.code !== 0) return
  await $.store.set(keyOf('paused', main), hit.key)
  $.ui.toast(`pp-suite: Auto pauses after this slice. ${hit.words}.`)
  if ((await read($, data)).settings) await load($)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await update($, watch, w => ({ ...w, cwd: e.cwd, main: null }))
    await $.command.register({ name: 'pp-settings', description: 'See and change every setting of pp-suite in this project', immediate: true })
    return next(e)
  })

  on('command.run', { command: 'pp-settings' }, async $ => {
    await update($, view, v => ({ ...VIEW, tab: v.tab }))
    const opened = await $.ui.open({ id: ID, title: TITLE })
    await load($)
    return { text: opened.isPlaced ? 'Settings opened.' : 'The panel cannot be shown here. In a terminal: ppc settings' }
  })

  // another chat, or this one, may have changed a setting
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if ((await read($, data)).settings) await load($)
    return done
  })

  on('session.measure', async ($, e, next) => {
    const done = await next(e)
    await guardLimits($, [...e.rateLimits], e.cost?.usd ?? null)
    return done
  })

  // closing with changes that are not saved asks first; closing again from that question goes, and the changes wait in the chat
  on('ui.close', async ($, e, next) => {
    if (e.id !== ID || e.origin.kind !== 'person') return next(e)
    const [d, v, { settings, limits }] = [await read($, draft), await read($, view), await read($, data)]
    if (!asksToClose(settings, d, limits, v.screen)) {
      await update($, view, now => ({ ...VIEW, tab: now.tab }))
      return next(e)
    }
    await update($, view, now => ({ ...now, screen: 'leave' as const, editing: null, note: null }))
    return { value: undefined }
  })

  on('ui.render', { component: 'Pane', requestId: ID }, async ($, e) => {
    const { Box, Text, Button, Select, Input, Progress } = $.ui.resolve(e)
    const [d, v, { settings: s, problem, error, limits, windows }] = [await read($, draft), await read($, view), await read($, data)]
    const isCompact = e.props.placement === 'inline'
    const go = (part: Partial<View>) => () => update($, view, now => ({ ...now, note: null, left: [], editing: null, ...part }))
    const edit = (change: (now: Draft) => unknown) => () => update($, draft, now => change(now) as Draft)

    if (!s || s.noDesign) {
      return (
        <Box flexDirection="column" gap={1}>
          {s?.noDesign ? <Text>This project has no design yet. The settings are decided after it.</Text>
            : problem === 'missing' ? <Text>ppc was not found. Install it from the project with: node {'<pp-suite>'}/tools/ppc/bin/ppc.mjs init --shim --apply</Text>
            : problem === 'failed' ? <Text color="error">{error || 'ppc could not read the settings.'}</Text>
            : <Text dimColor>Reading the settings...</Text>}
          <Box flexDirection="row" gap={1}>
            {s?.noDesign && <Button key="design" onPress={() => toChat($, '/pp-design')}>Start the design</Button>}
            {(s || problem) && <Button key="again" onPress={() => load($)}>Look again</Button>}
          </Box>
          {v.note && <Text>{v.note}</Text>}
        </Box>
      )
    }

    const isFixed = Boolean(s.readOnly)
    const count = countChanges(s, d, limits)
    const leads = leadsOf(s, d)
    const isRunning = s.leads.value === 'auto'

    // ── pieces ──
    // VS Code draws the words of a button and drops their color, and gives a primary button the color of the theme. So there, what is chosen
    // is an orange box (it does nothing when pressed anyway), and the button that goes on has an orange frame.
    const isTerminal = e.surface === 'terminal'
    const strong = (text: string) => <Text color="claude" bold>{text}</Text>
    const chosen = (key: string, text: string, onPress: () => unknown) => (isTerminal
      ? <Button key={key} onPress={async () => void (await onPress())}>{strong(text)}</Button>
      : <Box backgroundColor={ORANGE} paddingX={1}><Text color="#ffffff" bold>{text}</Text></Box>)
    const onward = (key: string, text: string, onPress: () => unknown) => (isTerminal
      ? <Button key={key} onPress={async () => void (await onPress())}>{strong(text)}</Button>
      : <Box backgroundColor={ORANGE} paddingX={0.3}><Button key={key} onPress={async () => void (await onPress())}>{text}</Button></Box>)
    const pick = (key: string, label: string, isOn: boolean, onPress: () => unknown) => (
      isOn ? chosen(key, `✓ ${label}`, onPress) : <Button key={key} onPress={async () => void (await onPress())}>{label}</Button>
    )
    const line = (title: RenderChildren, control: RenderChildren, about?: RenderChildren) => (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" columnGap={2}>{title}{control}</Box>
        {!isCompact && about}
      </Box>
    )
    const stack = (title: string, buttons: RenderChildren, about: RenderChildren) => (isCompact ? line(<Text>{title}</Text>, buttons) : (
      <Box flexDirection="column"><Text bold>{title}</Text>{buttons}{about}</Box>
    ))
    const heading = (text: string) => <Text bold dimColor>{text}</Text>
    const about = (row: Shown) => (
      <Box flexDirection="column">
        {row.text !== '' && <Text dimColor>{row.text}</Text>}
        {row.locked && <Text dimColor>{row.locked}</Text>}
        {row.changed && <Text color="claude">Was {row.was}</Text>}
        {row.suggested && !row.changed && <Text color="suggestion">Suggested: {row.suggested.label}. {row.suggested.why}.</Text>}
      </Box>
    )
    const name = (row: Shown) => (
      <Text bold={!isCompact}>{row.changed ? '● ' : ''}{row.title}{row.yours && s.profile && s.profiles[s.profile]?.values[row.id] ? <Text color="suggestion"> yours</Text> : ''}</Text>
    )
    const field = (id: string, value: string, placeholder: string, set: (text: string) => unknown) => (
      <Input key={`field-${id}`} value={value} placeholder={`such as ${placeholder}`} submitLabel="keep" autoFocus
        onInput={async text => void (await set(text))}
        onSubmit={async text => { await set(text); await update($, view, now => ({ ...now, editing: null })) }} />
    )
    const changeButton = (id: string, label: string) => (
      <Box flexDirection="row" gap={1} alignItems="center"><Text>{label}</Text><Button key={`change-${id}`} onPress={() => startEditing($, id)}>Change</Button></Box>
    )
    const control = (row: Row) => {
      if (isFixed) return <Text>{row.label}</Text>
      if (row.locked) return <Text>{row.label}</Text>
      if (row.kind === 'area') return <Button key={`go-${row.id}`} onPress={go({ area: row.area ?? null })}>{`Open ${titleOf(s, row.area ?? '')}`}</Button>
      if (row.kind === 'source') {
        return <Box flexDirection="row" gap={1} alignItems="center"><Text>{row.label}</Text><Button key={`source-${row.id}`} onPress={go({ screen: 'source', choosing: row.id, typed: '', sign: '', tried: null })}>{row.value ? 'Change' : 'Set up'}</Button></Box>
      }
      if (row.kind === 'instructions') {
        const place = row.value === 'personal' ? 'personal' as const : 'project' as const
        return <Box flexDirection="row" gap={1} alignItems="center"><Text>{row.label}</Text><Button key={`write-${row.id}`} onPress={() => openInstructions($, row.id, place)}>{row.value === 'default' ? 'Write yours' : 'Edit'}</Button></Box>
      }
      if (row.kind === 'tool') return null
      if (row.kind === 'text') return v.editing === row.id ? field(row.id, d.set[row.id] ?? row.value, row.placeholder ?? '', text => edit(now => choose(s, now, row.id, text))()) : changeButton(row.id, row.label)
      const options = row.options ?? []
      if (['parallel', 'opens'].includes(row.id)) return <Box flexDirection="row" gap={1}>{options.map(o => pick(`${row.id}-${o.value}`, o.label, o.value === row.value, edit(now => choose(s, now, row.id, o.value))))}</Box>
      return (
        <Box width={SELECT} flexShrink={0}>
          <Select key={`set-${row.id}`} value={choiceOf(row)} options={options.map(o => ({ value: o.value, label: o.label }))} onSelect={async value => {
            await edit(now => choose(s, now, row.id, startOf(s, row.id, value)))()
            if (value === 'custom') await startEditing($, row.id)
          }} />
        </Box>
      )
    }
    /** What a choice asks besides itself: the person's own rule, or what a standard waits for. */
    const more = (row: Shown) => {
      if (isFixed || row.kind !== 'choice') return []
      if (choiceOf(row) === 'custom' && row.options?.some(o => o.value === 'custom')) {
        const rule = row.value.slice('custom:'.length)
        return [v.editing === row.id || !rule ? field(row.id, rule, 'Follow the guide of our team', text => edit(now => choose(s, now, row.id, `custom:${text}`))())
          : <Box flexDirection="row" justifyContent="flex-end"><Button key={`change-${row.id}`} onPress={() => startEditing($, row.id)}>Change the rule</Button></Box>]
      }
      if (row.later && row.value.startsWith('later:')) {
        return [<Select key={`wait-${row.id}`} value={row.value} options={row.later.map(w => ({ value: `later:${w.value}`, label: w.label }))} onSelect={async value => void (await edit(now => choose(s, now, row.id, value))())} />]
      }
      return []
    }
    const typeOf = (tool: Tool) => (isHere(s, tool) ? s.have.find(t => t.kind === tool.kind && t.name === tool.name)?.type ?? '' : 'Not on this computer')
    /** A role: its tools, each with a way out, and what the project already uses. */
    const toolRow = (row: Shown) => {
      const tools = row.tools ?? []
      const isOpen = !tools.length && ['undecided', 'later'].includes(row.value)
      const buttons = isFixed ? <Text>{row.label}</Text> : (
        <Box flexDirection="row" gap={1} alignItems="center">
          {!tools.length && !isOpen && <Text dimColor>{row.label}</Text>}
          {isOpen && row.asked && <Button key={`none-${row.id}`} dimColor onPress={edit(now => notNeeded(s, now, row.id))}>Not needed</Button>}
          {tools.length < s.mostTools && <Button key={`add-${row.id}`} onPress={() => chooseTool($, row.id)}>Add a tool</Button>}
        </Box>
      )
      return (
        <Box flexDirection="column">
          {line(name(row), buttons, <Text dimColor>{row.text}</Text>)}
          {!isFixed && tools.map(t => line(
            <Text>{'  '}<Text color="claude">✓</Text> {t.name} <Text dimColor>{typeOf(t)}{t.access === 'read-write' ? ', may change things' : t.access ? ', read only' : ''}</Text></Text>,
            <Button key={`remove-${row.id}-${t.kind}:${t.name}`} dimColor onPress={edit(now => removeTool(s, now, row.id, t))}>Remove</Button>,
          ))}
          {row.changed && !isCompact && <Text color="claude">Was {row.was}</Text>}
          {tools.length >= MANY_TOOLS && !isCompact && <Text color="warning">They are many: with more to choose from, Claude takes the wrong one more often.</Text>}
          {!isFixed && !isCompact && foundFor(s, d, row.id).map(f => line(<Text color="suggestion">Suggested: {f.plugin.name}. {f.proof}.</Text>, <Button key={`look-${f.plugin.name}`} onPress={() => offer(row.id, f.plugin)}>{isHere(s, { kind: 'plugin', name: f.plugin.name }) ? 'Add' : 'See it'}</Button>))}
        </Box>
      )
    }
    /** Add a plugin that is on this computer, or show what it is before installing it. */
    const offer = async (id: string, plugin: Plugin) => {
      const isMine = isHere(s, { kind: 'plugin', name: plugin.name })
      if (isMine) await edit(now => addTool(s, now, id, { kind: 'plugin', name: plugin.name }))()
      await go(isMine ? { screen: 'main', choosing: null } : { screen: 'install', choosing: id, installing: plugin, who: 'local' })()
    }
    const rows = (section: string) => {
      let group: string | undefined
      return rowsOf(s, d, section).flatMap(row => {
        const head = row.group !== group && row.group && !isCompact ? [heading(row.group)] : []
        group = row.group
        const drawn = row.kind === 'tool' ? toolRow(row) : ['parallel', 'opens'].includes(row.id) ? stack(row.title, control(row), about(row)) : line(name(row), control(row), about(row))
        return [...head, drawn, ...more(row)]
      })
    }

    const profile = d.profile ?? s.profile
    const profiles = stack('Profile', isFixed ? <Text>{profile ? s.profiles[profile]?.label : 'No profile yet'}</Text> : (
      <Box flexDirection="row" gap={1} flexWrap="wrap">{Object.entries(s.profiles).map(([id, p]) => pick(`profile-${id}`, p.label, id === profile, edit(now => chooseProfile(s, now, id))))}</Box>
    ), <Text dimColor>{profileWords(s, d)}</Text>)
    const who = stack('Who leads', isFixed ? <Text>{leads === 'auto' ? 'Auto' : 'You'}</Text> : (
      <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
        {pick('leads-you', 'You', leads === 'you', async () => (isRunning ? stopAuto($) : edit(leaveAuto)()))}
        {pick('leads-auto', 'Auto', leads === 'auto', async () => {
          if (leads === 'auto') return
          await edit(now => startAuto(s, now))()
          await update($, view, now => ({ ...now, tab: 'work', area: null, note: null }))
        })}
        <Text dimColor>Software Factory</Text>
      </Box>
    ), <Text dimColor>{leads === 'auto' ? 'Builds the slices you choose, one after another. It still asks about design changes, and never deploys.' : 'You approve each slice before it is built. Software Factory is not available yet.'}</Text>)

    const limitRow = (kind: keyof Limits, title: string, text: string) => {
      const value = (d.limits ?? limits)[kind]
      const set = (next: string) => edit(now => ({ ...now, limits: { ...(now.limits ?? limits), [kind]: next } }))()
      const label = value === '' ? 'Off' : kind === 'usd' ? `$${value}` : `${value}%`
      const bad = limitProblem(kind, value)
      return line(<Text bold={!isCompact}>{title}</Text>, v.editing === kind ? field(kind, value, kind === 'usd' ? '10' : '80', set) : changeButton(kind, label),
        <Box flexDirection="column"><Text dimColor>{text}</Text>{bad && <Text color="error">{bad}</Text>}</Box>)
    }
    const windowWords = (kind: string) => {
      const now = windows.find(w => w.kind === kind)
      return now ? `Your plan: ${Math.round(now.percentUsed)}% used.` : 'Your plan shows here after Claude answers once.'
    }
    const auto = leads === 'auto' && !isFixed ? [
      isRunning
        ? line(<Text bold={!isCompact}>{s.leads.done} of {s.leads.total} slices built</Text>, <Button key="stop-auto" onPress={() => stopAuto($)}>Stop</Button>, (
          <Box flexDirection="column"><Progress label="Slices built" value={s.leads.done ?? 0} max={s.leads.total ?? 1} /><Text dimColor>{s.leads.line}</Text>{s.leads.why && <Text color="warning">Stopped: {s.leads.why}. /pp asks you whether to go on.</Text>}</Box>
        ))
        : line(<Text bold={!isCompact}>Slices</Text>, (
          <Box flexDirection="row" gap={1} alignItems="center"><Text>{d.auto?.slices.length ? `${d.auto.slices.length} chosen` : 'None yet'}</Text><Button key="choose-slices" onPress={go({ screen: 'slices' })}>Choose slices</Button></Box>
        ), <Text dimColor>{autoProblem(s, d) ?? 'They start after you save.'}</Text>),
      ...(d.auto ? [line(<Text bold={!isCompact}>Pause for me to look</Text>, <Box width={SELECT} flexShrink={0}><Select key="stop-after" value={d.auto.stopAfter} options={[['1', 'After each one'], ['2', 'After every 2'], ['3', 'After every 3'], ['5', 'After every 5'], ['end', 'Only at the end']].map(([value, label]) => ({ value: value as string, label: label as string }))} onSelect={async value => void (await edit(now => ({ ...now, auto: now.auto && { ...now.auto, stopAfter: value } }))())} /></Box>)] : []),
      ...(isCompact ? [] : [heading('Limits, kept on this computer')]),
      ...(windows.length || d.limits?.five_hour || limits.five_hour ? [limitRow('five_hour', 'Stop at, 5-hour window', windowWords('five_hour'))] : []),
      ...(windows.length || d.limits?.seven_day || limits.seven_day ? [limitRow('seven_day', 'Stop at, week', windowWords('seven_day'))] : []),
      limitRow('usd', 'Most it may spend, in USD', windows.length ? 'With a subscription it is what the use would cost through the API.' : 'If you pay by use. With a subscription, the limits of your plan show here after Claude answers once.'),
      ...(isCompact ? [] : [<Text dimColor>At a limit it finishes the slice and starts no other. It is watched while a chat of this project is open.</Text>]),
    ] : []

    // ── screens ──
    const bar = isFixed ? <Text color="warning">Only shown here. They are changed in the main folder: {s.readOnly}</Text> : count ? (
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
        <Text bold>{plural(count, 'change')} not saved</Text>
        <Box flexDirection="row" gap={1}>
          <Button key="discard" dimColor onPress={async () => { await edit(() => EMPTY)(); await go({})() }}>Discard</Button>
          {onward('review', v.busy ? 'Looking...' : 'Review and save', () => review($))}
        </Box>
      </Box>
    ) : isCompact ? null : <Text dimColor>Everything is saved</Text>
    const notes = v.note || s.problem ? (
      <Box flexDirection="column">
        {v.note && <Text color={v.isBad ? 'error' : 'success'}>{v.note}</Text>}
        {v.left.map(text => <Text dimColor>Left to do: {text}</Text>)}
        {s.problem && <Text color="error">A file cannot be read: {s.problem}</Text>}
      </Box>
    ) : null

    if (v.screen === 'slices' && d.auto && s.auto) {
      const list = d.auto.slices
      const bad = autoProblem(s, d)
      const done = onward('slices-done', 'Done', go({ screen: 'main', tab: 'work' }))
      return (
        <Box flexDirection="column" gap={isCompact ? 0 : 1}>
          <Box flexDirection="row" justifyContent="space-between"><Text bold>{list.length} slices chosen</Text>{done}</Box>
          {bad && <Text color="warning">{bad}</Text>}
          <Box flexDirection="column">{s.auto.slices.map(x => x.why && !list.includes(x.id)
            ? <Text dimColor>{x.id} {x.title}: {x.why}</Text>
            : <Box flexDirection="row" gap={1}><Text color="claude" bold>{list.includes(x.id) ? '✓' : ' '}</Text><Button key={`slice-${x.id}`} dimColor={!list.includes(x.id)} onPress={edit(now => toggle(s, now, x.id))}>{`${x.id} ${x.title}`}</Button></Box>)}</Box>
        </Box>
      )
    }

    if (v.screen === 'leave') {
      const away = async () => { await edit(() => EMPTY)(); await update($, view, now => ({ ...VIEW, tab: now.tab })); await $.ui.close({ id: ID }) }
      return (
        <Box flexDirection="column" gap={isCompact ? 0 : 1}>
          <Text bold>Close without saving?</Text>
          <Text dimColor>{count === 1 ? 'One change is' : `${count} changes are`} not saved.</Text>
          <Box flexDirection="column">{waiting(s, d, limits).map(x => line(<Text>{x.title}</Text>, <Text><Text dimColor strikethrough>{x.from}</Text> → <Text bold>{x.to}</Text></Text>))}</Box>
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
            <Button key="leave-back" dimColor onPress={go({ screen: 'main' })}>Keep editing</Button>
            <Box flexDirection="row" gap={1}>
              <Button key="leave-away" onPress={away}>Close without saving</Button>
              {onward('leave-review', v.busy ? 'Looking...' : 'Review and save', () => review($))}
            </Box>
          </Box>
          {notes}
        </Box>
      )
    }

    const role = ['tool', 'hand', 'install'].includes(v.screen) ? s.settings.find(x => x.id === v.choosing) : undefined
    const roleHead = (title: string, back: string, to: Partial<View>) => (
      <Box flexDirection="row" gap={1} alignItems="center"><Button key="tool-back" onPress={go(to)}>{`‹ ${back}`}</Button><Text bold>{title}</Text></Box>
    )
    if (role && v.screen === 'tool') {
      const isAll = v.scope === 'all'
      const { tools, total } = haveFor(s, d, role.id, v)
      const found = v.find.trim() ? [] : foundFor(s, d, role.id)
      const plugins = (v.catalog?.plugins ?? []).filter(p => !isHere(s, { kind: 'plugin', name: p.name }) && !found.some(f => f.plugin.name === p.name))
      const known = role.known && !isHere(s, role.known) && !plugins.some(p => p.name === role.known?.name) && !v.find.trim() ? role.known : undefined
      const one = (key: string, title: string, type: string, words: string, action: string, onPress: () => unknown) => (
        <Box flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" columnGap={2}><Text>{title} <Text dimColor>{type}</Text></Text><Button key={key} onPress={async () => void (await onPress())}>{action}</Button></Box>
          {!isCompact && words !== '' && <Text dimColor wrap="truncate-end">{words}</Text>}
        </Box>
      )
      const take = async (tool: Tool) => {
        if (tool.kind === 'mcp') return byHand($, { ...HAND, kind: 'mcp', name: tool.name, isGiven: true })
        await edit(now => addTool(s, now, role.id, tool))()
        await go({ screen: 'main', choosing: null })()
      }
      return (
        <Box flexDirection="column" gap={isCompact ? 0 : 1}>
          {roleHead(`Add a tool: ${role.title}`, titleOf(s, role.section), { screen: 'main', choosing: null })}
          {!isCompact && <Text dimColor>{role.text}</Text>}
          <Input key="field-find" value={v.find} placeholder="Search by name or what it does" submitLabel="search" autoFocus onInput={async find => search($, { find, ...(find.trim() ? { scope: 'all' as const } : {}) })} onSubmit={async find => search($, { find })} />
          <Box flexDirection="row" justifyContent="space-between" flexWrap="wrap">
            <Box flexDirection="row" gap={1}>{pick('scope-role', 'For this', !isAll, () => search($, { scope: 'role' }))}{pick('scope-all', 'Everything', isAll, () => search($, { scope: 'all' }))}</Box>
            <Button key="by-hand" dimColor onPress={() => byHand($, HAND, 'field-name')}>Write its name</Button>
          </Box>
          {found.length > 0 && heading('For what this project uses')}
          {found.map(f => one(`found-${f.plugin.name}`, f.plugin.name, installsWords(f.plugin.installs), `${f.proof}.`, isHere(s, { kind: 'plugin', name: f.plugin.name }) ? 'Add' : 'See it', () => offer(role.id, f.plugin)))}
          {heading('On this computer')}
          {tools.map(t => one(`tool-${t.kind}:${t.name}`, t.name, t.type, t.text, 'Add', () => take({ kind: t.kind, name: t.name })))}
          {tools.length === 0 && <Text dimColor>{isAll ? 'Nothing with these words.' : 'Nothing that says it is for this. Look in Everything.'}</Text>}
          {total > tools.length && <Text dimColor>And {total - tools.length} more: search to find them.</Text>}
          {heading('In the official catalog of Claude Code')}
          {v.catalog === null && <Text dimColor>Looking...</Text>}
          {v.catalog?.here === false && <Text dimColor>This computer has no copy of it. Type this in the chat: /plugin marketplace add anthropics/claude-plugins-official</Text>}
          {plugins.map(p => one(`plugin-${p.name}`, p.name, installsWords(p.installs), p.text, 'See it', () => offer(role.id, p)))}
          {v.catalog?.here && plugins.length === 0 && <Text dimColor>Nothing else there.</Text>}
          {v.catalog && v.catalog.total > v.catalog.plugins.length && <Text dimColor>The {v.catalog.plugins.length} most installed of {v.catalog.total}: search to find the others.</Text>}
          {known && heading('pp-suite read this one')}
          {known && (
            <Box flexDirection="column">
              <Text>{known.name}</Text>
              {known.text !== '' && !isCompact && <Text dimColor>{known.text}</Text>}
              <Text dimColor>It is not in the official catalog, so you install it. In Claude Code:</Text>
              {known.install.map(x => <Text>{x}</Text>)}
            </Box>
          )}
        </Box>
      )
    }
    if (role && v.screen === 'hand') {
      const given = v.hand
      const set = (part: Partial<View['hand']>) => update($, view, now => ({ ...now, hand: { ...now.hand, ...part }, note: null }))
      const add = async () => {
        const { hand } = await read($, view)
        if (handProblem(hand)) return void (await update($, view, now => ({ ...now, note: handProblem(hand), isBad: true })))
        await edit(now => addTool(s, now, role.id, { ...hand, name: hand.name.trim() }))()
        await go({ screen: 'main', choosing: null })()
      }
      const kinds = [['skill', 'Skill'], ['plugin', 'Plugin'], ['mcp', 'MCP server'], ['cli', 'Terminal program']] as const
      return (
        <Box flexDirection="column" gap={isCompact ? 0 : 1}>
          {roleHead(given.isGiven ? `Add ${given.name}` : 'Write its name', 'Tools', { screen: 'tool' })}
          {!given.isGiven && <Box flexDirection="row" gap={1} flexWrap="wrap">{kinds.map(([kind, label]) => pick(`kind-${kind}`, label, given.kind === kind, () => byHand($, { kind }, 'field-name')))}</Box>}
          {!given.isGiven && <Input key="field-name" value={given.name} placeholder="such as linear" submitLabel="add" autoFocus onInput={async name => void (await set({ name }))} onSubmit={async name => { await set({ name }); await add() }} />}
          {given.kind === 'mcp' && stack('What may it do?', <Box flexDirection="row" gap={1} flexWrap="wrap">{pick('access-read', 'Only read', given.access === 'read-only', () => set({ access: 'read-only' }))}{pick('access-write', 'Also change things', given.access === 'read-write', () => byHand($, { access: 'read-write' }, 'field-why'))}</Box>,
            <Text dimColor>{given.access === 'read-only' ? 'Claude is told not to change anything with it. What the server itself allows is set in the server.' : 'It may write, delete or send. Say why it is needed: it is kept with your name.'}</Text>)}
          {given.kind === 'mcp' && given.access === 'read-write' && <Input key="field-why" value={given.access_reason ?? ''} placeholder="such as: it creates the issues of the sprint" submitLabel="add" autoFocus onInput={async why => void (await set({ access_reason: why }))} onSubmit={async why => { await set({ access_reason: why }); await add() }} />}
          {notes}
          <Box flexDirection="row" justifyContent="flex-end">{onward('hand-add', 'Add', add)}</Box>
        </Box>
      )
    }
    if (role && v.screen === 'install' && v.installing) {
      const p = v.installing
      const fact = (title: string, value: string) => (value ? line(<Text dimColor>{title}</Text>, <Text>{value}</Text>) : null)
      return (
        <Box flexDirection="column" gap={isCompact ? 0 : 1}>
          {roleHead(`Install ${p.name}?`, 'Tools', { screen: 'tool', installing: null })}
          <Text>{p.text}</Text>
          <Box flexDirection="column">{fact('Made by', p.by || 'It does not say')}{fact('Comes from', p.from)}{fact('Version', p.version)}{fact('Popularity', installsWords(p.installs))}{fact('Adds to every chat', p.tokens === undefined ? '' : `about ${p.tokens} tokens`)}</Box>
          {stack('For', <Box flexDirection="row" gap={1} flexWrap="wrap">{pick('who-local', 'Me, in this project', v.who === 'local', () => update($, view, now => ({ ...now, who: 'local' as const })))}{pick('who-project', 'Everyone in this project', v.who === 'project', () => update($, view, now => ({ ...now, who: 'project' as const })))}</Box>,
            <Text dimColor>{v.who === 'local' ? 'On this computer. Nobody else gets it.' : 'It is written in the settings of the project, in git, and Claude Code offers it to the others.'}</Text>)}
          <Text color="warning">It is a program written by others and it runs as you. {role.known?.name === p.name ? 'pp-suite read one version of it, and not this one for sure' : 'pp-suite has not read it'}{p.from ? `: you can, at ${p.from}` : ''}.</Text>
          {notes}
          <Box flexDirection="row" justifyContent="space-between"><Button key="install-back" dimColor onPress={go({ screen: 'tool', installing: null })}>Back</Button>{onward('install', v.busy ? 'Installing...' : 'Install it', () => install($))}</Box>
          {!isCompact && <Text dimColor>It is installed now, and it is added to {role.title} when you save.</Text>}
        </Box>
      )
    }

    const from = v.screen === 'source' ? s.settings.find(x => x.id === v.choosing) : undefined
    if (from) {
      const commands = commandsIn(shown(s, d, from.id).value)
      const back = { screen: 'main' as const, choosing: null }
      const add = async () => {
        const { typed } = await read($, view)
        const problem = sourceProblem(typed)
        if (problem) return void (await update($, view, now => ({ ...now, note: problem, isBad: true })))
        await edit(now => addSource(s, now, from.id, typed))()
        await update($, view, now => ({ ...now, typed: '', sign: '', note: null }))
      }
      const test = async (command: string) => {
        const problem = sourceProblem(command)
        await (problem ? update($, view, now => ({ ...now, note: problem, isBad: true })) : trySource($, command))
      }
      const t = v.tried
      const result = (command: string) => (t?.command !== command ? null : t.works ? (
        <Box flexDirection="column">
          <Text color="success">It works: {t.total ? `${t.total} now.` : `no ${from.id} now.`}</Text>
          {t.first?.map(x => <Text dimColor>{x}</Text>)}
          {t.blind?.map(x => <Text color="warning">{x}</Text>)}
        </Box>
      ) : <Text color="error">{t.why}</Text>)
      return (
        <Box flexDirection="column" gap={isCompact ? 0 : 1}>
          {roleHead(from.title, titleOf(s, from.section), back)}
          {!isCompact && <Text dimColor>{from.text}</Text>}
          {commands.map((c, i) => (
            <Box flexDirection="column">
              <Text>{c}</Text>
              <Box flexDirection="row" gap={1}><Button key={`try-${i}`} onPress={() => test(c)}>{v.busy ? 'Trying...' : 'Try it'}</Button><Button key={`drop-${i}`} dimColor onPress={edit(now => removeSource(s, now, from.id, c))}>Remove</Button></Box>
              {result(c)}
            </Box>
          ))}
          {commands.length < SOURCES_MOST && (
            <Box flexDirection="column" gap={isCompact ? 0 : 1}>
              {heading(commands.length ? 'Add another' : 'Choose your tool, or write a command')}
              <Box flexDirection="row" gap={1} flexWrap="wrap">{from.recipes?.map(x => <Button key={`recipe-${x.name}`} onPress={() => writeSource($, x.command, x.sign)}>{x.used ? `${x.name}, used here` : x.name}</Button>)}</Box>
              <Input key="field-source" value={v.typed} placeholder="such as npm run --silent errors" submitLabel="add" autoFocus onInput={async typed => void (await update($, view, now => ({ ...now, typed, tried: null, sign: typed.split(' ')[0] === now.typed.split(' ')[0] ? now.sign : '' })))} onSubmit={async typed => { await update($, view, now => ({ ...now, typed })); await add() }} />
              {v.sign !== '' && <Box flexDirection="column"><Text dimColor>{v.sign}</Text><Text dimColor>You do that in a terminal: pp-suite keeps no key.</Text></Box>}
              {result(v.typed)}
              {notes}
              <Box flexDirection="row" justifyContent="space-between"><Button key="try-typed" onPress={() => test(v.typed)}>{v.busy ? 'Trying...' : 'Try it'}</Button>{onward('source-add', 'Add', add)}</Box>
            </Box>
          )}
          {!isCompact && <Text dimColor>Try it runs the command now, on this computer. It has to be one that only reads.</Text>}
          {commands.length > 0 && <Box flexDirection="row" justifyContent="flex-end"><Button key="source-done" onPress={go(back)}>Done</Button></Box>}
        </Box>
      )
    }

    const text = v.screen === 'instructions' ? s.settings.find(x => x.id === v.choosing) : undefined
    if (text) {
      const now = shown(s, d, text.id)
      const written = writtenOf(s, d, text.id, v.place)
      const put = (next: string) => edit(x => write(s, x, text.id, v.place, next))()
      const back = go({ screen: 'main', choosing: null, ours: null })
      const isUnder = v.place === 'personal' && writtenOf(s, d, text.id, 'project').trim() !== ''
      return (
        <Box flexDirection="column" gap={isCompact ? 0 : 1}>
          <Box flexDirection="row" gap={1} alignItems="center"><Button key="text-back" onPress={back}>{`‹ ${titleOf(s, text.section)}`}</Button><Text bold>{text.title}</Text></Box>
          {!isCompact && <Text dimColor>{text.text} Say it as you would to somebody new on the team. {text.hasDefault ? "Claude follows it instead of pp-suite's." : 'pp-suite has none of its own here.'}</Text>}
          <Box flexDirection="column">
            <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center"><Text bold={!isCompact}>For</Text>{pick('place-project', 'This project', v.place === 'project', () => openInstructions($, text.id, 'project'))}{pick('place-personal', 'Me, in every project', v.place === 'personal', () => openInstructions($, text.id, 'personal'))}</Box>
            {!isCompact && <Text dimColor>{v.place === 'project' ? 'In git, for everyone who works here.' : 'On this computer only.'}</Text>}
            {isUnder && <Text color="warning">This project has its own, and those are the ones followed here.</Text>}
          </Box>
          {isFixed ? <Text>{written || 'Nothing written.'}</Text> : (
            <Input key={`field-text-${v.place}`} value={written} placeholder={`such as: ${text.placeholder ?? ''}`} rows={isCompact ? 4 : 10} submitLabel="keep" autoFocus
              onInput={async next => void (await put(next))} onSubmit={async next => { await put(next); await back() }} />
          )}
          {!isCompact && <Text dimColor>It cannot change whether tests are required, the cycle or what you approve.</Text>}
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
            <Box flexDirection="row" gap={1}>
              {text.hasDefault && <Button key="ours" dimColor onPress={() => (v.ours === null ? showOurs($, text.id) : go({ ours: null })())}>{v.ours === null ? "See pp-suite's" : "Hide pp-suite's"}</Button>}
              {!isFixed && written.trim() !== '' && <Button key="text-clear" dimColor onPress={() => put('')}>Take mine out</Button>}
            </Box>
            {now.changed ? onward('text-done', 'Keep', back) : null}
          </Box>
          {v.ours !== null && heading("pp-suite's")}
          {v.ours !== null && <Text>{v.ours}</Text>}
          {v.ours !== null && !isFixed && written.trim() === '' && <Button key="text-start" onPress={async () => { await put(v.ours ?? ''); await go({ ours: null })() }}>Start from it</Button>}
          {notes}
        </Box>
      )
    }

    if (v.screen === 'review' && v.preview) {
      const p = v.preview
      const n = p.changes.length + (d.auto ? 1 : 0) + (limitsChanged(s, limits, d) ? 1 : 0)
      const isNothing = !n && !p.relabelled.length
      const actions = (
        <Box flexDirection="row" justifyContent="space-between">
          <Button key="back" dimColor onPress={go({ screen: 'main', preview: null, fits: false })}>Back</Button>
          {!isNothing && onward('save', v.busy ? 'Saving...' : n ? `Save ${plural(n, 'change')}` : 'Save the profile', () => save($))}
        </Box>
      )
      const again = (change: (now: Draft) => unknown) => async () => { await edit(change)(); await review($) }
      return (
        <Box flexDirection="column" gap={isCompact ? 0 : 1}>
          {isCompact && actions}
          <Box flexDirection="column"><Text bold>{d.profile ? `Change to ${s.profiles[d.profile]?.label}?` : 'Save these changes?'}</Text><Text dimColor>{isNothing ? 'It would change nothing: you chose each of these yourself. Use the profile\'s where you want it.' : 'Nothing changes until you save.'}</Text></Box>
          {notes}
          {p.changes.map(c => line(<Text bold={!isCompact}>{c.title}</Text>, <Text><Text dimColor strikethrough>{c.fromLabel}</Text> → <Text bold>{c.toLabel}</Text></Text>, c.text ? <Text dimColor>{c.text}</Text> : undefined))}
          {d.auto && line(<Text bold={!isCompact}>Auto</Text>, <Text bold>{d.auto.slices.length} slices</Text>, (
            <Box flexDirection="column">{d.auto.slices.map((id, i) => <Text dimColor>{i + 1}. {s.auto?.slices.find(x => x.id === id)?.title} ({id})</Text>)}<Text dimColor>They start without another approval. It still asks about design changes, and never deploys.</Text></Box>
          ))}
          {limitsChanged(s, limits, d) && d.limits && line(<Text bold={!isCompact}>Limits of Auto</Text>, <Text bold>{[d.limits.five_hour && `${d.limits.five_hour}% of 5 h`, d.limits.seven_day && `${d.limits.seven_day}% of the week`, d.limits.usd && `$${d.limits.usd}`].filter(Boolean).join(', ') || 'None'}</Text>)}
          {p.design && !isCompact && heading('Part of the design')}
          {p.design && <Text dimColor>Saving accepts it. It is recorded as a change request{p.design.commits ? ', in a commit of its own' : ''}.</Text>}
          {p.design && p.design.planned.length > 0 && line(<Text bold={!isCompact}>{plural(p.design.planned.length, 'planned slice')}</Text>, (
            <Box flexDirection="row" gap={1} flexWrap="wrap">{pick('fits', 'They still fit', v.fits, () => update($, view, now => ({ ...now, fits: true, note: null })))}{pick('fits-later', 'Ask me later', !v.fits, () => update($, view, now => ({ ...now, fits: false, note: null })))}</Box>
          ), (
            <Box flexDirection="column">{p.design.planned.map(x => <Text dimColor>{x.id} {x.title}</Text>)}<Text dimColor>{v.fits ? 'You say that their plan is still right with this change.' : 'You are asked whether their plan is still right before they start.'}</Text></Box>
          ))}
          {p.kept.length > 0 && heading('Kept, you chose it')}
          {p.kept.map(k => line(<Text>{k.title}</Text>, k.value === k.profileValue ? <Text>{k.label}</Text> : (
            <Box flexDirection="row" gap={1} alignItems="center"><Text>{k.label}</Text><Button key={`use-${k.id}`} onPress={again(now => giveBack(now, k.id))}>{`Use ${k.profileLabel}`}</Button></Box>
          )))}
          {p.kept.length > 1 && <Button key="use-all" onPress={again(giveAllBack)}>{"Use the profile's for all"}</Button>}
          {p.suggested && !isCompact && heading('Also suggested')}
          {p.suggested && line(<Text>{p.suggested.title}</Text>, <Box flexDirection="row" gap={1} alignItems="center"><Text>{p.suggested.label}</Text><Button key="suggested" onPress={again(now => p.suggested && choose(s, now, p.suggested.id, p.suggested.value))}>Add it</Button></Box>, <Text dimColor>{p.suggested.toLabel}. {p.suggested.text}</Text>)}
          {p.warnings.map(w => <Text color="warning">{w}</Text>)}
          {d.profile && !isCompact && <Text dimColor>Not part of a profile: tools, commands, limits, CI and mutation testing.</Text>}
          {!isCompact && actions}
        </Box>
      )
    }

    const tabs = (
      <Box flexDirection="row" gap={1} flexWrap="wrap">{TABS.map(t => t.id === v.tab ? chosen(`tab-${t.id}`, t.title, go({ tab: t.id, area: null })) : <Button key={`tab-${t.id}`} dimColor onPress={go({ tab: t.id, area: null })}>{t.title}</Button>)}</Box>
    )
    const overview = [
      profiles, who,
      ...(s.needs.length && !isCompact ? [heading('Needs you')] : []),
      ...s.needs.map(x => line(<Text>{isCompact ? `Needs you: ${x.title}` : x.title}</Text>, <Button key={`open-${x.id}`} onPress={go(x.section === 'work' ? { tab: 'work', area: null } : { tab: 'areas', area: x.section })}>Open</Button>, <Text dimColor>{x.text}</Text>)),
      ...(isCompact ? [] : [heading('Now')]),
      <Box flexDirection="column">{summary(s, d).map(x => line(<Text dimColor={!isCompact}>{x.title}</Text>, <Text>{x.label}</Text>))}</Box>,
    ]
    const { used, rest } = areasOf(s)
    const openArea = (id: string) => go({ area: id })
    const areaRow = (x: { id: string; title: string }) => line(<Text bold>{x.title}</Text>, <Button key={`area-${x.id}`} onPress={openArea(x.id)}>Open</Button>, <Text dimColor>{areaLine(s, d, x.id)}</Text>)
    const areas = isCompact
      ? [<Box flexDirection="row" gap={1} flexWrap="wrap">{[...used, ...rest].map(x => <Button key={`area-${x.id}`} dimColor={!x.used} onPress={openArea(x.id)}>{x.title}</Button>)}</Box>]
      : [<Text dimColor>What each subject must meet, how Claude does it and what it uses.</Text>, ...used.map(areaRow), ...(rest.length ? [heading('Not in this design yet'), ...rest.map(areaRow)] : [])]
    const area = (id: string) => [
      <Box flexDirection="row" gap={1} alignItems="center"><Button key="areas-back" onPress={go({ area: null })}>‹ Areas</Button><Text bold>{titleOf(s, id)}</Text></Box>,
      ...rows(id),
    ]
    const map = s.settings.find(x => x.id === 'map')?.value === 'on' ? [<Box flexDirection="row"><Button key="open-map" onPress={() => openMap($)}>Open the map</Button></Box>] : []
    const body = v.tab === 'overview' ? overview : v.tab === 'work' ? [who, ...auto, ...rows('work'), ...map] : v.area ? area(v.area) : areas
    return (
      <Box flexDirection="column" gap={isCompact ? 0 : 1}>
        {tabs}
        {isCompact && bar}
        {notes}
        {body}
        {!isCompact && bar}
      </Box>
    )
  })
}
