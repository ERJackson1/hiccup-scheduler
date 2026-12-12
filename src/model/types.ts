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

export const ROLES = ['manager', 'veteran', 'barista', 'newHire'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  manager: 'Manager',
  veteran: 'Veteran',
  barista: 'Barista',
  newHire: 'New hire',
}

/** Managers and veterans can be the experienced person a new hire works with. A plain barista can't. */
export const isSenior = (role: Role | undefined): boolean => role === 'manager' || role === 'veteran'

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
  /** The day's opening shift (7 to 9 AM by default): one longer shift with an exact number of baristas. */
  opening?: boolean
  /** The first hour after the shop reopens on a day (7 PM after dinner): an exact number of baristas. */
  reopening?: boolean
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
  /** The availability request this answers (see SemesterFile.cycle). Missing on links made before cycles existed. */
  cycle?: string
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
  /** For each hand-set shift, people the manager took off it, so building again never puts them back on. */
  removedByHand?: Record<string, string[]>
  /**
   * Optional shift times for each day, such as 7:00 to 8:50 and 8:50 to 10:45, to match class periods.
   * A day with times gets exactly those shifts (cut to the open hours); a day without gets one-hour shifts.
   */
  shiftTimes?: WeeklyHours
}

/** Everything the app knows, saved as one file per semester. */
export interface SemesterFile {
  format: 'hiccup-semester'
  version: 1
  semesterName: string
  /**
   * Changes each time a new semester starts. Availability links carry it, so a response sent for an
   * earlier semester is refused instead of being mixed in.
   */
  cycle?: string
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
  /** The first shift of each day is one shift of this many hours (0 turns the opening shift off). Default 2. */
  openingShiftHours?: number
  /** The opening shift always has exactly this many baristas. Default 2. */
  openingShiftBaristas?: number
  /** The first hour after the shop reopens on a day (7 PM) always has exactly this many baristas (0 turns it off). Default 2. */
  reopeningShiftBaristas?: number
}
