import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Task } from '../db'
import { toMinutes } from './time'

/*
 * Dauer eines Ziels: Summe der Zeitblöcke aller Unteraufgaben (was im Kalender steht)
 * und die schon investierte Fokuszeit.
 */

export interface GoalTime {
  /** Minuten im Kalender, alle Unteraufgaben */
  planned: number
  /** davon für noch offene Unteraufgaben */
  plannedOpen: number
  /** Fokuszeit insgesamt */
  invested: number
}

/** Reine Rechnung (getestet): Blöcke und Fokus-Sitzungen der Aufgaben aufsummieren */
export function goalTime(
  tasks: Pick<Task, 'id' | 'done'>[],
  blocks: { taskId?: string; start: string; end: string }[],
  sessions: { taskId?: string; minutes: number }[],
): GoalTime {
  const open = new Set(tasks.filter((t) => !t.done).map((t) => t.id))
  const ids = new Set(tasks.map((t) => t.id))
  let planned = 0
  let plannedOpen = 0
  for (const b of blocks) {
    if (!b.taskId || !ids.has(b.taskId)) continue
    const m = Math.max(0, toMinutes(b.end) - toMinutes(b.start))
    planned += m
    if (open.has(b.taskId)) plannedOpen += m
  }
  const invested = sessions.reduce((n, s) => n + (s.taskId && ids.has(s.taskId) ? s.minutes : 0), 0)
  return { planned, plannedOpen, invested }
}

export function useGoalTime(tasks: Task[]): GoalTime {
  const key = tasks.map((t) => `${t.id}:${t.done ? 1 : 0}`).join(',')
  return (
    useLiveQuery(async () => {
      const ids = tasks.map((t) => t.id)
      if (!ids.length) return { planned: 0, plannedOpen: 0, invested: 0 }
      const [blocks, sessions] = await Promise.all([db.timeBlocks.where('taskId').anyOf(ids).toArray(), db.focusSessions.where('taskId').anyOf(ids).toArray()])
      return goalTime(tasks, blocks, sessions)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]) ?? { planned: 0, plannedOpen: 0, invested: 0 }
  )
}
