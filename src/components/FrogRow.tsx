import type { Task } from '../db'
import { FROG_BEFORE_HOUR, FROG_POINTS, frogDone } from '../lib/points'
import { setFrog } from '../lib/tasks'
import { useModules } from '../lib/modules'
import { frogReason, suggestFrog } from '../lib/autoplan'

/**
 * 🐸 Frosch des Tages (Heute-Karte „Dein Tag“): die eine unangenehme Aufgabe, die zuerst drankommt.
 * Vor 12 Uhr erledigt = Bonuspunkte. Der Frosch steht in der Liste ganz oben.
 */
export default function FrogRow({ tasks, today }: { tasks: Task[]; today: string }) {
  const on = useModules()
  const frog = tasks.find((t) => t.frog === today)
  const candidates = tasks.filter((t) => !t.done)
  // Vorschlag: die Aufgabe, die du am meisten vor dir herschiebst (oft verschoben, lange überfällig, wichtig)
  const suggestion = frog ? undefined : suggestFrog(candidates, today)
  if (!frog && candidates.length === 0) return null
  const bonus = on('punkte') ? ` · vor ${FROG_BEFORE_HOUR} Uhr +${FROG_POINTS} Pkt.` : ''

  return (
    <div className="flex items-start gap-3">
      <span className="w-20 shrink-0 pt-1 text-xs font-medium text-slate-500 dark:text-slate-400" title="Die Aufgabe, die du am liebsten vor dir herschiebst – zuerst erledigen">
        🐸 Frosch
      </span>
      {frog ? (
        <span
          className={`flex min-w-0 items-center gap-1.5 rounded-full py-1 pr-1 pl-2.5 text-xs ring-1 ${
            frog.done ? 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/30' : 'ring-emerald-300 dark:ring-emerald-500/40'
          }`}
        >
          <span className={`truncate ${frog.done ? 'line-through' : 'font-medium'}`}>{frog.title}</span>
          <span className="shrink-0 text-slate-500 dark:text-slate-400">
            {frog.done ? (frogDone(frog) && on('punkte') ? `geschafft · +${FROG_POINTS}` : 'geschafft') : bonus.replace(' · ', '')}
          </span>
          {!frog.done && (
            <button onClick={() => setFrog(undefined, today)} aria-label="Frosch wechseln" title="Anderen Frosch wählen" className="rounded-full px-1.5 text-slate-400 hover:text-rose-600">
              ✕
            </button>
          )}
        </span>
      ) : (
        <div className="grid min-w-0 flex-1 gap-1.5">
        {suggestion && (
          <button
            onClick={() => setFrog(suggestion, today)}
            className="flex min-w-0 items-center gap-1.5 self-start rounded-full bg-emerald-50 py-1 pr-2.5 pl-2.5 text-left text-xs ring-1 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:ring-emerald-500/30 dark:hover:bg-emerald-500/20"
            title="Vorschlag: die Aufgabe, die du am meisten vor dir herschiebst – antippen, um sie zum Frosch zu machen"
          >
            <span className="shrink-0 text-emerald-700 dark:text-emerald-300">Vorschlag:</span>
            <span className="truncate font-medium">{suggestion.title}</span>
            <span className="shrink-0 text-slate-500 dark:text-slate-400">({frogReason(suggestion, today)})</span>
          </button>
        )}
        <select
          value=""
          onChange={(e) => {
            const t = candidates.find((c) => c.id === e.target.value)
            if (t) void setFrog(t, today)
          }}
          aria-label="Frosch des Tages wählen"
          className="min-w-0 max-w-full rounded-full bg-slate-50 px-3 py-1 text-xs ring-1 ring-slate-200 outline-none dark:bg-slate-800/60 dark:ring-slate-700"
        >
          <option value="">{suggestion ? 'Oder selbst wählen …' : 'Was schiebst du am liebsten vor dir her?'}{bonus}</option>
          {candidates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        </div>
      )}
    </div>
  )
}
