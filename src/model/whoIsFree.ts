import { SHOP_RULES } from './defaults'
import { checkSchedule, weeklyHours, type Problem } from './rules'
import { covers } from './time'
import type { Barista, ScheduleKind, SemesterFile, ShiftBlock } from './types'

export interface FreeBarista {
  barista: Barista
  /** Hours they work this week now. */
  hours: number
  minHours: number
  maxHours: number
  /** Must-fix rules that adding them to this shift would break. */
  warnings: string[]
  /** Preferences that adding them would miss. */
  cautions: string[]
  /** Things that make them a good pick. */
  notes: string[]
}

export interface WhoIsFree {
  shift: ShiftBlock
  /** Baristas already on the shift. */
  onShift: Barista[]
  /** Baristas who said they're free for the whole shift and aren't on it yet, best picks first. */
  free: FreeBarista[]
  /** Baristas who answered but aren't free then. */
  notFree: Barista[]
  /** Baristas who haven't sent their availability. */
  noAnswer: Barista[]
}

const TIME_NAMES = { morning: 'mornings', afternoon: 'afternoons', night: 'nights' } as const

/** Short wording for a rule that adding someone would break. */
function warningFor(p: Problem, maxInARow: number): string | null {
  switch (p.rule) {
    case 'max-hours':
      return 'Would go over their maximum'
    case 'too-many-in-a-row':
      return `Would work more than ${maxInARow} hours in a row`
    case 'closer-opens':
      return 'Would close one day and open the next'
    case 'hours-spread-out':
      return 'Would split their day into separate stretches'
    case 'overstaffed':
      return 'This shift always has exactly its number, and it is full'
    case 'new-hire-alone':
      return 'A new hire with no manager or veteran on'
    default:
      return null
  }
}

const key = (p: Problem) => `${p.rule}|${p.message}`

/**
 * Who could fill a shift: everyone whose availability covers it, with their hours
 * and any rule that adding them would break, so the manager can fill gaps by hand.
 */
export function whoIsFree(file: SemesterFile, kind: ScheduleKind, shiftId: string): WhoIsFree | null {
  const schedule = file.schedules[kind]
  const shift = schedule.shifts.find((s) => s.id === shiftId)
  if (!shift) return null
  const people = schedule.assignments[shift.id] ?? []
  const ctx = { baristas: file.baristas, rules: SHOP_RULES, defaults: file.defaults }
  const before = checkSchedule({ ...ctx, schedule })

  const onShift = file.baristas.filter((b) => people.includes(b.id))
  const free: FreeBarista[] = []
  const notFree: Barista[] = []
  const noAnswer: Barista[] = []

  for (const b of file.baristas) {
    if (people.includes(b.id)) continue
    const response = schedule.responses[b.id]
    if (!response) {
      noAnswer.push(b)
      continue
    }
    if (!covers(response.available[shift.day] ?? [], shift)) {
      notFree.push(b)
      continue
    }
    const hours = weeklyHours(schedule, b.id)
    const minHours = kind === 'finals' ? 0 : (b.minHours ?? file.defaults.minHours)
    const maxHours = b.maxHours ?? file.defaults.maxHours

    // Try them on the shift and see what changes for them.
    const trial = { ...schedule, assignments: { ...schedule.assignments, [shift.id]: [...people, b.id] } }
    // What changes for them, and for this shift (such as a third person on the opening).
    const concerns = (p: Problem) => p.baristaId === b.id || (p.shiftId === shift.id && p.baristaId === undefined)
    const after = checkSchedule({ ...ctx, schedule: trial }).filter(concerns)
    const old = new Set(before.filter(concerns).map(key))
    const added = after.filter((p) => !old.has(key(p)))
    const wording = (severity: Problem['severity']) => [
      ...new Set(added.filter((p) => p.severity === severity).flatMap((p) => warningFor(p, SHOP_RULES.maxConsecutiveHours) ?? [])),
    ]
    const warnings = wording('strict')
    const cautions = wording('preference')
    const notes: string[] = []
    if (hours < minHours) notes.push(`Needs ${minHours - hours} more hour${minHours - hours === 1 ? '' : 's'}`)
    const nextTo = schedule.shifts.some(
      (s) => s.day === shift.day && (s.end === shift.start || s.start === shift.end) && (schedule.assignments[s.id] ?? []).includes(b.id),
    )
    if (nextTo) notes.push('Already works right before or after')
    if (response.preferredTimes.includes(shift.timeOfDay)) notes.push(`Prefers ${TIME_NAMES[shift.timeOfDay]}`)
    free.push({ barista: b, hours, minHours, maxHours, warnings, cautions, notes })
  }

  // Best picks first: no broken rules, then people still under their minimum, then fewest missed preferences and hours.
  free.sort(
    (a, b) =>
      a.warnings.length - b.warnings.length ||
      Number(b.hours < b.minHours) - Number(a.hours < a.minHours) ||
      a.cautions.length - b.cautions.length ||
      a.hours - b.hours ||
      a.barista.name.localeCompare(b.barista.name),
  )
  return { shift, onShift, free, notFree, noAnswer }
}
