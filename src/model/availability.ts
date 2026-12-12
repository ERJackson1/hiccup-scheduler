import { DAYS, type Day, type TimeRange, type WeeklyHours } from './types'

/** Availability is painted in hour-long slots inside the shop's open hours. */
export const SLOT_MINUTES = 60

export type SlotKey = `${Day}-${number}`

export const slotKey = (day: Day, start: number): SlotKey => `${day}-${start}`

/** The start of every hour-long slot the shop is open, for each day. */
export function openSlots(hours: WeeklyHours): Record<Day, number[]> {
  const slots = {} as Record<Day, number[]>
  for (const day of DAYS) {
    slots[day] = []
    for (const range of hours[day] ?? []) {
      for (let start = range.start; start < range.end; start += SLOT_MINUTES) slots[day].push(start)
    }
  }
  return slots
}

/** Turns painted slots back into time ranges per day, merging neighbours and clipping to open hours. */
export function slotsToHours(painted: Set<string>, hours: WeeklyHours): WeeklyHours {
  const result = {} as WeeklyHours
  for (const day of DAYS) {
    const ranges: TimeRange[] = []
    for (const open of hours[day] ?? []) {
      for (let start = open.start; start < open.end; start += SLOT_MINUTES) {
        if (!painted.has(slotKey(day, start))) continue
        const end = Math.min(start + SLOT_MINUTES, open.end)
        const last = ranges[ranges.length - 1]
        if (last && last.end === start) last.end = end
        else ranges.push({ start, end })
      }
    }
    result[day] = ranges
  }
  return result
}

/** The reverse: which slots a saved availability covers, so a barista can edit their answers. */
export function hoursToSlots(available: WeeklyHours, hours: WeeklyHours): Set<string> {
  const painted = new Set<string>()
  const slots = openSlots(hours)
  for (const day of DAYS) {
    for (const start of slots[day]) {
      if ((available[day] ?? []).some((r) => r.start <= start && r.end > start)) painted.add(slotKey(day, start))
    }
  }
  return painted
}
