import { useLiveQuery } from 'dexie-react-hooks'
import { Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { db, type Task, type TimeBlock } from '../db'
import { addDays } from '../lib/date'
import { formatDuration } from '../lib/focus'
import { estimateMinutes, planDay, typicalDurations, typicalFocusPerDay } from '../lib/autoplan'
import { useCalendarEvents } from '../lib/calendars'
import { postponeTasks } from '../lib/tasks'
import { nowMinutes, toMinutes } from '../lib/time'
import BottomSheet from './BottomSheet'
import { useToast } from './Toast'

/**
 * ✨ Tag automatisch planen (ohne KI): legt die offenen Aufgaben von heute in die freien Lücken
 * zwischen Blöcken und Kalenderterminen. Erst Vorschau, dann „Übernehmen“ – mit Rückgängig.
 */
export default function AutoPlan({ today, open, blocks, allTasks }: { today: string; open: Task[]; blocks: TimeBlock[]; allTasks: Task[] }) {
  const [show, setShow] = useState(false)
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [fromMin, setFromMin] = useState(0)
  const toast = useToast()
  const events = useCalendarEvents(today, today).get(today) ?? []
  const sessions = useLiveQuery(() => db.focusSessions.toArray(), [])

  // Noch nicht für heute eingeplant
  const planned = new Set(blocks.map((b) => b.taskId).filter(Boolean))
  const candidates = open.filter((t) => !planned.has(t.id))

  const durations = useMemo(() => typicalDurations(allTasks, sessions ?? [], today), [allTasks, sessions, today])
  const capacity = useMemo(() => typicalFocusPerDay(sessions ?? [], today), [sessions, today])
  const invested = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of sessions ?? []) if (s.taskId) m.set(s.taskId, (m.get(s.taskId) ?? 0) + s.minutes)
    return m
  }, [sessions])

  const plan = useMemo(
    () =>
      planDay({
        tasks: candidates.filter((t) => !skip.has(t.id)),
        busy: [...blocks, ...events.filter((e) => !e.allDay).map((e) => ({ start: e.start!, end: e.end! }))],
        today,
        fromMin,
        minutesFor: (t) => estimateMinutes(t, durations, invested.get(t.id)),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [candidates.map((t) => t.id).join(), skip, blocks, events, fromMin, durations, invested, today],
  )

  // Schon geplant + Vorschlag gegen das, was du an einem normalen Tag schaffst
  const alreadyMin = blocks.reduce((n, b) => n + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0)
  const tooMuch = capacity !== null && plan.minutes + alreadyMin > capacity * 1.25

  function openSheet() {
    setFromMin(nowMinutes())
    setSkip(new Set())
    setShow(true)
  }

  async function apply() {
    const ids = await db.timeBlocks.bulkAdd(
      plan.proposals.map((p) => ({ date: today, start: p.start, end: p.end, title: p.title, taskId: p.taskId }) as TimeBlock),
      { allKeys: true },
    )
    setShow(false)
    toast(`${ids.length} ${ids.length === 1 ? 'Block' : 'Blöcke'} eingeplant`, { label: 'Rückgängig', onClick: () => void db.timeBlocks.bulkDelete(ids as string[]) })
  }

  async function moveLeftOver() {
    const undo = await postponeTasks(plan.leftOver, addDays(today, 1))
    toast(`${plan.leftOver.length} auf morgen verschoben`, { label: 'Rückgängig', onClick: () => void undo() })
  }

  if (candidates.length === 0) return null

  return (
    <>
      <button
        onClick={openSheet}
        className="flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/30"
        title="Offene Aufgaben automatisch in die freien Lücken legen"
      >
        <Sparkles aria-hidden className="size-3.5" /> Tag planen
      </button>
      <BottomSheet open={show} onClose={() => setShow(false)} title="Tag automatisch planen">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Frosch zuerst, dann Wichtiges und am längsten Liegendes – in die Lücken zwischen deinen Terminen, mit 15 Min. Luft. 💼 Arbeit nur bis 18 Uhr.
        </p>

        {plan.proposals.length > 0 ? (
          <ul className="mt-3 grid gap-1.5">
            {plan.proposals.map((p) => (
              <li key={p.taskId} className="flex items-center gap-3 rounded-xl px-3 py-2 ring-1 ring-slate-200 dark:ring-slate-700">
                <span className="w-24 shrink-0 text-xs font-medium text-indigo-700 tabular-nums dark:text-indigo-300">
                  {p.start}–{p.end}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{p.title}</span>
                <button
                  onClick={() => setSkip(new Set([...skip, p.taskId]))}
                  aria-label={`${p.title} nicht einplanen`}
                  title="Nicht einplanen"
                  className="rounded-md px-1.5 text-slate-400 hover:text-rose-600"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">Heute ist kein Platz mehr frei (Planung bis 21 Uhr).</p>
        )}

        <div className="mt-3 grid gap-1 text-xs text-slate-500 dark:text-slate-400">
          <p>
            ⏱️ Dauer je Aufgabe:{' '}
            {durations.samples >= 3
              ? `${formatDuration(durations.privat ?? 60)} privat${durations.arbeit && durations.arbeit !== durations.privat ? `, ${formatDuration(durations.arbeit)} Arbeit` : ''} – so lange brauchst du laut Fokuszeit wirklich (${durations.samples} Aufgaben). Schon investierte Zeit wird abgezogen.`
              : '1 Std. (Standard) – sobald du ein paar Aufgaben mit Fokus-Timer erledigt hast, rechnet der Planer mit deiner echten Dauer.'}
          </p>
          {tooMuch && (
            <p className="rounded-lg bg-amber-50 px-2 py-1.5 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              ⚠️ Zusammen {formatDuration(plan.minutes + alreadyMin)} geplant – an normalen Tagen schaffst du etwa {formatDuration(capacity!)} Fokus. Lieber weniger einplanen und den Rest
              verschieben.
            </p>
          )}
        </div>

        {plan.leftOver.length > 0 && (
          <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
            <p className="font-medium">Passt heute nicht mehr ({plan.leftOver.length}):</p>
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{plan.leftOver.map((t) => t.title).join(', ')}</p>
            <button onClick={moveLeftOver} className="mt-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
              Auf morgen verschieben
            </button>
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => setShow(false)} className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            Abbrechen
          </button>
          <button
            onClick={apply}
            disabled={plan.proposals.length === 0}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {plan.proposals.length ? `${plan.proposals.length} übernehmen` : 'Übernehmen'}
          </button>
        </div>
      </BottomSheet>
    </>
  )
}

