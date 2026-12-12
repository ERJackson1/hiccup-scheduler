import { emptySchedule, layoutFrom, newSemesterFile } from '../defaults'
import type { SemesterFile, WeeklyHours } from '../types'

/** A simple week for tests: Mon to Thu 7 AM to 5 PM and 7 to 9 PM, Friday 7 AM to 5 PM, closed weekends. */
export function plainHours(): WeeklyHours {
  const day = () => [
    { start: 7 * 60, end: 17 * 60 },
    { start: 19 * 60, end: 21 * 60 },
  ]
  return { mon: day(), tue: day(), wed: day(), thu: day(), fri: [{ start: 7 * 60, end: 17 * 60 }], sat: [], sun: [] }
}

/** A new semester file on the plain week with one-hour shifts, so tests can name shifts by the hour. */
export function plainSemesterFile(name: string): SemesterFile {
  const file = newSemesterFile(name)
  for (const kind of ['semester', 'finals'] as const) {
    file.schedules[kind] = emptySchedule(kind, plainHours(), file.defaults.baristasPerShift, layoutFrom(file.rules))
  }
  return file
}
