import { finalsHours, newCycle, rebuildShifts, SHOP_RULES } from './defaults'
import { normalizeRanges } from './time'
import { DAYS, ROLES, type AvailabilityResponse, type ScheduleKind, type ScheduleSetup, type SemesterFile, type WeeklyHours } from './types'

/** Turns the semester file into the text saved to disk. */
export function serialize(file: SemesterFile): string {
  return JSON.stringify(file, null, 2) + '\n'
}

export function fileName(file: SemesterFile): string {
  const slug = file.semesterName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `hiccup-${slug || 'semester'}.json`
}

/**
 * Reads a saved semester file and checks it, so a damaged or wrong file
 * gives a clear message instead of breaking the app later.
 */
export function parseSemesterFile(text: string): SemesterFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This file is not a Hiccup semester file (it is not valid JSON).')
  }
  const problems = checkSemesterFile(data)
  if (problems.length > 0) {
    throw new Error(`This semester file has problems:\n- ${problems.join('\n- ')}`)
  }
  // The rules are fixed for the shop, so a file's saved rules are replaced with the current ones,
  // and the shifts are cut again from the saved hours, so a file saved by an older version of the app
  // gets today's shifts (such as the 7 to 9 AM opening). Staffing changes on shifts that still exist are kept.
  const file = { ...(data as SemesterFile), rules: { ...SHOP_RULES } }
  for (const kind of ['semester', 'finals'] as const) {
    const schedule = file.schedules[kind]
    file.schedules = { ...file.schedules, [kind]: { ...schedule, shifts: rebuildShifts(schedule, file.defaults.baristasPerShift ?? 3) } }
  }
  return file
}

export function checkSemesterFile(data: unknown): string[] {
  const problems: string[] = []
  if (typeof data !== 'object' || data === null) return ['The file is empty or not an object.']
  const file = data as Partial<SemesterFile>
  if (file.format !== 'hiccup-semester') return ['This is not a Hiccup semester file.']
  if (file.version !== 1) problems.push(`Unknown file version ${String(file.version)}.`)
  if (typeof file.semesterName !== 'string') problems.push('The semester name is missing.')
  if (!Array.isArray(file.baristas)) {
    problems.push('The barista list is missing.')
  } else {
    const ids = new Set<string>()
    for (const b of file.baristas) {
      if (typeof b?.id !== 'string' || typeof b?.name !== 'string') {
        problems.push('A barista is missing a name or id.')
        continue
      }
      if (ids.has(b.id)) problems.push(`Barista id "${b.id}" appears twice.`)
      ids.add(b.id)
      if (!ROLES.includes(b.role)) problems.push(`${b.name} has an unknown role "${String(b.role)}".`)
    }
  }
  if (typeof file.defaults !== 'object' || file.defaults === null) problems.push('The default settings are missing.')
  for (const kind of ['semester', 'finals'] as const) {
    const schedule = file.schedules?.[kind]
    if (!schedule) {
      problems.push(`The ${kind} schedule is missing.`)
      continue
    }
    problems.push(...checkHours(schedule.hours, `${kind} hours`))
    if (!Array.isArray(schedule.shifts)) problems.push(`The ${kind} shifts are missing.`)
    if (!Array.isArray(schedule.lockedShifts)) problems.push(`The ${kind} hand-set shifts list is missing.`)
    if (typeof schedule.responses !== 'object' || schedule.responses === null) {
      problems.push(`The ${kind} availability responses are missing.`)
    }
    if (typeof schedule.assignments !== 'object' || schedule.assignments === null) {
      problems.push(`The ${kind} schedule's assignments are missing.`)
    }
  }
  return problems
}

function checkHours(hours: WeeklyHours | undefined, label: string): string[] {
  if (typeof hours !== 'object' || hours === null) return [`The ${label} are missing.`]
  const problems: string[] = []
  for (const day of DAYS) {
    const ranges = hours[day]
    if (!Array.isArray(ranges)) {
      problems.push(`The ${label} have no entry for ${day}.`)
      continue
    }
    for (const r of ranges) {
      if (typeof r?.start !== 'number' || typeof r?.end !== 'number' || r.end <= r.start) {
        problems.push(`The ${label} on ${day} include a time range that ends before it starts.`)
      }
    }
  }
  return problems
}

/**
 * Adds a barista's response to the right schedule. A newer response from the same
 * barista replaces the older one. Responses from unknown baristas, or for an earlier semester, are refused.
 */
export function addResponse(file: SemesterFile, response: AvailabilityResponse): SemesterFile {
  const barista = file.baristas.find((b) => b.id === response.baristaId)
  if (response.cycle && file.cycle && response.cycle !== file.cycle) {
    throw new Error(
      `This response${barista ? ` from ${barista.name}` : ''} answers an earlier semester's availability link. Ask them to fill in the current link.`,
    )
  }
  if (!barista) {
    throw new Error(
      `This response is from someone who isn't on the roster here. If you schedule on another computer or browser, open the link there. Otherwise open your latest semester file first, then open the link again.`,
    )
  }
  const schedule = file.schedules[response.kind]
  const existing = schedule.responses[response.baristaId]
  if (existing && existing.submittedAt > response.submittedAt) {
    throw new Error(`${barista.name} already has a newer response for this schedule, so this older one was not added.`)
  }
  // Keep only well-formed time ranges, in case a link was edited by hand.
  const available = Object.fromEntries(
    DAYS.map((day) => {
      const ranges = Array.isArray(response.available[day]) ? response.available[day] : []
      return [day, normalizeRanges(ranges.filter((r) => typeof r?.start === 'number' && typeof r?.end === 'number'))]
    }),
  ) as WeeklyHours
  return {
    ...file,
    schedules: {
      ...file.schedules,
      [response.kind]: {
        ...schedule,
        responses: { ...schedule.responses, [response.baristaId]: { ...response, available } },
      },
    },
  }
}

/**
 * Sets who works a shift by hand and locks it, so the scheduling engine keeps everyone on it.
 * Anyone taken off is remembered, so building again never puts them back on that shift; open spots on a
 * hand-set shift are still filled by the engine. Passing `null` unlocks the shift and hands it back to the engine.
 */
export function overrideShift(
  file: SemesterFile,
  kind: ScheduleKind,
  shiftId: string,
  people: string[] | null,
): SemesterFile {
  const schedule = file.schedules[kind]
  const locked = schedule.lockedShifts.filter((id) => id !== shiftId)
  const assignments = { ...schedule.assignments }
  const removedByHand = { ...schedule.removedByHand }
  if (people) {
    const before = assignments[shiftId] ?? []
    const next = [...new Set(people)]
    const removed = new Set(removedByHand[shiftId] ?? [])
    for (const id of before) if (!next.includes(id)) removed.add(id)
    for (const id of next) removed.delete(id)
    assignments[shiftId] = next
    locked.push(shiftId)
    if (removed.size > 0) removedByHand[shiftId] = [...removed]
    else delete removedByHand[shiftId]
  } else {
    delete removedByHand[shiftId]
  }
  return {
    ...file,
    schedules: { ...file.schedules, [kind]: { ...schedule, assignments, lockedShifts: locked, removedByHand } },
  }
}

/** Takes a barista off the roster and out of both schedules: their shifts, their availability and others' choices. */
export function removeBarista(file: SemesterFile, id: string): SemesterFile {
  const schedules = { ...file.schedules }
  for (const kind of ['semester', 'finals'] as const) {
    const schedule = schedules[kind]
    const without = (list: string[]) => list.filter((x) => x !== id)
    const responses = Object.fromEntries(
      Object.entries(schedule.responses)
        .filter(([key]) => key !== id)
        .map(([key, r]) => [key, { ...r, workWith: without(r.workWith), preferNotWith: without(r.preferNotWith) }]),
    )
    const assignments = Object.fromEntries(Object.entries(schedule.assignments).map(([key, list]) => [key, without(list)]))
    const removedByHand = Object.fromEntries(Object.entries(schedule.removedByHand ?? {}).map(([key, list]) => [key, without(list)]))
    schedules[kind] = { ...schedule, responses, assignments, removedByHand }
  }
  return { ...file, baristas: file.baristas.filter((b) => b.id !== id), schedules }
}

/**
 * Starts the next semester from this one: the same roster, labels, hours and staffing, with last
 * semester's availability and schedules cleared, and finals week back on the usual finals hours.
 * Links sent for the old semester stop being accepted.
 */
export function nextSemester(file: SemesterFile, semesterName: string): SemesterFile {
  const clear = (kind: ScheduleKind) => ({
    ...file.schedules[kind],
    responses: {},
    assignments: {},
    lockedShifts: [],
    removedByHand: {},
  })
  const finals = { ...clear('finals'), hours: finalsHours(), shiftTimes: undefined }
  finals.shifts = rebuildShifts({ ...finals, shifts: [] }, file.defaults.baristasPerShift ?? 3)
  return { ...file, semesterName, cycle: newCycle(), schedules: { semester: clear('semester'), finals } }
}

/** A name for the semester after today: Spring in the first half of the year, Fall in the second. */
export function suggestedSemesterName(today = new Date()): string {
  const month = today.getMonth() // 0 is January
  const year = today.getFullYear()
  if (month >= 10) return `Spring ${year + 1}`
  return month <= 4 ? `Spring ${year}` : `Fall ${year}`
}

/**
 * A build's result, with anything changed while it ran kept: a shift set by hand during the build keeps
 * the manager's people, and anyone taken off the roster is left out.
 */
export function keepLatestEdits(
  built: Record<string, string[]>,
  before: ScheduleSetup,
  now: ScheduleSetup,
  file: SemesterFile,
): Record<string, string[]> {
  const onRoster = new Set(file.baristas.map((b) => b.id))
  const result: Record<string, string[]> = {}
  for (const [id, people] of Object.entries(built)) result[id] = people.filter((p) => onRoster.has(p))
  for (const id of now.lockedShifts) {
    if (now.assignments[id] !== before.assignments[id] || !before.lockedShifts.includes(id)) {
      result[id] = [...(now.assignments[id] ?? [])]
    }
  }
  return Object.fromEntries(Object.entries(result).filter(([, list]) => list.length > 0))
}
