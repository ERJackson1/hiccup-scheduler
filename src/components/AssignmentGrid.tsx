import { useState } from 'react'
import { checkSchedule, type Problem } from '../model/rules'
import { SHOP_RULES } from '../model/defaults'
import { gridRows, shiftLabel } from '../model/gridRows'
import { overrideShift } from '../model/semesterFile'
import { covers } from '../model/time'
import { DAYS, DAY_LABELS, ROLE_LABELS, isSenior, type ScheduleKind, type SemesterFile } from '../model/types'
import { whoIsFree } from '../model/whoIsFree'

interface Props {
  file: SemesterFile
  kind: ScheduleKind
  onChange: (file: SemesterFile) => void
}

const SEVERITY_LABELS: Record<Problem['severity'], string> = {
  strict: 'Must fix',
  preference: 'Preference not met',
  flag: 'For your attention',
}

/**
 * The schedule as a grid the manager can change by hand. A shift changed here is set by hand:
 * building again keeps everyone on it, fills any open spots, and never puts back someone taken off it.
 */
export function AssignmentGrid({ file, kind, onChange }: Props) {
  const schedule = file.schedules[kind]
  const problems = checkSchedule({ schedule, baristas: file.baristas, rules: SHOP_RULES, defaults: file.defaults })
  const days = DAYS.filter((d) => schedule.shifts.some((s) => s.day === d))
  const name = (id: string) => file.baristas.find((b) => b.id === id)?.name || 'Unnamed'
  const [freeFor, setFreeFor] = useState<string | null>(null)
  const free = freeFor ? whoIsFree(file, kind, freeFor) : null
  const override = (shiftId: string, people: string[] | null) => onChange(overrideShift(file, kind, shiftId, people))

  if (schedule.shifts.length === 0) return <p className="muted">No shifts yet.</p>

  return (
    <>
      <div className="scroll">
        <table className="grid assignments">
          <thead>
            <tr>
              <th>Shift</th>
              {days.map((d) => (
                <th key={d}>{DAY_LABELS[d]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {gridRows(schedule.shifts).map(({ start, label, mixed }) => (
              <tr key={start}>
                <td>{label}</td>
                {days.map((day) => {
                  const shift = schedule.shifts.find((s) => s.day === day && s.start === start)
                  const within = schedule.shifts.find((s) => s.day === day && s.start < start && s.end > start)
                  if (within) return <td key={day} className="muted">Shift continues</td>
                  if (!shift) return <td key={day} className="muted">Closed</td>
                  const people = schedule.assignments[shift.id] ?? []
                  const locked = schedule.lockedShifts.includes(shift.id)
                  const short = people.length < shift.needed
                  const others = file.baristas.filter((b) => !people.includes(b.id))
                  const isFree = (id: string) => covers(schedule.responses[id]?.available[day] ?? [], shift)
                  return (
                    <td
                      key={day}
                      className={[short && 'short', freeFor === shift.id && 'selected'].filter(Boolean).join(' ') || undefined}
                    >
                      {mixed && <div className="muted">{shiftLabel(shift)}</div>}
                      {people.map((id) => (
                        <div key={id}>
                          {name(id)}{' '}
                          <button
                            type="button"
                            className="link"
                            aria-label={`Take ${name(id)} off`}
                            onClick={() => override(shift.id, people.filter((p) => p !== id))}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <select
                        value=""
                        aria-label={`Add someone to ${DAY_LABELS[day]} ${shiftLabel(shift)}`}
                        onChange={(e) => e.target.value && override(shift.id, [...people, e.target.value])}
                      >
                        <option value="">
                          Add ({people.length}/{shift.needed})
                        </option>
                        <optgroup label="Free then">
                          {others
                            .filter((b) => isFree(b.id))
                            .map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name || 'Unnamed'} ({ROLE_LABELS[b.role]})
                              </option>
                            ))}
                        </optgroup>
                        <optgroup label="Not free or no answer">
                          {others
                            .filter((b) => !isFree(b.id))
                            .map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name || 'Unnamed'} ({ROLE_LABELS[b.role]})
                              </option>
                            ))}
                        </optgroup>
                      </select>
                      <div>
                        <button
                          type="button"
                          className="link"
                          aria-label={`Who's free for ${DAY_LABELS[day]} ${shiftLabel(shift)}`}
                          onClick={() => setFreeFor(freeFor === shift.id ? null : shift.id)}
                        >
                          Who's free
                        </button>
                      </div>
                      {locked && (
                        <div>
                          <span className="muted">Set by hand</span>{' '}
                          <button type="button" className="link" onClick={() => override(shift.id, null)}>
                            Unlock
                          </button>
                        </div>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {free && (
        <aside className="free-panel" aria-label="Who's free">
          <div className="free-head">
            <h3>
              Who's free: {DAY_LABELS[free.shift.day]} {shiftLabel(free.shift)}
            </h3>
            <button type="button" className="link" onClick={() => setFreeFor(null)}>
              Close
            </button>
          </div>
          <p className="muted">
            Has {free.onShift.length} of {free.shift.needed}
            {free.onShift.length > 0 && `: ${free.onShift.map((b) => b.name || 'Unnamed').join(', ')}`}.
          </p>
          {free.onShift.some((b) => b.role === 'newHire') && !free.onShift.some((b) => isSenior(b.role)) && (
            <p className="free-warning">A new hire is on it with no manager or veteran.</p>
          )}
          {free.free.length === 0 ? (
            <p>Nobody else said they're free for this shift.</p>
          ) : (
            <ul className="free-list">
              {free.free.map((f) => (
                <li key={f.barista.id}>
                  <div className="free-name">
                    <strong>{f.barista.name || 'Unnamed'}</strong> <span className="muted">{ROLE_LABELS[f.barista.role]}</span>
                  </div>
                  <div className="muted">
                    {f.hours} hour{f.hours === 1 ? '' : 's'} now
                    {f.minHours > 0 ? ` (${f.minHours} to ${f.maxHours})` : ` (up to ${f.maxHours})`}
                  </div>
                  {f.warnings.map((w) => (
                    <div key={w} className="free-warning">
                      {w}
                    </div>
                  ))}
                  {f.cautions.map((c) => (
                    <div key={c} className="free-caution">
                      {c}
                    </div>
                  ))}
                  {f.notes.map((n) => (
                    <div key={n} className="free-note">
                      {n}
                    </div>
                  ))}
                  <button type="button" onClick={() => override(free.shift.id, [...free.onShift.map((b) => b.id), f.barista.id])}>
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}
          {free.notFree.length > 0 && (
            <details>
              <summary>Not free then ({free.notFree.length})</summary>
              <p>{free.notFree.map((b) => b.name || 'Unnamed').join(', ')}</p>
            </details>
          )}
          {free.noAnswer.length > 0 && (
            <details>
              <summary>Haven't sent availability ({free.noAnswer.length})</summary>
              <p>{free.noAnswer.map((b) => b.name || 'Unnamed').join(', ')}</p>
            </details>
          )}
        </aside>
      )}

      <h3>Rule check</h3>
      {problems.length === 0 ? (
        <p>No problems found.</p>
      ) : (
        (['strict', 'flag', 'preference'] as const).map((severity) => {
          const list = problems.filter((p) => p.severity === severity)
          if (list.length === 0) return null
          return (
            <details key={severity} open={severity !== 'preference'}>
              <summary>
                {SEVERITY_LABELS[severity]} ({list.length})
              </summary>
              <ul>
                {list.map((p, i) => (
                  <li key={i}>{p.message}</li>
                ))}
              </ul>
            </details>
          )
        })
      )}
    </>
  )
}
