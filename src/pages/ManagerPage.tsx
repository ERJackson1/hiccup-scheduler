import { useState } from 'react'
import { AssignmentGrid } from '../components/AssignmentGrid'
import { CopyButton } from '../components/CopyButton'
import { HoursEditor } from '../components/HoursEditor'
import { buildSchedule } from '../buildSchedule'
import { classShiftTimes, finalsHours, rebuildShifts, regularHours, SHOP_RULES } from '../model/defaults'
import { postedWeek, postedWeekCsv } from '../model/exportSchedule'
import { gridRows, shiftLabel } from '../model/gridRows'
import { importOldScheduler, looksLikeOldScheduler } from '../model/importOld'
import { buildRequest, parseHash, requestHash } from '../model/links'
import { minimumsExceedWeek, weeklyHours } from '../model/rules'
import {
  addResponse,
  fileName,
  keepLatestEdits,
  nextSemester,
  parseSemesterFile,
  removeBarista,
  serialize,
  suggestedSemesterName,
} from '../model/semesterFile'
import {
  DAYS,
  DAY_LABELS,
  ROLES,
  ROLE_LABELS,
  type Barista,
  type Role,
  type ScheduleKind,
  type ScheduleSetup,
  type SemesterFile,
  type ShiftBlock,
  type WeeklyHours,
} from '../model/types'
import { downloadText } from '../storage'

interface Props {
  file: SemesterFile
  /** Takes the new file, or a function from the latest file to the new one. */
  onChange: (file: SemesterFile | ((latest: SemesterFile) => SemesterFile)) => void
  /** True when everything here is in the last saved or opened semester file. */
  saved: boolean
  onSaved: (file: SemesterFile) => void
  notice: string | null
  onNotice: (notice: string | null) => void
  /** The tab shown: the semester template or finals week. */
  kind: ScheduleKind
  onKind: (kind: ScheduleKind) => void
}

const KIND_LABELS: Record<ScheduleKind, string> = {
  semester: 'Semester template',
  finals: 'Finals week',
}

/** The schedules' names in a sentence. */
const KIND_NAMES: Record<ScheduleKind, string> = { semester: 'the semester template', finals: 'finals week' }

const DATA_REPO = 'https://github.com/ERJackson1/hiccup-scheduler-data'

export function ManagerPage({ file, onChange, saved, onSaved, notice, onNotice, kind, onKind: setKind }: Props) {
  const [building, setBuilding] = useState<ScheduleKind | null>(null)
  // The note belongs to the schedule that was built, so it isn't shown on the other tab.
  const [buildNote, setBuildNote] = useState<{ kind: ScheduleKind; text: string } | null>(null)
  const schedule = file.schedules[kind]

  function updateSchedule(next: Partial<ScheduleSetup>) {
    onChange({ ...file, schedules: { ...file.schedules, [kind]: { ...schedule, ...next } } })
  }

  /** New hours or shift times: the shifts follow at once, keeping staffing changes on shifts that still exist. */
  function updateShape(next: { hours?: WeeklyHours; shiftTimes?: WeeklyHours | undefined }) {
    const shaped = { ...schedule, ...next }
    updateSchedule({ ...next, shifts: rebuildShifts(shaped, file.defaults.baristasPerShift) })
  }

  /** Puts back the shop's usual hours, one-hour shifts and staffing for this schedule. Assignments are kept. */
  function resetToUsual() {
    const hours = kind === 'finals' ? finalsHours() : regularHours()
    const plain = { ...schedule, hours, shiftTimes: undefined, shifts: [] }
    updateSchedule({ hours, shiftTimes: undefined, shifts: rebuildShifts(plain, 3) })
  }

  function updateBarista(id: string, next: Partial<Barista>) {
    onChange({ ...file, baristas: file.baristas.map((b) => (b.id === id ? { ...b, ...next } : b)) })
  }

  function save() {
    downloadText(fileName(file), serialize(file))
    onSaved(file)
  }

  const unsavedWarning = saved ? '' : ' You have changes that are not in a saved semester file yet.'

  async function openFile(input: HTMLInputElement) {
    const chosen = input.files?.[0]
    input.value = ''
    if (!chosen) return
    try {
      const text = await chosen.text()
      const data = safeJson(text)
      if (looksLikeOldScheduler(data)) {
        if (!window.confirm(`Bring in the old scheduler's file? It replaces the availability and schedule in ${KIND_NAMES[kind]}.${unsavedWarning}`)) return
        const result = importOldScheduler(file, data, kind)
        onChange(result.file)
        onNotice(`Imported ${chosen.name} from the old scheduler into ${KIND_NAMES[kind]}. ${result.notes.join(' ')}`)
        return
      }
      const opened = parseSemesterFile(text)
      if (!saved && !window.confirm(`Open ${chosen.name}? It replaces what's here.${unsavedWarning}`)) return
      onChange(opened)
      onSaved(opened)
      onNotice(`Opened ${chosen.name}.`)
    } catch (error) {
      onNotice((error as Error).message)
    }
  }

  function startNextSemester() {
    const name = window.prompt(
      `Start the next semester? The roster, labels and semester hours stay, and finals week goes back to the usual finals hours. Last semester's availability and schedules are cleared.${unsavedWarning}\n\nName the new semester:`,
      suggestedSemesterName(),
    )
    if (name === null) return
    onChange(nextSemester(file, name.trim() || suggestedSemesterName()))
    setBuildNote(null)
    onNotice('Started the next semester. Send the new availability link below; links from last semester no longer work.')
  }

  function importResponse(link: string) {
    const parsed = parseHash(link)
    if (parsed.page !== 'response') {
      onNotice(parsed.page === 'invalid' ? parsed.reason : 'That is not a barista response link.')
      return
    }
    try {
      onChange(addResponse(file, parsed.response))
      const name = file.baristas.find((b) => b.id === parsed.response.baristaId)?.name
      onNotice(`Added ${name}'s availability to ${KIND_NAMES[parsed.response.kind]}.`)
    } catch (error) {
      onNotice((error as Error).message)
    }
  }

  async function build() {
    const built = kind
    const start = schedule
    setBuilding(built)
    setBuildNote(null)
    const result = await buildSchedule({ schedule: start, baristas: file.baristas, rules: SHOP_RULES, defaults: file.defaults })
    setBuilding(null)
    // Apply to the latest file, so nothing changed while it was building is lost.
    onChange((latest) => {
      const now = latest.schedules[built]
      return {
        ...latest,
        schedules: { ...latest.schedules, [built]: { ...now, assignments: keepLatestEdits(result.assignments, start, now, latest) } },
      }
    })
    const strict = result.problems.filter((p) => p.severity === 'strict').length
    const tight = minimumsExceedWeek(start, file.baristas, file.defaults)
      ? ' The minimums add up to more hours than the week has, so some people are up to an hour under theirs.'
      : ''
    setBuildNote({
      kind: built,
      text:
        (strict === 0
          ? 'Built the schedule. Nothing must be fixed.'
          : `Built the best schedule this availability allows. ${strict} thing${strict === 1 ? '' : 's'} under Must fix can't be solved by rearranging: fill them by hand or ask for more availability.`) + tight,
    })
  }

  const requestLink = `${location.origin}${location.pathname}${requestHash(buildRequest(file, kind))}`
  const responded = file.baristas.filter((b) => schedule.responses[b.id])
  const waiting = file.baristas.filter((b) => !schedule.responses[b.id])

  return (
    <main>
      <header>
        <h1>Hiccup Scheduler</h1>
        <p className="muted">{file.semesterName || 'Unnamed semester'}</p>
      </header>

      {notice && (
        <p className="notice" role="status">
          {notice}{' '}
          <button type="button" className="link" onClick={() => onNotice(null)}>
            Dismiss
          </button>
        </p>
      )}
      {!saved && (
        <p className="notice unsaved" role="status">
          Changes here aren't in a saved semester file yet. The browser only keeps a temporary copy.{' '}
          <button type="button" onClick={save}>
            Save semester file
          </button>
        </p>
      )}

      <section className="file-bar">
        <label>
          Semester{' '}
          <input value={file.semesterName} onChange={(e) => onChange({ ...file, semesterName: e.target.value })} />
        </label>
        <div className="row">
          <button type="button" onClick={save}>
            Save semester file
          </button>
          <label className="button">
            Open semester file
            <input type="file" accept=".json,application/json" hidden onChange={(e) => openFile(e.target)} />
          </label>
          <button type="button" className="secondary" onClick={startNextSemester}>
            Start next semester
          </button>
        </div>
      </section>

      <nav className="tabs" aria-label="Schedule">
        {(['semester', 'finals'] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === kind}
            onClick={() => setKind(k)}
          >
            {KIND_LABELS[k]}
          </button>
        ))}
      </nav>

      <section>
        <h2>1. Roster</h2>
        <p className="muted">
          Every shift with a new hire needs a manager or veteran. Use Barista when the other labels don't fit. Labels
          never appear on the posted schedule. Leave hours blank to use the defaults
          {kind === 'finals' ? '; finals week has no minimum' : ''}.
        </p>
        <div className="scroll">
          <table className="grid">
            <thead>
              <tr>
                <th>Name</th>
                <th>Label</th>
                <th>Min hours</th>
                <th>Max hours</th>
                <th>Scheduled</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {file.baristas.map((b) => {
                const hours = weeklyHours(schedule, b.id)
                const min = kind === 'finals' ? 0 : (b.minHours ?? file.defaults.minHours)
                return (
                  <tr key={b.id}>
                    <td>
                      <input value={b.name} aria-label="Name" onChange={(e) => updateBarista(b.id, { name: e.target.value })} />
                    </td>
                    <td>
                      <select value={b.role} aria-label="Label" onChange={(e) => updateBarista(b.id, { role: e.target.value as Role })}>
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <NumberInput
                        label={`${b.name} minimum hours`}
                        value={b.minHours}
                        placeholder={String(file.defaults.minHours)}
                        onChange={(minHours) => updateBarista(b.id, { minHours })}
                      />
                    </td>
                    <td>
                      <NumberInput
                        label={`${b.name} maximum hours`}
                        value={b.maxHours}
                        placeholder={String(file.defaults.maxHours)}
                        onChange={(maxHours) => updateBarista(b.id, { maxHours })}
                      />
                    </td>
                    <td className={hours < min ? 'under' : undefined}>{round(hours)}</td>
                    <td>
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          const who = b.name || 'this barista'
                          if (window.confirm(`Remove ${who}? They come off both schedules and their availability is deleted.`)) {
                            onChange(removeBarista(file, b.id))
                          }
                        }}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button
            type="button"
            onClick={() =>
              onChange({ ...file, baristas: [...file.baristas, { id: crypto.randomUUID(), name: '', role: 'newHire' }] })
            }
          >
            Add barista
          </button>
          <span className="muted">
            Default weekly hours: minimum{' '}
            <NumberInput
              label="Default minimum hours"
              value={file.defaults.minHours}
              onChange={(minHours) => onChange({ ...file, defaults: { ...file.defaults, minHours: minHours ?? 0 } })}
            />{' '}
            maximum{' '}
            <NumberInput
              label="Default maximum hours"
              value={file.defaults.maxHours}
              onChange={(maxHours) => onChange({ ...file, defaults: { ...file.defaults, maxHours: maxHours ?? 0 } })}
            />
          </span>
        </div>
      </section>

      <section>
        <h2>2. Availability</h2>
        <p>Send this link to every barista. Add everyone to the roster first: anyone added later needs a new link.</p>
        <div className="row">
          <input readOnly value={requestLink} aria-label="Availability link" className="wide" onFocus={(e) => e.target.select()} />
          <CopyButton text={requestLink} />
        </div>
        <p>When a barista sends back their link, open it in this browser, or paste it here:</p>
        <PasteResponse onSubmit={importResponse} />
        <p>
          <strong>Waiting on ({waiting.length}):</strong> {waiting.map((b) => b.name || 'Unnamed').join(', ') || 'nobody'}
          <br />
          <span className="muted">
            Responded ({responded.length}): {responded.map((b) => b.name || 'Unnamed').join(', ') || 'nobody yet'}
          </span>
        </p>
      </section>

      <section>
        <h2>3. Build and check</h2>
        <div className="row">
          <button type="button" disabled={building !== null || responded.length === 0} onClick={build}>
            {building === kind ? 'Building… (up to 20 seconds)' : building ? 'Building the other schedule…' : 'Build schedule'}
          </button>
          <span className="muted">Replaces every shift that isn't set by hand.</span>
        </div>
        {buildNote?.kind === kind && (
          <p className="notice" role="status">
            {buildNote.text}
          </p>
        )}
        <AssignmentGrid
          file={file}
          kind={kind}
          onChange={onChange}
        />
      </section>

      <section>
        <h2>4. Post and save</h2>
        <div className="row">
          <a className="button" href={`#print/${kind}`}>
            Print or save as PDF
          </a>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              downloadText(
                `${fileName(file).replace(/\.json$/, '')}-${kind}-schedule.csv`,
                postedWeekCsv(postedWeek(file, kind)),
                'text/csv',
              )
            }
          >
            Download spreadsheet
          </button>
        </div>
        <div className="row">
          <button type="button" onClick={save}>
            Save semester file
          </button>
          <span>
            then upload it to the private <a href={DATA_REPO}>data repository</a>.
          </span>
        </div>
      </section>

      <details className="advanced">
        <summary>Shop hours, shifts and staffing (only when the shop's hours change)</summary>
        <section>
          <h2>{KIND_LABELS[kind]}: shop hours</h2>
          <HoursEditor hours={schedule.hours} onChange={(hours) => updateShape({ hours })} />
          <div className="row">
            <button type="button" className="secondary" onClick={resetToUsual}>
              {kind === 'finals' ? 'Reset to usual finals hours and staffing' : 'Reset to regular hours and staffing'}
            </button>
            {kind === 'finals' && (
              <button
                type="button"
                className="secondary"
                onClick={() => updateShape({ hours: structuredClone(file.schedules.semester.hours) })}
              >
                Copy hours from the semester template
              </button>
            )}
          </div>
        </section>
        <section>
          <h2>{KIND_LABELS[kind]}: baristas per shift</h2>
          <p className="muted">The shifts follow the shop hours. Change any number here.</p>
          <ShiftGrid shifts={schedule.shifts} onChange={(shifts) => updateSchedule({ shifts })} />
        </section>
        <section>
          <h2>{KIND_LABELS[kind]}: shift times</h2>
          {schedule.shiftTimes ? (
            <>
              <HoursEditor
                hours={schedule.shiftTimes}
                onChange={(shiftTimes) => updateShape({ shiftTimes })}
                merge={false}
                heading="Shift times"
                noun={{ start: 'shift starts', end: 'shift ends', add: 'Add shift', empty: 'One-hour shifts' }}
              />
              <button type="button" className="link" onClick={() => updateShape({ shiftTimes: undefined })}>
                Use plain one-hour shifts instead
              </button>
            </>
          ) : (
            <p>
              This schedule uses one-hour shifts.{' '}
              <button type="button" className="link" onClick={() => updateShape({ shiftTimes: classShiftTimes() })}>
                Use class-period shift times
              </button>
            </p>
          )}
        </section>
        <section>
          <h2>Old scheduler files</h2>
          <p className="muted">
            To bring in an export from the old scheduler, pick the Semester template or Finals week tab, then press Open
            semester file and choose it. Everyone comes in as a veteran, so fix the labels afterwards.
          </p>
        </section>
      </details>
    </main>
  )
}

const round = (n: number) => Math.round(n * 10) / 10

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function NumberInput({
  value,
  placeholder,
  label,
  onChange,
}: {
  value: number | undefined
  placeholder?: string
  label?: string
  onChange: (value: number | undefined) => void
}) {
  return (
    <input
      type="number"
      min={0}
      inputMode="numeric"
      className="narrow"
      aria-label={label}
      value={value ?? ''}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))}
    />
  )
}

function PasteResponse({ onSubmit }: { onSubmit: (link: string) => void }) {
  const [link, setLink] = useState('')
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(link)
        setLink('')
      }}
    >
      <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste a response link" className="wide" />
      <button type="submit" disabled={!link.trim()}>
        Add response
      </button>
    </form>
  )
}

/** Shift times down the side, days across the top; each cell is one shift's headcount. */
function ShiftGrid({ shifts, onChange }: { shifts: ShiftBlock[]; onChange: (shifts: ShiftBlock[]) => void }) {
  const days = DAYS.filter((d) => shifts.some((s) => s.day === d))
  if (shifts.length === 0) return <p className="muted">No shifts. Add shop hours above.</p>
  return (
    <div className="scroll">
      <table className="grid">
        <thead>
          <tr>
            <th>Shift</th>
            {days.map((d) => (
              <th key={d}>{DAY_LABELS[d]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {gridRows(shifts).map((row) => (
            <tr key={row.start}>
              <td>{row.label}</td>
              {days.map((day) => {
                const shift = shifts.find((s) => s.day === day && s.start === row.start)
                const within = shifts.find((s) => s.day === day && s.start < row.start && s.end > row.start)
                if (within) return <td key={day} className="muted">Shift continues</td>
                return (
                  <td key={day}>
                    {shift && row.mixed && <div className="muted">{shiftLabel(shift)}</div>}
                    {shift?.opening ? (
                      <span title="A shop rule: the opening shift always has exactly this many baristas.">
                        {shift.needed} (opening)
                      </span>
                    ) : shift?.reopening ? (
                      <span title="A shop rule: the first shift after dinner always has exactly this many baristas.">
                        {shift.needed} (after dinner)
                      </span>
                    ) : shift ? (
                      <NumberInput
                        label={`${DAY_LABELS[day]} ${shiftLabel(shift)} baristas`}
                        value={shift.needed}
                        onChange={(needed) =>
                          onChange(shifts.map((x) => (x.id === shift.id ? { ...x, needed: needed ?? 1 } : x)))
                        }
                      />
                    ) : (
                      <span className="muted">Closed</span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
