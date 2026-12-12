import { useEffect, useRef, useState } from 'react'
import { slotKey } from '../model/availability'
import { formatTime12 } from '../model/time'
import { DAYS, DAY_LABELS, type Day, type TimeRange } from '../model/types'

interface Props {
  /** The paintable slots (the schedule's shifts) for each day. */
  slots: Record<Day, TimeRange[]>
  painted: Set<string>
  onChange: (painted: Set<string>) => void
}

const SHORT_DAY: Record<Day, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }

/** "7 AM", or "7–9 AM" for a row whose slots are all one longer shift. */
function rowLabel(start: number, ranges: TimeRange[]): string {
  const ends = new Set(ranges.map((r) => r.end))
  const end = [...ends][0]
  if (ends.size !== 1 || end - start === 60) return formatTime12(start)
  const from = formatTime12(start)
  const to = formatTime12(end)
  const sameHalf = from.slice(-2) === to.slice(-2)
  return `${sameHalf ? from.slice(0, -3) : from}–${to}`
}

/**
 * A week calendar the barista paints by pressing and dragging, with a mouse or a finger.
 * Starting on an empty slot paints; starting on a painted slot erases.
 * Each slot is also a button, so a tap or the keyboard toggles one slot.
 */
export function PaintGrid({ slots, painted, onChange }: Props) {
  const days = DAYS.filter((d) => slots[d].length > 0)
  const starts = [...new Set(days.flatMap((d) => slots[d].map((r) => r.start)))].sort((a, b) => a - b)
  const drag = useRef<{ paint: boolean; touched: Set<string> } | null>(null)
  const [, redraw] = useState(0)
  const current = useRef(painted)
  useEffect(() => {
    current.current = painted
  }, [painted])

  useEffect(() => {
    const stop = () => {
      drag.current = null
      redraw((n) => n + 1)
    }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [])

  function apply(key: string) {
    const d = drag.current
    if (!d || d.touched.has(key)) return
    d.touched.add(key)
    const next = new Set(current.current)
    if (d.paint) next.add(key)
    else next.delete(key)
    current.current = next
    onChange(next)
  }

  function keyAt(x: number, y: number): string | undefined {
    const el = document.elementFromPoint(x, y)
    return (el?.closest('[data-slot]') as HTMLElement | null)?.dataset.slot
  }

  return (
    <div
      className="paint-grid"
      style={{ gridTemplateColumns: `auto repeat(${days.length}, 1fr)` }}
      onPointerMove={(e) => {
        if (!drag.current) return
        const key = keyAt(e.clientX, e.clientY)
        if (key) apply(key)
      }}
    >
      <div />
      {days.map((d) => (
        <div key={d} className="paint-day">
          {SHORT_DAY[d]}
        </div>
      ))}
      {starts.map((start) => {
        const inRow = days.flatMap((d) => slots[d].filter((r) => r.start === start))
        return (
          <Row
            key={start}
            start={start}
            label={rowLabel(start, inRow)}
            days={days}
            slots={slots}
            painted={painted}
            onStart={(key, wasPainted) => {
              drag.current = { paint: !wasPainted, touched: new Set() }
              apply(key)
            }}
            onToggle={(key) => {
              const next = new Set(painted)
              if (next.has(key)) next.delete(key)
              else next.add(key)
              onChange(next)
            }}
          />
        )
      })}
    </div>
  )
}

function Row({
  start,
  label,
  days,
  slots,
  painted,
  onStart,
  onToggle,
}: {
  start: number
  label: string
  days: Day[]
  slots: Record<Day, TimeRange[]>
  painted: Set<string>
  onStart: (key: string, wasPainted: boolean) => void
  onToggle: (key: string) => void
}) {
  return (
    <>
      <div className="paint-hour">{label}</div>
      {days.map((day) => {
        const slot = slots[day].find((r) => r.start === start)
        if (!slot) return <div key={day} className="paint-cell closed" aria-hidden="true" />
        const key = slotKey(day, start)
        const on = painted.has(key)
        const long = slot.end - slot.start > 60
        return (
          <button
            key={day}
            type="button"
            data-slot={key}
            className={['paint-cell', on && 'on', long && 'long'].filter(Boolean).join(' ')}
            aria-pressed={on}
            aria-label={`${DAY_LABELS[day]} ${formatTime12(slot.start)} to ${formatTime12(slot.end)}`}
            onPointerDown={(e) => {
              e.preventDefault()
              // Let the pointer move across other cells instead of staying captured by this one.
              ;(e.target as HTMLElement).releasePointerCapture?.(e.pointerId)
              onStart(key, on)
            }}
            // Keyboard users: Enter or Space. Pointer clicks are already handled on press.
            onClick={(e) => e.detail === 0 && onToggle(key)}
          />
        )
      })}
    </>
  )
}
