/** Days the shop can be open. Weekends are included so hours can be added later. */
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Day = (typeof DAYS)[number]

export const DAY_LABELS: Record<Day, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
}

export const TIMES_OF_DAY = ['morning', 'afternoon', 'night'] as const
export type TimeOfDay = (typeof TIMES_OF_DAY)[number]

export const ROLES = ['manager', 'veteran', 'newHire'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  manager: 'Manager',
  veteran: 'Veteran',
  newHire: 'New hire',
}

/** A span of time within one day, in minutes after midnight. `end` is exclusive. */
export interface TimeRange {
  start: number
  end: number
}

export type WeeklyHours = Record<Day, TimeRange[]>

export interface Barista {
  id: string
  name: string
  role: Role
  /** Overrides the shop-wide default when set. */
  minHours?: number
  maxHours?: number
}

export interface ShiftBlock {
  id: string
  day: Day
  start: number
  end: number
  timeOfDay: TimeOfDay
  /** How many baristas this shift needs. */
  needed: number
}

/** What one barista submits through the availability page. */
export interface AvailabilityResponse {
  baristaId: string
  /** Which schedule this answers: the semester template or finals week. */
  kind: ScheduleKind
  available: WeeklyHours
  preferredTimes: TimeOfDay[]
  workWith: string[]
  preferNotWith: string[]
  submittedAt: string
}

export type ScheduleKind = 'semester' | 'finals'

export interface ScheduleSetup {
  kind: ScheduleKind
  hours: WeeklyHours
  shifts: ShiftBlock[]
  responses: Record<string, AvailabilityResponse>
  /** Shift id to barista ids. Filled by the scheduling engine, and editable by hand. */
  assignments: Record<string, string[]>
  /**
   * Shifts the manager set by hand. The scheduling engine keeps these exactly as they are,
   * so a human override always wins (most useful for finals week).
   */
  lockedShifts: string[]
}

/** Everything the app knows, saved as one file per semester. */
export interface SemesterFile {
  format: 'hiccup-semester'
  version: 1
  semesterName: string
  baristas: Barista[]
  defaults: { minHours: number; maxHours: number; baristasPerShift: number }
  rules: SchedulingRules
  schedules: Record<ScheduleKind, ScheduleSetup>
}

/**
 * The shop's scheduling philosophy. Shifts are one hour long with 2 to 3 baristas,
 * so a barista's hours on one day should sit together in one stretch.
 */
export interface SchedulingRules {
  /** Longest run of back-to-back hours one barista can work. */
  maxConsecutiveHours: number
  /** Preferred shortest run of back-to-back hours (a preference, not a requirement). */
  preferredMinConsecutiveHours: number
  /** Keep each barista's hours on a day in one stretch instead of spread out. */
  keepHoursTogether: boolean
  /** Whoever works the last hour of a day does not work the first hour of the next open day. */
  closersDontOpen: boolean
}
