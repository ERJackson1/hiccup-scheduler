import { describe, expect, it } from 'vitest'
import { plainHours, plainSemesterFile } from './fixtures'
import { newSemesterFile, shiftsFromHours } from '../defaults'
import { generateSchedule, scoreSchedule } from '../engine'
import { stretches } from '../rules'
import { DAYS, type AvailabilityResponse, type Role, type SemesterFile, type TimeOfDay } from '../types'

/** A made-up shop of 20 baristas with varied availability, roles and preferences. */
function shop(): SemesterFile {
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

function input(file: SemesterFile) {
  return { schedule: file.schedules.semester, baristas: file.baristas, rules: file.rules, defaults: file.defaults }
}

describe('automatic scheduling', () => {
  it('fills the regular week with no strict problems', () => {
    const file = shop()
    const result = generateSchedule(input(file), { rounds: 200 })
    const strict = result.problems.filter((p) => p.severity === 'strict')
    expect(strict).toEqual([])
    for (const shift of file.schedules.semester.shifts) {
      expect(result.assignments[shift.id]?.length ?? 0).toBe(shift.needed)
    }
  })

  it('puts exactly 2 on the opening and 7 PM shifts, counting the opening as 2 hours in a row', () => {
    const file = shop()
    const result = generateSchedule(input(file), { rounds: 200, seed: 3 })
    const schedule = { ...file.schedules.semester, assignments: result.assignments }
    const fixed = schedule.shifts.filter((s) => s.opening || s.reopening)
    expect(fixed).toHaveLength(9)
    for (const shift of fixed) expect(result.assignments[shift.id]).toHaveLength(2)
    for (const b of file.baristas) {
      for (const day of DAYS) {
        for (const run of stretches(schedule, b.id, day)) {
          const hours = run.reduce((sum, s) => sum + (s.end - s.start) / 60, 0)
          expect(hours).toBeLessThanOrEqual(3)
        }
      }
    }
  })

  it('fills the real class-period week with no strict problems', () => {
    const file = shop()
    const real = newSemesterFile('Real')
    file.schedules.semester = { ...real.schedules.semester, responses: file.schedules.semester.responses }
    for (const r of Object.values(file.schedules.semester.responses)) {
      // Everyone can work whatever the shop is open, minus the same class blocks as before.
      r.available = Object.fromEntries(
        Object.entries(r.available).map(([day, ranges]) => [day, ranges.length ? real.schedules.semester.hours[day as 'mon'] : []]),
      ) as typeof r.available
    }
    const result = generateSchedule(input(file), { rounds: 200, seed: 3 })
    expect(result.problems.filter((p) => p.severity === 'strict')).toEqual([])
  })

  it('keeps each barista to one stretch of at most 3 hours a day', () => {
    const file = shop()
    const schedule = { ...file.schedules.semester, assignments: generateSchedule(input(file), { rounds: 200 }).assignments }
    for (const b of file.baristas) {
      for (const day of DAYS) {
        const runs = stretches(schedule, b.id, day)
        for (const run of runs) expect(run.length).toBeLessThanOrEqual(3)
      }
    }
  })

  it('gives someone a second stretch rather than leave a late hour short', () => {
    const file = plainSemesterFile('Small')
    file.defaults.minHours = 0
    file.baristas = [
      { id: 'x', name: 'X', role: 'veteran' },
      { id: 'y', name: 'Y', role: 'veteran' },
    ]
    const hours = { ...plainHours(), tue: [], wed: [], thu: [], fri: [] }
    hours.mon = [{ start: 7 * 60, end: 9 * 60 }, { start: 15 * 60, end: 16 * 60 }]
    file.schedules.semester.hours = hours
    file.schedules.semester.shifts = shiftsFromHours(hours, 2)
    for (const id of ['x', 'y']) {
      file.schedules.semester.responses[id] = {
        baristaId: id, kind: 'semester', available: hours, preferredTimes: [], workWith: [], preferNotWith: [],
        submittedAt: '2027-01-10T00:00:00.000Z',
      }
    }
    const result = generateSchedule(input(file), { rounds: 20, seed: 1 })
    expect(result.problems.filter((p) => p.severity === 'strict')).toEqual([])
    expect(result.assignments['mon-900-960']?.length).toBe(2)
  })

  it('never changes a shift the manager set by hand', () => {
    const file = shop()
    const id = 'mon-420-480'
    file.schedules.semester.assignments[id] = ['b7']
    file.schedules.semester.lockedShifts = [id]
    const result = generateSchedule(input(file), { rounds: 100 })
    expect(result.assignments[id]).toEqual(['b7'])
  })

  it('gives the same schedule for the same seed', () => {
    const a = generateSchedule(input(shop()), { rounds: 50, seed: 7 })
    const b = generateSchedule(input(shop()), { rounds: 50, seed: 7 })
    expect(a.assignments).toEqual(b.assignments)
  })

  it('does better than a first pass when allowed to improve', () => {
    const file = shop()
    const quick = generateSchedule(input(file), { rounds: 0, seed: 3 })
    const improved = generateSchedule(input(file), { rounds: 200, seed: 3 })
    expect(improved.score).toBeLessThanOrEqual(quick.score)
    expect(scoreSchedule(input(file), improved.assignments).score).toBe(improved.score)
  })

  it('schedules finals week without minimum hours', () => {
    const file = shop()
    file.schedules.finals.responses = Object.fromEntries(
      Object.entries(file.schedules.semester.responses).map(([k, r]) => [k, { ...r, kind: 'finals' as const }]),
    )
    const result = generateSchedule(
      { ...input(file), schedule: file.schedules.finals },
      { rounds: 100 },
    )
    expect(result.problems.some((p) => p.rule === 'min-hours')).toBe(false)
  })
})
