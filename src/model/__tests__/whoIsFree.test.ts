import { describe, expect, it } from 'vitest'
import type { AvailabilityResponse, Day, WeeklyHours } from '../types'
import { whoIsFree } from '../whoIsFree'
import { plainSemesterFile } from './fixtures'

const free = (day: Day, from: number, to: number): WeeklyHours => ({
  mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [], [day]: [{ start: from * 60, end: to * 60 }],
})
const answer = (id: string, available: WeeklyHours, preferredTimes: AvailabilityResponse['preferredTimes'] = []): AvailabilityResponse => ({
  baristaId: id, kind: 'semester', available, preferredTimes, workWith: [], preferNotWith: [], submittedAt: '2027-01-10T00:00:00.000Z',
})

describe('whoIsFree', () => {
  function setup() {
    const file = plainSemesterFile('Test')
    file.baristas = [
      { id: 'a', name: 'Avery', role: 'veteran' },
      { id: 'b', name: 'Bo', role: 'newHire' },
      { id: 'c', name: 'Cam', role: 'manager' },
      { id: 'd', name: 'Dee', role: 'veteran' },
      { id: 'e', name: 'Eli', role: 'veteran' },
    ]
    const s = file.schedules.semester
    s.responses = {
      a: answer('a', free('mon', 9, 13)),
      b: answer('b', free('mon', 9, 10), ['morning']),
      c: answer('c', free('tue', 9, 13)),
      e: answer('e', free('mon', 9, 10)),
    }
    // Avery already works 10 AM to 1 PM on Monday; Eli is already on 9 AM.
    for (const h of [10, 11, 12]) s.assignments[`mon-${h * 60}-${h * 60 + 60}`] = ['a']
    s.assignments['mon-540-600'] = ['e']
    return file
  }

  it('lists who is free, who is not, and who has not answered', () => {
    const result = whoIsFree(setup(), 'semester', 'mon-540-600')!
    expect(result.onShift.map((b) => b.id)).toEqual(['e'])
    expect(result.free.map((f) => f.barista.id)).toEqual(['b', 'a'])
    expect(result.notFree.map((b) => b.id)).toEqual(['c'])
    expect(result.noAnswer.map((b) => b.id)).toEqual(['d'])
  })

  it('warns about rules a pick would break and notes good picks', () => {
    const [bo, avery] = whoIsFree(setup(), 'semester', 'mon-540-600')!.free
    expect(bo.warnings).toEqual([])
    expect(bo.cautions).toEqual([])
    expect(bo.notes).toEqual(['Needs 4 more hours', 'Prefers mornings'])
    expect(avery.hours).toBe(3)
    expect(avery.warnings).toEqual(['Would work more than 3 hours in a row'])
    expect(avery.notes).toContain('Already works right before or after')
  })

  it('has no minimum in finals week', () => {
    const file = setup()
    file.schedules.finals.responses = { b: { ...answer('b', free('mon', 9, 10)), kind: 'finals' } }
    const [bo] = whoIsFree(file, 'finals', 'mon-540-600')!.free
    expect(bo.minHours).toBe(0)
    expect(bo.notes).toEqual([])
  })
})
