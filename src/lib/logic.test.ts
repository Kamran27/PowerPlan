import { describe, expect, it, vi } from 'vitest'

// Die Datenbank (Dexie Cloud) wird für diese reinen Logik-Tests nicht gebraucht
vi.mock('../db', () => ({ db: {} }))
vi.mock('dexie-cloud-addon', () => ({ default: {}, getTiedRealmId: () => 'rlm-test' }))

import type { Task } from '../db'
import { parseQuickInput } from './quickparse'
import { combineIngredients, parseIngredientLine, parseIngredients, scaleQty, splitQty } from './recipes'
import { nextDueDate } from './repeat'
import { buildHistory, guessCategory, suggest } from './shopping'
import { makeRotation, nextInRotation, pointsForMe, visibleForMe } from './spaces'
import { dayStatus, streaks } from './points'
import { subtaskProgress } from './subtasks'

const FRIDAY = '2026-11-13'
const ME = 'ich@example.com'
const ANNA = 'anna.muster@example.com'

describe('Wiederholungen', () => {
  it('springt nach verspätetem Erledigen auf den nächsten regulären Termin', () => {
    expect(nextDueDate('2026-11-10', 'weekly', '2026-11-12')).toBe('2026-11-17')
  })
  it('überspringt das Wochenende bei „werktags“', () => {
    expect(nextDueDate(FRIDAY, 'weekdays', FRIDAY)).toBe('2026-11-16')
  })
  it('begrenzt monatlich auf das Monatsende', () => {
    expect(nextDueDate('2027-01-31', 'monthly', '2027-01-31')).toBe('2027-02-28')
  })
  it('zählt jährlich und zweiwöchentlich richtig', () => {
    expect(nextDueDate(FRIDAY, 'yearly', FRIDAY)).toBe('2027-11-13')
    expect(nextDueDate(FRIDAY, 'biweekly', FRIDAY)).toBe('2026-11-27')
  })
})

describe('Schnelleingabe', () => {
  const p = (s: string) => parseQuickInput(s, FRIDAY, { people: [ME, ANNA], me: ME })

  it.each([
    ['Zahnarzt morgen 15 Uhr', { title: 'Zahnarzt', dueDate: '2026-11-14', start: '15:00' }],
    ['Meeting Fr 9–10:30 !hoch', { title: 'Meeting', dueDate: FRIDAY, start: '09:00', end: '10:30', priority: 1 }],
    ['Müll rausbringen jeden Dienstag @anna', { title: 'Müll rausbringen', dueDate: '2026-11-17', repeat: 'weekly', assignee: ANNA }],
    ['Miete überweisen jeden 1.', { title: 'Miete überweisen', dueDate: '2026-12-01', repeat: 'monthly' }],
    ['Steuer am 24.12. um 9', { title: 'Steuer', dueDate: '2026-12-24', start: '09:00' }],
    ['Sport werktags 7-8 Uhr', { title: 'Sport', repeat: 'weekdays', start: '07:00', end: '08:00' }],
    ['Rechnung bezahlen in 3 Tagen', { title: 'Rechnung bezahlen', dueDate: '2026-11-16' }],
    ['Papa Geburtstag 3.5. jährlich', { title: 'Papa Geburtstag', dueDate: '2027-05-03', repeat: 'yearly' }],
    ['Flug am 2.1.27 6:15', { title: 'Flug', dueDate: '2027-01-02', start: '06:15' }],
    ['Müll jeden Dienstag abwechselnd', { title: 'Müll', repeat: 'weekly', rotate: true }],
  ])('versteht „%s“', (input, expected) => {
    expect(p(input)).toMatchObject(expected)
  })

  it.each(['2-3 Äpfel kaufen', 'so ein Quatsch', 'Brief an Mo schreiben'])('erkennt in „%s“ keine Zeit', (input) => {
    const r = p(input)
    expect(r.start).toBeUndefined()
    if (input !== 'Brief an Mo schreiben') expect(r.found).toBe(false)
  })
})

describe('Rezepte und Mengen', () => {
  it('liest Zutatenzeilen', () => {
    expect(parseIngredientLine('500 g Hackfleisch')).toMatchObject({ qty: '500 g', name: 'Hackfleisch', category: 'fleisch' })
    expect(parseIngredientLine('1 Dose Tomaten')).toMatchObject({ qty: '1 Dose', name: 'Tomaten', category: 'vorrat' })
    expect(parseIngredientLine('Salz')).toMatchObject({ name: 'Salz' })
    expect(parseIngredientLine('   ')).toBeNull()
  })
  it('rechnet Mengen um', () => {
    expect(scaleQty('500 g', 2)).toBe('1 kg')
    expect(scaleQty('500 g', 0.75)).toBe('375 g')
    expect(scaleQty('1 Dose', 1.5)).toBe('2 Dose')
    expect(scaleQty('3-4', 2)).toBe('6–8')
    expect(scaleQty('1,5 l', 2)).toBe('3 l')
    expect(scaleQty('etwas', 2)).toBe('etwas')
  })
  it('zerlegt Mengen', () => {
    expect(splitQty('500 g')).toEqual({ amount: 500, unit: 'g' })
    expect(splitQty('3–4')).toBeNull()
  })
  it('fasst gleiche Zutaten zusammen (auch Einzahl/Mehrzahl)', () => {
    const r = combineIngredients(parseIngredients('250 g Hackfleisch\n250 g Hackfleisch\n1 Zwiebel\n2 Zwiebeln\n800 g Mehl\n300 g Mehl\n1 Pck. Hackfleisch'))
    const byName = Object.fromEntries(r.map((i) => [i.name, i.qty]))
    expect(byName['Hackfleisch']).toBe('500 g + 1 Pck.')
    expect(byName['Zwiebel']).toBe('3')
    expect(byName['Mehl']).toBe('1,1 kg')
  })
})

describe('Einkaufsliste', () => {
  it.each([
    ['Milch', 'kuehl'],
    ['Reis', 'vorrat'],
    ['Eis', 'tk'],
    ['Eistee', 'getraenke'],
    ['Tomatenmark', 'vorrat'],
    ['Tomaten', 'obst'],
    ['Klopapier', 'drogerie'],
    ['Milchschokolade', 'snacks'],
    ['Kaugummi', 'sonstiges'],
  ])('ordnet %s der Abteilung %s zu', (name, cat) => {
    expect(guessCategory(name)).toBe(cat)
  })
  it('schlägt Gekauftes vor, aber nichts, was schon offen auf der Liste steht', () => {
    const item = (name: string, createdAt: string, qty?: string) =>
      ({ id: name + createdAt, listId: 'l', spaceId: 's', realmId: 'r', name, qty, done: true, createdAt }) as never
    const history = buildHistory([item('Milch', '2026-11-01', '1 l'), item('Milch', '2026-11-05', '2 l'), item('Mehl', '2026-11-02')])
    expect(history[0]).toMatchObject({ name: 'Milch', qty: '2 l', count: 2 })
    expect(suggest(history, new Set(['mehl']), 'm').map((s) => s.name)).toEqual(['Milch'])
  })
})

describe('Teilen und Rotation', () => {
  const task = (t: Partial<Task>) => ({ id: 'x', title: 'x', priority: 2, done: false, createdAt: '', ...t }) as Task
  it('zeigt private, „für alle“ und eigene Aufgaben – nicht die der anderen', () => {
    expect(visibleForMe(task({}), ME)).toBe(true)
    expect(visibleForMe(task({ spaceId: 's' }), ME)).toBe(true)
    expect(visibleForMe(task({ spaceId: 's', assignee: ME }), ME)).toBe(true)
    expect(visibleForMe(task({ spaceId: 's', assignee: ANNA }), ME)).toBe(false)
  })
  it('gibt Punkte für gemeinsame Aufgaben nur der Person, die erledigt hat', () => {
    expect(pointsForMe(task({ spaceId: 's', doneBy: ME }), ME)).toBe(true)
    expect(pointsForMe(task({ spaceId: 's', doneBy: ANNA }), ME)).toBe(false)
  })
  it('wechselt reihum', () => {
    const rot = makeRotation([ME, ANNA], ANNA)
    expect(rot).toEqual([ANNA, ME])
    expect(nextInRotation(rot, ANNA)).toBe(ME)
    expect(nextInRotation(rot, ME)).toBe(ANNA)
    expect(nextInRotation(rot, undefined)).toBe(ANNA)
  })
})

describe('Streak', () => {
  const done = (due: string, doneAt: string) => ({ id: due, title: '', priority: 2, done: true, doneAt, dueDate: due, createdAt: '' }) as Task
  it('zählt erfüllte Tage in Folge und überspringt Tage ohne Fälliges', () => {
    const tasks = [done('2026-11-10', '2026-11-10T10:00:00'), done('2026-11-12', '2026-11-12T10:00:00')]
    expect(dayStatus(tasks, '2026-11-11', FRIDAY)).toBe('neutral')
    expect(streaks(tasks, FRIDAY).current).toBe(2)
  })
})

describe('Unteraufgaben', () => {
  it('berechnet den Fortschritt', () => {
    expect(subtaskProgress([])).toBeNull()
    expect(
      subtaskProgress([
        { id: 'a', title: 'a', done: true },
        { id: 'b', title: 'b', done: false },
      ]),
    ).toEqual({ done: 1, total: 2, pct: 50 })
  })
})

describe('Wochenrückblick', () => {
  it('blickt ab Freitag auf die laufende Woche, Mo–Do auf die vergangene', async () => {
    const { reviewWeekFor } = await import('./points')
    expect(reviewWeekFor('2026-11-13')).toBe('2026-11-09') // Freitag
    expect(reviewWeekFor('2026-11-15')).toBe('2026-11-09') // Sonntag
    expect(reviewWeekFor('2026-11-16')).toBe('2026-11-09') // Montag danach
    expect(reviewWeekFor('2026-11-12')).toBe('2026-11-02') // Donnerstag
  })
})

describe('Fokus-Timer', () => {
  it('begrenzt die Dauer und rechnet Punkte nach Länge', async () => {
    const { clampMinutes } = await import('./focus')
    const { sessionPoints } = await import('./points')
    expect(clampMinutes(0)).toBe(1)
    expect(clampMinutes(37.4)).toBe(37)
    expect(clampMinutes(999)).toBe(240)
    expect(sessionPoints(25)).toBe(10)
    expect(sessionPoints(60)).toBe(24)
    expect(sessionPoints(1)).toBe(1)
    expect(sessionPoints(240)).toBe(40)
  })
})

describe('Personen', () => {
  it('bildet Initialen und eine feste Farbe pro E-Mail', async () => {
    const { initials, personColorIndex } = await import('./spaces')
    expect(initials('anna.muster@example.com')).toBe('AM')
    expect(initials('kamran@example.com')).toBe('KA')
    expect(initials(undefined)).toBe('?')
    expect(personColorIndex('anna@example.com')).toBe(personColorIndex('ANNA@example.com'))
  })
})

describe('Streak-Schutz', () => {
  const t = (due: string, done?: string) =>
    ({ id: due, title: '', priority: 2, done: !!done, doneAt: done ? `${done}T10:00:00` : undefined, dueDate: due, createdAt: '' }) as Task
  it('lässt pro Woche einen verpassten Tag zu, ein zweiter bricht den Streak', () => {
    // Mo–Mi erledigt, Do verpasst (geschützt), Fr erledigt → Streak 4
    const week = [t('2026-11-09', '2026-11-09'), t('2026-11-10', '2026-11-10'), t('2026-11-11', '2026-11-11'), t('2026-11-12'), t('2026-11-13', '2026-11-13')]
    const r = streaks(week, '2026-11-13')
    expect(r.current).toBe(4)
    expect(r.protectedDays).toEqual(['2026-11-12'])
    expect(r.shieldLeftThisWeek).toBe(false)
    // zusätzlich Di verpasst → zweiter Ausfall bricht: nur Fr + Mi (Do geschützt) zählen
    const twice = week.map((x) => (x.id === '2026-11-10' ? t('2026-11-10') : x))
    expect(streaks(twice, '2026-11-13').current).toBe(2)
  })
})

describe('Fokus: Pause, Restzeit, Gesamtzeit, Sortierung', async () => {
  const { remainingMs, workedMs, pausedMsOf, formatDuration } = await import('./focus')
  const { compareTasks } = await import('./tasks')
  const base = { title: 'X', startedAt: 1_000_000, minutes: 30 }

  it('Restzeit nie größer als die Dauer (keine riesige Zahl beim Start)', () => {
    expect(remainingMs(base, base.startedAt - 5 * 60_000)).toBe(30 * 60_000)
    expect(remainingMs(base, base.startedAt + 10 * 60_000)).toBe(20 * 60_000)
  })
  it('Pause hält die Zeit an', () => {
    const paused = { ...base, pausedAt: base.startedAt + 10 * 60_000 }
    const later = base.startedAt + 25 * 60_000
    expect(pausedMsOf(paused, later)).toBe(15 * 60_000)
    expect(workedMs(paused, later)).toBe(10 * 60_000)
    expect(remainingMs(paused, later)).toBe(20 * 60_000)
    // fortgesetzt nach 15 Min. Pause, dann 5 Min. weiter
    const resumed = { ...base, pausedMs: 15 * 60_000 }
    expect(remainingMs(resumed, later + 5 * 60_000)).toBe(15 * 60_000)
  })
  it('Dauer lesbar', () => {
    expect(formatDuration(45)).toBe('45 Min.')
    expect(formatDuration(120)).toBe('2 Std.')
    expect(formatDuration(135)).toBe('2 Std. 15 Min.')
  })
  it('Liste: nach Datum, am gleichen Tag nach Uhrzeit', () => {
    const t = (id: string, dueDate?: string) => ({ id, title: id, dueDate, done: false, priority: 2, createdAt: '2026-01-01' }) as Task
    const times = new Map([['b', '09:00'], ['c', '14:00']])
    const sorted = [t('none'), t('c', '2026-11-20'), t('a', '2026-11-20'), t('b', '2026-11-20'), t('old', '2026-11-18')].sort((x, y) => compareTasks(x, y, times))
    expect(sorted.map((x) => x.id)).toEqual(['old', 'b', 'c', 'a', 'none'])
  })
})

describe('Abzug für überfällige Aufgaben', async () => {
  const { lateDays, latePenalty, pointsByDay } = await import('./points')
  const t = (x: Partial<Task>) => ({ id: 'a', title: 'A', done: false, priority: 2, createdAt: '2026-11-01', ...x }) as Task
  it('pro Tag ab dem Tag nach der Fälligkeit, nach Priorität', () => {
    expect(lateDays(t({ dueDate: '2026-12-01' }), '2026-12-03')).toEqual(['2026-12-02', '2026-12-03'])
    expect(latePenalty(t({ dueDate: '2026-12-01' }), '2026-12-03')).toBe(4)
    expect(latePenalty(t({ dueDate: '2026-12-01', priority: 1 }), '2026-12-03')).toBe(6)
    expect(latePenalty(t({ dueDate: '2026-12-03' }), '2026-12-03')).toBe(0)
  })
  it('höchstens 7 Tage', () => {
    expect(latePenalty(t({ dueDate: '2026-11-01', priority: 3 }), '2026-12-03')).toBe(7)
  })
  it('verspätet erledigt: Abzug bis zum Vortag, danach Schluss', () => {
    const done = t({ dueDate: '2026-12-01', done: true, doneAt: '2026-12-04T10:00:00' })
    expect(lateDays(done, '2026-12-10')).toEqual(['2026-12-02', '2026-12-03'])
    const map = pointsByDay({ tasks: [done], today: '2026-12-10' })
    expect(map.get('2026-12-02')).toBe(-2)
    expect(map.get('2026-12-04')).toBe(20)
  })
  it('gemeinsame Aufgaben nur für die zuständige Person', () => {
    const shared = t({ dueDate: '2026-12-01', spaceId: 's', assignee: 'ich@x.de' })
    expect(latePenalty(shared, '2026-12-03', 'ich@x.de')).toBe(4)
    expect(latePenalty(shared, '2026-12-03', 'du@x.de')).toBe(0)
    expect(latePenalty({ ...shared, assignee: undefined } as Task, '2026-12-03', 'ich@x.de')).toBe(0)
  })
})

describe('Ziel: Dauer der Unteraufgaben', async () => {
  const { goalTime } = await import('./goalTime')
  it('Summe der Blöcke, davon offen, und investierte Fokuszeit', () => {
    const tasks = [{ id: 'a', done: false }, { id: 'b', done: true }]
    const blocks = [
      { taskId: 'a', start: '09:00', end: '10:30' },
      { taskId: 'a', start: '14:00', end: '14:30' },
      { taskId: 'b', start: '11:00', end: '12:00' },
      { taskId: 'x', start: '08:00', end: '09:00' },
    ]
    const sessions = [{ taskId: 'a', minutes: 45 }, { taskId: 'b', minutes: 30 }, { taskId: 'x', minutes: 99 }]
    expect(goalTime(tasks, blocks, sessions)).toEqual({ planned: 180, plannedOpen: 120, invested: 75 })
  })
})

describe('Anti-Aufschieben', async () => {
  const { latePenalty, lateEntries, workedDaysByTask, frogDone, pointsByDay, FROG_POINTS } = await import('./points')
  const t = (x: Partial<Task>) => ({ id: 'a', title: 'A', done: false, priority: 2, createdAt: '2026-11-01', ...x }) as Task
  it('gesicherter Abzug bleibt nach dem Verschieben, Tage zählen nur einmal', () => {
    // war fällig am 1.12., am 3.12. auf den 10.12. verschoben: 2. und 3.12. gesichert
    const moved = t({ dueDate: '2026-12-10', lateLog: { '2026-12-02': 2, '2026-12-03': 2 } })
    expect(latePenalty(moved, '2026-12-05')).toBe(4)
    // wieder überfällig ab dem 11.12.
    expect(latePenalty(moved, '2026-12-12')).toBe(8)
    // doppelte Tage (Log + aktuell) zählen nur einmal
    expect(lateEntries(t({ dueDate: '2026-12-01', lateLog: { '2026-12-02': 2 } }), '2026-12-03').size).toBe(2)
  })
  it('„Nur 10 Minuten“: ein Tag mit ≥ 10 Min. Fokus kostet nichts', () => {
    const worked = workedDaysByTask([{ taskId: 'a', date: '2026-12-03', minutes: 6 }, { taskId: 'a', date: '2026-12-03', minutes: 5 }, { taskId: 'a', date: '2026-12-02', minutes: 5 }])
    expect([...(worked.get('a') ?? [])]).toEqual(['2026-12-03'])
    expect(latePenalty(t({ dueDate: '2026-12-01' }), '2026-12-03', undefined, worked.get('a'))).toBe(2)
  })
  it('„Vielleicht später“ kostet nichts', () => {
    expect(latePenalty(t({ dueDate: '2026-12-01', someday: true }), '2026-12-03')).toBe(0)
  })
  it('Frosch vor 12 Uhr = Bonus, danach nicht', () => {
    const early = t({ frog: '2026-12-03', done: true, doneAt: new Date(2026, 11, 3, 10, 30).toISOString() })
    const late = t({ frog: '2026-12-03', done: true, doneAt: new Date(2026, 11, 3, 14, 0).toISOString() })
    expect(frogDone(early)).toBe(true)
    expect(frogDone(late)).toBe(false)
    expect(pointsByDay({ tasks: [early], today: '2026-12-03' }).get('2026-12-03')).toBe(20 + FROG_POINTS)
  })
})
