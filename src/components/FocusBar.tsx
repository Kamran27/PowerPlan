import { plusPoints } from '../lib/modules'
import { useEffect, useState } from 'react'
import { showNotification } from '../lib/reminders'
import { Pause, Play } from 'lucide-react'
import { completeFocus, FOCUS_MAX, FOCUS_PRESETS, formatClock, formatDuration, remainingMs, setDefaultMinutes, setFocusMinutes, stopFocus, togglePause, useFocus, workedMs } from '../lib/focus'
import { useTaskFocusTotal } from '../lib/focusTotals'
import { sessionPoints } from '../lib/points'
import { useToast } from './Toast'
import { PeekingCat } from './Cats'

const btn = 'rounded-md px-2 py-1 text-sm font-semibold hover:bg-black/10 disabled:opacity-40'

/**
 * Leiste für den laufenden Fokus-Timer – auf jeder Seite sichtbar (über der Handy-Navigation).
 * Dauer frei änderbar, ohne neu zu starten: −5 / +5, eigene Minuten oder Schnellauswahl.
 * Ist die Zeit um: Sitzung speichern, Punkte melden, Benachrichtigung (falls erlaubt).
 */
export default function FocusBar() {
  const focus = useFocus()
  const [now, setNow] = useState(() => Date.now())
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const toast = useToast()

  useEffect(() => {
    if (!focus) return
    setNow(Date.now()) // sofort aktuelle Zeit, sonst zeigt die Uhr kurz einen alten Wert
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [focus])

  const left = focus ? remainingMs(focus, now) : 0

  // Genau zum Ende einmal aufwachen (Hintergrund-Tabs drosseln den Sekundentakt stark)
  useEffect(() => {
    if (!focus || focus.pausedAt) return
    const ms = remainingMs(focus, Date.now())
    if (ms <= 0) return
    const id = window.setTimeout(() => setNow(Date.now()), ms + 250)
    return () => window.clearTimeout(id)
  }, [focus])
  const totalBefore = useTaskFocusTotal(focus?.taskId)

  // Zeit abgelaufen (auch wenn die App zwischendurch zu war)
  useEffect(() => {
    if (!focus || left > 0 || focus.pausedAt) return
    completeFocus(focus).then(() => {
      toast(`⏱️ ${focus.minutes} Minuten Fokus geschafft${plusPoints(sessionPoints(focus.minutes), ' – ')}! Kurz Pause machen.`)
      // Über den Service Worker – klappt auch, wenn der Tab im Hintergrund liegt
      void showNotification('⏱️ Fokus geschafft', `${focus.title} – Zeit für eine kurze Pause.`, 'powerplan-focus').catch(() => {})
    })
  }, [focus, left, toast])

  if (!focus || left <= 0) return null
  const pct = Math.min(100, Math.max(0, 100 - (left / (focus.minutes * 60_000)) * 100))
  // Kürzer als die schon vergangene Zeit geht nicht
  const worked = workedMs(focus, now)
  const minAllowed = Math.ceil(worked / 60_000) + 1
  const paused = !!focus.pausedAt
  // Insgesamt in diese Aufgabe investiert: frühere Sitzungen + diese
  const total = totalBefore + Math.floor(worked / 60_000)

  function change(minutes: number) {
    setFocusMinutes(minutes)
    setDefaultMinutes(Math.max(minutes, 1)) // nächstes Mal wieder diese Dauer
  }

  function saveDraft() {
    const m = Number(draft)
    if (m > 0) change(m)
    setEditing(false)
  }

  return (
    <div className="fixed inset-x-2 bottom-20 z-20 mx-auto max-w-md md:right-6 md:bottom-6 md:left-auto md:w-[26rem]">
    {/* Eine Katze schaut dir beim Konzentrieren zu */}
    <PeekingCat className="absolute -top-[19px] left-5 w-9 text-amber-500 dark:text-amber-400" />
    <div role="status" aria-label="Fokus-Timer" className={`overflow-hidden rounded-2xl text-white shadow-xl ${paused ? 'bg-slate-500' : 'bg-amber-500'}`}>
      <div className="flex items-center gap-2 px-4 py-2.5">
        <button
          onClick={() => togglePause()}
          aria-label={paused ? 'Fokus fortsetzen' : 'Fokus pausieren'}
          title={paused ? 'Fortsetzen' : 'Pause'}
          className="rounded-full bg-white/20 p-1.5 hover:bg-white/30"
        >
          {paused ? <Play className="size-4 fill-current" /> : <Pause className="size-4 fill-current" />}
        </button>
        <span className={`text-2xl font-bold tabular-nums ${paused ? 'animate-pulse' : ''}`}>{formatClock(left)}</span>
        <span className="min-w-0 flex-1 truncate text-sm">
          <span className="block text-xs opacity-80">{paused ? 'Pausiert' : 'Fokus auf'}{focus.taskId && total > 0 ? ` · gesamt ${formatDuration(total)}` : ''}</span>
          {focus.title}
        </span>
        <button onClick={() => change(focus.minutes - 5)} disabled={focus.minutes - 5 < minAllowed} aria-label="5 Minuten kürzer" className={btn}>
          −5
        </button>
        <button
          onClick={() => {
            setDraft(String(focus.minutes))
            setEditing((e) => !e)
          }}
          aria-expanded={editing}
          aria-label={`Dauer: ${focus.minutes} Minuten – ändern`}
          className="rounded-md bg-black/15 px-2 py-1 text-sm tabular-nums hover:bg-black/25"
        >
          {focus.minutes} Min.
        </button>
        <button onClick={() => change(focus.minutes + 5)} disabled={focus.minutes + 5 > FOCUS_MAX} aria-label="5 Minuten länger" className={btn}>
          +5
        </button>
        <button onClick={() => stopFocus()} aria-label="Fokus beenden" title="Beenden (ab 5 Min. wird die Zeit gespeichert)" className={btn}>
          ✕
        </button>
      </div>

      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveDraft()
          }}
          className="flex flex-wrap items-center gap-1.5 border-t border-amber-400/60 px-4 py-2 text-sm"
        >
          {FOCUS_PRESETS.map((m) => (
            <button
              key={m}
              type="button"
              disabled={m < minAllowed}
              onClick={() => {
                change(m)
                setEditing(false)
              }}
              className={`rounded-full px-2.5 py-0.5 ring-1 ring-white/60 disabled:opacity-40 ${m === focus.minutes ? 'bg-white text-amber-700' : 'hover:bg-amber-600'}`}
            >
              {m}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1">
            <input
              autoFocus
              type="number"
              inputMode="numeric"
              min={minAllowed}
              max={FOCUS_MAX}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Eigene Dauer in Minuten"
              className="w-16 rounded-md bg-white px-2 py-0.5 text-slate-900"
            />
            Min.
          </label>
          <button type="submit" className="rounded-md bg-white px-2 py-0.5 font-semibold text-amber-700">
            OK
          </button>
        </form>
      )}

      <div className="h-1 bg-black/15">
        <div className="h-full bg-white/80 transition-all duration-1000" style={{ width: `${pct}%` }} />
      </div>
    </div>
    </div>
  )
}
