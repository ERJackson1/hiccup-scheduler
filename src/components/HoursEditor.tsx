import { formatTime, normalizeRanges, parseTime } from '../model/time'
import { DAYS, DAY_LABELS, type WeeklyHours } from '../model/types'

interface Props {
  hours: WeeklyHours
  onChange: (hours: WeeklyHours) => void
  /** Merge overlapping or touching ranges (shop hours). Shift times are kept separate. */
  merge?: boolean
  /** Column heading, and the words used for each range. */
  heading?: string
  noun?: { start: string; end: string; add: string; empty: string }
}

const HOURS_NOUN = { start: 'opens', end: 'closes', add: 'Add hours', empty: 'Closed' }

/** Edits time ranges for each day: the open hours, or the shift times. Shop hours are merged when saved. */
export function HoursEditor({ hours, onChange, merge = true, heading = 'Open hours', noun = HOURS_NOUN }: Props) {
  const tidy = (day: (typeof DAYS)[number]) =>
    merge ? normalizeRanges(hours[day]) : [...hours[day]].filter((r) => r.end > r.start).sort((a, b) => a.start - b.start)
  function update(day: (typeof DAYS)[number], index: number, field: 'start' | 'end', value: string) {
    if (!value) return
    const ranges = hours[day].map((r, i) => (i === index ? { ...r, [field]: parseTime(value) } : r))
    onChange({ ...hours, [day]: ranges })
  }

  return (
    <table className="grid">
      <thead>
        <tr>
          <th>Day</th>
          <th>{heading}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {DAYS.map((day) => (
          <tr key={day}>
            <td>{DAY_LABELS[day]}</td>
            <td>
              {hours[day].length === 0 && <span className="muted">{noun.empty}</span>}
              {hours[day].map((range, i) => (
                <div key={i} className="row">
                  <input
                    type="time"
                    aria-label={`${DAY_LABELS[day]} ${noun.start}`}
                    value={formatTime(range.start)}
                    onChange={(e) => update(day, i, 'start', e.target.value)}
                    onBlur={() => onChange({ ...hours, [day]: tidy(day) })}
                  />
                  <span>to</span>
                  <input
                    type="time"
                    aria-label={`${DAY_LABELS[day]} ${noun.end}`}
                    value={formatTime(range.end)}
                    onChange={(e) => update(day, i, 'end', e.target.value)}
                    onBlur={() => onChange({ ...hours, [day]: tidy(day) })}
                  />
                  <button
                    type="button"
                    className="link"
                    onClick={() => onChange({ ...hours, [day]: hours[day].filter((_, j) => j !== i) })}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </td>
            <td>
              <button
                type="button"
                onClick={() => {
                  const last = hours[day][hours[day].length - 1]
                  const start = last ? Math.min(last.end + 60, 23 * 60) : 7 * 60
                  onChange({ ...hours, [day]: [...hours[day], { start, end: Math.min(start + 120, 24 * 60) }] })
                }}
              >
                {noun.add}
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
