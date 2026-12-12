import { useState } from 'react'
import { formatTime, normalizeRanges, parseTime } from '../model/time'
import { DAYS, DAY_LABELS, type Day, type TimeRange, type WeeklyHours } from '../model/types'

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

/**
 * Edits time ranges for each day: the open hours, or the shift times. Shop hours are merged when you leave a box.
 * A range that ends before it starts (often halfway through typing) is held here and marked, not saved or deleted.
 */
export function HoursEditor({ hours, onChange, merge = true, heading = 'Open hours', noun = HOURS_NOUN }: Props) {
  const [drafts, setDrafts] = useState<Record<string, TimeRange>>({})
  const draftKey = (day: Day, index: number) => `${day}-${index}`
  const shown = (day: Day, index: number) => drafts[draftKey(day, index)] ?? hours[day][index]
  const dayHasDraft = (day: Day) => hours[day].some((_, i) => drafts[draftKey(day, i)])
  const withoutDay = (day: Day) => Object.fromEntries(Object.entries(drafts).filter(([k]) => !k.startsWith(`${day}-`)))

  function tidy(day: Day) {
    if (dayHasDraft(day)) return
    const ranges = merge ? normalizeRanges(hours[day]) : [...hours[day]].sort((a, b) => a.start - b.start)
    if (JSON.stringify(ranges) !== JSON.stringify(hours[day])) onChange({ ...hours, [day]: ranges })
  }

  function update(day: Day, index: number, field: 'start' | 'end', value: string) {
    if (!value) return
    const next = { ...shown(day, index), [field]: parseTime(value) }
    const key = draftKey(day, index)
    if (next.end <= next.start) {
      setDrafts({ ...drafts, [key]: next })
      return
    }
    const rest = { ...drafts }
    delete rest[key]
    setDrafts(rest)
    onChange({ ...hours, [day]: hours[day].map((r, i) => (i === index ? next : r)) })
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
              {hours[day].map((_, i) => {
                const range = shown(day, i)
                const backwards = range.end <= range.start
                return (
                <div key={i} className="row">
                  <input
                    type="time"
                    aria-label={`${DAY_LABELS[day]} ${noun.start}`}
                    value={formatTime(range.start)}
                    onChange={(e) => update(day, i, 'start', e.target.value)}
                    onBlur={() => tidy(day)}
                  />
                  <span>to</span>
                  <input
                    type="time"
                    aria-label={`${DAY_LABELS[day]} ${noun.end}`}
                    value={formatTime(range.end)}
                    onChange={(e) => update(day, i, 'end', e.target.value)}
                    onBlur={() => tidy(day)}
                  />
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setDrafts(withoutDay(day))
                      onChange({ ...hours, [day]: hours[day].filter((_, j) => j !== i) })
                    }}
                  >
                    Remove
                  </button>
                  {backwards && <span className="free-warning">Ends before it starts, so it isn't used yet.</span>}
                </div>
                )
              })}
            </td>
            <td>
              <button
                type="button"
                onClick={() => {
                  const last = hours[day][hours[day].length - 1]
                  const start = last ? Math.min(last.end + 60, 22 * 60) : 7 * 60
                  onChange({ ...hours, [day]: [...hours[day], { start, end: Math.min(start + 120, 23 * 60 + 59) }] })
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
