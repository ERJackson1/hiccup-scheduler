import { parseTime } from './time'
import {
  DAYS,
  type Day,
  type ScheduleKind,
  type ScheduleSetup,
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

/**
 * Cuts the shop's open hours into one-hour shifts.
 * If an opening ends off the hour, the last shift is shorter.
 */
export function shiftsFromHours(hours: WeeklyHours, needed: number): ShiftBlock[] {
  const shifts: ShiftBlock[] = []
  for (const day of DAYS) {
    for (const open of hours[day]) {
      for (let start = open.start; start < open.end; start += SHIFT_MINUTES) {
        shifts.push(makeShift(day, start, Math.min(start + SHIFT_MINUTES, open.end), needed))
      }
    }
  }
  return shifts
}

export function makeShift(day: Day, start: number, end: number, needed: number): ShiftBlock {
  return { id: `${day}-${start}-${end}`, day, start, end, timeOfDay: timeOfDayFor(start), needed }
}

export function emptySchedule(kind: ScheduleKind, hours: WeeklyHours, needed: number): ScheduleSetup {
  return { kind, hours, shifts: shiftsFromHours(hours, needed), responses: {}, assignments: {}, lockedShifts: [] }
}

export function newSemesterFile(semesterName: string): SemesterFile {
  const defaults = { minHours: 4, maxHours: 15, baristasPerShift: 2 }
  return {
    format: 'hiccup-semester',
    version: 1,
    semesterName,
    baristas: [],
    defaults,
    rules: { maxConsecutiveHours: 3, preferredMinConsecutiveHours: 2, keepHoursTogether: true, closersDontOpen: true },
    schedules: {
      semester: emptySchedule('semester', regularHours(), defaults.baristasPerShift),
      // Finals hours start as a copy of the regular hours; the manager edits them.
      finals: emptySchedule('finals', regularHours(), defaults.baristasPerShift),
    },
  }
}
