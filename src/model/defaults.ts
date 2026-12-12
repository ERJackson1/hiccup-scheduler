import { normalizeRanges, parseTime } from './time'
import {
  DAYS,
  type Day,
  type ScheduleKind,
  type ScheduleSetup,
  type SchedulingRules,
  type SemesterFile,
  type ShiftBlock,
  type TimeOfDay,
  type WeeklyHours,
} from './types'

const t = parseTime

/** Regular hours: Mon to Thu 7 AM to 5 PM and 7 PM to 9 PM; Fri 7 AM to 5 PM; closed weekends. */
export function regularHours(): WeeklyHours {
  const dayAndEvening = [
    { start: t('07:00'), end: t('17:00') },
    { start: t('19:00'), end: t('21:00') },
  ]
  return {
    mon: structuredClone(dayAndEvening),
    tue: structuredClone(dayAndEvening),
    wed: structuredClone(dayAndEvening),
    thu: structuredClone(dayAndEvening),
    fri: [{ start: t('07:00'), end: t('17:00') }],
    sat: [],
    sun: [],
  }
}

/** Shifts are one hour long. */
export const SHIFT_MINUTES = 60

export function timeOfDayFor(start: number): TimeOfDay {
  if (start < t('12:00')) return 'morning'
  if (start < t('17:00')) return 'afternoon'
  return 'night'
}

/** Shifts with a fixed size: the morning opening and the first hour after reopening. */
export interface ShiftLayout {
  /** Length of each day's first shift, in hours (0 means no opening shift). */
  openingHours: number
  /** Exact number of baristas on the opening shift. */
  openingBaristas: number
  /** Exact number of baristas on the first hour after reopening (0 means no fixed size). */
  reopeningBaristas: number
}

/** The fixed-size shift settings from the rules. Missing settings use the shop's defaults (2 hours, 2 and 2). */
export function layoutFrom(rules: SchedulingRules): ShiftLayout {
  return {
    openingHours: rules.openingShiftHours ?? 2,
    openingBaristas: rules.openingShiftBaristas ?? 2,
    reopeningBaristas: rules.reopeningShiftBaristas ?? 2,
  }
}

/** True for shifts that always have exactly `needed` baristas, never more. */
export function hasExactStaff(shift: ShiftBlock): boolean {
  return Boolean(shift.opening || shift.reopening)
}

/**
 * Cuts the shop's open hours into one-hour shifts.
 * With a layout, each day starts with one longer opening shift (7 to 9 AM by default), and the first
 * hour after the shop reopens (7 PM) gets its own fixed number of baristas.
 * If an opening ends off the hour, the last shift is shorter.
 */
export function shiftsFromHours(hours: WeeklyHours, needed: number, layout?: ShiftLayout): ShiftBlock[] {
  const shifts: ShiftBlock[] = []
  for (const day of DAYS) {
    for (const [index, open] of normalizeRanges(hours[day]).entries()) {
      let start = open.start
      // The opening shift is the morning opening; a day that first opens later only gets the fixed first hour.
      if (layout && index === 0 && layout.openingHours > 0 && start < 12 * 60) {
        const end = Math.min(start + layout.openingHours * 60, open.end)
        shifts.push({ ...makeShift(day, start, end, layout.openingBaristas), opening: true })
        start = end
      } else if (layout && (index > 0 || start >= 12 * 60) && layout.reopeningBaristas > 0) {
        const end = Math.min(start + SHIFT_MINUTES, open.end)
        shifts.push({ ...makeShift(day, start, end, layout.reopeningBaristas), reopening: true })
        start = end
      }
      for (; start < open.end; start += SHIFT_MINUTES) {
        shifts.push(makeShift(day, start, Math.min(start + SHIFT_MINUTES, open.end), needed))
      }
    }
  }
  return shifts
}

export function makeShift(day: Day, start: number, end: number, needed: number): ShiftBlock {
  return { id: `${day}-${start}-${end}`, day, start, end, timeOfDay: timeOfDayFor(start), needed }
}

export function emptySchedule(
  kind: ScheduleKind,
  hours: WeeklyHours,
  needed: number,
  layout?: ShiftLayout,
): ScheduleSetup {
  return { kind, hours, shifts: shiftsFromHours(hours, needed, layout), responses: {}, assignments: {}, lockedShifts: [] }
}

export function newSemesterFile(semesterName: string): SemesterFile {
  const defaults = { minHours: 4, maxHours: 15, baristasPerShift: 2 }
  // Opening is one 2-hour shift (7 to 9 AM) with exactly 2 baristas; 7 PM after dinner also has exactly 2.
  const rules: SchedulingRules = {
    maxConsecutiveHours: 3,
    preferredMinConsecutiveHours: 2,
    keepHoursTogether: true,
    closersDontOpen: true,
    openingShiftHours: 2,
    openingShiftBaristas: 2,
    reopeningShiftBaristas: 2,
  }
  const layout = layoutFrom(rules)
  return {
    format: 'hiccup-semester',
    version: 1,
    semesterName,
    baristas: [],
    defaults,
    rules,
    schedules: {
      semester: emptySchedule('semester', regularHours(), defaults.baristasPerShift, layout),
      // Finals hours start as a copy of the regular hours; the manager edits them.
      finals: emptySchedule('finals', regularHours(), defaults.baristasPerShift, layout),
    },
  }
}
