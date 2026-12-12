import { describe, expect, it } from 'vitest'
import { newSemesterFile } from '../defaults'
import { importOldScheduler, looksLikeOldScheduler, type OldSchedulerData } from '../importOld'
import { checkSchedule } from '../rules'

/** Made-up data in the old scheduler's export format. No real names. */
function sample(): OldSchedulerData {
  const emp = (id: number, name: string, extra = {}) => ({
    id,
    name,
    role: 'employee',
    minHours: 2,
    maxHours: 10,
    pref_morning: 2,
    pref_afternoon: 2,
    pref_evening: 2,
    preferredCoworkers: [],
    avoidCoworkers: [],
    assignedShifts: [],
    ...extra,
  })
  return {
    emps: [
      emp(1, 'Alex Example', {
        pref_morning: 3,
        avoidCoworkers: [2],
        assignedShifts: [
          { day: 'Monday', start: 7, end: 8 },
          { day: 'Monday', start: 8, end: 9 },
        ],
      }),
      emp(2, 'Blair Sample', { preferredCoworkers: [3], assignedShifts: [{ day: 'Monday', start: 7, end: 8 }] }),
      emp(3, 'Casey Test'),
    ],
    avail: [
      { employeeId: 1, day: 'Monday', startHour: 7, endHour: 9 },
      { employeeId: 1, day: 'Monday', startHour: 9, endHour: 10 },
      { employeeId: 2, day: 'Monday', startHour: 7, endHour: 12 },
      { employeeId: 3, day: 'Tuesday', startHour: 19, endHour: 21 },
    ],
    shiftCfg: { 'Monday-7': 3, 'Monday-9': 3 },
    defStaff: 2,
    minConsec: 2,
    dayConfigs: {
      Monday: { active: true, open: 7, close: 21, closures: [{ start: 17, end: 19 }] },
      Tuesday: { active: true, open: 19, close: 21, closures: [] },
      Friday: { active: false, open: 7, close: 17, closures: [] },
    },
    locks: { 'Monday-8': [1], 'Friday-9': [3] },
  }
}

describe('importing from the old scheduler', () => {
  it('recognises the old export format and not a semester file', () => {
    expect(looksLikeOldScheduler(sample())).toBe(true)
    expect(looksLikeOldScheduler(newSemesterFile('x'))).toBe(false)
  })

  it('brings in the roster, hours, staffing, availability and preferences', () => {
    const { file } = importOldScheduler(newSemesterFile('Spring'), sample(), 'finals')
    expect(file.baristas.map((b) => [b.name, b.role, b.minHours, b.maxHours])).toEqual([
      ['Alex Example', 'veteran', 2, 10],
      ['Blair Sample', 'veteran', 2, 10],
      ['Casey Test', 'veteran', 2, 10],
    ])
    const finals = file.schedules.finals
    expect(finals.hours.mon).toEqual([
      { start: 420, end: 1020 },
      { start: 1140, end: 1260 },
    ])
    expect(finals.hours.fri).toEqual([])
    // 7 to 9 AM is one opening shift of exactly 2, whatever the old file said; other hours keep the old staffing.
    expect(finals.shifts.find((s) => s.id === 'mon-420-540')).toMatchObject({ needed: 2, opening: true })
    expect(finals.shifts.find((s) => s.id === 'mon-540-600')?.needed).toBe(3)
    expect(finals.shifts.find((s) => s.id === 'mon-600-660')?.needed).toBe(2)
    expect(finals.shifts.find((s) => s.id === 'mon-1140-1200')).toMatchObject({ needed: 2, reopening: true })
    expect(finals.responses['old-1'].available.mon).toEqual([{ start: 420, end: 600 }])
    expect(finals.responses['old-1'].preferredTimes).toEqual(['morning'])
    expect(finals.responses['old-1'].preferNotWith).toEqual(['old-2'])
    expect(finals.responses['old-2'].workWith).toEqual(['old-3'])
    expect(file.rules.preferredMinConsecutiveHours).toBe(2)
    // The semester template is left alone.
    expect(file.schedules.semester).toEqual(newSemesterFile('Spring').schedules.semester)
  })

  it('keeps the final schedule and its hand-set shifts, and skips locks on closed hours', () => {
    const { file, notes } = importOldScheduler(newSemesterFile('Spring'), sample(), 'finals')
    const finals = file.schedules.finals
    // The old 7 AM and 8 AM hours land on the one opening shift.
    expect(finals.assignments['mon-420-540']).toEqual(['old-1', 'old-2'])
    expect(finals.lockedShifts).toEqual(['mon-420-540'])
    expect(notes.join(' ')).toMatch(/Skipped 1 hand-set shifts/)
  })

  it('matches existing baristas by name instead of adding duplicates', () => {
    const start = newSemesterFile('Spring')
    start.baristas = [{ id: 'keep', name: 'alex example', role: 'manager' }]
    const { file } = importOldScheduler(start, sample(), 'semester')
    expect(file.baristas).toHaveLength(3)
    expect(file.baristas[0]).toEqual({ id: 'keep', name: 'alex example', role: 'manager' })
    expect(file.schedules.semester.assignments['mon-420-540']).toContain('keep')
  })

  it('produces a schedule the rule checker can read', () => {
    const { file } = importOldScheduler(newSemesterFile('Spring'), sample(), 'finals')
    const problems = checkSchedule({
      schedule: file.schedules.finals,
      baristas: file.baristas,
      rules: file.rules,
      defaults: file.defaults,
    })
    expect(problems.some((p) => p.rule === 'unavailable')).toBe(false)
    expect(problems.some((p) => p.rule === 'understaffed')).toBe(true)
  })
})
