import { formatTime12 } from './time'
import { DAYS, DAY_LABELS, type Day, type ScheduleKind, type SemesterFile } from './types'

/**
 * The final schedule for posting: who works when, day by day.
 * Roles (new hire, veteran, manager) are deliberately left out.
 */
export interface PostedShift {
  name: string
  start: number
  end: number
}

export type PostedWeek = { day: Day; shifts: PostedShift[] }[]

/** Each barista's back-to-back hours on a day become one entry, sorted by start time then name. */
export function postedWeek(file: SemesterFile, kind: ScheduleKind): PostedWeek {
  const schedule = file.schedules[kind]
  const nameOf = new Map(file.baristas.map((b) => [b.id, b.name.trim() || 'Unnamed']))
  return DAYS.map((day) => {
    const dayShifts = schedule.shifts.filter((s) => s.day === day).sort((a, b) => a.start - b.start)
    const entries: (PostedShift & { id: string })[] = []
    for (const shift of dayShifts) {
      for (const id of new Set(schedule.assignments[shift.id] ?? [])) {
        if (!nameOf.has(id)) continue
        const open = entries.find((e) => e.id === id && e.end === shift.start)
        if (open) open.end = shift.end
        else entries.push({ id, name: nameOf.get(id)!, start: shift.start, end: shift.end })
      }
    }
    const shifts = entries
      .map(({ name, start, end }) => ({ name, start, end }))
      .sort((a, b) => a.start - b.start || a.name.localeCompare(b.name))
    return { day, shifts }
  }).filter((d) => d.shifts.length > 0 || schedule.shifts.some((s) => s.day === d.day))
}

export function formatSpan(start: number, end: number): string {
  return `${formatTime12(start)} to ${formatTime12(end)}`
}

/** Spreadsheet-friendly export: one row per person per stretch. */
export function postedWeekCsv(week: PostedWeek): string {
  const quote = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const rows = [['Day', 'Name', 'Start', 'End']]
  for (const { day, shifts } of week) {
    for (const s of shifts) rows.push([DAY_LABELS[day], s.name, formatTime12(s.start), formatTime12(s.end)])
  }
  return rows.map((r) => r.map(quote).join(',')).join('\n') + '\n'
}
