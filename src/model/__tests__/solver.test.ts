import loadHighs from 'highs'
import { beforeAll, describe, expect, it } from 'vitest'
import { plainHours, plainSemesterFile, shop } from './fixtures'
import { generateSchedule } from '../engine'
import { stretches } from '../rules'
import { overrideShift } from '../semesterFile'
import { bestSchedule, solveSchedule } from '../solver'
import { DAYS, type SemesterFile } from '../types'

let highs: Awaited<ReturnType<typeof loadHighs>>
/** Short solves keep the tests quick; the app allows longer. */
const fast = { timeLimitSeconds: 3 }
beforeAll(async () => {
  highs = await loadHighs()
})

const input = (file: SemesterFile, kind: 'semester' | 'finals' = 'semester') => ({
  schedule: file.schedules[kind],
  baristas: file.baristas,
  rules: file.rules,
  defaults: file.defaults,
})

describe('exact scheduling', { timeout: 20000 }, () => {
  it('fills the regular week with no strict problems, and the opening and 7 PM with exactly 2', () => {
    const file = shop()
    const result = bestSchedule(input(file), highs, fast)
    expect(result.problems.filter((p) => p.severity === 'strict')).toEqual([])
    for (const shift of file.schedules.semester.shifts) {
      expect(result.assignments[shift.id]?.length ?? 0).toBe(shift.needed)
    }
  })

  it('never puts anyone on more than 2 hours in a row', () => {
    const file = shop()
    const schedule = { ...file.schedules.semester, assignments: bestSchedule(input(file), highs, fast).assignments }
    for (const b of file.baristas) {
      for (const day of DAYS) {
        for (const run of stretches(schedule, b.id, day)) {
          expect(run.reduce((sum, s) => sum + (s.end - s.start) / 60, 0)).toBeLessThanOrEqual(2)
        }
      }
    }
  })

  it('scores at least as well as the quick search', () => {
    const file = shop()
    const quick = generateSchedule(input(file), { rounds: 150, seed: 1 })
    const exact = solveSchedule(input(file), highs, { ...fast, start: quick.assignments })
    expect(exact.score).toBeLessThanOrEqual(quick.score)
  })

  it('keeps everyone on a hand-set shift, fills its open spots, and never puts back someone taken off', () => {
    let file = shop()
    const id = 'mon-660-720'
    file.schedules.semester.assignments[id] = ['b7', 'b8', 'b9']
    file = overrideShift(file, 'semester', id, ['b7']) // took b8 and b9 off by hand
    const result = bestSchedule(input(file), highs, fast)
    const people = result.assignments[id]
    expect(people[0]).toBe('b7')
    expect(people).toHaveLength(3)
    expect(people).not.toContain('b8')
    expect(people).not.toContain('b9')
  })

  it('leaves a full hand-set shift exactly as it is', () => {
    let file = shop()
    file = overrideShift(file, 'semester', 'mon-420-540', ['b2', 'b7', 'b8'])
    expect(bestSchedule(input(file), highs, fast).assignments['mon-420-540']).toEqual(['b2', 'b7', 'b8'])
  })

  it('schedules finals week without minimum hours', () => {
    const file = shop()
    file.schedules.finals.responses = Object.fromEntries(
      Object.entries(file.schedules.semester.responses).map(([k, r]) => [k, { ...r, kind: 'finals' as const }]),
    )
    const result = bestSchedule(input(file, 'finals'), highs, fast)
    expect(result.problems.some((p) => p.rule === 'min-hours')).toBe(false)
    expect(result.problems.filter((p) => p.severity === 'strict')).toEqual([])
  })

  it('handles a schedule nobody has answered yet', () => {
    const file = plainSemesterFile('Empty')
    file.baristas = [{ id: 'a', name: 'A', role: 'veteran' }]
    file.schedules.semester.hours = plainHours()
    const result = bestSchedule(input(file), highs, fast)
    expect(result.assignments).toEqual({})
  })

  it("leaves a spot open rather than put someone over their maximum, 2 hours in a row, or closing then opening", () => {
    // A tiny crew that can't cover the week: filling more spots would break someone's own limits.
    const file = plainSemesterFile('Short-handed')
    file.defaults.minHours = 0
    file.defaults.maxHours = 4
    file.baristas = ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase(), role: 'veteran' as const }))
    for (const b of file.baristas) {
      file.schedules.semester.responses[b.id] = {
        baristaId: b.id,
        kind: 'semester',
        available: plainHours(),
        preferredTimes: [],
        workWith: [],
        preferNotWith: [],
        submittedAt: '2027-01-01T00:00:00.000Z',
      }
    }
    const result = bestSchedule(input(file), highs, fast)
    const broken = result.problems.filter((p) => ['max-hours', 'too-many-in-a-row', 'closer-opens'].includes(p.rule))
    expect(broken).toEqual([])
    expect(result.problems.some((p) => p.rule === 'understaffed')).toBe(true)
  })
})
