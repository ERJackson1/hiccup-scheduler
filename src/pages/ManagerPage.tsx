import { useState } from 'react'
import { AssignmentGrid } from '../components/AssignmentGrid'
import { generateSchedule } from '../model/engine'
import { HoursEditor } from '../components/HoursEditor'
import {
  classShiftTimes,
  finalsHours,
  layoutFrom,
  newSemesterFile,
  regularHours,
  shiftsFromHours,
  usualStaffing,
} from '../model/defaults'
import { gridRows, shiftLabel } from '../model/gridRows'
import { buildRequest, parseHash, requestHash } from '../model/links'
import { looksLikeOldScheduler, importOldScheduler } from '../model/importOld'
import { addResponse, fileName, overrideShift, parseSemesterFile, serialize } from '../model/semesterFile'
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
} from '../model/types'
import { postedWeek, postedWeekCsv } from '../model/exportSchedule'
import { downloadText } from '../storage'

interface Props {
  file: SemesterFile
  onChange: (file: SemesterFile) => void
}

const KIND_LABELS: Record<ScheduleKind, string> = {
  semester: 'Semester template',
  finals: 'Finals week',
}

export function ManagerPage({ file, onChange }: Props) {
  const [kind, setKind] = useState<ScheduleKind>('semester')
  const [message, setMessage] = useState<string | null>(null)
  const schedule = file.schedules[kind]

  function updateSchedule(next: Partial<ScheduleSetup>) {
    onChange({ ...file, schedules: { ...file.schedules, [kind]: { ...schedule, ...next } } })
  }

  /** Puts back the shop's usual hours, one-hour shifts and staffing for this schedule. Assignments are kept. */
  function resetToUsual() {
    const hours = kind === 'finals' ? finalsHours() : regularHours()
    const defaults = { ...file.defaults, baristasPerShift: 3 }
    const shifts = shiftsFromHours(hours, usualStaffing(kind, 3), layoutFrom(file.rules))
    const next: ScheduleSetup = { ...schedule, hours, shifts, shiftTimes: undefined }
    onChange({ ...file, defaults, schedules: { ...file.schedules, [kind]: next } })
  }

  function updateBarista(id: string, next: Partial<Barista>) {
    onChange({ ...file, baristas: file.baristas.map((b) => (b.id === id ? { ...b, ...next } : b)) })
  }

  async function openFile(input: HTMLInputElement) {
    const chosen = input.files?.[0]
    input.value = ''
    if (!chosen) return
    try {
      const text = await chosen.text()
      const data = safeJson(text)
      if (looksLikeOldScheduler(data)) {
        // A file exported by the old scheduler goes into whichever schedule tab is open.
        const result = importOldScheduler(file, data, kind)
        onChange(result.file)
        setMessage(`Imported ${chosen.name} from the old scheduler into ${KIND_LABELS[kind]}. ${result.notes.join(' ')}`)
        return
      }
      onChange(parseSemesterFile(text))
      setMessage(`Opened ${chosen.name}.`)
    } catch (error) {
      setMessage((error as Error).message)
    }
  }

  function importResponse(link: string) {
    const parsed = parseHash(link)
    if (parsed.page !== 'response') {
      setMessage(parsed.page === 'invalid' ? parsed.reason : 'That is not a barista response link.')
      return
    }
    try {
      onChange(addResponse(file, parsed.response))
      const name = file.baristas.find((b) => b.id === parsed.response.baristaId)?.name
      setMessage(`Added ${name}'s availability to ${KIND_LABELS[parsed.response.kind]}.`)
    } catch (error) {
      setMessage((error as Error).message)
    }
  }

  const requestLink = `${location.origin}${location.pathname}${requestHash(buildRequest(file, kind))}`
  const responded = file.baristas.filter((b) => schedule.responses[b.id])
  const waiting = file.baristas.filter((b) => !schedule.responses[b.id])

  return (
    <main>
      <header>
        <h1>Hiccup Scheduler</h1>
        <p className="muted">Your work is kept in this browser. Save the semester file to keep it for good.</p>
      </header>

      {message && (
        <p className="notice" role="status">
          {message}{' '}
          <button type="button" className="link" onClick={() => setMessage(null)}>
            Dismiss
          </button>
        </p>
      )}

      <section>
        <h2>Semester</h2>
        <p className="muted">
          To bring in data from the old scheduler, first pick the Semester template or Finals week tab below, then
          open the old scheduler's export file here.
        </p>
        <label>
          Semester name{' '}
          <input value={file.semesterName} onChange={(e) => onChange({ ...file, semesterName: e.target.value })} />
        </label>
        <div className="row">
          <button type="button" onClick={() => downloadText(fileName(file), serialize(file))}>
            Save semester file
          </button>
          <label className="button" title="Also opens a file exported from the old scheduler">
            Open semester file
            <input type="file" accept=".json,application/json" hidden onChange={(e) => openFile(e.target)} />
          </label>
          <button
            type="button"
            onClick={() => {
              if (confirmReplace()) onChange(newSemesterFile('New semester'))
            }}
          >
            Start a new semester
          </button>
        </div>
      </section>

      <section>
        <h2>Baristas</h2>
        <p className="muted">
          Label each barista as a new hire, veteran or manager. The management team decides who is a veteran. Every
          shift with a new hire needs a manager or veteran. Minimum hours apply to the semester template only; finals
          week has no minimum.
        </p>
        <p className="muted">
          Default weekly hours: minimum{' '}
          <NumberInput
            value={file.defaults.minHours}
            onChange={(minHours) => onChange({ ...file, defaults: { ...file.defaults, minHours: minHours ?? 0 } })}
          />{' '}
          maximum{' '}
          <NumberInput
            value={file.defaults.maxHours}
            onChange={(maxHours) => onChange({ ...file, defaults: { ...file.defaults, maxHours: maxHours ?? 0 } })}
          />
        </p>
        <table className="grid">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Min hours</th>
              <th>Max hours</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {file.baristas.map((b) => (
              <tr key={b.id}>
                <td>
                  <input value={b.name} aria-label="Name" onChange={(e) => updateBarista(b.id, { name: e.target.value })} />
                </td>
                <td>
                  <select value={b.role} aria-label="Role" onChange={(e) => updateBarista(b.id, { role: e.target.value as Role })}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <NumberInput
                    value={b.minHours}
                    placeholder={String(file.defaults.minHours)}
                    onChange={(minHours) => updateBarista(b.id, { minHours })}
                  />
                </td>
                <td>
                  <NumberInput
                    value={b.maxHours}
                    placeholder={String(file.defaults.maxHours)}
                    onChange={(maxHours) => updateBarista(b.id, { maxHours })}
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="link"
                    onClick={() => onChange({ ...file, baristas: file.baristas.filter((x) => x.id !== b.id) })}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...file,
              baristas: [...file.baristas, { id: crypto.randomUUID(), name: '', role: 'newHire' }],
            })
          }
        >
          Add barista
        </button>
      </section>

      <nav className="tabs" aria-label="Schedule">
        {(['semester', 'finals'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={k === kind} onClick={() => setKind(k)}>
            {KIND_LABELS[k]}
          </button>
        ))}
      </nav>

      <section>
        <h2>{KIND_LABELS[kind]}: shop hours</h2>
        {kind === 'finals' && (
          <button
            type="button"
            onClick={() => updateSchedule({ hours: structuredClone(file.schedules.semester.hours) })}
          >
            Copy hours from the semester template
          </button>
        )}
        <HoursEditor hours={schedule.hours} onChange={(hours) => updateSchedule({ hours })} />
        <button type="button" onClick={resetToUsual}>
          {kind === 'finals' ? 'Reset to usual finals hours and staffing' : 'Reset to regular hours and staffing'}
        </button>
      </section>

      <section>
        <h2>{KIND_LABELS[kind]}: shifts</h2>
        <p className="muted">
          Each day opens with one 2-hour opening shift (7 to 9 AM) with exactly 2 baristas, and the first hour after
          dinner (7 PM) also has exactly 2. Every other shift is one hour. Rebuilding fills in the usual numbers: 3 on
          most hours, 2 at 4 PM Monday to Thursday, and 2 at 9 AM on Thursday in the semester template. Change any
          shift here. After changing the shop hours, the shift times or these rules, press Rebuild shifts.
        </p>
        <details>
          <summary>Change the shift times</summary>
          <p className="muted">
            Each day's shifts are cut to the shop hours above. After any change here or to the shop hours, press
            Rebuild shifts.
          </p>
          {schedule.shiftTimes ? (
            <HoursEditor
              hours={schedule.shiftTimes}
              onChange={(shiftTimes) => updateSchedule({ shiftTimes })}
              merge={false}
              heading="Shift times"
              noun={{ start: 'shift starts', end: 'shift ends', add: 'Add shift', empty: 'One-hour shifts' }}
            />
          ) : (
            <p>This schedule uses plain one-hour shifts.</p>
          )}
          <button type="button" className="link" onClick={() => updateSchedule({ shiftTimes: classShiftTimes() })}>
            Use class-period shift times
          </button>{' '}
          {schedule.shiftTimes && (
            <button type="button" className="link" onClick={() => updateSchedule({ shiftTimes: undefined })}>
              Use plain one-hour shifts instead
            </button>
          )}
        </details>
        <button
          type="button"
          onClick={() =>
            updateSchedule({
              shifts: shiftsFromHours(
                schedule.hours,
                usualStaffing(kind, file.defaults.baristasPerShift),
                layoutFrom(file.rules),
                schedule.shiftTimes,
              ),
            })
          }
        >
          Rebuild shifts
        </button>{' '}
        <span className="muted">
          Baristas per shift by default{' '}
          <NumberInput
            value={file.defaults.baristasPerShift}
            onChange={(n) => onChange({ ...file, defaults: { ...file.defaults, baristasPerShift: n ?? 1 } })}
          />
        </span>
        <ShiftGrid
          shifts={schedule.shifts}
          onChange={(shifts) => updateSchedule({ shifts })}
        />
      </section>

      <section>
        <h2>Scheduling rules</h2>
        <p className="muted">These apply to both schedules. The PDF guide explains why each one exists.</p>
        <label className="slot">
          <input
            type="checkbox"
            checked={file.rules.keepHoursTogether}
            onChange={(e) => onChange({ ...file, rules: { ...file.rules, keepHoursTogether: e.target.checked } })}
          />
          Keep each barista's hours on a day together instead of spread out
        </label>
        <br />
        <label className="slot">
          At most{' '}
          <NumberInput
            value={file.rules.maxConsecutiveHours}
            onChange={(n) => onChange({ ...file, rules: { ...file.rules, maxConsecutiveHours: n ?? 1 } })}
          />{' '}
          hours in a row
        </label>
        <br />
        <label className="slot">
          Prefer at least{' '}
          <NumberInput
            value={file.rules.preferredMinConsecutiveHours}
            onChange={(n) => onChange({ ...file, rules: { ...file.rules, preferredMinConsecutiveHours: n ?? 1 } })}
          />{' '}
          hours in a row (a preference, not a requirement)
        </label>
        <br />
        <label className="slot">
          <input
            type="checkbox"
            checked={file.rules.closersDontOpen}
            onChange={(e) => onChange({ ...file, rules: { ...file.rules, closersDontOpen: e.target.checked } })}
          />
          Whoever closes one day does not open the next
        </label>
        <br />
        <label className="slot">
          Opening shift (when using one-hour shifts): the first{' '}
          <NumberInput
            value={file.rules.openingShiftHours ?? 2}
            onChange={(n) => onChange({ ...file, rules: { ...file.rules, openingShiftHours: n ?? 0 } })}
          />{' '}
          hours of each day are one shift with exactly{' '}
          <NumberInput
            value={file.rules.openingShiftBaristas ?? 2}
            onChange={(n) => onChange({ ...file, rules: { ...file.rules, openingShiftBaristas: n ?? 2 } })}
          />{' '}
          baristas (0 hours turns this off). With shift times, the first shift of the day is the opening shift.
        </label>
        <br />
        <label className="slot">
          After dinner (7 PM), the first shift has exactly{' '}
          <NumberInput
            value={file.rules.reopeningShiftBaristas ?? 2}
            onChange={(n) => onChange({ ...file, rules: { ...file.rules, reopeningShiftBaristas: n ?? 0 } })}
          />{' '}
          baristas (0 turns this off)
        </label>
        <p className="muted">Rebuild the shifts after changing the opening or reopening shift.</p>
      </section>

      <section>
        <h2>{KIND_LABELS[kind]}: availability</h2>
        <p>
          Send this link to every barista. It shows them the shop hours and the roster, so add every barista above
          before sending it.
        </p>
        <div className="row">
          <input readOnly value={requestLink} aria-label="Availability link" className="wide" />
          <CopyButton text={requestLink} />
        </div>
        <p>
          When a barista sends back their response link, open it in this browser, or paste it here:
        </p>
        <PasteResponse onSubmit={importResponse} />
        <p>
          <strong>Responded ({responded.length}):</strong> {responded.map((b) => b.name).join(', ') || 'nobody yet'}
          <br />
          <strong>Waiting on ({waiting.length}):</strong> {waiting.map((b) => b.name).join(', ') || 'nobody'}
        </p>
      </section>

      <section>
        <h2>{KIND_LABELS[kind]}: schedule</h2>
        <p className="muted">
          Add or remove anyone by hand. A shift you change is marked "Set by hand", and automatic scheduling will
          leave it exactly as you set it until you unlock it.
        </p>
        <div className="row">
          <button
            type="button"
            disabled={Object.keys(schedule.responses).length === 0}
            onClick={() => {
              const result = generateSchedule({
                schedule,
                baristas: file.baristas,
                rules: file.rules,
                defaults: file.defaults,
              })
              updateSchedule({ assignments: result.assignments })
              const strict = result.problems.filter((p) => p.severity === 'strict').length
              setMessage(
                strict === 0
                  ? 'Built the schedule. Every strict rule is met; check the preferences below.'
                  : `Built the schedule, but ${strict} strict problems remain. See the rule check below.`,
              )
            }}
          >
            Build schedule automatically
          </button>
          <span className="muted">Replaces every shift that is not set by hand. You can run it again for a different result.</span>
        </div>
        <div className="row">
          <a className="button" href={`#print/${kind}`}>
            Print or save as PDF
          </a>
          <button
            type="button"
            onClick={() =>
              downloadText(
                `${fileName(file).replace(/\.json$/, '')}-${kind}-schedule.csv`,
                postedWeekCsv(postedWeek(file, kind)),
                'text/csv',
              )
            }
          >
            Download as spreadsheet (CSV)
          </button>
          <span className="muted">Shows who works when, by day. Roles are not included.</span>
        </div>
        <AssignmentGrid
          file={file}
          kind={kind}
          onOverride={(shiftId, people) => onChange(overrideShift(file, kind, shiftId, people))}
        />
      </section>
    </main>
  )
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function confirmReplace(): boolean {
  return window.confirm('Start a new semester? Save the current semester file first if you want to keep it.')
}

function NumberInput({
  value,
  placeholder,
  onChange,
}: {
  value: number | undefined
  placeholder?: string
  onChange: (value: number | undefined) => void
}) {
  return (
    <input
      type="number"
      min={0}
      className="narrow"
      value={value ?? ''}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
    />
  )
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }}
    >
      {copied ? 'Copied' : 'Copy link'}
    </button>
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
  if (shifts.length === 0) return <p className="muted">No shifts. Add shop hours, then rebuild the shifts.</p>
  return (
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
                    <span title="The opening shift always has this many baristas. Change it under Scheduling rules.">
                      {shift.needed} (opening)
                    </span>
                  ) : shift?.reopening ? (
                    <span title="The first shift after dinner always has this many baristas. Change it under Scheduling rules.">
                      {shift.needed} (after dinner)
                    </span>
                  ) : shift ? (
                    <NumberInput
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
  )
}
