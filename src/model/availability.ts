import { normalizeRanges } from './time'
import { DAYS, type Day, type TimeRange, type WeeklyHours } from './types'

/** Availability is painted in hour-long slots inside the shop's open hours. */
export const SLOT_MINUTES = 60

export type SlotKey = `${Day}-${number}`

export const slotKey = (day: Day, start: number): SlotKey => `${day}-${start}`

/**
 * Every paintable slot for each day. With shift times, the slots are the shifts (cut to the open hours),
 * so a barista paints whole shifts; otherwise they are hour-long pieces of the open hours.
 */
export function slotRanges(hours: WeeklyHours, shiftTimes?: WeeklyHours): Record<Day, TimeRange[]> {
  const slots = {} as Record<Day, TimeRange[]>
  for (const day of DAYS) {
    slots[day] = []
    const times = shiftTimes?.[day]?.length ? [...shiftTimes[day]].sort((a, b) => a.start - b.start) : undefined
    for (const open of normalizeRanges(hours[day] ?? [])) {
      if (times) {
        for (const time of times) {
          const start = Math.max(time.start, open.start)
          const end = Math.min(time.end, open.end)
          if (end > start) slots[day].push({ start, end })
        }
      } else {
        for (let start = open.start; start < open.end; start += SLOT_MINUTES) {
          slots[day].push({ start, end: Math.min(start + SLOT_MINUTES, open.end) })
        }
      }
    }
  }
  return slots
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
