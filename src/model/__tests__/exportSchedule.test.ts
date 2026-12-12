import { describe, expect, it } from 'vitest'
import { plainSemesterFile } from './fixtures'
import { formatSpan, postedWeek, postedWeekCsv } from '../exportSchedule'

function file() {
  const f = plainSemesterFile('Spring 2027')
  f.baristas = [
    { id: 'a', name: 'Alex', role: 'manager' },
    { id: 'b', name: 'Blair, Jr.', role: 'newHire' },
    { id: 'c', name: 'Casey', role: 'veteran' },
  ]
  const a = f.schedules.semester.assignments
  a['mon-420-540'] = ['a', 'b'] // the 7 to 9 AM opening shift
  a['mon-540-600'] = ['c']
  a['mon-1140-1200'] = ['a'] // after the dinner break: a separate entry
  a['wed-600-660'] = ['c', 'ghost'] // someone no longer on the roster is left out
  return f
}

describe('posted schedule export', () => {
  it('lists who works when, merging back-to-back hours', () => {
    const week = postedWeek(file(), 'semester')
    const mon = week.find((d) => d.day === 'mon')!.shifts
    expect(mon.map((s) => [s.name, formatSpan(s.start, s.end)])).toEqual([
      ['Alex', '7 AM to 9 AM'],
      ['Blair, Jr.', '7 AM to 9 AM'],
      ['Casey', '9 AM to 10 AM'],
      ['Alex', '7 PM to 8 PM'],
    ])
    expect(week.find((d) => d.day === 'wed')!.shifts.map((s) => s.name)).toEqual(['Casey'])
  })

  it('shows every open day, even with nobody scheduled, and no closed days', () => {
    expect(postedWeek(file(), 'semester').map((d) => d.day)).toEqual(['mon', 'tue', 'wed', 'thu', 'fri'])
  })

  it('exports a CSV without roles', () => {
    const csv = postedWeekCsv(postedWeek(file(), 'semester'))
    expect(csv.split('\n').slice(0, 3)).toEqual([
      'Day,Name,Start,End',
      'Monday,Alex,7 AM,9 AM',
      'Monday,"Blair, Jr.",7 AM,9 AM',
    ])
    expect(csv).not.toMatch(/manager|veteran|new hire|newHire/i)
  })
})
