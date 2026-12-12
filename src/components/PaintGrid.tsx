import { useEffect, useRef, useState } from 'react'
import { slotKey } from '../model/availability'
import { formatTime12 } from '../model/time'
import { DAYS, DAY_LABELS, type Day } from '../model/types'

interface Props {
  /** Open slot starts for each day. */
  slots: Record<Day, number[]>
  painted: Set<string>
  onChange: (painted: Set<string>) => void
}

const SHORT_DAY: Record<Day, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }

/**
 * A week calendar the barista paints by pressing and dragging, with a mouse or a finger.
 * Starting on an empty hour paints; starting on a painted hour erases.
 * Each hour is also a button, so a tap or the keyboard toggles one hour.
 */
export function PaintGrid({ slots, painted, onChange }: Props) {
  const days = DAYS.filter((d) => slots[d].length > 0)
  const starts = [...new Set(days.flatMap((d) => slots[d]))].sort((a, b) => a - b)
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
      {starts.map((start) => (
        <Row key={start} start={start} days={days} slots={slots} painted={painted} onStart={(key, wasPainted) => {
          drag.current = { paint: !wasPainted, touched: new Set() }
          apply(key)
        }} onToggle={(key) => {
          const next = new Set(painted)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          onChange(next)
        }} />
      ))}
    </div>
  )
}

function Row({
  start,
  days,
  slots,
  painted,
  onStart,
  onToggle,
}: {
  start: number
  days: Day[]
  slots: Record<Day, number[]>
  painted: Set<string>
  onStart: (key: string, wasPainted: boolean) => void
  onToggle: (key: string) => void
}) {
  return (
    <>
      <div className="paint-hour">{formatTime12(start)}</div>
      {days.map((day) => {
        if (!slots[day].includes(start)) return <div key={day} className="paint-cell closed" aria-hidden="true" />
        const key = slotKey(day, start)
        const on = painted.has(key)
        return (
          <button
            key={day}
            type="button"
            data-slot={key}
            className={on ? 'paint-cell on' : 'paint-cell'}
            aria-pressed={on}
            aria-label={`${DAY_LABELS[day]} ${formatTime12(start)}`}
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
