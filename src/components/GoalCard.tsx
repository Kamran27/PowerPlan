import { useScheduledTimes } from '../lib/useDayBlocks'
import { todayISO } from '../lib/date'
import { plusPoints } from '../lib/modules'
import { useState, type FormEvent } from 'react'
import type { Goal, Task } from '../db'
import { deleteGoal, GOAL_POINTS, goalProgress, toggleGoalAchieved, updateGoal } from '../lib/goals'
import TaskList from './TaskList'
import TaskInput from './TaskInput'
import { formatDuration } from '../lib/focus'
import { useGoalTime } from '../lib/goalTime'
import { useToast } from './Toast'

/** Ein Monatsziel mit Fortschritt aus verknüpften Aufgaben. */
export default function GoalCard({ goal, tasks }: { goal: Goal; tasks: Task[] }) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(goal.title)
  const toast = useToast()
  const { linked, done, total, pct } = goalProgress(goal.id, tasks)
  const achieved = !!goal.achievedAt
  const open = linked.filter((t) => !t.done)
  const time = useGoalTime(linked)
  const scheduled = useScheduledTimes(todayISO())

  async function toggleAchieved() {
    if (await toggleGoalAchieved(goal)) toast(`Ziel erreicht! 🏆${plusPoints(GOAL_POINTS)}`)
  }

  async function remove() {
    const undo = await deleteGoal(goal)
    toast(`Ziel „${goal.title}“ gelöscht`, { label: 'Rückgängig', onClick: undo })
  }

  async function saveTitle(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    await updateGoal(goal.id, { title: title.trim() })
    setEditing(false)
  }

  return (
    <li
      className={`group rounded-2xl p-4 shadow-sm ring-1 ${
        achieved
          ? 'bg-emerald-50 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30'
          : 'bg-white ring-slate-200 dark:bg-slate-900 dark:ring-slate-800'
      }`}
    >
      <div className="flex items-start gap-3">
        <span className="text-2xl leading-none" aria-hidden>
          {achieved ? '🏆' : '🎯'}
        </span>
        <div className="min-w-0 flex-1">
          {editing ? (
            <form onSubmit={saveTitle} className="flex flex-wrap gap-2">
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
                aria-label="Titel des Ziels"
                className="min-w-0 flex-[1_1_12rem] rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
              <button className="rounded-lg bg-indigo-600 px-3 py-1 text-sm font-semibold text-white hover:bg-indigo-500">Speichern</button>
            </form>
          ) : (
            <div className="font-medium">{goal.title}</div>
          )}
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {achieved
              ? `Erreicht am ${new Date(goal.achievedAt!).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}`
              : total
                ? `${done} von ${total} Aufgaben erledigt`
                : 'Noch keine Aufgaben verknüpft'}
          </div>
          {(time.planned > 0 || time.invested > 0) && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
              {time.planned > 0 && (
                <span className="text-slate-600 dark:text-slate-300" title="Summe der Zeitblöcke aller Unteraufgaben im Kalender">
                  🗓️ Dauer gesamt <strong className="tabular-nums">{formatDuration(time.planned)}</strong>
                  {time.plannedOpen > 0 && time.plannedOpen < time.planned && <> · offen {formatDuration(time.plannedOpen)}</>}
                </span>
              )}
              {time.invested > 0 && (
                <span className="text-amber-700 dark:text-amber-400" title="Fokuszeit, die schon in die Unteraufgaben geflossen ist">
                  ⏱️ investiert <strong className="tabular-nums">{formatDuration(time.invested)}</strong>
                </span>
              )}
            </div>
          )}
        </div>
        <button
          onClick={toggleAchieved}
          className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${
            achieved
              ? 'text-emerald-700 ring-1 ring-emerald-300 hover:bg-emerald-100 dark:text-emerald-300 dark:ring-emerald-500/40 dark:hover:bg-emerald-500/10'
              : 'bg-emerald-600 text-white hover:bg-emerald-500'
          }`}
        >
          {achieved ? 'Wieder öffnen' : 'Erreicht ✓'}
        </button>
      </div>

      {total > 0 && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-label={`Fortschritt ${pct} %`}>
          <div
            className={`h-full rounded-full transition-all duration-500 ${achieved || pct === 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      {!achieved && pct === 100 && total > 0 && (
        <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">Alle Aufgaben erledigt – Ziel als erreicht markieren? 🎉</p>
      )}

      {/* Unteraufgaben: gleiche Liste und Bearbeiten-Maske wie überall (Klick auf den Titel = bearbeiten) */}
      {!achieved && open.length > 0 && (
        <div className="mt-3">
          <TaskList tasks={open} empty="" compact hideGoal scheduled={scheduled} />
        </div>
      )}

      {/* Neue Unteraufgabe: dieselbe Maske wie „Neue Aufgabe“ – Enter legt sie an, danach steht sie oben zum Abhaken */}
      {!achieved && (
        <div className="mt-3">
          <TaskInput goalId={goal.id} />
        </div>
      )}

      <div className="mt-2 flex justify-end gap-3 text-xs opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 max-md:opacity-100">
        <button onClick={() => setEditing(true)} className="text-slate-500 hover:underline">
          Umbenennen
        </button>
        <button onClick={remove} className="text-rose-600 hover:underline dark:text-rose-400">
          Löschen
        </button>
      </div>
    </li>
  )
}
