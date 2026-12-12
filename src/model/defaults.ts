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

const range = (start: string, end: string) => ({ start: t(start), end: t(end) })

/**
 * Regular semester hours: open 7 AM to 5 PM and, after dinner, 7 PM to 9 PM. Monday, Wednesday and Friday
 * close for the 10 AM hour. Friday has no evening. Closed weekends.
 */
export function regularHours(): WeeklyHours {
  const mwf = () => [range('07:00', '10:00'), range('11:00', '17:00')]
  const tt = () => [range('07:00', '17:00')]
  const evening = () => range('19:00', '21:00')
  return {
    mon: [...mwf(), evening()],
    tue: [...tt(), evening()],
    wed: [...mwf(), evening()],
    thu: [...tt(), evening()],
    fri: mwf(),
    sat: [],
    sun: [],
  }
}

/**
 * Finals week hours: Monday to Wednesday 7 AM to 5 PM and 7 PM to 9 PM, Thursday 7 AM to noon,
 * closed Friday and the weekend. The manager edits them each finals week.
 */
export function finalsHours(): WeeklyHours {
  const full = () => [range('07:00', '17:00'), range('19:00', '21:00')]
  return { mon: full(), tue: full(), wed: full(), thu: [range('07:00', '12:00')], fri: [], sat: [], sun: [] }
}

/**
 * Optional shift times that follow class periods (not used by default). Monday, Wednesday and Friday run 8:50 to 9:45 and then close
 * until 10:50; Tuesday and Thursday run 8:50 to 9:50 and 9:50 to 10:50. Hours the shop is closed are cut
 * out when the shifts are built (so Friday has no evening shifts).
 */
export function classShiftTimes(): WeeklyHours {
  const mwf = [range('08:50', '09:45')]
  const tt = [range('08:50', '09:50'), range('09:50', '10:50')]
  const times = (morning: { start: number; end: number }[]) => [
    range('07:00', '08:50'),
    ...morning.map((r) => ({ ...r })),
    range('10:50', '11:50'),
    range('11:50', '12:50'),
    range('12:50', '13:50'),
    range('13:50', '14:50'),
    range('14:50', '15:50'),
    range('15:50', '17:00'),
    range('18:45', '19:50'),
    range('19:50', '21:00'),
  ]
  return { mon: times(mwf), tue: times(tt), wed: times(mwf), thu: times(tt), fri: times(mwf), sat: [], sun: [] }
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

/** How many baristas a shift needs, by day and start time. A plain number means every shift. */
export type Staffing = number | ((day: Day, start: number) => number)

/**
 * The shop's usual staffing (from the posted schedules): 3 baristas on most hours, 2 on the
 * 4 PM hour Monday to Thursday (3 on Friday). The 7 to 9 AM opening and 7 PM shift are fixed at 2 by the rules.
 */
export function usualStaffing(_kind: ScheduleKind, base = 3): Staffing {
  return (day, start) => {
    if (start === t('16:00') && day !== 'fri') return 2
    return base
  }
}

/** True for shifts that always have exactly `needed` baristas, never more. */
export function hasExactStaff(shift: ShiftBlock): boolean {
  return Boolean(shift.opening || shift.reopening)
}

/** The evening reopening after dinner starts at or after this time. */
const EVENING = 17 * 60

/**
 * Cuts the shop's open hours into shifts.
 * A day with shift times gets those shifts, cut to the open hours. Any other day gets one-hour shifts.
 * With a layout, each day's morning opening is one fixed-size opening shift (7 to 9 AM by default, or the
 * day's first shift time), and the first shift after the evening reopening gets a fixed size too.
 * If an opening ends off the hour, the last one-hour shift is shorter.
 */
export function shiftsFromHours(
  hours: WeeklyHours,
  staffing: Staffing,
  layout?: ShiftLayout,
  shiftTimes?: WeeklyHours,
): ShiftBlock[] {
  const neededFor = typeof staffing === 'number' ? () => staffing : staffing
  const shifts: ShiftBlock[] = []
  for (const day of DAYS) {
    const times = shiftTimes?.[day]?.length ? [...shiftTimes[day]].sort((a, b) => a.start - b.start) : undefined
    for (const [index, open] of normalizeRanges(hours[day] ?? []).entries()) {
      const pieces: { start: number; end: number }[] = []
      if (times) {
        for (const time of times) {
          const start = Math.max(time.start, open.start)
          const end = Math.min(time.end, open.end)
          if (end > start) pieces.push({ start, end })
        }
      } else {
        let start = open.start
        if (layout && index === 0 && layout.openingHours > 0 && start < 12 * 60) {
          const end = Math.min(start + layout.openingHours * 60, open.end)
          pieces.push({ start, end })
          start = end
        }
        for (; start < open.end; start += SHIFT_MINUTES) pieces.push({ start, end: Math.min(start + SHIFT_MINUTES, open.end) })
      }
      for (const [i, piece] of pieces.entries()) {
        const isOpening = layout && layout.openingHours > 0 && index === 0 && i === 0 && piece.start < 12 * 60
        // The first shift after the shop reopens in the evening (after dinner), or a day that only opens then.
        const isReopening = layout && layout.reopeningBaristas > 0 && i === 0 && open.start >= EVENING
        if (isOpening) shifts.push({ ...makeShift(day, piece.start, piece.end, layout.openingBaristas), opening: true })
        else if (isReopening)
          shifts.push({ ...makeShift(day, piece.start, piece.end, layout.reopeningBaristas), reopening: true })
        else shifts.push(makeShift(day, piece.start, piece.end, neededFor(day, piece.start)))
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
  needed: Staffing,
  layout?: ShiftLayout,
  shiftTimes?: WeeklyHours,
): ScheduleSetup {
  return {
    kind,
    hours,
    shifts: shiftsFromHours(hours, needed, layout, shiftTimes),
    responses: {},
    assignments: {},
    lockedShifts: [],
    ...(shiftTimes ? { shiftTimes } : {}),
  }
}

/**
 * The shop's scheduling rules. They are fixed, not settings: every semester file uses these.
 * Keep each barista's hours on a day together, at most 2 hours in a row (1 is fine),
 * whoever closes one day doesn't open the next, and the opening shift (7 to 9 AM) and
 * the 7 PM shift have exactly 2 baristas.
 */
export const SHOP_RULES: SchedulingRules = {
  maxConsecutiveHours: 2,
  preferredMinConsecutiveHours: 1,
  keepHoursTogether: true,
  closersDontOpen: true,
  openingShiftHours: 2,
  openingShiftBaristas: 2,
  reopeningShiftBaristas: 2,
}

/**
 * Cuts the schedule's hours into shifts again after the hours or shift times change. A shift that
 * still exists keeps how many baristas it needs, so the manager's changes there aren't lost.
 */
export function rebuildShifts(schedule: ScheduleSetup, baristasPerShift: number): ShiftBlock[] {
  const before = new Map(schedule.shifts.map((s) => [s.id, s]))
  return shiftsFromHours(schedule.hours, usualStaffing(schedule.kind, baristasPerShift), layoutFrom(SHOP_RULES), schedule.shiftTimes).map(
    (s) => {
      const old = before.get(s.id)
      return old && !hasExactStaff(s) ? { ...s, needed: old.needed } : s
    },
  )
}

/** A new id for a semester's availability requests. */
export function newCycle(): string {
  return Math.random().toString(36).slice(2, 10)
}

export function newSemesterFile(semesterName: string): SemesterFile {
  const defaults = { minHours: 4, maxHours: 15, baristasPerShift: 3 }
  // Opening is one 2-hour shift (7 to 9 AM) with exactly 2 baristas; 7 PM after dinner also has exactly 2.
  const rules = { ...SHOP_RULES }
  const layout = layoutFrom(rules)
  return {
    format: 'hiccup-semester',
    version: 1,
    semesterName,
    cycle: newCycle(),
    baristas: [],
    defaults,
    rules,
    schedules: {
      semester: emptySchedule('semester', regularHours(), usualStaffing('semester', defaults.baristasPerShift), layout),
      finals: emptySchedule('finals', finalsHours(), usualStaffing('finals', defaults.baristasPerShift), layout),
    },
  }
}
