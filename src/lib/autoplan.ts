import type { FocusSession, Task } from '../db'
import { addDays, localDateOf } from './date'
import { fromMinutes, SNAP, toMinutes } from './time'

/*
 * „Intelligente“ Hilfen ohne KI – reine Regeln, laufen auf dem Gerät, kostenlos, keine Daten gehen raus.
 *  - Tag automatisch planen: offene Aufgaben in die freien Lücken zwischen Blöcken und Kalenderterminen legen
 *  - Frosch-Vorschlag: die Aufgabe, die du am meisten vor dir herschiebst
 *  - Realistische Dauer: wie lange deine Aufgaben laut Fokuszeit wirklich brauchen
 *  - Muster: wann du am meisten schaffst
 */

/** Frühester Beginn für automatisch geplante Blöcke */
export const PLAN_DAY_FROM = 8 * 60
/** Spätestes Ende privat / Arbeit */
export const PLAN_DAY_UNTIL = 21 * 60
export const PLAN_WORK_UNTIL = 18 * 60
/** Luft zwischen zwei Blöcken */
export const PLAN_GAP = 15
export const DEFAULT_TASK_MINUTES = 60

const roundUp = (m: number) => Math.ceil(m / SNAP) * SNAP
const roundTo = (m: number) => Math.round(m / SNAP) * SNAP

export interface Busy {
  start: string
  end: string
}

export interface PlanProposal {
  taskId: string
  title: string
  start: string
  end: string
}

export interface DayPlan {
  proposals: PlanProposal[]
  /** passt heute nicht mehr hinein */
  leftOver: Task[]
  /** Summe der vorgeschlagenen Minuten */
  minutes: number
}

/** Reihenfolge: Frosch, dann Wichtigkeit, dann am längsten überfällig, dann oft verschoben */
export function planOrder(a: Task, b: Task, today: string): number {
  if ((a.frog === today) !== (b.frog === today)) return a.frog === today ? -1 : 1
  if (a.priority !== b.priority) return a.priority - b.priority
  const ad = a.dueDate ?? '9999-12-31'
  const bd = b.dueDate ?? '9999-12-31'
  if (ad !== bd) return ad.localeCompare(bd)
  return (b.postponed ?? 0) - (a.postponed ?? 0) || a.createdAt.localeCompare(b.createdAt)
}

/**
 * Legt die Aufgaben der Reihe nach in die erste freie Lücke ab `fromMin`.
 * Arbeitsaufgaben (💼) nur bis 18 Uhr, private bis 21 Uhr. Zwischen Blöcken bleiben 15 Min. Luft.
 */
export function planDay(opts: {
  tasks: Task[]
  busy: Busy[]
  today: string
  fromMin: number
  /** Dauer je Aufgabe in Minuten (Standard: 60) */
  minutesFor?: (t: Task) => number
}): DayPlan {
  const { today } = opts
  const minutesFor = opts.minutesFor ?? (() => DEFAULT_TASK_MINUTES)
  const busy = opts.busy.map((b) => [toMinutes(b.start), toMinutes(b.end)] as [number, number])
  const start = roundUp(Math.max(PLAN_DAY_FROM, opts.fromMin))
  const proposals: PlanProposal[] = []
  const leftOver: Task[] = []
  let minutes = 0

  for (const t of [...opts.tasks].sort((a, b) => planOrder(a, b, today))) {
    const dur = Math.max(SNAP, roundTo(minutesFor(t)))
    const until = t.area === 'arbeit' ? PLAN_WORK_UNTIL : PLAN_DAY_UNTIL
    const slot = freeSlot(busy, start, dur, until)
    if (slot === null) {
      leftOver.push(t)
      continue
    }
    busy.push([slot, slot + dur])
    proposals.push({ taskId: t.id, title: t.title, start: fromMinutes(slot), end: fromMinutes(slot + dur) })
    minutes += dur
  }
  proposals.sort((a, b) => a.start.localeCompare(b.start))
  return { proposals, leftOver, minutes }
}

/** Erste Lücke ab `from` mit `dur` Minuten (plus Luft zu den Nachbarn), Ende spätestens `until` */
export function freeSlot(busy: [number, number][], from: number, dur: number, until: number): number | null {
  let t = from
  const sorted = [...busy].sort((a, b) => a[0] - b[0])
  for (const [s, e] of sorted) {
    if (e + PLAN_GAP <= t) continue
    if (s - PLAN_GAP >= t + dur) break
    t = Math.max(t, roundUp(e + PLAN_GAP))
  }
  return t + dur <= until ? t : null
}

/** Median (für robuste Durchschnitte – Ausreißer zählen kaum) */
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface Durations {
  /** typische Fokuszeit einer erledigten Aufgabe (Minuten, auf 15 gerundet), nach Bereich */
  privat?: number
  arbeit?: number
  /** Anzahl ausgewerteter Aufgaben */
  samples: number
}

/** Mindestens so viele erledigte Aufgaben mit Fokuszeit, bevor wir der Statistik trauen */
export const MIN_SAMPLES = 3

/**
 * Wie lange brauchen deine Aufgaben wirklich? Gesamte Fokuszeit je erledigter Aufgabe
 * (letzte 60 Tage), Median je Bereich, gerundet auf 15 Min., zwischen 15 Min. und 3 Std.
 */
export function typicalDurations(tasks: Task[], sessions: Pick<FocusSession, 'taskId' | 'minutes'>[], today: string): Durations {
  const since = addDays(today, -60)
  const perTask = new Map<string, number>()
  for (const s of sessions) if (s.taskId) perTask.set(s.taskId, (perTask.get(s.taskId) ?? 0) + s.minutes)
  const by: Record<'privat' | 'arbeit', number[]> = { privat: [], arbeit: [] }
  for (const t of tasks) {
    const m = perTask.get(t.id)
    if (!t.done || !m || !t.doneAt || localDateOf(t.doneAt) < since) continue
    by[t.area === 'arbeit' ? 'arbeit' : 'privat'].push(m)
  }
  const pick = (xs: number[]) => (xs.length >= MIN_SAMPLES ? Math.min(180, Math.max(SNAP, roundTo(median(xs)))) : undefined)
  const all = [...by.privat, ...by.arbeit]
  const overall = pick(all)
  return { privat: pick(by.privat) ?? overall, arbeit: pick(by.arbeit) ?? overall, samples: all.length }
}

/** Dauer für den Autoplaner: typische Dauer des Bereichs, abzüglich schon investierter Zeit (mind. 30 Min.) */
export function estimateMinutes(t: Task, d: Durations, invested = 0): number {
  const typical = (t.area === 'arbeit' ? d.arbeit : d.privat) ?? DEFAULT_TASK_MINUTES
  if (invested <= 0) return typical
  return Math.max(30, roundTo(typical - invested))
}

/** Durchschnittliche Fokuszeit an Tagen mit Fokus (letzte 14 Tage, ohne heute) – deine echte Tageskapazität */
export function typicalFocusPerDay(sessions: Pick<FocusSession, 'date' | 'minutes'>[], today: string): number | null {
  const since = addDays(today, -14)
  const per = new Map<string, number>()
  for (const s of sessions) if (s.date >= since && s.date < today) per.set(s.date, (per.get(s.date) ?? 0) + s.minutes)
  if (per.size < MIN_SAMPLES) return null
  return Math.round([...per.values()].reduce((a, b) => a + b, 0) / per.size)
}

/**
 * 🐸 Frosch-Vorschlag: oft verschoben, lange überfällig, wichtig – das ist meist die Aufgabe, die man meidet.
 * Punkte: verschoben ×3, Tage überfällig ×2 (max. 14), Priorität hoch +3 / mittel +1.
 */
export function frogScore(t: Task, today: string): number {
  const overdue = t.dueDate && t.dueDate < today ? Math.min(14, daysBetween(t.dueDate, today)) : 0
  return (t.postponed ?? 0) * 3 + overdue * 2 + (t.priority === 1 ? 3 : t.priority === 2 ? 1 : 0)
}

export function suggestFrog(tasks: Task[], today: string): Task | undefined {
  let best: Task | undefined
  // Erst ab 3 Punkten (verschoben, überfällig oder wichtig) – sonst gibt es keinen „Frosch“
  let bestScore = 2
  for (const t of tasks) {
    if (t.done || t.someday) continue
    const s = frogScore(t, today)
    if (s > bestScore) {
      best = t
      bestScore = s
    }
  }
  return best
}

/** Kurze Begründung für den Frosch-Vorschlag */
export function frogReason(t: Task, today: string): string {
  const parts: string[] = []
  if ((t.postponed ?? 0) >= 1) parts.push(`${t.postponed}× verschoben`)
  if (t.dueDate && t.dueDate < today) {
    const d = daysBetween(t.dueDate, today)
    parts.push(`${d} ${d === 1 ? 'Tag' : 'Tage'} überfällig`)
  }
  if (t.priority === 1) parts.push('wichtig')
  return parts.join(' · ')
}

export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

// ── Muster ───────────────────────────────────────────────────────────────

export const DAYTIMES = [
  { key: 'morgen', label: 'Morgens', range: '6–12 Uhr', from: 0, to: 12 },
  { key: 'mittag', label: 'Mittags', range: '12–15 Uhr', from: 12, to: 15 },
  { key: 'nachmittag', label: 'Nachmittags', range: '15–18 Uhr', from: 15, to: 18 },
  { key: 'abend', label: 'Abends', range: 'ab 18 Uhr', from: 18, to: 24 },
] as const

export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

export interface Patterns {
  /** Fokusminuten je Tageszeit (Reihenfolge wie DAYTIMES) */
  byDaytime: number[]
  /** Fokusminuten je Wochentag (Mo … So) */
  byWeekday: number[]
  /** Erledigte Aufgaben je Wochentag */
  doneByWeekday: number[]
  /** Fokusminuten gesamt */
  focusTotal: number
  /** Offene Aufgaben, die am häufigsten verschoben wurden */
  pushedAround: Task[]
  /** Anzahl Tage im Zeitraum */
  days: number
  /** an wie vielen Tagen es Fokuszeit gab */
  focusDays: number
}

/** Muster der letzten `days` Tage (bis gestern + heute) */
export function patterns(tasks: Task[], sessions: Pick<FocusSession, 'date' | 'minutes' | 'doneAt'>[], today: string, days = 28): Patterns {
  const since = addDays(today, -(days - 1))
  const byDaytime = DAYTIMES.map(() => 0)
  const byWeekday = WEEKDAYS.map(() => 0)
  const doneByWeekday = WEEKDAYS.map(() => 0)
  let focusTotal = 0
  const dates = new Set<string>()
  for (const s of sessions) {
    if (s.date < since || s.date > today) continue
    dates.add(s.date)
    // Mitte der Sitzung bestimmt die Tageszeit
    const mid = new Date(new Date(s.doneAt).getTime() - (s.minutes / 2) * 60_000).getHours()
    const i = DAYTIMES.findIndex((d) => mid >= d.from && mid < d.to)
    byDaytime[i === -1 ? 0 : i] += s.minutes
    byWeekday[weekdayOf(s.date)] += s.minutes
    focusTotal += s.minutes
  }
  for (const t of tasks) {
    if (!t.done || !t.doneAt) continue
    const d = localDateOf(t.doneAt)
    if (d >= since && d <= today) doneByWeekday[weekdayOf(d)]++
  }
  const pushedAround = tasks
    .filter((t) => !t.done && (t.postponed ?? 0) >= 2)
    .sort((a, b) => (b.postponed ?? 0) - (a.postponed ?? 0))
    .slice(0, 3)
  return { byDaytime, byWeekday, doneByWeekday, focusTotal, pushedAround, days, focusDays: dates.size }
}

/** 0 = Montag … 6 = Sonntag */
export function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return (new Date(y, m - 1, d).getDay() + 6) % 7
}

/** Index des größten Werts, oder -1 wenn alles 0 ist */
export function argMax(xs: number[]): number {
  let best = -1
  let max = 0
  xs.forEach((x, i) => {
    if (x > max) {
      max = x
      best = i
    }
  })
  return best
}
