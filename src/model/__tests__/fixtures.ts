import { emptySchedule, layoutFrom, newSemesterFile } from '../defaults'
import { DAYS, type AvailabilityResponse, type Role, type SemesterFile, type TimeOfDay, type WeeklyHours } from '../types'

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

/** A made-up shop of 20 baristas with varied availability, roles and preferences. */
export function shop(): SemesterFile {
  const file = plainSemesterFile('Test semester')
  const roles: Role[] = ['manager', 'manager', 'manager', ...Array(11).fill('veteran'), ...Array(6).fill('newHire')]
  const times: TimeOfDay[] = ['morning', 'afternoon', 'night']
  file.baristas = roles.map((role, i) => ({ id: `b${i}`, name: `Barista ${i}`, role }))
  file.defaults.minHours = 3
  file.defaults.maxHours = 10
  for (const [i, b] of file.baristas.entries()) {
    const hours = plainHours()
    // Everyone has class at some point: drop a different block of hours per barista.
    for (const day of DAYS) {
      if ((i + DAYS.indexOf(day)) % 3 === 0) hours[day] = hours[day].filter((r) => r.start >= 17 * 60)
      if ((i + DAYS.indexOf(day)) % 4 === 1) hours[day] = []
    }
    const response: AvailabilityResponse = {
      baristaId: b.id,
      kind: 'semester',
      available: hours,
      preferredTimes: [times[i % 3]],
      workWith: [`b${(i + 1) % 20}`],
      preferNotWith: i === 4 ? ['b5'] : [],
      submittedAt: '2027-01-10T00:00:00.000Z',
    }
    file.schedules.semester.responses[b.id] = response
  }
  return file
}

