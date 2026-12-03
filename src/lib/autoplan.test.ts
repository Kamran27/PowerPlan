import { describe, expect, it } from 'vitest'
import type { Task } from '../db'
import { estimateMinutes, freeSlot, frogScore, patterns, planDay, suggestFrog, typicalDurations, typicalFocusPerDay } from './autoplan'

const today = '2026-12-03'
let n = 0
function task(p: Partial<Task> = {}): Task {
  n++
  return { id: `t${n}`, title: `Aufgabe ${n}`, priority: 2, done: false, createdAt: `2026-11-0${(n % 9) + 1}T10:00:00Z`, dueDate: today, ...p }
}

describe('planDay', () => {
  it('legt Aufgaben in Lücken zwischen Terminen, mit 15 Min. Luft', () => {
    const a = task({ priority: 1 })
    const b = task()
    const plan = planDay({ tasks: [b, a], busy: [{ start: '09:00', end: '10:00' }], today, fromMin: 8 * 60 })
    // 08:00–09:00 passt nicht (Luft zu 09:00) → wichtigste Aufgabe 10:15, nächste 11:30
    expect(plan.proposals).toEqual([
      { taskId: a.id, title: a.title, start: '10:15', end: '11:15' },
      { taskId: b.id, title: b.title, start: '11:30', end: '12:30' },
    ])
    expect(plan.minutes).toBe(120)
  })

  it('nutzt eine frühe Lücke, wenn sie groß genug ist', () => {
    const a = task()
    const plan = planDay({ tasks: [a], busy: [{ start: '09:30', end: '10:00' }], today, fromMin: 7 * 60, minutesFor: () => 60 })
    expect(plan.proposals[0].start).toBe('08:00')
  })

  it('Frosch zuerst, Arbeit nur bis 18 Uhr, Rest landet in leftOver', () => {
    const frog = task({ priority: 3, frog: today })
    const work = task({ priority: 1, area: 'arbeit' })
    const plan = planDay({ tasks: [work, frog], busy: [], today, fromMin: 16 * 60 + 40, minutesFor: () => 60 })
    expect(plan.proposals.map((p) => p.taskId)).toEqual([frog.id])
    expect(plan.proposals[0].start).toBe('16:45')
    expect(plan.leftOver.map((t) => t.id)).toEqual([work.id])
  })

  it('beginnt frühestens um 8 Uhr und rundet auf 15 Min.', () => {
    expect(planDay({ tasks: [task()], busy: [], today, fromMin: 6 * 60 }).proposals[0].start).toBe('08:00')
    expect(planDay({ tasks: [task()], busy: [], today, fromMin: 10 * 60 + 7 }).proposals[0].start).toBe('10:15')
  })
})

describe('freeSlot', () => {
  it('überspringt überlappende Blöcke', () => {
    expect(freeSlot([[600, 660], [650, 720]], 600, 30, 1260)).toBe(735)
    expect(freeSlot([], 1230, 60, 1260)).toBeNull()
  })
})

describe('Dauer & Kapazität', () => {
  const done = (minutes: number, area?: Task['area']) => {
    const t = task({ done: true, doneAt: '2026-12-01T10:00:00Z', area })
    return { t, s: { taskId: t.id, minutes } }
  }
  it('typische Dauer = Median der Fokuszeit, je Bereich', () => {
    const rows = [done(20), done(40), done(45), done(300), done(90, 'arbeit')]
    const d = typicalDurations(
      rows.map((r) => r.t),
      rows.map((r) => r.s),
      today,
    )
    // privat: Median von 20,40,45,300 = 42,5 → 45; Arbeit zu wenig Daten → gesamt (45)
    expect(d).toEqual({ privat: 45, arbeit: 45, samples: 5 })
  })
  it('ohne genug Daten: Standard 60, investierte Zeit wird abgezogen', () => {
    const d = typicalDurations([], [], today)
    expect(estimateMinutes(task(), d)).toBe(60)
    expect(estimateMinutes(task(), d, 20)).toBe(45)
    expect(estimateMinutes(task(), d, 55)).toBe(30)
  })
  it('Fokus pro Tag: Schnitt der Tage mit Fokus, ohne heute', () => {
    const s = (date: string, minutes: number) => ({ date, minutes })
    expect(typicalFocusPerDay([s('2026-12-01', 60), s('2026-11-30', 120)], today)).toBeNull()
    expect(typicalFocusPerDay([s('2026-12-01', 60), s('2026-12-01', 60), s('2026-11-30', 60), s('2026-11-29', 180), s(today, 500)], today)).toBe(120)
  })
})

describe('Frosch-Vorschlag', () => {
  it('bevorzugt oft verschobene und überfällige Aufgaben', () => {
    const a = task({ priority: 1 })
    const b = task({ postponed: 2 })
    const c = task({ dueDate: '2026-11-30' })
    expect(frogScore(a, today)).toBe(3)
    expect(frogScore(b, today)).toBe(7)
    expect(frogScore(c, today)).toBe(7)
    expect(suggestFrog([a, b, c], today)?.id).toBe(b.id)
    expect(suggestFrog([task({ priority: 3 }), task()], today)).toBeUndefined()
  })
})

describe('Muster', () => {
  it('zählt Fokus nach Tageszeit und Wochentag', () => {
    // 2026-12-01 ist ein Dienstag; Sitzung 09:00–10:00 Ortszeit (Berlin)
    const p = patterns([task({ postponed: 3 })], [{ date: '2026-12-01', minutes: 60, doneAt: '2026-12-01T09:00:00Z' }], today)
    expect(p.byDaytime).toEqual([60, 0, 0, 0])
    expect(p.byWeekday[1]).toBe(60)
    expect(p.pushedAround).toHaveLength(1)
  })
})
