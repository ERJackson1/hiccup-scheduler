import { DAYS, ROLES, type AvailabilityResponse, type ScheduleKind, type SemesterFile, type WeeklyHours } from './types'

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
  return data as SemesterFile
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
  if (typeof file.rules !== 'object' || file.rules === null) {
    problems.push('The scheduling rules are missing.')
  } else if (!(file.rules.maxConsecutiveHours >= 1)) {
    problems.push('The most hours in a row must be at least 1.')
  } else if (typeof file.rules.preferredMinConsecutiveHours !== 'number') {
    problems.push('The preferred shortest stretch of hours is missing.')
  }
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
 * barista replaces the older one. Responses from unknown baristas are refused.
 */
export function addResponse(file: SemesterFile, response: AvailabilityResponse): SemesterFile {
  const barista = file.baristas.find((b) => b.id === response.baristaId)
  if (!barista) {
    throw new Error('This response is from someone who is not on the roster. Add them first, then open the link again.')
  }
  const schedule = file.schedules[response.kind]
  const existing = schedule.responses[response.baristaId]
  if (existing && existing.submittedAt > response.submittedAt) {
    throw new Error(`${barista.name} already has a newer response for this schedule.`)
  }
  return {
    ...file,
    schedules: {
      ...file.schedules,
      [response.kind]: {
        ...schedule,
        responses: { ...schedule.responses, [response.baristaId]: response },
      },
    },
  }
}

/**
 * Sets who works a shift by hand and locks it, so the scheduling engine leaves it alone.
 * Passing `null` for people unlocks the shift and hands it back to the engine.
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
  if (people) {
    assignments[shiftId] = [...new Set(people)]
    locked.push(shiftId)
  }
  return { ...file, schedules: { ...file.schedules, [kind]: { ...schedule, assignments, lockedShifts: locked } } }
}
