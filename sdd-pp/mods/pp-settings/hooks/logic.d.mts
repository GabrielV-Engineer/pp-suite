// The types of logic.mjs, which is plain JavaScript so that Node can test it without a build.
import type { Data, Draft, Found, Have, Limits, Place, Row, Section, Settings, Tool } from '../types'

export type Shown = Row & { changed: boolean; was: string; yours: boolean }
export const EMPTY: Draft
export const NO_LIMITS: Limits
export const TABS: { id: string; title: string }[]
export function shown(settings: Settings, draft: Draft, id: string): Shown
export function rowsOf(settings: Settings, draft: Draft, section: string): Shown[]
export function choiceOf(row: Row): string
export function startOf(settings: Settings, id: string, choice: string): string
export const SOURCES_MOST: number
export function commandsIn(text: string): string[]
export function sourceProblem(text: string): string | null
export function addSource(settings: Settings, draft: Draft, id: string, text: string): Draft
export function removeSource(settings: Settings, draft: Draft, id: string, command: string): Draft
export const MANY_TOOLS: number
export function chosenOf(settings: Settings, draft: Draft, id: string): Tool[]
export function notNeeded(settings: Settings, draft: Draft, id: string): Draft
export function addTool(settings: Settings, draft: Draft, id: string, tool: Tool): Draft
export function removeTool(settings: Settings, draft: Draft, id: string, tool: Tool): Draft
export function haveFor(settings: Settings, draft: Draft, id: string, by: { find: string; scope: 'role' | 'all' }): { tools: Have[]; total: number }
export function isHere(settings: Settings, tool: Tool): boolean
export function foundFor(settings: Settings, draft: Draft, id: string): Found[]
export function handProblem(tool: Tool): string | null
export function installsWords(n: number | undefined): string
export function choose(settings: Settings, draft: Draft, id: string, value: string): Draft
export function chooseProfile(settings: Settings, draft: Draft, profile: string): Draft
export function giveBack(draft: Draft, id: string): Draft
export function giveAllBack(draft: Draft): Draft
export function leadsOf(settings: Settings, draft: Draft): 'you' | 'auto'
export function startAuto(settings: Settings, draft: Draft): Draft
export function leaveAuto(draft: Draft): Draft
export function toggle(settings: Settings, draft: Draft, id: string): Draft
export function autoProblem(settings: Settings, draft: Draft): string | null
export function limitProblem(kind: keyof Limits, text: string): string | null
export function draftProblem(settings: Settings, draft: Draft): string | null
export function limitsChanged(settings: Settings, saved: Limits, draft: Draft): boolean
export function changesOf(settings: Settings, draft: Draft): object | null
export function countChanges(settings: Settings, draft: Draft, savedLimits: Limits): number
export function waiting(settings: Settings, draft: Draft, savedLimits: Limits): { title: string; from: string; to: string }[]
export function asksToClose(settings: Settings | null, draft: Draft, savedLimits: Limits, screen: string): boolean
export function plural(n: number, one: string): string
export function summary(settings: Settings, draft: Draft): { title: string; label: string }[]
export function areasOf(settings: Settings): { used: Section[]; rest: Section[] }
export function areaLine(settings: Settings, draft: Draft, area: string): string
export function titleOf(settings: Settings, section: string): string
export function writtenOf(settings: Settings, draft: Draft, id: string, place: Place): string
export function write(settings: Settings, draft: Draft, id: string, place: Place, text: string): Draft
export function profileWords(settings: Settings, draft: Draft): string
export function reached(limits: Limits, at: { list: string; windows: Data['windows']; spent: number }): { key: string; words: string } | null
export function spentMore(before: number, last: number | null, now: number): number
