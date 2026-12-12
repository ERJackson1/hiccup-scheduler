import { formatTime12 } from './time'
import type { ShiftBlock } from './types'

export interface GridRow {
  start: number
  /** The time range when every shift starting here ends at the same time, otherwise the start time. */
  label: string
  /** True when shifts starting here end at different times on different days. */
  mixed: boolean
}

export const shiftLabel = (shift: { start: number; end: number }) =>
  `${formatTime12(shift.start)} to ${formatTime12(shift.end)}`

/** One row per distinct shift start time, labelled with its time range. */
export function gridRows(shifts: ShiftBlock[]): GridRow[] {
  const starts = [...new Set(shifts.map((s) => s.start))].sort((a, b) => a - b)
  return starts.map((start) => {
    const ends = new Set(shifts.filter((s) => s.start === start).map((s) => s.end))
    const mixed = ends.size > 1
    return { start, mixed, label: mixed ? formatTime12(start) : shiftLabel({ start, end: [...ends][0] }) }
  })
}
