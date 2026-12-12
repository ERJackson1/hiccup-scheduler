import { hasExactStaff, layoutFrom, shiftsFromHours } from './defaults'
import { normalizeRanges } from './time'
import {
  DAYS,
  type AvailabilityResponse,
  type Barista,
  type Day,
  type ScheduleKind,
  type SemesterFile,
  type TimeOfDay,
  type TimeRange,
  type WeeklyHours,
} from './types'

/**
 * Brings a data export from the old Hiccup scheduler into a semester file.
 * The old format uses whole hours and full day names ("Monday-9" means Monday 9 to 10 AM).
 */

interface OldEmployee {
  id: number
  name: string
  role?: string
  minHours?: number
  maxHours?: number
  pref_morning?: number
  pref_afternoon?: number
  pref_evening?: number
  preferredCoworkers?: number[]
  avoidCoworkers?: number[]
  assignedShifts?: { day: string; start: number; end: number }[]
}

interface OldDayConfig {
  active: boolean
  open: number
  close: number
  closures?: { start: number; end: number }[]
}

export interface OldSchedulerData {
  emps: OldEmployee[]
  avail: { employeeId: number; day: string; startHour: number; endHour: number }[]
  shiftCfg?: Record<string, number>
  defStaff?: number
  /** The old "minimum hours in a row" setting. In V2 this is a preference. */
  minConsec?: number
  dayConfigs: Record<string, OldDayConfig>
  locks?: Record<string, number[]>
}

export interface ImportResult {
  file: SemesterFile
  /** Plain-language notes for the manager about what was changed or skipped. */
  notes: string[]
}

const DAY_BY_NAME: Record<string, Day> = {
  monday: 'mon',
  tuesday: 'tue',
  wednesday: 'wed',
  thursday: 'thu',
  friday: 'fri',
  saturday: 'sat',
  sunday: 'sun',
}

function toDay(name: string): Day | undefined {
  return DAY_BY_NAME[name.trim().toLowerCase()]
}

/** "Monday-9" -> { day: 'mon', hour: 9 } */
function parseSlotKey(key: string): { day: Day; hour: number } | undefined {
  const [dayName, hourText] = key.split('-')
  const day = dayName ? toDay(dayName) : undefined
  const hour = Number(hourText)
  if (!day || !Number.isInteger(hour)) return undefined
  return { day, hour }
}

export function looksLikeOldScheduler(data: unknown): data is OldSchedulerData {
  if (typeof data !== 'object' || data === null) return false
  const d = data as Record<string, unknown>
  return Array.isArray(d.emps) && Array.isArray(d.avail) && typeof d.dayConfigs === 'object' && d.dayConfigs !== null
}

function hoursFrom(dayConfigs: Record<string, OldDayConfig>): WeeklyHours {
  const hours = Object.fromEntries(DAYS.map((d) => [d, [] as TimeRange[]])) as WeeklyHours
  for (const [name, config] of Object.entries(dayConfigs)) {
    const day = toDay(name)
    if (!day || !config.active) continue
    // Open hours minus any closures (such as the dinner break).
    let ranges: TimeRange[] = [{ start: config.open * 60, end: config.close * 60 }]
    for (const closure of config.closures ?? []) {
      ranges = ranges.flatMap((r) => {
        const cs = closure.start * 60
        const ce = closure.end * 60
        if (ce <= r.start || cs >= r.end) return [r]
        return [
          { start: r.start, end: Math.max(r.start, cs) },
          { start: Math.min(r.end, ce), end: r.end },
        ].filter((x) => x.end > x.start)
      })
    }
    hours[day] = normalizeRanges(ranges)
  }
  return hours
}

/**
 * The old scheduler scored time preferences, with 2 for everyone by default.
 * Anything scored above the barista's lowest score counts as preferred.
 */
function preferredTimes(e: OldEmployee): TimeOfDay[] {
  const scores: [TimeOfDay, number][] = [
    ['morning', e.pref_morning ?? 0],
    ['afternoon', e.pref_afternoon ?? 0],
    ['night', e.pref_evening ?? 0],
  ]
  const lowest = Math.min(...scores.map(([, s]) => s))
  return scores.filter(([, s]) => s > lowest).map(([t]) => t)
}

/**
 * Imports old data into `kind` (the semester template or finals week) of `file`.
 * Baristas are matched by name, so importing into an existing roster adds only new people.
 */
export function importOldScheduler(file: SemesterFile, data: OldSchedulerData, kind: ScheduleKind): ImportResult {
  const notes: string[] = []
  const baristas: Barista[] = [...file.baristas]
  const idMap = new Map<number, string>()
  let added = 0

  for (const e of data.emps) {
    const name = String(e.name ?? '').trim()
    const existing = baristas.find((b) => b.name.trim().toLowerCase() === name.toLowerCase())
    if (existing) {
      idMap.set(e.id, existing.id)
      continue
    }
    const id = `old-${e.id}`
    idMap.set(e.id, id)
    // The old scheduler had no manager or veteran labels, so everyone starts as a veteran.
    baristas.push({ id, name, role: 'veteran', minHours: e.minHours, maxHours: e.maxHours })
    added++
  }
  if (added > 0) {
    notes.push(
      `Added ${added} baristas. The old scheduler had no roles, so everyone starts as a veteran: mark new hires and managers in the roster.`,
    )
  }

  const hours = hoursFrom(data.dayConfigs)
  const defaultNeeded = data.defStaff ?? file.defaults.baristasPerShift
  // The opening and 7 PM shifts keep V2's fixed sizes; other hours keep the old staffing.
  const shifts = shiftsFromHours(hours, defaultNeeded, layoutFrom(file.rules)).map((s) =>
    hasExactStaff(s) ? s : { ...s, needed: data.shiftCfg?.[`${dayName(s.day)}-${s.start / 60}`] ?? defaultNeeded },
  )
  const shiftIds = new Set(shifts.map((s) => s.id))
  /** The shift covering this whole hour (the opening shift covers two). */
  const slotId = (day: Day, hour: number) =>
    shifts.find((s) => s.day === day && s.start <= hour * 60 && s.end > hour * 60)?.id ?? `${day}-${hour * 60}-closed`

  // Availability becomes one response per barista.
  const responses: Record<string, AvailabilityResponse> = {}
  const importedAt = new Date().toISOString()
  for (const e of data.emps) {
    const id = idMap.get(e.id)!
    const available = Object.fromEntries(DAYS.map((d) => [d, [] as TimeRange[]])) as WeeklyHours
    for (const a of data.avail.filter((x) => x.employeeId === e.id)) {
      const day = toDay(a.day)
      if (day && a.endHour > a.startHour) available[day].push({ start: a.startHour * 60, end: a.endHour * 60 })
    }
    for (const d of DAYS) available[d] = normalizeRanges(available[d])
    const known = (ids: number[] | undefined) => (ids ?? []).map((x) => idMap.get(x)).filter((x): x is string => !!x)
    responses[id] = {
      baristaId: id,
      kind,
      available,
      preferredTimes: preferredTimes(e),
      workWith: known(e.preferredCoworkers),
      preferNotWith: known(e.avoidCoworkers),
      submittedAt: importedAt,
    }
  }
  const noAvailability = data.emps.filter((e) => DAYS.every((d) => responses[idMap.get(e.id)!].available[d].length === 0))
  if (noAvailability.length > 0) {
    notes.push(`${noAvailability.length} baristas had no availability in the old data.`)
  }

  // The final schedule: each barista's assigned shifts, plus hand-locked shifts.
  const assignments: Record<string, string[]> = {}
  let skipped = 0
  const assign = (shiftId: string, person: string) => {
    if (!shiftIds.has(shiftId)) {
      skipped++
      return
    }
    const list = (assignments[shiftId] ??= [])
    if (!list.includes(person)) list.push(person)
  }
  for (const e of data.emps) {
    for (const s of e.assignedShifts ?? []) {
      const day = toDay(s.day)
      if (!day) continue
      for (let hour = s.start; hour < s.end; hour++) assign(slotId(day, hour), idMap.get(e.id)!)
    }
  }
  const lockedShifts: string[] = []
  let staleLocks = 0
  for (const [key, people] of Object.entries(data.locks ?? {})) {
    const slot = parseSlotKey(key)
    const id = slot && slotId(slot.day, slot.hour)
    if (!id || !shiftIds.has(id)) {
      staleLocks++
      continue
    }
    for (const p of people) {
      const person = idMap.get(p)
      if (person) assign(id, person)
    }
    if (!lockedShifts.includes(id)) lockedShifts.push(id)
  }
  if (lockedShifts.length > 0) notes.push(`Kept ${lockedShifts.length} hand-set shifts, locked as they were.`)
  if (staleLocks > 0) {
    notes.push(`Skipped ${staleLocks} hand-set shifts that fall when the shop is closed in the old data.`)
  }
  if (skipped > 0) notes.push(`Skipped ${skipped} assigned hours that fall when the shop is closed.`)

  return {
    file: {
      ...file,
      baristas,
      rules:
        typeof data.minConsec === 'number' && data.minConsec >= 1
          ? { ...file.rules, preferredMinConsecutiveHours: data.minConsec }
          : file.rules,
      schedules: {
        ...file.schedules,
        [kind]: { kind, hours, shifts, responses, assignments, lockedShifts },
      },
    },
    notes,
  }
}

function dayName(day: Day): string {
  return Object.entries(DAY_BY_NAME).find(([, d]) => d === day)![0].replace(/^./, (c) => c.toUpperCase())
}
