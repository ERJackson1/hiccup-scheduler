import { describe, expect, it } from 'vitest'
import { plainHours, plainSemesterFile } from './fixtures'
import { classShiftTimes, finalsHours, layoutFrom, makeShift, newSemesterFile, rebuildShifts, regularHours, shiftsFromHours, SHOP_RULES } from '../defaults'
import { buildRequest, parseHash, requestHash, responseHash } from '../links'
import { checkSchedule, minimumsExceedWeek, reachableHours, stretches } from '../rules'
import {
  addResponse,
  keepLatestEdits,
  nextSemester,
  overrideShift,
  parseSemesterFile,
  removeBarista,
  serialize,
  suggestedSemesterName,
} from '../semesterFile'
import { whoIsFree } from '../whoIsFree'
import { covers, formatTime12, normalizeRanges, parseTime } from '../time'
import type { AvailabilityResponse, SemesterFile, ShiftBlock } from '../types'

const t = parseTime

function availableAllWeek(baristaId: string, overrides: Partial<AvailabilityResponse> = {}): AvailabilityResponse {
  return {
    baristaId,
    kind: 'semester',
    available: plainHours(),
    preferredTimes: [],
    workWith: [],
    preferNotWith: [],
    submittedAt: '2027-01-10T12:00:00.000Z',
    ...overrides,
  }
}

function fileWithStaff(): SemesterFile {
  const file = plainSemesterFile('Spring 2027')
  file.baristas = [
    { id: 'm', name: 'Morgan', role: 'manager' },
    { id: 'v', name: 'Val', role: 'veteran' },
    { id: 'n', name: 'Nico', role: 'newHire' },
  ]
  for (const b of file.baristas) file.schedules.semester.responses[b.id] = availableAllWeek(b.id)
  return file
}

function check(file: SemesterFile) {
  return checkSchedule({
    schedule: file.schedules.semester,
    baristas: file.baristas,
    rules: file.rules,
    defaults: file.defaults,
  })
}

/** Puts these baristas on the given shift ids, replacing whoever was there. */
function assign(file: SemesterFile, shiftIds: string[], people: string[]) {
  for (const id of shiftIds) file.schedules.semester.assignments[id] = people
}

const shiftId = (day: string, hour: number) => `${day}-${hour * 60}-${hour * 60 + 60}`

describe('time helpers', () => {
  it('parses and formats times', () => {
    expect(t('07:30')).toBe(450)
    expect(formatTime12(t('19:00'))).toBe('7 PM')
    expect(formatTime12(t('12:00'))).toBe('12 PM')
    expect(() => t('25:00')).toThrow()
  })

  it('merges overlapping ranges and checks coverage', () => {
    const merged = normalizeRanges([
      { start: 600, end: 700 },
      { start: 420, end: 600 },
      { start: 900, end: 960 },
    ])
    expect(merged).toEqual([
      { start: 420, end: 700 },
      { start: 900, end: 960 },
    ])
    expect(covers(merged, { start: 480, end: 540 })).toBe(true)
    expect(covers(merged, { start: 680, end: 740 })).toBe(false)
  })
})

describe('default shop hours and shifts', () => {
  it('matches the regular week: MWF close for the 10 AM hour, 7 to 9 PM after dinner, no Friday evening', () => {
    const hours = regularHours()
    expect(hours.mon).toEqual([
      { start: t('07:00'), end: t('10:00') },
      { start: t('11:00'), end: t('17:00') },
      { start: t('19:00'), end: t('21:00') },
    ])
    expect(hours.tue).toEqual([
      { start: t('07:00'), end: t('17:00') },
      { start: t('19:00'), end: t('21:00') },
    ])
    expect(hours.wed).toEqual(hours.mon)
    expect(hours.thu).toEqual(hours.tue)
    expect(hours.fri).toEqual([
      { start: t('07:00'), end: t('10:00') },
      { start: t('11:00'), end: t('17:00') },
    ])
    expect(hours.sat).toEqual([])
  })

  it('starts finals with the usual finals week: Mon to Wed like the semester, Thursday until noon', () => {
    const hours = finalsHours()
    expect(hours.mon).toEqual([
      { start: t('07:00'), end: t('17:00') },
      { start: t('19:00'), end: t('21:00') },
    ])
    expect(hours.thu).toEqual([{ start: t('07:00'), end: t('12:00') }])
    expect(hours.fri).toEqual([])
  })

  it('gives a new semester a 7 to 9 AM opening, hourly shifts and a 7 PM shift of 2', () => {
    const file = newSemesterFile('x')
    const label = (s: ShiftBlock) => `${formatTime12(s.start)}-${formatTime12(s.end)}${s.opening ? ' opening' : ''}${s.reopening ? ' dinner' : ''}`
    expect(file.schedules.semester.shifts.filter((s) => s.day === 'mon').map(label)).toEqual([
      '7 AM-9 AM opening',
      '9 AM-10 AM',
      '11 AM-12 PM',
      '12 PM-1 PM',
      '1 PM-2 PM',
      '2 PM-3 PM',
      '3 PM-4 PM',
      '4 PM-5 PM',
      '7 PM-8 PM dinner',
      '8 PM-9 PM',
    ])
    expect(file.schedules.finals.shifts.filter((s) => s.day === 'thu').map(label)).toEqual([
      '7 AM-9 AM opening',
      '9 AM-10 AM',
      '10 AM-11 AM',
      '11 AM-12 PM',
    ])
    expect(file.schedules.finals.shifts.some((s) => s.day === 'fri')).toBe(false)
  })

  it('cuts open hours into one-hour shifts', () => {
    const shifts = shiftsFromHours(plainHours(), 2)
    // Mon to Thu: 10 daytime + 2 evening hours; Friday: 10.
    expect(shifts.filter((s) => s.day === 'mon')).toHaveLength(12)
    expect(shifts.filter((s) => s.day === 'fri')).toHaveLength(10)
    expect(shifts).toHaveLength(58)
    expect(shifts.every((s) => s.end - s.start === 60 && s.needed === 2)).toBe(true)
    expect(shifts.find((s) => s.id === shiftId('mon', 7))?.timeOfDay).toBe('morning')
    expect(shifts.find((s) => s.id === shiftId('mon', 13))?.timeOfDay).toBe('afternoon')
    expect(shifts.find((s) => s.id === shiftId('mon', 20))?.timeOfDay).toBe('night')
  })

  it('makes a short last shift when the shop closes off the hour', () => {
    const hours = { ...plainHours(), mon: [{ start: t('07:00'), end: t('08:30') }] }
    const mon = shiftsFromHours(hours, 2).filter((s) => s.day === 'mon')
    expect(mon.map((s) => [s.start, s.end])).toEqual([
      [t('07:00'), t('08:00')],
      [t('08:00'), t('08:30')],
    ])
  })
})

describe('availability links', () => {
  it('round-trips a request link with names that use accents', () => {
    const file = fileWithStaff()
    file.baristas[0].name = 'Zoë Martínez'
    const parsed = parseHash(`https://example.org/hiccup/${requestHash(buildRequest(file, 'finals'))}`)
    expect(parsed.page).toBe('availability')
    if (parsed.page !== 'availability') return
    expect(parsed.request.kind).toBe('finals')
    expect(parsed.request.roster[0].name).toBe('Zoë Martínez')
    expect(parsed.request.hours.fri).toEqual(plainHours().fri)
  })

  it('round-trips a response link', () => {
    const response = availableAllWeek('v', { preferNotWith: ['n'] })
    const parsed = parseHash(responseHash(response))
    expect(parsed).toEqual({ page: 'response', response })
  })

  it('reports a damaged link instead of crashing', () => {
    expect(parseHash('#response/not-real-data').page).toBe('invalid')
    expect(parseHash('#availability/e30').page).toBe('invalid')
    expect(parseHash('').page).toBe('manager')
  })
})

describe('semester file', () => {
  it('saves and opens without losing anything', () => {
    const file = fileWithStaff()
    expect(parseSemesterFile(serialize(file))).toEqual(file)
  })

  it('explains what is wrong with a bad file', () => {
    expect(() => parseSemesterFile('not json')).toThrow(/not valid JSON/)
    expect(() => parseSemesterFile('{"format":"other"}')).toThrow(/not a Hiccup semester file/)
    const broken = fileWithStaff() as unknown as Record<string, unknown>
    delete broken.defaults
    expect(() => parseSemesterFile(JSON.stringify(broken))).toThrow(/default settings are missing/)
  })

  it('always uses the shop rules, whatever rules a file was saved with', () => {
    const file = fileWithStaff()
    file.rules = { ...file.rules, maxConsecutiveHours: 5, closersDontOpen: false }
    expect(parseSemesterFile(serialize(file)).rules).toEqual(SHOP_RULES)
    const old = JSON.parse(serialize(file)) as Record<string, unknown>
    delete old.rules
    expect(parseSemesterFile(JSON.stringify(old)).rules).toEqual(SHOP_RULES)
  })

  it('adds a response, replacing an older one from the same barista', () => {
    let file = fileWithStaff()
    const newer = availableAllWeek('v', { submittedAt: '2027-01-11T00:00:00.000Z', preferredTimes: ['night'] })
    file = addResponse(file, newer)
    expect(file.schedules.semester.responses.v.preferredTimes).toEqual(['night'])
    expect(() => addResponse(file, availableAllWeek('v'))).toThrow(/newer response/)
  })

  it('lets the manager override a finals shift by hand and unlock it again', () => {
    let file = fileWithStaff()
    const id = shiftId('mon', 9)
    file = overrideShift(file, 'finals', id, ['v', 'n', 'v'])
    expect(file.schedules.finals.assignments[id]).toEqual(['v', 'n'])
    expect(file.schedules.finals.lockedShifts).toEqual([id])
    expect(file.schedules.semester.lockedShifts).toEqual([])
    file = overrideShift(file, 'finals', id, null)
    expect(file.schedules.finals.lockedShifts).toEqual([])
    expect(file.schedules.finals.assignments[id]).toEqual(['v', 'n'])
  })

  it('refuses a response from someone not on the roster', () => {
    expect(() => addResponse(fileWithStaff(), availableAllWeek('stranger'))).toThrow(/isn't on the roster here/)
  })
})

describe('usual staffing from the posted schedules', () => {
  const needed = (kind: 'semester' | 'finals', day: string) =>
    newSemesterFile('x').schedules[kind].shifts.filter((s) => s.day === day).map((s) => `${formatTime12(s.start)}:${s.needed}`)

  it('matches the semester template', () => {
    const daytime = ['11 AM:3', '12 PM:3', '1 PM:3', '2 PM:3', '3 PM:3']
    expect(needed('semester', 'mon')).toEqual(['7 AM:2', '9 AM:3', ...daytime, '4 PM:2', '7 PM:2', '8 PM:3'])
    expect(needed('semester', 'tue')).toEqual(['7 AM:2', '9 AM:3', '10 AM:3', ...daytime, '4 PM:2', '7 PM:2', '8 PM:3'])
    expect(needed('semester', 'thu')).toEqual(['7 AM:2', '9 AM:3', '10 AM:3', ...daytime, '4 PM:2', '7 PM:2', '8 PM:3'])
    expect(needed('semester', 'fri')).toEqual(['7 AM:2', '9 AM:3', ...daytime, '4 PM:3'])
  })

  it('matches finals week', () => {
    const day = ['7 AM:2', '9 AM:3', '10 AM:3', '11 AM:3', '12 PM:3', '1 PM:3', '2 PM:3', '3 PM:3', '4 PM:2', '7 PM:2', '8 PM:3']
    for (const d of ['mon', 'tue', 'wed']) expect(needed('finals', d)).toEqual(day)
    expect(needed('finals', 'thu')).toEqual(['7 AM:2', '9 AM:3', '10 AM:3', '11 AM:3'])
    expect(needed('finals', 'fri')).toEqual([])
  })
})

describe('class-period shift times (optional)', () => {
  const layout = layoutFrom(newSemesterFile('x').rules)
  /** Hours with the class-period closures: MWF closed 9:45 to 10:50, dinner reopening at 6:45. */
  const classHours = () => {
    const mwf = [{ start: t('07:00'), end: t('09:45') }, { start: t('10:50'), end: t('17:00') }]
    const evening = { start: t('18:45'), end: t('21:00') }
    return { mon: [...mwf, evening], tue: [{ start: t('07:00'), end: t('17:00') }, evening], wed: [...mwf, evening], thu: [{ start: t('07:00'), end: t('17:00') }, evening], fri: mwf, sat: [], sun: [] }
  }
  const ranges = (day: string) =>
    shiftsFromHours(classHours(), 2, layout, classShiftTimes())
      .filter((s) => s.day === day)
      .map((s) => `${formatTime12(s.start)}-${formatTime12(s.end)}${s.opening ? ' opening' : ''}${s.reopening ? ' dinner' : ''}`)

  it('gives Monday, Wednesday and Friday their periods, closed for the 10 AM hour', () => {
    expect(ranges('mon')).toEqual([
      '7 AM-8:50 AM opening',
      '8:50 AM-9:45 AM',
      '10:50 AM-11:50 AM',
      '11:50 AM-12:50 PM',
      '12:50 PM-1:50 PM',
      '1:50 PM-2:50 PM',
      '2:50 PM-3:50 PM',
      '3:50 PM-5 PM',
      '6:45 PM-7:50 PM dinner',
      '7:50 PM-9 PM',
    ])
    expect(ranges('fri')).toEqual(ranges('mon').slice(0, 8))
  })

  it('gives Tuesday and Thursday 8:50 to 9:50 and 9:50 to 10:50', () => {
    expect(ranges('tue').slice(0, 4)).toEqual(['7 AM-8:50 AM opening', '8:50 AM-9:50 AM', '9:50 AM-10:50 AM', '10:50 AM-11:50 AM'])
    expect(ranges('thu')).toEqual(ranges('tue'))
    expect(ranges('tue')).toHaveLength(11)
  })

  it('cuts shift times to the shop hours', () => {
    const hours = { ...classHours(), mon: [{ start: t('07:00'), end: t('12:00') }] }
    const mon = shiftsFromHours(hours, 2, layout, classShiftTimes()).filter((s) => s.day === 'mon')
    expect(mon.map((s) => [formatTime12(s.start), formatTime12(s.end)])).toEqual([
      ['7 AM', '8:50 AM'],
      ['8:50 AM', '9:45 AM'],
      ['10:50 AM', '11:50 AM'],
      ['11:50 AM', '12 PM'],
    ])
  })

  it('sends the shift times with the availability link so baristas paint whole shifts', () => {
    const file = newSemesterFile('x')
    expect(buildRequest(file, 'semester').shiftTimes).toBeUndefined()
    file.schedules.semester.shiftTimes = classShiftTimes()
    const parsed = parseHash(requestHash(buildRequest(file, 'semester')))
    expect(parsed.page === 'availability' && parsed.request.shiftTimes).toEqual(classShiftTimes())
  })
})

describe('opening and reopening shifts', () => {
  const layout = layoutFrom(plainSemesterFile('x').rules)

  it('makes 7 to 9 AM one opening shift of exactly 2, and 7 PM a shift of exactly 2', () => {
    const shifts = shiftsFromHours(plainHours(), 3, layout)
    const mon = shifts.filter((s) => s.day === 'mon')
    expect(mon.map((s) => [s.start / 60, s.end / 60, s.needed])).toEqual([
      [7, 9, 2],
      ...[9, 10, 11, 12, 13, 14, 15, 16].map((h) => [h, h + 1, 3]),
      [19, 20, 2],
      [20, 21, 3],
    ])
    expect(mon[0].opening).toBe(true)
    expect(mon[9].reopening).toBe(true)
    // Friday has no evening, so no reopening shift.
    const fri = shifts.filter((s) => s.day === 'fri')
    expect(fri[0]).toMatchObject({ id: 'fri-420-540', opening: true, needed: 2 })
    expect(fri.some((s) => s.reopening)).toBe(false)
  })

  it('starts new semesters with both shifts', () => {
    const shifts = plainSemesterFile('x').schedules.semester.shifts
    expect(shifts.filter((s) => s.opening)).toHaveLength(5)
    expect(shifts.filter((s) => s.reopening)).toHaveLength(4)
  })

  it('gives a day that only opens in the evening a fixed first hour, not a morning opening', () => {
    const hours = { ...plainHours(), tue: [{ start: t('19:00'), end: t('21:00') }] }
    const tue = shiftsFromHours(hours, 3, layout).filter((s) => s.day === 'tue')
    expect(tue.map((s) => [s.start / 60, s.end / 60, s.needed, Boolean(s.reopening)])).toEqual([
      [19, 20, 2, true],
      [20, 21, 3, false],
    ])
  })

  it('can be turned off', () => {
    const shifts = shiftsFromHours(plainHours(), 2, { openingHours: 0, openingBaristas: 2, reopeningBaristas: 0 })
    expect(shifts.some((s) => s.opening || s.reopening)).toBe(false)
    expect(shifts).toHaveLength(58)
  })

  it('flags a third barista on the opening or 7 PM shift', () => {
    const file = fileWithStaff()
    file.defaults.minHours = 0
    const problems = () => check(file).filter((p) => p.rule === 'overstaffed').map((p) => p.shiftId)
    file.schedules.semester.assignments['mon-420-540'] = ['m', 'v']
    file.schedules.semester.assignments['mon-1140-1200'] = ['m', 'v']
    expect(problems()).toEqual([])
    file.schedules.semester.assignments['mon-420-540'] = ['m', 'v', 'n']
    file.schedules.semester.assignments['mon-1140-1200'] = ['m', 'v', 'n']
    expect(problems()).toEqual(['mon-420-540', 'mon-1140-1200'])
  })
})

describe('scheduling rules', () => {
  /** A file where only Monday 7 to 8 AM is open, so each test controls every shift. */
  function tinyFile(): SemesterFile {
    const file = fileWithStaff()
    file.defaults.minHours = 0
    const hours = { ...plainHours(), mon: [{ start: t('07:00'), end: t('21:00') }], tue: [{ start: t('07:00'), end: t('09:00') }] }
    for (const day of ['wed', 'thu', 'fri'] as const) hours[day] = []
    file.schedules.semester.hours = hours
    file.schedules.semester.shifts = shiftsFromHours(hours, 2).map((s) => ({ ...s, needed: 0 }))
    for (const b of file.baristas) file.schedules.semester.responses[b.id] = availableAllWeek(b.id, { available: structuredClone(hours) })
    return file
  }

  const rulesBroken = (file: SemesterFile) => check(file).map((p) => p.rule)

  it('passes a clean schedule', () => {
    const file = tinyFile()
    assign(file, [shiftId('mon', 9), shiftId('mon', 10)], ['m', 'n'])
    expect(check(file)).toEqual([])
  })

  it('flags more than 2 hours in a row', () => {
    const file = tinyFile()
    assign(file, [9, 10, 11].map((h) => shiftId('mon', h)), ['m'])
    expect(rulesBroken(file)).toContain('too-many-in-a-row')
    assign(file, [shiftId('mon', 11)], [])
    expect(rulesBroken(file)).not.toContain('too-many-in-a-row')
  })

  it('prefers a barista’s hours on one day to stay together', () => {
    const file = tinyFile()
    assign(file, [shiftId('mon', 9), shiftId('mon', 14)], ['v'])
    expect(stretches(file.schedules.semester, 'v', 'mon')).toHaveLength(2)
    const problem = check(file).find((p) => p.rule === 'hours-spread-out')
    expect(problem?.severity).toBe('preference')
    file.rules.keepHoursTogether = false
    expect(rulesBroken(file)).not.toContain('hours-spread-out')
  })

  it('is happy with a single hour', () => {
    const file = tinyFile()
    assign(file, [shiftId('mon', 9)], ['v'])
    expect(rulesBroken(file)).not.toContain('short-stretch')
  })

  it('can still prefer longer stretches when asked', () => {
    const file = tinyFile()
    file.rules.preferredMinConsecutiveHours = 2
    assign(file, [shiftId('mon', 9)], ['v'])
    expect(check(file).find((p) => p.rule === 'short-stretch')?.severity).toBe('preference')
  })

  it('does not ask for a longer stretch than the shop is open', () => {
    const file = tinyFile()
    file.rules.preferredMinConsecutiveHours = 3
    // Tuesday is open 7 to 9 AM only, so 2 hours is the longest possible.
    assign(file, [shiftId('tue', 7), shiftId('tue', 8)], ['v'])
    expect(rulesBroken(file)).not.toContain('short-stretch')
  })

  it('stops a closer from opening the next day', () => {
    const file = tinyFile()
    assign(file, [shiftId('mon', 20), shiftId('tue', 7)], ['v'])
    expect(rulesBroken(file)).toContain('closer-opens')
    file.rules.closersDontOpen = false
    expect(rulesBroken(file)).not.toContain('closer-opens')
  })

  it('treats the weekly template as repeating, so a Sunday closer cannot open Monday', () => {
    const file = tinyFile()
    const hours = { ...file.schedules.semester.hours, sun: [{ start: t('10:00'), end: t('11:00') }] }
    file.schedules.semester.hours = hours
    file.schedules.semester.shifts = shiftsFromHours(hours, 0)
    file.schedules.semester.responses.v = availableAllWeek('v', { available: hours })
    assign(file, [shiftId('sun', 10), shiftId('mon', 7)], ['v'])
    expect(rulesBroken(file)).toContain('closer-opens')
  })

  it('requires a manager or veteran on any shift with a new hire', () => {
    const file = tinyFile()
    assign(file, [shiftId('mon', 9)], ['n'])
    expect(rulesBroken(file)).toContain('new-hire-alone')
    assign(file, [shiftId('mon', 9)], ['n', 'v'])
    expect(rulesBroken(file)).not.toContain('new-hire-alone')
  })

  it('does not count a plain barista as the experienced person for a new hire', () => {
    const file = tinyFile()
    file.baristas.push({ id: 'b', name: 'Plain Barista', role: 'barista' })
    file.schedules.semester.responses.b = availableAllWeek('b', { available: structuredClone(file.schedules.semester.hours) })
    assign(file, [shiftId('mon', 9)], ['n', 'b'])
    expect(rulesBroken(file)).toContain('new-hire-alone')
    assign(file, [shiftId('mon', 9)], ['b'])
    expect(rulesBroken(file)).not.toContain('new-hire-alone')
  })

  it('catches unavailable, understaffed and double-booked shifts', () => {
    const file = tinyFile()
    file.schedules.semester.responses.v.available.mon = [{ start: t('07:00'), end: t('08:00') }]
    file.schedules.semester.shifts.find((s) => s.id === shiftId('mon', 9))!.needed = 3
    assign(file, [shiftId('mon', 9)], ['v', 'm', 'm'])
    expect(rulesBroken(file)).toEqual(expect.arrayContaining(['unavailable', 'understaffed', 'double-booked']))
  })

  it('counts prefer-not-to-work-with as a preference, not a strict rule', () => {
    const file = tinyFile()
    file.schedules.semester.responses.m.preferNotWith = ['v']
    assign(file, [shiftId('mon', 9), shiftId('mon', 10)], ['m', 'v'])
    const problems = check(file).filter((p) => p.shiftId === shiftId('mon', 9))
    expect(problems.map((p) => [p.rule, p.severity])).toEqual([['prefer-not-with', 'preference']])
  })

  it('skips minimum hours for finals week', () => {
    const file = fileWithStaff()
    file.defaults.minHours = 4
    const finals = file.schedules.finals
    for (const b of file.baristas) finals.responses[b.id] = availableAllWeek(b.id, { kind: 'finals' })
    const problems = checkSchedule({ schedule: finals, baristas: file.baristas, rules: file.rules, defaults: file.defaults })
    expect(problems.some((p) => p.rule === 'min-hours')).toBe(false)
    expect(check(file).some((p) => p.rule === 'min-hours')).toBe(true)
  })

  it('enforces max hours and flags minimums that availability cannot cover', () => {
    const file = tinyFile()
    file.baristas[1].maxHours = 1
    assign(file, [shiftId('mon', 9), shiftId('mon', 10)], ['v'])
    expect(check(file).find((p) => p.rule === 'max-hours')?.severity).toBe('strict')

    // Nico is only free for 2 hours but needs 4: scheduled for what they can, and flagged.
    file.baristas[2].minHours = 4
    file.schedules.semester.responses.n.available = { ...plainHours(), mon: [{ start: t('15:00'), end: t('17:00') }] }
    for (const day of ['tue', 'wed', 'thu', 'fri'] as const) file.schedules.semester.responses.n.available[day] = []
    assign(file, [shiftId('mon', 15), shiftId('mon', 16)], ['n', 'm'])
    const min = check(file).find((p) => p.rule === 'min-hours' && p.baristaId === 'n')
    expect(min?.severity).toBe('flag')
  })
})

describe('review fixes', () => {
  const response = (id: string, extra: Partial<AvailabilityResponse> = {}): AvailabilityResponse => ({
    baristaId: id,
    kind: 'semester',
    available: { ...plainHours() },
    preferredTimes: [],
    workWith: [],
    preferNotWith: [],
    submittedAt: '2027-01-10T00:00:00.000Z',
    ...extra,
  })
  const withRoster = () => {
    const file = plainSemesterFile('Spring 2027')
    file.baristas = [
      { id: 'a', name: 'Ana', role: 'veteran' },
      { id: 'b', name: 'Bo', role: 'newHire' },
    ]
    return file
  }

  it('starts the next semester with the same roster and nothing else left over', () => {
    let file = withRoster()
    file = addResponse(file, response('a', { cycle: file.cycle }))
    file = overrideShift(file, 'semester', 'mon-540-600', ['a'])
    const next = nextSemester(file, 'Fall 2027')
    expect(next.baristas).toEqual(file.baristas)
    expect(next.semesterName).toBe('Fall 2027')
    expect(next.schedules.semester.responses).toEqual({})
    expect(next.schedules.semester.assignments).toEqual({})
    expect(next.schedules.semester.lockedShifts).toEqual([])
    expect(next.schedules.semester.hours).toEqual(file.schedules.semester.hours)
    expect(next.cycle).not.toBe(file.cycle)
  })

  it('puts finals week back on the usual finals hours for the next semester', () => {
    const file = withRoster()
    file.schedules.finals.hours = { ...file.schedules.finals.hours, fri: [{ start: t('09:00'), end: t('12:00') }] }
    file.schedules.finals.shiftTimes = classShiftTimes()
    const next = nextSemester(file, 'Fall 2027')
    expect(next.schedules.finals.hours).toEqual(finalsHours())
    expect(next.schedules.finals.shiftTimes).toBeUndefined()
    expect(next.schedules.finals.shifts.some((s) => s.day === 'fri')).toBe(false)
  })

  it("refuses a response to an earlier semester's link, but takes links made before cycles existed", () => {
    const file = withRoster()
    const old = nextSemester(file, 'Old')
    expect(() => addResponse(file, response('a', { cycle: old.cycle }))).toThrow(/earlier semester/)
    expect(addResponse(file, response('a')).schedules.semester.responses.a).toBeDefined()
    expect(parseHash(requestHash(buildRequest(file, 'semester'))).page).toBe('availability')
  })

  it('removes a barista from the roster, both schedules and others’ choices', () => {
    let file = withRoster()
    file = addResponse(file, response('a', { workWith: ['b'] }))
    file = addResponse(file, response('b'))
    file = overrideShift(file, 'semester', 'mon-540-600', ['a', 'b'])
    const after = removeBarista(file, 'b')
    expect(after.baristas.map((b) => b.id)).toEqual(['a'])
    expect(after.schedules.semester.assignments['mon-540-600']).toEqual(['a'])
    expect(after.schedules.semester.responses.b).toBeUndefined()
    expect(after.schedules.semester.responses.a.workWith).toEqual([])
  })

  it('remembers who was taken off a hand-set shift, and forgets when they are put back or it is unlocked', () => {
    let file = withRoster()
    file.schedules.semester.assignments['mon-540-600'] = ['a', 'b']
    file = overrideShift(file, 'semester', 'mon-540-600', ['a'])
    expect(file.schedules.semester.removedByHand?.['mon-540-600']).toEqual(['b'])
    file = overrideShift(file, 'semester', 'mon-540-600', ['a', 'b'])
    expect(file.schedules.semester.removedByHand?.['mon-540-600']).toBeUndefined()
    file = overrideShift(file, 'semester', 'mon-540-600', ['a'])
    file = overrideShift(file, 'semester', 'mon-540-600', null)
    expect(file.schedules.semester.removedByHand?.['mon-540-600']).toBeUndefined()
  })

  it('gives a file saved with older shifts the current shifts when opened, keeping staffing changes', () => {
    const file = withRoster()
    const schedule = file.schedules.semester
    // An older app saved 7 and 8 AM as separate one-hour shifts, and the manager set 10 AM Tuesday to 4.
    schedule.shifts = [
      makeShift('mon', 420, 480, 3),
      makeShift('mon', 480, 540, 3),
      ...schedule.shifts.filter((s) => !(s.day === 'mon' && s.start === 420)).map((s) => (s.id === 'tue-600-660' ? { ...s, needed: 4 } : s)),
    ]
    const opened = parseSemesterFile(serialize(file))
    const mon = opened.schedules.semester.shifts.filter((s) => s.day === 'mon')
    expect(mon[0]).toMatchObject({ start: 420, end: 540, opening: true, needed: 2 })
    expect(opened.schedules.semester.shifts.find((s) => s.id === 'tue-600-660')?.needed).toBe(4)
  })

  it('flags a minimum the shop rules make impossible, instead of calling it a must-fix', () => {
    const file = withRoster()
    file.defaults.minHours = 6
    // Ana can only work Monday 7 AM to 2 PM with a closed hour at 10: at most 4 hours with 2 in a row.
    file.schedules.semester.hours = { ...plainHours(), mon: [{ start: 420, end: 600 }, { start: 660, end: 1020 }] }
    file.schedules.semester.shifts = rebuildShifts(file.schedules.semester, 3)
    const available = { mon: [{ start: 420, end: 600 }, { start: 660, end: 840 }], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
    file.schedules.semester.responses.a = response('a', { available })
    expect(reachableHours(file.schedules.semester, 'a', file.rules)).toBe(4)
    const minimum = checkSchedule({ ...file, schedule: file.schedules.semester }).find((p) => p.rule === 'min-hours' && p.baristaId === 'a')
    expect(minimum?.severity).toBe('flag')
  })

  it('warns in Who’s free before a third person goes on the opening', () => {
    let file = withRoster()
    file.baristas.push({ id: 'c', name: 'Cy', role: 'veteran' })
    for (const id of ['a', 'b', 'c']) file = addResponse(file, response(id))
    file = overrideShift(file, 'semester', 'mon-420-540', ['a', 'c'])
    const free = whoIsFree(file, 'semester', 'mon-420-540')
    expect(free?.free.find((f) => f.barista.id === 'b')?.warnings.join(' ')).toMatch(/full/)
  })

  it('suggests the next semester’s name from the date', () => {
    expect(suggestedSemesterName(new Date(2026, 11, 12))).toBe('Spring 2027')
    expect(suggestedSemesterName(new Date(2027, 0, 5))).toBe('Spring 2027')
    expect(suggestedSemesterName(new Date(2027, 7, 3))).toBe('Fall 2027')
  })
})

describe('applying a build to the latest file', () => {
  it('keeps a shift set by hand while the build ran, and leaves out anyone taken off the roster', () => {
    const before = fileWithStaff()
    const built = { 'mon-660-720': ['m', 'v'], 'mon-720-780': ['m', 'n'] }
    // While it built: the manager set Monday 11 AM by hand and removed Nico.
    let now = overrideShift(before, 'semester', 'mon-660-720', ['n'])
    now = removeBarista(now, 'n')
    now = overrideShift(now, 'semester', 'mon-660-720', ['v'])
    const result = keepLatestEdits(built, before.schedules.semester, now.schedules.semester, now)
    expect(result['mon-660-720']).toEqual(['v'])
    expect(result['mon-720-780']).toEqual(['m'])
  })

  it('uses the build for shifts that were already set by hand before it started', () => {
    const before = overrideShift(fileWithStaff(), 'semester', 'mon-660-720', ['m'])
    const built = { 'mon-660-720': ['m', 'v', 'n'] }
    const result = keepLatestEdits(built, before.schedules.semester, before.schedules.semester, before)
    expect(result['mon-660-720']).toEqual(['m', 'v', 'n'])
  })
})

describe('minimums that add up to more than the week has', () => {
  function crowded(hoursEach: number[]): SemesterFile {
    const file = plainSemesterFile('Crowded')
    // Only Monday 1 to 3 PM is open, 2 people a shift: 4 hours of work for 3 people with a minimum of 2.
    file.schedules.semester.hours = { mon: [{ start: t('13:00'), end: t('15:00') }], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
    file.schedules.semester.shifts = rebuildShifts({ ...file.schedules.semester, shifts: [] }, 2).map((s) => ({ ...s, needed: 2 }))
    file.defaults.minHours = 2
    file.baristas = ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase(), role: 'veteran' as const }))
    for (const b of file.baristas) file.schedules.semester.responses[b.id] = availableAllWeek(b.id)
    const [first, second] = file.schedules.semester.shifts
    file.schedules.semester.assignments = {
      [first.id]: ['a', 'b', 'c'].filter((_, i) => hoursEach[i] >= 1),
      [second.id]: ['a', 'b', 'c'].filter((_, i) => hoursEach[i] >= 2),
    }
    return file
  }
  const minProblems = (file: SemesterFile) =>
    checkSchedule({ schedule: file.schedules.semester, baristas: file.baristas, rules: SHOP_RULES, defaults: file.defaults }).filter(
      (p) => p.rule === 'min-hours',
    )

  it('allows up to an hour under a minimum, flagged for attention', () => {
    const file = crowded([2, 1, 1])
    expect(minimumsExceedWeek(file.schedules.semester, file.baristas, file.defaults)).toBe(true)
    expect(minProblems(file).map((p) => p.severity)).toEqual(['flag', 'flag'])
  })

  it('still needs fixing when someone is more than an hour under', () => {
    const file = crowded([2, 2, 0])
    expect(minProblems(file).map((p) => p.severity)).toEqual(['strict'])
  })

  it('does not apply when the week has room for every minimum', () => {
    const file = crowded([2, 1, 1])
    file.defaults.minHours = 1
    file.baristas[0].minHours = 2
    expect(minimumsExceedWeek(file.schedules.semester, file.baristas, file.defaults)).toBe(false)
  })
})
