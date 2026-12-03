import { useModules } from '../lib/modules'
import { FROG_BEFORE_HOUR, FROG_POINTS, LATE_MAX_DAYS, LATE_PENALTY, latePenalty, START_MINUTES, workedDaysByTask } from '../lib/points'
import { CalendarClock, Check, Clock, ListChecks, Pencil, Repeat as RepeatIcon, SkipForward, Timer, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Goal, type Space, type Task, type TimeBlock } from '../db'
import { monthLabel, selectableGoals } from '../lib/goals'
import { addDays, describeDue, todayISO } from '../lib/date'
import {
  deleteTask,
  findTaskBlock,
  postponeTasks,
  priorityInfo,
  restoreTask,
  setSomeday,
  saveTaskWithTime,
  type Priority,
} from '../lib/tasks'
import { timeRangeError } from '../lib/time'
import { assignableEmails, makeRotation, shortName } from '../lib/spaces'
import { useMyEmail } from '../lib/useMe'
import { scheduleTaskToday, TASK_DRAG_TYPE } from '../lib/timeblocks'
import { repeatLabel, type Repeat } from '../lib/repeat'
import { AreaPills, DatePills, PriorityPills, RepeatPill, RotatePill, SelectPill, TimePill } from './TaskFields'
import { softField } from '../lib/pillStyles'
import { areaOf, type Area } from '../lib/area'
import Avatar from './Avatar'
import { floatPoints } from '../lib/celebrate'
import { canGiveKudos, toggleKudos } from '../lib/kudos'
import { taskPoints } from '../lib/points'
import BottomSheet from './BottomSheet'
import { haptic, useIsMobile } from '../lib/useIsMobile'
import { SWIPE_THRESHOLD, useSwipe } from '../lib/useSwipe'
import { addSubtask, deleteSubtask, subtaskProgress, toggleSubtask } from '../lib/subtasks'
import { formatDuration, startFocus, stopFocus, useFocus } from '../lib/focus'
import { touchDragProps } from '../lib/touchDrag'
import { useToggleTask } from './useToggleTask'
import { useToast } from './Toast'

const dueColors = {
  overdue: 'text-rose-600 dark:text-rose-400',
  today: 'text-indigo-600 dark:text-indigo-400',
  soon: 'text-slate-600 dark:text-slate-300',
  later: 'text-slate-500 dark:text-slate-400',
}

interface Props {
  task: Task
  /** Geplante Zeitspanne („14:00–15:00“), falls die Aufgabe im Tagesplan steht. */
  scheduledAt?: string
  /** Alle Ziele (für 🎯-Hinweis und Auswahl beim Bearbeiten). */
  goals?: Goal[]
  /** Gemeinsame Bereiche (für 👥-Hinweis und Zuweisung) */
  spaces?: Space[]
  /** Schmale Liste (z. B. Wochenansicht): Knöpfe nur beim Darüberfahren, damit der Name Platz hat */
  compact?: boolean
  /** Insgesamt investierte Fokuszeit in Minuten */
  focusMinutes?: number
  /** 🎯-Hinweis weglassen (z. B. in der Ziel-Karte selbst) */
  hideGoal?: boolean
}

const decisionBtn =
  'rounded-full bg-white px-3 py-1 text-xs font-medium ring-1 ring-slate-200 hover:ring-indigo-400 dark:bg-slate-900 dark:ring-slate-700'

export default function TaskItem({ task, scheduledAt, goals = [], spaces = [], compact = false, focusMinutes = 0, hideGoal = false }: Props) {
  const [editing, setEditing] = useState(false)
  const [editBlock, setEditBlock] = useState<TimeBlock | undefined>()
  const [checklistOpen, setChecklistOpen] = useState(false)
  const me = useMyEmail()
  const on = useModules()
  const isMobile = useIsMobile()
  const focus = useFocus()
  const toggle = useToggleTask()
  const toast = useToast()
  // Fokus-Tage dieser Aufgabe (nur nötig, wenn ein Abzug möglich ist)
  const sessions = useLiveQuery(
    () => (!task.done && (task.lateLog || (task.dueDate && task.dueDate < todayISO())) ? db.focusSessions.where('taskId').equals(task.id).toArray() : []),
    [task.id, task.done, task.dueDate, !!task.lateLog],
  )
  const workedDays = workedDaysByTask(sessions ?? []).get(task.id)

  // „Nur 10 Minuten“: kleiner Einstieg – stoppt den Abzug für heute
  function startSmall() {
    startFocus(task, START_MINUTES)
    toast(`▶ Nur ${START_MINUTES} Minuten – danach darfst du aufhören. Heute gibt es dafür keinen Abzug.`)
  }

  async function someday() {
    await setSomeday(task, true)
    toast('💭 Auf „Vielleicht später“ gelegt – ohne Datum, ohne Abzug', { label: 'Rückgängig', onClick: () => restoreTask(task) })
  }

  // Vor dem Öffnen den zugehörigen Tagesplan-Block laden, damit Beginn/Ende vorausgefüllt sind.
  async function openEditor() {
    setEditBlock(await findTaskBlock(task))
    setEditing(true)
  }

  async function remove() {
    await deleteTask(task.id)
    toast('Aufgabe gelöscht', { label: 'Rückgängig', onClick: () => restoreTask(task) })
  }

  async function schedule() {
    const result = await scheduleTaskToday(task)
    if (!result) toast('Heute ist keine freie Stunde mehr im Tagesplan.')
    else toast(`Eingeplant um ${result.start} Uhr`, { label: 'Rückgängig', onClick: result.undo })
  }

  async function toTomorrow() {
    const tomorrow = addDays(todayISO(), 1)
    const undo = await postponeTasks([task], tomorrow)
    toast('Auf morgen verschoben', { label: 'Rückgängig', onClick: undo })
  }

  const space = task.spaceId ? spaces.find((s) => s.id === task.spaceId) : undefined
  // Wischen am Handy: rechts = erledigt / wieder offen, links = auf morgen (nur offene)
  const swipe = useSwipe({
    enabled: isMobile,
    onRight: () => toggle(task),
    onLeft: task.done ? undefined : toTomorrow,
  })

  // Computer: Bearbeiten direkt in der Liste. Handy: als Fenster von unten (siehe unten im Rückgabewert).
  if (editing && !isMobile)
    return (
      <li>
        <TaskEditor task={task} block={editBlock} goals={goals} space={space} onClose={() => setEditing(false)} />
      </li>
    )

  const prio = priorityInfo(task.priority)
  const due = task.dueDate ? describeDue(task.dueDate) : null
  const today = todayISO()
  const overdue = !task.done && !!task.dueDate && task.dueDate < today
  // Minuspunkte fürs Liegenlassen (nur offene, nur wenn Punkte eingeschaltet); Tage mit ≥ 10 Min. Fokus zählen nicht
  const penalty = !task.done && on('punkte') ? latePenalty(task, today, me, workedDays) : 0
  const isFrog = task.frog === today && !task.done
  // Nach dem 3. Verschieben: bewusst entscheiden statt wieder schieben
  const needsDecision = !task.done && !task.someday && (task.postponed ?? 0) >= 3
  const goal = task.goalId && !hideGoal ? goals.find((g) => g.id === task.goalId) : undefined
  const progress = subtaskProgress(task.subtasks)
  const focusing = focus?.taskId === task.id

  return (
    <li
      draggable={!task.done}
      onDragStart={(e) => {
        e.dataTransfer.setData(TASK_DRAG_TYPE, String(task.id))
        e.dataTransfer.effectAllowed = 'copy'
      }}
      {...touchDragProps(task)}
      style={{ ...touchDragProps(task).style, viewTransitionName: `task-${task.id.replace(/[^a-zA-Z0-9_-]/g, '-')}` }}
      className={`group relative overflow-hidden rounded-xl ${task.done ? '' : 'cursor-grab active:cursor-grabbing'} ${focusing ? 'ring-2 ring-amber-400' : ''}`}
    >
      {/* Hintergrund beim Wischen: was beim Loslassen passiert */}
      {swipe.swiping && (
        <div
          aria-hidden
          className={`absolute inset-0 flex items-center px-4 text-sm font-semibold text-white ${
            swipe.dx > 0 ? 'justify-start bg-emerald-500' : 'justify-end bg-indigo-500'
          } ${Math.abs(swipe.dx) >= SWIPE_THRESHOLD ? '' : 'opacity-60'}`}
        >
          {swipe.dx > 0 ? (
            <span className="flex items-center gap-1.5">
              <Check className="size-5" /> {task.done ? 'Wieder offen' : 'Erledigt'}
            </span>
          ) : (
            <span className="flex items-center gap-1.5">
              Morgen <SkipForward className="size-5" />
            </span>
          )}
        </div>
      )}
      <div
        {...swipe.handlers}
        className={`relative flex items-start gap-3 px-3 py-2.5 ${swipe.swiping ? 'bg-white dark:bg-slate-900' : 'transition-transform duration-200 hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
        style={{ transform: swipe.dx ? `translateX(${swipe.dx}px)` : undefined, touchAction: 'pan-y' }}
      >
      <input
        type="checkbox"
        checked={task.done}
        onChange={(e) => {
          // „+20“ steigt vom Häkchen auf
          if (!task.done) {
            const r = e.currentTarget.getBoundingClientRect()
            floatPoints(r.left + r.width / 2, r.top, `+${taskPoints(task)}`)
          }
          toggle(task)
        }}
        aria-label={task.done ? 'Als offen markieren' : 'Als erledigt markieren'}
        className="check-pop mt-0.5 size-5 shrink-0 cursor-pointer accent-indigo-600"
      />
      <button onClick={openEditor} className="min-w-0 flex-1 text-left" title="Bearbeiten">
        <span className={task.done ? 'text-slate-400 line-through dark:text-slate-500' : ''}>{task.title}</span>
        {task.done && focusMinutes > 0 && (
          <span className="ml-2 text-xs text-amber-600 dark:text-amber-400" title="Insgesamt investierte Fokuszeit">
            ⏱️ {formatDuration(focusMinutes)}
          </span>
        )}
        {task.notes && !task.done && (
          <span className="mt-0.5 block truncate text-sm text-slate-500 dark:text-slate-400">{task.notes}</span>
        )}
        {(due || task.priority !== 3 || scheduledAt || goal || space || task.repeat || progress || areaOf(task) === 'arbeit' || focusMinutes > 0 || isFrog || task.someday || (task.postponed ?? 0) >= 2) && !task.done && (
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            {areaOf(task) === 'arbeit' && (
              <span className="flex items-center gap-1 rounded-full bg-sky-50 px-1.5 font-medium text-sky-700 ring-1 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/30">
                💼 Arbeit
              </span>
            )}
            {task.priority !== 3 && (
              <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                <span className={`size-2 rounded-full ${prio.dot}`} />
                {prio.label}
              </span>
            )}
            {due && <span className={`font-medium ${dueColors[due.state]}`}>{due.label}</span>}
            {isFrog && (
              <span className="rounded-full bg-emerald-50 px-1.5 font-medium text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30" title={`Frosch des Tages – vor ${FROG_BEFORE_HOUR} Uhr erledigt gibt es +${FROG_POINTS} Punkte`}>
                🐸 Frosch
              </span>
            )}
            {(task.postponed ?? 0) >= 2 && !needsDecision && (
              <span className="font-medium text-amber-700 dark:text-amber-400" title="So oft schon auf später verschoben">
                🔁 {task.postponed}× verschoben
              </span>
            )}
            {task.someday && <span className="text-slate-500 dark:text-slate-400">💭 Vielleicht später</span>}
            {penalty > 0 && (
              <span
                className="rounded-full bg-rose-50 px-1.5 font-medium text-rose-700 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30"
                title={`Liegengeblieben: −${LATE_PENALTY[task.priority]} Punkte pro Tag (höchstens ${LATE_MAX_DAYS} Tage). Erledigen oder neu planen stoppt den Abzug.`}
              >
                −{penalty} Pkt.
              </span>
            )}
            {overdue && !focusing && !needsDecision && (
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation()
                  startSmall()
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.stopPropagation(), startSmall())}
                className="rounded-full bg-amber-500 px-2 font-semibold text-white hover:bg-amber-600"
                title={`Einfach anfangen: ${START_MINUTES} Minuten Fokus. Stoppt den Abzug für heute.`}
              >
                ▶ Nur {START_MINUTES} Min.
              </span>
            )}
            {focusMinutes > 0 && (
              <span className="flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400" title="Insgesamt investierte Fokuszeit">
                ⏱️ {formatDuration(focusMinutes)}
              </span>
            )}
            {scheduledAt && (
              <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <Clock aria-hidden className="size-3.5" /> {scheduledAt} Uhr
              </span>
            )}
            {task.repeat && (
              <span className="flex items-center gap-1 text-violet-600 dark:text-violet-400">
                <RepeatIcon aria-hidden className="size-3.5" /> {repeatLabel(task.repeat)}
              </span>
            )}
            {progress && (
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <ListChecks aria-hidden className="size-3.5" /> {progress.done}/{progress.total}
                <span className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${progress.pct}%` }} />
                </span>
              </span>
            )}
            {goal && <span className="truncate text-slate-500 dark:text-slate-400">🎯 {goal.title}</span>}
            {space && (
              <span className="flex min-w-0 items-center gap-1.5 text-sky-700 dark:text-sky-300">
                <span className="truncate">
                  {space.emoji ? `${space.emoji} ` : '👥 '}
                  {space.title}
                </span>
                {task.assignee ? (
                  <span className="flex items-center gap-1">
                    → <Avatar email={task.assignee} size="sm" me={me} />
                  </span>
                ) : (
                  <span>· alle</span>
                )}
                {task.rotation?.length ? <span className="flex items-center gap-0.5">· <RepeatIcon aria-hidden className="size-3" /> abwechselnd</span> : null}
              </span>
            )}
          </span>
        )}
      </button>
      {/* Knöpfe: in schmalen Listen (compact, z. B. Woche) erst beim Darüberfahren, schwebend über der Zeile */}
      <div
        className={
          compact
            ? 'flex items-center lg:absolute lg:top-1.5 lg:right-1.5 lg:z-10 lg:hidden lg:rounded-lg lg:bg-white/95 lg:shadow-sm lg:ring-1 lg:ring-slate-200 lg:group-focus-within:flex lg:group-hover:flex dark:lg:bg-slate-900/95 dark:lg:ring-slate-700'
            : 'flex items-start'
        }
      >
      {/* 👏 für Erledigtes anderer – bzw. Anzeige, wer mich gefeiert hat */}
      {canGiveKudos(task, me) && (
        <button
          onClick={async (e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const given = await toggleKudos(task, me!)
            if (given) {
              floatPoints(r.left + r.width / 2, r.top, '👏')
              haptic(10)
            }
          }}
          aria-pressed={!!task.kudos?.includes(me!)}
          aria-label={`${shortName(task.doneBy)} applaudieren`}
          title={`${shortName(task.doneBy)} hat das erledigt – gut gemacht sagen`}
          className={`rounded-full px-2 py-0.5 text-sm ring-1 transition ${
            task.kudos?.includes(me!) ? 'bg-amber-100 ring-amber-300 dark:bg-amber-500/20 dark:ring-amber-500/40' : 'ring-slate-200 grayscale hover:grayscale-0 dark:ring-slate-700'
          }`}
        >
          👏
        </button>
      )}
      {task.done && task.doneBy === me && !!task.kudos?.length && (
        <span className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300" title="Applaus bekommen">
          👏 {task.kudos.map((k) => <Avatar key={k} email={k} size="sm" me={me} />)}
        </span>
      )}
      {!task.done && (
        <button
          onClick={() => setChecklistOpen((o) => !o)}
          aria-label="Checkliste"
          aria-expanded={checklistOpen}
          title="Checkliste (Unteraufgaben)"
          className={`rounded-md p-1.5 hover:text-indigo-600 focus:opacity-100 max-md:opacity-100 ${
            checklistOpen || progress ? 'text-slate-500 opacity-100' : 'text-slate-400 opacity-0 group-hover:opacity-100'
          }`}
        >
          <ListChecks aria-hidden className="size-4" />
        </button>
      )}
      {!task.done && (
        <button
          onClick={() => (focusing ? stopFocus() : startFocus(task))}
          aria-label={focusing ? 'Fokus beenden' : 'Fokus-Timer starten'}
          title={focusing ? 'Fokus beenden' : 'Fokus-Timer: konzentriert an dieser Aufgabe arbeiten'}
          className={`rounded-md p-1.5 hover:text-amber-600 focus:opacity-100 max-md:opacity-100 ${
            focusing ? 'text-amber-600 opacity-100' : 'text-slate-400 opacity-0 group-hover:opacity-100'
          }`}
        >
          <Timer aria-hidden className="size-4" />
        </button>
      )}
      {!task.done && !scheduledAt && (
        <button
          onClick={schedule}
          aria-label="In den Tagesplan einplanen"
          title="In die nächste freie Stunde einplanen"
          className="rounded-md p-1.5 text-slate-400 opacity-0 group-hover:opacity-100 hover:text-indigo-600 focus:opacity-100 max-md:opacity-100"
        >
          <CalendarClock aria-hidden className="size-4" />
        </button>
      )}
      {!task.done && task.dueDate && task.dueDate <= todayISO() && (
        <button
          onClick={toTomorrow}
          aria-label="Auf morgen verschieben"
          title="Auf morgen verschieben"
          className="rounded-md p-1.5 text-slate-400 opacity-0 group-hover:opacity-100 hover:text-indigo-600 focus:opacity-100 max-md:opacity-100"
        >
          <SkipForward aria-hidden className="size-4" />
        </button>
      )}
      <button
        onClick={remove}
        aria-label="Aufgabe löschen"
        className="rounded-md p-1.5 text-slate-400 opacity-0 group-hover:opacity-100 hover:text-rose-600 focus:opacity-100 max-md:opacity-100"
      >
        <X aria-hidden className="size-4" />
      </button>
      </div>
      </div>
      {needsDecision && !editing && (
        <div className="mx-2 mb-2 rounded-xl bg-amber-50 p-2.5 text-sm ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30">
          <p className="font-medium text-amber-900 dark:text-amber-200">🔁 Schon {task.postponed}× verschoben – was jetzt?</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button onClick={startSmall} className="rounded-full bg-amber-500 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-600">
              ▶ Nur {START_MINUTES} Min. anfangen
            </button>
            <button onClick={() => setChecklistOpen(true)} className={decisionBtn} title="In kleine Schritte zerlegen – der erste höchstens 15 Minuten">
              ✂️ Zerlegen
            </button>
            <button onClick={openEditor} className={decisionBtn} title="Fest mit Uhrzeit einplanen oder an jemanden abgeben">
              📅 Fest einplanen / abgeben
            </button>
            <button onClick={someday} className={decisionBtn} title="Bewusst zurückstellen – ohne Datum und ohne Abzug">
              💭 Vielleicht später
            </button>
          </div>
        </div>
      )}
      {task.someday && !task.done && (
        <div className="mx-2 mb-2">
          <button onClick={() => setSomeday(task, false)} className={decisionBtn}>
            ↩ Wieder aufnehmen
          </button>
        </div>
      )}
      {checklistOpen && !task.done && <Checklist task={task} />}
      {isMobile && (
        <BottomSheet open={editing} onClose={() => setEditing(false)} title="Aufgabe bearbeiten">
          <TaskEditor task={task} block={editBlock} goals={goals} space={space} onClose={() => setEditing(false)} inSheet />
        </BottomSheet>
      )}
    </li>
  )
}

/** Unteraufgaben einer Aufgabe: abhaken, hinzufügen, löschen. */
function Checklist({ task }: { task: Task }) {
  const [title, setTitle] = useState('')
  return (
    <div className="mt-2 ml-8 border-l-2 border-slate-200 pl-3 dark:border-slate-700">
      <ul className="grid gap-1">
        {(task.subtasks ?? []).map((s) => (
          <li key={s.id} className="group/sub flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={s.done}
              onChange={() => toggleSubtask(task, s.id)}
              aria-label={s.done ? `${s.title} wieder öffnen` : `${s.title} abhaken`}
              className="size-4 accent-emerald-600"
            />
            <span className={`flex-1 ${s.done ? 'text-slate-400 line-through' : ''}`}>{s.title}</span>
            <button
              onClick={() => deleteSubtask(task, s.id)}
              aria-label={`${s.title} löschen`}
              className="px-1 text-slate-400 opacity-0 group-hover/sub:opacity-100 hover:text-rose-600 max-md:opacity-100"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const t = title
          setTitle('')
          await addSubtask(task, t)
        }}
        className="mt-1"
      >
        <input
          autoFocus={!task.subtasks?.length}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="+ Unteraufgabe (Enter)"
          aria-label="Neue Unteraufgabe"
          className="w-full bg-transparent py-1 text-sm outline-none placeholder:text-slate-400"
        />
      </form>
    </div>
  )
}

function TaskEditor({
  task,
  block,
  goals,
  space,
  onClose,
  inSheet,
}: {
  task: Task
  block?: TimeBlock
  goals: Goal[]
  space?: Space
  onClose: () => void
  /** Im Fenster von unten: ohne eigenen Rahmen */
  inSheet?: boolean
}) {
  const [title, setTitle] = useState(task.title)
  const [notes, setNotes] = useState(task.notes ?? '')
  const [priority, setPriority] = useState<Priority>(task.priority)
  const [dueDate, setDueDate] = useState(task.dueDate ?? '')
  const [start, setStart] = useState(block?.start ?? '')
  const [end, setEnd] = useState(block?.end ?? '')
  const [goalId, setGoalId] = useState<string | undefined>(task.goalId)
  const [assignee, setAssignee] = useState(task.assignee ?? '')
  const [repeat, setRepeat] = useState<Repeat | ''>(task.repeat ?? '')
  const [rotate, setRotate] = useState(!!task.rotation?.length)
  const [area, setArea] = useState<Area>(areaOf(task))
  const me = useMyEmail()
  // Mitglieder des Bereichs (nur bei gemeinsamen Aufgaben)
  const members = useLiveQuery(() => (space ? db.members.where('realmId').equals(space.realmId).toArray() : []), [space?.realmId]) ?? []
  const people = space ? assignableEmails(space, members.map((m) => m.email)) : []

  const timeError = timeRangeError(start, end)
  const canSave = !!title.trim() && !timeError

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!canSave) return
    // Abwechselnd: Reihenfolge ab der zuständigen Person (sonst ab mir); nur mit Wiederholung
    const rotation = space && repeat && rotate && people.length > 1 ? makeRotation(people, assignee || me) : undefined
    await saveTaskWithTime(
      task,
      {
        title: title.trim(),
        notes: notes.trim() || undefined,
        priority,
        dueDate: dueDate || undefined,
        goalId,
        repeat: repeat || undefined,
        ...(space ? {} : { area }),
        ...(space ? { assignee: (rotation ? rotation[0] : assignee) || undefined, rotation } : {}),
      },
      { start, end },
      block,
    )
    onClose()
  }

  return (
    <div
      className={
        inSheet
          ? ''
          : 'my-1 rounded-2xl bg-white p-3 shadow-md ring-2 ring-indigo-500/40 dark:bg-slate-900 dark:ring-indigo-400/40'
      }
    >
      <form onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && onClose()} className="grid gap-2.5">
        {/* Titel */}
        <div className="flex items-center gap-2">
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
            <Pencil className="size-4" strokeWidth={2.25} />
          </span>
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Titel"
            placeholder="Titel der Aufgabe"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-base font-medium outline-none placeholder:text-slate-400"
          />
        </div>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notizen (optional)"
          aria-label="Notizen"
          rows={2}
          className={`${softField} resize-y`}
        />

        {/* Optionen als Pillen – wie bei „Neue Aufgabe“ */}
        <div className="flex flex-wrap items-center gap-1.5">
          {!space && <AreaPills value={area} onChange={setArea} />}
          <PriorityPills value={priority} onChange={setPriority} />
          <DatePills value={dueDate} onChange={setDueDate} />
          <TimePill
            start={start}
            end={end}
            onChange={(s, e) => {
              setStart(s)
              setEnd(e)
            }}
            clearLabel={block ? 'Aus dem Tagesplan entfernen' : 'Keine Zeit'}
          />
          <RepeatPill value={repeat} onChange={setRepeat} />
          <SelectPill value={goalId ?? ''} onChange={(v) => setGoalId(v || undefined)} label="Monatsziel" active={!!goalId} icon="goal">
            <option value="">Kein Ziel</option>
            {selectableGoals(goals, task.goalId).map((g) => (
              <option key={g.id} value={g.id}>
                {g.title} ({monthLabel(g.month).split(' ')[0]})
              </option>
            ))}
          </SelectPill>
          {space && (
            <SelectPill value={assignee} onChange={setAssignee} label="Zuständig" active={!!assignee}>
              <option value="">👥 Für alle</option>
              {people.map((p) => (
                <option key={p} value={p}>
                  👤 {p === me ? 'Ich' : shortName(p)}
                </option>
              ))}
            </SelectPill>
          )}
          {space && repeat && people.length > 1 && <RotatePill checked={rotate} onChange={setRotate} />}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
          {(start || repeat) && !dueDate && !timeError && <span className="text-slate-500 dark:text-slate-400">→ wird für heute geplant</span>}
          {timeError && <span className="text-rose-600 dark:text-rose-400">{timeError}</span>}
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-indigo-600/25 transition hover:bg-indigo-500 active:scale-95 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
            >
              <Check aria-hidden className="size-4" strokeWidth={2.5} />
              Speichern
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
