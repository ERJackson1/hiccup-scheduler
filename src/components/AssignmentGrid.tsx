import { checkSchedule, weeklyHours, type Problem } from '../model/rules'
import { gridRows, shiftLabel } from '../model/gridRows'
import { DAYS, DAY_LABELS, ROLE_LABELS, type ScheduleKind, type SemesterFile } from '../model/types'

interface Props {
  file: SemesterFile
  kind: ScheduleKind
  /** `null` unlocks the shift. */
  onOverride: (shiftId: string, people: string[] | null) => void
}

const SEVERITY_LABELS: Record<Problem['severity'], string> = {
  strict: 'Must fix',
  preference: 'Preference not met',
  flag: 'For your attention',
}

/**
 * The schedule as a grid the manager can change by hand. Any shift changed here is
 * locked, and the scheduling engine will not touch it until it is unlocked.
 */
export function AssignmentGrid({ file, kind, onOverride }: Props) {
  const schedule = file.schedules[kind]
  const problems = checkSchedule({ schedule, baristas: file.baristas, rules: file.rules, defaults: file.defaults })
  const days = DAYS.filter((d) => schedule.shifts.some((s) => s.day === d))
  const name = (id: string) => file.baristas.find((b) => b.id === id)?.name || 'Unnamed'

  if (schedule.shifts.length === 0) return <p className="muted">No shifts yet.</p>

  return (
    <>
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
                return (
                  <td key={day} className={short ? 'short' : undefined}>
                    {mixed && <div className="muted">{shiftLabel(shift)}</div>}
                    {shift.opening && <div className="muted">Opening, exactly {shift.needed}</div>}
                    {shift.reopening && <div className="muted">After dinner, exactly {shift.needed}</div>}
                    {people.map((id) => (
                      <div key={id}>
                        {name(id)}{' '}
                        <button
                          type="button"
                          className="link"
                          aria-label={`Remove ${name(id)}`}
                          onClick={() => onOverride(shift.id, people.filter((p) => p !== id))}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <select
                      value=""
                      aria-label={`Add someone to ${DAY_LABELS[day]} ${shiftLabel(shift)}`}
                      onChange={(e) => e.target.value && onOverride(shift.id, [...people, e.target.value])}
                    >
                      <option value="">
                        Add ({people.length}/{shift.needed})
                      </option>
                      {file.baristas
                        .filter((b) => !people.includes(b.id))
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name || 'Unnamed'} ({ROLE_LABELS[b.role]})
                          </option>
                        ))}
                    </select>
                    {locked && (
                      <div>
                        <span className="muted">Set by hand</span>{' '}
                        <button type="button" className="link" onClick={() => onOverride(shift.id, null)}>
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

      <h3>Hours per barista</h3>
      <p>
        {file.baristas.map((b) => `${b.name || 'Unnamed'}: ${weeklyHours(schedule, b.id)}`).join(' · ') || 'No baristas yet.'}
      </p>

      <h3>Rule check</h3>
      {problems.length === 0 ? (
        <p>No problems found.</p>
      ) : (
        (['strict', 'flag', 'preference'] as const).map((severity) => {
          const list = problems.filter((p) => p.severity === severity)
          if (list.length === 0) return null
          return (
            <details key={severity} open={severity === 'strict'}>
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
