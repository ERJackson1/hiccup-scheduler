import { formatTime, normalizeRanges, parseTime } from '../model/time'
import { DAYS, DAY_LABELS, type WeeklyHours } from '../model/types'

interface Props {
  hours: WeeklyHours
  onChange: (hours: WeeklyHours) => void
}

/** Edits the open hours for each day. Overlapping ranges are merged when saved. */
export function HoursEditor({ hours, onChange }: Props) {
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
          <th>Open hours</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {DAYS.map((day) => (
          <tr key={day}>
            <td>{DAY_LABELS[day]}</td>
            <td>
              {hours[day].length === 0 && <span className="muted">Closed</span>}
              {hours[day].map((range, i) => (
                <div key={i} className="row">
                  <input
                    type="time"
                    aria-label={`${DAY_LABELS[day]} opens`}
                    value={formatTime(range.start)}
                    onChange={(e) => update(day, i, 'start', e.target.value)}
                    onBlur={() => onChange({ ...hours, [day]: normalizeRanges(hours[day]) })}
                  />
                  <span>to</span>
                  <input
                    type="time"
                    aria-label={`${DAY_LABELS[day]} closes`}
                    value={formatTime(range.end)}
                    onChange={(e) => update(day, i, 'end', e.target.value)}
                    onBlur={() => onChange({ ...hours, [day]: normalizeRanges(hours[day]) })}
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
                Add hours
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
