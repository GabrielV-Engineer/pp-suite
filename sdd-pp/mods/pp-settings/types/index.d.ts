export type Option = { value: string; label: string; text: string; type?: string; short?: string }
export type Row = {
  id: string; section: string; group?: string; kind: 'choice' | 'text' | 'tool' | 'chat' | 'instructions'; title: string
  value: string; label: string; text: string; options?: Option[]; source: 'you' | 'profile' | null
  action?: string; chat?: string; placeholder?: string; needs?: string; unit?: string; design?: true; locked?: string
  later?: { value: string; label: string }[]; about?: string; known?: { name: string; type: string; text: string; install: string[] }
  suggested?: { value: string; label: string; why: string }; when?: Record<string, string>
  brief?: string; texts?: { project?: string; personal?: string }; hasDefault?: boolean
}
export type Place = 'project' | 'personal'
export type Section = { id: string; title: string; area?: true; used?: boolean }
/** What `ppc settings --json` prints (tools/ppc/src/settings.mjs). */
export type Settings = {
  noDesign?: true; project: string; readOnly?: string; problem?: string; seen: string; profile: string | null; own: string[]
  profiles: Record<string, { label: string; about: string; values: Record<string, Option> }>
  leads: { value: 'you' | 'auto'; id?: string; state?: string; done?: number; total?: number; line?: string; why?: string }
  auto?: { cannot: string | null; most: number; proposed: string[]; slices: { id: string; title: string; text: string; why?: string }[] }
  sections: Section[]
  needs: { id: string; title: string; section: string; text: string }[]
  settings: Row[]
}
export type Limits = { five_hour: string; seven_day: string; usd: string }
export type Draft = { profile: string | null; all: boolean; use: string[]; set: Record<string, string>; texts: Record<string, { project?: string; personal?: string }>; auto: { slices: string[]; stopAfter: string } | null; limits: Limits | null }
export type Preview = {
  changes: { id: string; title: string; fromLabel: string; toLabel: string; text: string }[]
  relabelled: string[]
  kept: { id: string; title: string; label: string; value: string; profileValue: string; profileLabel: string }[]
  design?: { changes: string[]; planned: { id: string; title: string }[]; commits: boolean }
  suggested?: { id: string; value: string; title: string; label: string; toLabel: string; text: string }
  auto?: { slices: { id: string; title: string }[]; stop_after: number | null }
  warnings: string[]
}
export type View = { tab: string; screen: 'main' | 'review' | 'slices' | 'tool' | 'instructions' | 'leave'; area: string | null; place: Place; ours: string | null; choosing: string | null; find: string; fits: boolean; editing: string | null; busy: boolean; note: string | null; isBad: boolean; left: string[]; preview: Preview | null }
export type Data = { settings: Settings | null; problem: 'missing' | 'failed' | null; error: string; limits: Limits; windows: { kind: string; percentUsed: number; resetsAt?: string }[] }
/** What the watch over the limits remembers of this chat: the cost when it last looked, and the list it was counting for. */
export type Watch = { cwd: string; main: string | null; list: string | null; lastCost: number | null }

declare module 'claude-code' {
  interface PluginState {
    'pp-settings': { draft: Shaped<Draft>; view: Shaped<View>; data: Shaped<Data>; watch: Shaped<Watch> }
  }
}
