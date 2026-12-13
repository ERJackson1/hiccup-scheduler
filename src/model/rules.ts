import { hasExactStaff } from './defaults'
import { covers, durationHours, formatTime12 } from './time'
import { DAYS, DAY_LABELS, isSenior, type Barista, type Day, type SchedulingRules, type ScheduleSetup, type ShiftBlock } from './types'

/**
 * Checks a schedule against every rule and returns what is wrong.
 * The scheduling engine uses this to grade drafts, and the editor uses it to warn
 * the manager when a hand edit breaks a rule.
 *
 * "strict" problems make a schedule unusable; "preference" problems are allowed
 * but counted; "flag" problems are shown to the manager without blocking anything.
 */
export type Severity = 'strict' | 'preference' | 'flag'

export interface Problem {
  severity: Severity
  rule:
    | 'unavailable'
    | 'understaffed'
    | 'overstaffed'
    | 'double-booked'
    | 'new-hire-alone'
    | 'max-hours'
    | 'min-hours'
    | 'too-many-in-a-row'
    | 'short-stretch'
    | 'closer-opens'
    | 'hours-spread-out'
    | 'prefer-not-with'
  message: string
  baristaId?: string
  shiftId?: string
}

interface Context {
  schedule: ScheduleSetup
  baristas: Barista[]
  rules: SchedulingRules
  defaults: { minHours: number; maxHours: number }
}

export function checkSchedule(ctx: Context): Problem[] {
  return [
    ...checkShifts(ctx),
    ...checkHoursLimits(ctx),
    ...checkDays(ctx),
    ...checkClosersOpening(ctx),
  ]
}

const nameOf = (ctx: Context, id: string) => ctx.baristas.find((b) => b.id === id)?.name ?? 'Unknown barista'

function label(shift: ShiftBlock): string {
  return `${DAY_LABELS[shift.day]} ${formatTime12(shift.start)}`
}

function assigned(ctx: Context, shift: ShiftBlock): string[] {
  return ctx.schedule.assignments[shift.id] ?? []
}

function checkShifts(ctx: Context): Problem[] {
  const problems: Problem[] = []
  for (const shift of ctx.schedule.shifts) {
    const listed = assigned(ctx, shift)
    const people = [...new Set(listed)]
    if (people.length !== listed.length) {
      problems.push({ severity: 'strict', rule: 'double-booked', shiftId: shift.id, message: `Someone is listed twice on ${label(shift)}.` })
    }
    if (people.length < shift.needed) {
      problems.push({
        severity: 'strict',
        rule: 'understaffed',
        shiftId: shift.id,
        message: `${label(shift)} has ${people.length} of ${shift.needed} baristas.`,
      })
    }
    if (hasExactStaff(shift) && people.length > shift.needed) {
      problems.push({
        severity: 'strict',
        rule: 'overstaffed',
        shiftId: shift.id,
        message: `${label(shift)} has ${people.length} baristas; the ${shift.opening ? 'opening' : 'first shift after reopening'} always has exactly ${shift.needed}.`,
      })
    }
    for (const id of people) {
      const response = ctx.schedule.responses[id]
      if (!response || !covers(response.available[shift.day] ?? [], shift)) {
        problems.push({
          severity: 'strict',
          rule: 'unavailable',
          baristaId: id,
          shiftId: shift.id,
          message: `${nameOf(ctx, id)} is not available ${label(shift)}.`,
        })
      }
    }
    const roles = people.map((id) => ctx.baristas.find((b) => b.id === id)?.role)
    if (roles.includes('newHire') && !roles.some(isSenior)) {
      problems.push({
        severity: 'strict',
        rule: 'new-hire-alone',
        shiftId: shift.id,
        message: `${label(shift)} has a new hire but no manager or veteran.`,
      })
    }
    for (const id of people) {
      const avoid = ctx.schedule.responses[id]?.preferNotWith ?? []
      for (const other of people) {
        if (avoid.includes(other)) {
          problems.push({
            severity: 'preference',
            rule: 'prefer-not-with',
            baristaId: id,
            shiftId: shift.id,
            message: `${nameOf(ctx, id)} prefers not to work with ${nameOf(ctx, other)} (${label(shift)}).`,
          })
        }
      }
    }
  }
  return problems
}

export function weeklyHours(schedule: ScheduleSetup, baristaId: string): number {
  return schedule.shifts
    .filter((s) => (schedule.assignments[s.id] ?? []).includes(baristaId))
    .reduce((sum, s) => sum + durationHours(s), 0)
}

/**
 * The most hours a barista could be scheduled this week: shifts their availability covers, never more than
 * `maxConsecutiveHours` back to back, and no more than their maximum. Shown when a minimum can't be met.
 */
export function reachableHours(
  schedule: ScheduleSetup,
  baristaId: string,
  rules: Pick<SchedulingRules, 'maxConsecutiveHours'>,
  maxHours = Infinity,
): number {
  const response = schedule.responses[baristaId]
  if (!response) return 0
  const limit = rules.maxConsecutiveHours * 60
  let total = 0
  for (const day of DAYS) {
    const shifts = schedule.shifts.filter((s) => s.day === day).sort((a, b) => a.start - b.start)
    // Best total so far for each length (in minutes) of the run that ends at the previous shift.
    let best = new Map<number, number>([[0, 0]])
    let prev: ShiftBlock | undefined
    for (const shift of shifts) {
      const next = new Map<number, number>()
      const keep = (run: number, minutes: number) => next.set(run, Math.max(next.get(run) ?? -1, minutes))
      const touching = prev !== undefined && prev.end === shift.start
      const length = shift.end - shift.start
      const free = covers(response.available[shift.day] ?? [], shift)
      for (const [run, minutes] of best) {
        keep(0, minutes)
        const longer = (touching ? run : 0) + length
        if (free && longer <= limit) keep(longer, minutes + length)
      }
      best = next
      prev = shift
    }
    total += Math.max(...best.values()) / 60
  }
  return Math.min(total, maxHours)
}

/**
 * True when the baristas' minimums add up to more hours than the week's shifts have, so not everyone can
 * reach theirs. Then a barista may be up to `SHORT_ALLOWED` hours under their minimum without it being a must-fix.
 */
export function minimumsExceedWeek(
  schedule: ScheduleSetup,
  baristas: Barista[],
  defaults: { minHours: number },
): boolean {
  if (schedule.kind === 'finals') return false
  const week = schedule.shifts.reduce((sum, s) => sum + durationHours(s) * s.needed, 0)
  const minimums = baristas.reduce((sum, b) => sum + (b.minHours ?? defaults.minHours), 0)
  return minimums > week
}

/** How far under their minimum a barista may be when the minimums add up to more than the week has. */
export const SHORT_ALLOWED = 1

function checkHoursLimits(ctx: Context): Problem[] {
  const problems: Problem[] = []
  const tight = minimumsExceedWeek(ctx.schedule, ctx.baristas, ctx.defaults)
  for (const b of ctx.baristas) {
    const hours = weeklyHours(ctx.schedule, b.id)
    const max = b.maxHours ?? ctx.defaults.maxHours
    const min = b.minHours ?? ctx.defaults.minHours
    if (hours > max) {
      problems.push({ severity: 'strict', rule: 'max-hours', baristaId: b.id, message: `${b.name} has ${hours} hours, over their maximum of ${max}.` })
    }
    // Finals week has no minimum hours requirement.
    if (ctx.schedule.kind !== 'finals' && hours < min) {
      // Shop rule: if availability can't cover the minimum, schedule what they can and flag it.
      const possible = reachableHours(ctx.schedule, b.id, ctx.rules, max)
      if (possible < min) {
        problems.push({
          severity: 'flag',
          rule: 'min-hours',
          baristaId: b.id,
          message: `${b.name} can work at most ${Math.round(possible * 10) / 10} hours with their availability and the shop rules, under their minimum of ${min}. They have ${hours}.`,
        })
      } else if (tight && min - hours <= SHORT_ALLOWED) {
        // Shop rule: when the minimums add up to more than the week has, a little under is allowed.
        problems.push({
          severity: 'flag',
          rule: 'min-hours',
          baristaId: b.id,
          message: `${b.name} has ${hours} hours, under their minimum of ${min}. That's allowed this week: the minimums add up to more hours than the week has.`,
        })
      } else {
        problems.push({ severity: 'strict', rule: 'min-hours', baristaId: b.id, message: `${b.name} has ${hours} hours, under their minimum of ${min}.` })
      }
    }
  }
  return problems
}

/** Each barista's worked shifts on one day, as runs of back-to-back shifts. */
export function stretches(schedule: ScheduleSetup, baristaId: string, day: Day): ShiftBlock[][] {
  const worked = schedule.shifts
    .filter((s) => s.day === day && (schedule.assignments[s.id] ?? []).includes(baristaId))
    .sort((a, b) => a.start - b.start)
  const runs: ShiftBlock[][] = []
  for (const shift of worked) {
    const run = runs[runs.length - 1]
    if (run && run[run.length - 1].end === shift.start) run.push(shift)
    else runs.push([shift])
  }
  return runs
}

function checkDays(ctx: Context): Problem[] {
  const problems: Problem[] = []
  for (const b of ctx.baristas) {
    for (const day of DAYS) {
      const runs = stretches(ctx.schedule, b.id, day)
      for (const run of runs) {
        const hours = run.reduce((sum, s) => sum + durationHours(s), 0)
        if (hours > ctx.rules.maxConsecutiveHours) {
          problems.push({
            severity: 'strict',
            rule: 'too-many-in-a-row',
            baristaId: b.id,
            message: `${b.name} works ${hours} hours in a row on ${DAY_LABELS[day]} (limit ${ctx.rules.maxConsecutiveHours}).`,
          })
        }
        // A short stretch is only worth noting when the shop is open long enough for a longer one.
        const openLength = openStretchHours(ctx.schedule, run[0])
        const preferred = ctx.rules.preferredMinConsecutiveHours
        if (hours < preferred && openLength >= preferred) {
          problems.push({
            severity: 'preference',
            rule: 'short-stretch',
            baristaId: b.id,
            message: `${b.name} works only ${hours} hour${hours === 1 ? '' : 's'} in a row on ${DAY_LABELS[day]} (${preferred} preferred).`,
          })
        }
      }
      if (ctx.rules.keepHoursTogether && runs.length > 1) {
        problems.push({
          severity: 'preference',
          rule: 'hours-spread-out',
          baristaId: b.id,
          message: `${b.name}'s hours on ${DAY_LABELS[day]} are split into ${runs.length} separate stretches.`,
        })
      }
    }
  }
  return problems
}

/** How many hours the shop is open without a break around this shift. */
function openStretchHours(schedule: ScheduleSetup, shift: ShiftBlock): number {
  const range = (schedule.hours[shift.day] ?? []).find((r) => r.start <= shift.start && r.end >= shift.end)
  return range ? durationHours(range) : durationHours(shift)
}

/** The weekly template repeats, so Sunday is followed by Monday. */
function nextDay(day: Day): Day {
  return DAYS[(DAYS.indexOf(day) + 1) % DAYS.length]
}

function checkClosersOpening(ctx: Context): Problem[] {
  if (!ctx.rules.closersDontOpen) return []
  const problems: Problem[] = []
  for (const day of DAYS) {
    const today = ctx.schedule.shifts.filter((s) => s.day === day)
    const tomorrow = ctx.schedule.shifts.filter((s) => s.day === nextDay(day))
    if (today.length === 0 || tomorrow.length === 0) continue
    const closing = today.reduce((a, b) => (b.end > a.end ? b : a))
    const opening = tomorrow.reduce((a, b) => (b.start < a.start ? b : a))
    for (const id of assigned(ctx, closing)) {
      if (assigned(ctx, opening).includes(id)) {
        problems.push({
          severity: 'strict',
          rule: 'closer-opens',
          baristaId: id,
          message: `${nameOf(ctx, id)} closes ${DAY_LABELS[day]} and opens ${DAY_LABELS[nextDay(day)]}.`,
        })
      }
    }
  }
  return problems
}
