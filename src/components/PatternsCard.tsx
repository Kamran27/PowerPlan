import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db, type Task } from '../db'
import { argMax, DAYTIMES, patterns, typicalDurations, typicalFocusPerDay, WEEKDAYS } from '../lib/autoplan'
import { formatDuration } from '../lib/focus'

/**
 * 🔎 Deine Muster (letzte 4 Wochen, ohne KI): wann du am meisten Fokus schaffst,
 * an welchen Tagen du am meisten erledigst, wie lange Aufgaben wirklich dauern, was du vor dir herschiebst.
 */
export default function PatternsCard({ tasks, today, className = '' }: { tasks: Task[]; today: string; className?: string }) {
  const sessions = useLiveQuery(() => db.focusSessions.toArray(), [])
  const p = useMemo(() => patterns(tasks, sessions ?? [], today), [tasks, sessions, today])
  const dur = useMemo(() => typicalDurations(tasks, sessions ?? [], today), [tasks, sessions, today])
  const perDay = useMemo(() => typicalFocusPerDay(sessions ?? [], today), [sessions, today])
  if (!sessions) return null

  const bestTime = argMax(p.byDaytime)
  const bestFocusDay = argMax(p.byWeekday)
  const bestDoneDay = argMax(p.doneByWeekday)
  const maxDaytime = Math.max(1, ...p.byDaytime)
  const maxDay = Math.max(1, ...p.byWeekday)
  const tips: string[] = []
  if (bestTime !== -1 && p.focusDays >= 3) tips.push(`Plane schwierige Aufgaben (und den 🐸 Frosch) ${DAYTIMES[bestTime].label.toLowerCase()} – da bist du am konzentriertesten.`)
  if (perDay !== null) tips.push(`Plane nicht mehr als etwa ${formatDuration(Math.round((perDay * 1.25) / 15) * 15)} pro Tag – mehr schaffst du selten.`)
  if (p.pushedAround.length) tips.push(`„${p.pushedAround[0].title}“ wurde schon ${p.pushedAround[0].postponed}× verschoben – zerlegen, fest einplanen oder bewusst auf „Vielleicht später“.`)

  return (
    <section className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800 ${className}`}>
      <h2 className="font-semibold">🔎 Deine Muster</h2>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Letzte 4 Wochen · aus deiner Fokuszeit und erledigten Aufgaben</p>

      {p.focusTotal === 0 ? (
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Noch keine Fokuszeit in den letzten 4 Wochen. Starte bei Aufgaben den Fokus-Timer – dann erscheinen hier deine Muster.</p>
      ) : (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">Fokus nach Tageszeit</h3>
            <ul className="mt-1.5 grid gap-1">
              {DAYTIMES.map((d, i) => (
                <li key={d.key} className="flex items-center gap-2 text-xs" title={d.range}>
                  <span className={`w-24 shrink-0 ${i === bestTime ? 'font-semibold' : ''}`}>{d.label}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <span className="block h-full rounded-full bg-amber-500" style={{ width: `${(p.byDaytime[i] / maxDaytime) * 100}%` }} />
                  </span>
                  <span className="w-20 shrink-0 text-right text-slate-500 tabular-nums dark:text-slate-400">{formatDuration(p.byDaytime[i])}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">Fokus nach Wochentag</h3>
            <ul className="mt-1.5 grid gap-1">
              {WEEKDAYS.map((d, i) => (
                <li key={d} className="flex items-center gap-2 text-xs">
                  <span className={`w-8 shrink-0 ${i === bestFocusDay ? 'font-semibold' : ''}`}>{d}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${(p.byWeekday[i] / maxDay) * 100}%` }} />
                  </span>
                  <span className="w-20 shrink-0 text-right text-slate-500 tabular-nums dark:text-slate-400">{formatDuration(p.byWeekday[i])}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <dt className="text-xs text-slate-500 dark:text-slate-400">⏱️ Eine Aufgabe dauert</dt>
          <dd className="mt-0.5 font-semibold">
            {dur.samples >= 3 ? (
              <>
                {formatDuration(dur.privat ?? 60)}
                {dur.arbeit && dur.arbeit !== dur.privat && <span className="font-normal text-slate-500"> · 💼 {formatDuration(dur.arbeit)}</span>}
              </>
            ) : (
              <span className="font-normal text-slate-500">noch zu wenig Daten</span>
            )}
          </dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <dt className="text-xs text-slate-500 dark:text-slate-400">🎯 Fokus pro Tag (Ø)</dt>
          <dd className="mt-0.5 font-semibold">{perDay !== null ? formatDuration(perDay) : <span className="font-normal text-slate-500">noch zu wenig Daten</span>}</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <dt className="text-xs text-slate-500 dark:text-slate-400">✅ Meiste Erledigungen</dt>
          <dd className="mt-0.5 font-semibold">{bestDoneDay !== -1 ? `${WEEKDAYS[bestDoneDay]} (${p.doneByWeekday[bestDoneDay]})` : <span className="font-normal text-slate-500">–</span>}</dd>
        </div>
      </dl>

      {p.pushedAround.length > 0 && (
        <div className="mt-3">
          <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">🔁 Schiebst du vor dir her</h3>
          <ul className="mt-1 grid gap-0.5 text-sm">
            {p.pushedAround.map((t) => (
              <li key={t.id} className="flex justify-between gap-2">
                <span className="truncate">{t.title}</span>
                <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{t.postponed}× verschoben</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tips.length > 0 && (
        <ul className="mt-3 grid gap-1 rounded-xl bg-indigo-50 p-3 text-xs text-indigo-900 dark:bg-indigo-500/10 dark:text-indigo-100">
          {tips.map((t) => (
            <li key={t}>💡 {t}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
