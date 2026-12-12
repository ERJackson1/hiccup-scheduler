import { layoutFrom, SHOP_RULES, shiftsFromHours } from './defaults'
import { DAYS, type Day, type TimeRange, type WeeklyHours } from './types'

/**
 * Availability is painted in the schedule's own shifts: one-hour slots, the 7 to 9 AM opening as one
 * slot (it is one shift), and the shift times when the schedule uses them. So whatever a barista paints
 * is something they can actually be scheduled for.
 */
export type SlotKey = `${Day}-${number}`

export const slotKey = (day: Day, start: number): SlotKey => `${day}-${start}`

/** Every paintable slot for each day: the shifts the open hours are cut into. */
export function slotRanges(hours: WeeklyHours, shiftTimes?: WeeklyHours): Record<Day, TimeRange[]> {
  const shifts = shiftsFromHours(hours, 1, layoutFrom(SHOP_RULES), shiftTimes)
  return Object.fromEntries(
    DAYS.map((day) => [day, shifts.filter((s) => s.day === day).map(({ start, end }) => ({ start, end }))]),
  ) as Record<Day, TimeRange[]>
}

/** The start of every slot the shop is open, for each day. */
export function openSlots(hours: WeeklyHours, shiftTimes?: WeeklyHours): Record<Day, number[]> {
  const ranges = slotRanges(hours, shiftTimes)
  return Object.fromEntries(DAYS.map((day) => [day, ranges[day].map((r) => r.start)])) as Record<Day, number[]>
}

/** Turns painted slots back into time ranges per day, merging neighbours. */
export function slotsToHours(painted: Set<string>, hours: WeeklyHours, shiftTimes?: WeeklyHours): WeeklyHours {
  const slots = slotRanges(hours, shiftTimes)
  const result = {} as WeeklyHours
  for (const day of DAYS) {
    const ranges: TimeRange[] = []
    for (const slot of slots[day]) {
      if (!painted.has(slotKey(day, slot.start))) continue
      const last = ranges[ranges.length - 1]
      if (last && last.end === slot.start) last.end = slot.end
      else ranges.push({ ...slot })
    }
    result[day] = ranges
  }
  return result
}

/** The reverse: which slots a saved availability covers, so a barista can edit their answers. */
export function hoursToSlots(available: WeeklyHours, hours: WeeklyHours, shiftTimes?: WeeklyHours): Set<string> {
  const painted = new Set<string>()
  const slots = openSlots(hours, shiftTimes)
  for (const day of DAYS) {
    for (const start of slots[day]) {
      if ((available[day] ?? []).some((r) => r.start <= start && r.end > start)) painted.add(slotKey(day, start))
    }
  }
  return painted
}
