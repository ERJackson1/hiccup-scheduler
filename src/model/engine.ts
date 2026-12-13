import { checkSchedule, weeklyHours, type Problem } from './rules'
import { covers, durationHours } from './time'
import { DAYS, isSenior, type Barista, type Day, type SchedulingRules, type ScheduleSetup, type ShiftBlock } from './types'

/**
 * The automatic scheduler.
 *
 * It works in two steps, both easy to follow and change:
 * 1. Build: walk through the week and fill each short-staffed hour by giving the best
 *    candidate a stretch of back-to-back hours (so hours stay together).
 * 2. Improve: repeatedly clear a few baristas' unlocked hours and rebuild them, keeping
 *    the result whenever the score does not get worse.
 *
 * Every rule lives in rules.ts; this file only searches for a schedule that scores well.
 * Shifts the manager set by hand (lockedShifts) are never changed.
 */

export interface EngineInput {
  schedule: ScheduleSetup
  baristas: Barista[]
  rules: SchedulingRules
  defaults: { minHours: number; maxHours: number }
}

export interface EngineOptions {
  /** More rounds can find a better schedule but take longer. */
  rounds?: number
  /** The same seed always gives the same schedule. */
  seed?: number
}

export interface EngineResult {
  assignments: Record<string, string[]>
  score: number
  problems: Problem[]
}

/** How much each kind of problem costs. Strict rules dwarf everything else. */
export const WEIGHTS = {
  strictPerProblem: 1000,
  missingBaristaPerHour: 1000,
  /**
   * A barista's own limits (over their maximum, more than 2 hours in a row, closing then opening) cost far
   * more than an open spot, so Build leaves a spot open for the manager rather than break one to fill it.
   */
  brokenLimit: 10000,
  hoursSpreadOut: 20,
  shortStretch: 10,
  preferNotWith: 30,
  outsidePreferredTime: 3,
  withPreferredCoworker: -2,
  underMinimumPerHour: 10,
}

/** The cost of a barista's weekly hours compared with their minimum, used to share hours out fairly. */
export function hoursCost(hours: number, min: number): number {
  if (hours < min) return (min - hours) * WEIGHTS.underMinimumPerHour
  const over = hours - min
  return Math.min(over, 2) * 1 + Math.min(Math.max(over - 2, 0), 2) * 3 + Math.max(over - 4, 0) * 6
}

export function scoreSchedule(input: EngineInput, assignments: Record<string, string[]>): { score: number; problems: Problem[] } {
  const schedule = { ...input.schedule, assignments }
  const problems = checkSchedule({ ...input, schedule })
  let score = 0
  for (const p of problems) {
    if (p.rule === 'understaffed' || p.rule === 'max-hours') continue // counted per missing barista or extra hour below
    if (p.rule === 'too-many-in-a-row' || p.rule === 'closer-opens') score += WEIGHTS.brokenLimit
    else if (p.severity === 'strict') score += WEIGHTS.strictPerProblem
    else if (p.rule === 'hours-spread-out') score += WEIGHTS.hoursSpreadOut
    else if (p.rule === 'short-stretch') score += WEIGHTS.shortStretch
    else if (p.rule === 'prefer-not-with') score += WEIGHTS.preferNotWith
  }
  for (const shift of schedule.shifts) {
    const people = new Set(assignments[shift.id] ?? [])
    score += Math.max(0, shift.needed - people.size) * WEIGHTS.missingBaristaPerHour
    for (const id of people) {
      const response = schedule.responses[id]
      if (!response) continue
      if (response.preferredTimes.length > 0 && !response.preferredTimes.includes(shift.timeOfDay)) {
        score += WEIGHTS.outsidePreferredTime
      }
      for (const other of response.workWith) if (people.has(other)) score += WEIGHTS.withPreferredCoworker
    }
  }
  // Share hours out: hours under someone's minimum cost 10 each, and hours above it cost a little more
  // for each extra hour (the first 2 cost 1 each, the next 2 cost 3, the rest 6). The solver uses the same costs.
  for (const b of input.baristas) {
    const hours = weeklyHours(schedule, b.id)
    const min = input.schedule.kind === 'finals' ? 0 : (b.minHours ?? input.defaults.minHours)
    score += hoursCost(hours, min)
    score += Math.max(0, hours - (b.maxHours ?? input.defaults.maxHours)) * WEIGHTS.brokenLimit
  }
  return { score, problems }
}

/** A small seeded random number generator, so results can be repeated. */
function random(seed: number): () => number {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

interface Helpers {
  byDay: Record<Day, ShiftBlock[]>
  locked: Set<string>
  minFor: (b: Barista) => number
  maxFor: (b: Barista) => number
  canWork: (id: string, shift: ShiftBlock) => boolean
}

function helpers(input: EngineInput): Helpers {
  const byDay = Object.fromEntries(
    DAYS.map((d) => [d, input.schedule.shifts.filter((s) => s.day === d).sort((a, b) => a.start - b.start)]),
  ) as Record<Day, ShiftBlock[]>
  return {
    byDay,
    locked: new Set(input.schedule.lockedShifts),
    minFor: (b) => (input.schedule.kind === 'finals' ? 0 : (b.minHours ?? input.defaults.minHours)),
    maxFor: (b) => b.maxHours ?? input.defaults.maxHours,
    canWork: (id, shift) => covers(input.schedule.responses[id]?.available[shift.day] ?? [], shift),
  }
}

function hoursOf(assignments: Record<string, string[]>, shifts: ShiftBlock[], id: string): number {
  return shifts.filter((s) => assignments[s.id]?.includes(id)).reduce((sum, s) => sum + durationHours(s), 0)
}

function worksDay(assignments: Record<string, string[]>, dayShifts: ShiftBlock[], id: string): boolean {
  return dayShifts.some((s) => assignments[s.id]?.includes(id))
}

/** True if putting this barista on `shift` would make a closer open, or an opener have closed. */
function breaksCloserRule(input: EngineInput, h: Helpers, a: Record<string, string[]>, id: string, shift: ShiftBlock) {
  if (!input.rules.closersDontOpen) return false
  const i = DAYS.indexOf(shift.day)
  const today = h.byDay[shift.day]
  const prev = h.byDay[DAYS[(i + 6) % 7]]
  const next = h.byDay[DAYS[(i + 1) % 7]]
  const isOpening = today[0]?.id === shift.id
  const isClosing = today[today.length - 1]?.id === shift.id
  if (isOpening && prev.length > 0 && a[prev[prev.length - 1].id]?.includes(id)) return true
  if (isClosing && next.length > 0 && a[next[0].id]?.includes(id)) return true
  return false
}

/** Fills every short-staffed hour, giving each pick a stretch of consecutive hours. */
function fill(input: EngineInput, h: Helpers, a: Record<string, string[]>, rand: () => number) {
  const shifts = input.schedule.shifts
  const hours = new Map(input.baristas.map((b) => [b.id, hoursOf(a, shifts, b.id)]))

  for (const day of DAYS) {
    const dayShifts = h.byDay[day]
    for (let i = 0; i < dayShifts.length; i++) {
      const shift = dayShifts[i]
      // A hand-set shift keeps everyone on it; only its open spots are filled.
      const removed = input.schedule.removedByHand?.[shift.id] ?? []
      let guard = 0
      while ((a[shift.id]?.length ?? 0) < shift.needed && guard++ < 20) {
        const people = a[shift.id] ?? []
        const roles = people.map((id) => input.baristas.find((b) => b.id === id)?.role)
        const needsSenior = roles.includes('newHire') && !roles.some(isSenior)
        const slotsLeft = shift.needed - people.length
        const eligible = (b: Barista, allowSecondStretch: boolean) => {
          if (people.includes(b.id) || removed.includes(b.id) || !h.canWork(b.id, shift)) return false
          if ((hours.get(b.id) ?? 0) + durationHours(shift) > h.maxFor(b)) return false
          // Don't add someone already working today in a separate stretch.
          const prior = dayShifts[i - 1]
          const continuing = prior && prior.end === shift.start && a[prior.id]?.includes(b.id)
          if (!continuing && !allowSecondStretch && worksDay(a, dayShifts, b.id)) return false
          if (durationHours(shift) + (continuing ? runLengthEndingAt(a, dayShifts, i - 1, b.id) : 0) > input.rules.maxConsecutiveHours)
            return false
          if (breaksCloserRule(input, h, a, b.id, shift)) return false
          // Keep room for a manager or veteran when a new hire is on.
          if (needsSenior && slotsLeft === 1 && b.role === 'newHire') return false
          if (b.role === 'newHire' && slotsLeft === 1 && !roles.some(isSenior)) return false
          return true
        }
        // Keeping hours together is only a preference: if nobody else can cover this hour,
        // allow someone a second stretch rather than leave the shift short.
        let candidates = input.baristas.filter((b) => eligible(b, false))
        if (candidates.length === 0) candidates = input.baristas.filter((b) => eligible(b, true))
        if (candidates.length === 0) break
        const best = pick(candidates, (b) => {
          const worked = hours.get(b.id) ?? 0
          const response = input.schedule.responses[b.id]
          let value = 0
          const prior = dayShifts[i - 1]
          if (prior && prior.end === shift.start && a[prior.id]?.includes(b.id)) value += 6 // keep a stretch going
          if (worked < h.minFor(b)) value += 8 // still under their minimum
          value -= worked * 0.7 // share hours around
          if (response?.preferredTimes.includes(shift.timeOfDay)) value += 2
          if (response && people.some((p) => response.workWith.includes(p))) value += 1
          if (response && people.some((p) => response.preferNotWith.includes(p))) value -= 6
          if (needsSenior && isSenior(b.role)) value += 20
          return value + rand() * 2
        })
        // Give them a stretch: this hour plus following hours that are short and that they can work.
        // Stretch length is counted in hours, since the opening shift is longer than one hour.
        const prior = dayShifts[i - 1]
        const joinsRun = prior !== undefined && prior.end === shift.start
        const want = input.rules.maxConsecutiveHours - (joinsRun ? runLengthEndingAt(a, dayShifts, i - 1, best.id) : 0)
        let length = 0
        for (let j = i; j < dayShifts.length; j++) {
          const s = dayShifts[j]
          if (length + durationHours(s) > want) break
          if (j > i && dayShifts[j - 1].end !== s.start) break
          if (h.locked.has(s.id) && input.schedule.removedByHand?.[s.id]?.includes(best.id)) break
          if (!h.canWork(best.id, s)) break
          if ((a[s.id]?.length ?? 0) >= s.needed && j > i) break
          if ((hours.get(best.id) ?? 0) + durationHours(s) > h.maxFor(best)) break
          if (breaksCloserRule(input, h, a, best.id, s)) break
          if (!a[s.id]?.includes(best.id)) {
            ;(a[s.id] ??= []).push(best.id)
            hours.set(best.id, (hours.get(best.id) ?? 0) + durationHours(s))
          }
          length += durationHours(s)
        }
      }
    }
  }
}

/** How many back-to-back hours this barista has worked up to and including shift `index`. */
function runLengthEndingAt(a: Record<string, string[]>, dayShifts: ShiftBlock[], index: number, id: string): number {
  let length = 0
  for (let j = index; j >= 0; j--) {
    if (!a[dayShifts[j].id]?.includes(id)) break
    if (j < index && dayShifts[j].end !== dayShifts[j + 1].start) break
    length += durationHours(dayShifts[j])
  }
  return length
}

function pick<T>(items: T[], value: (item: T) => number): T {
  let best = items[0]
  let bestValue = -Infinity
  for (const item of items) {
    const v = value(item)
    if (v > bestValue) {
      best = item
      bestValue = v
    }
  }
  return best
}

function clone(a: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, [...v]]))
}

export function generateSchedule(input: EngineInput, options: EngineOptions = {}): EngineResult {
  const rounds = options.rounds ?? 400
  const rand = random(options.seed ?? Date.now())
  const h = helpers(input)

  // Start from the hand-set shifts only.
  const start: Record<string, string[]> = {}
  for (const id of input.schedule.lockedShifts) start[id] = [...(input.schedule.assignments[id] ?? [])]
  fill(input, h, start, rand)
  let best = start
  let bestScore = scoreSchedule(input, best).score

  for (let round = 0; round < rounds; round++) {
    const trial = clone(best)
    // Clear one to three baristas' unlocked hours on one or two days, then refill.
    const days = DAYS.filter((d) => h.byDay[d].length > 0)
    if (days.length === 0 || input.baristas.length === 0) break
    const clearDays = new Set([days[Math.floor(rand() * days.length)], days[Math.floor(rand() * days.length)]])
    const count = 1 + Math.floor(rand() * 3)
    const people = new Set(Array.from({ length: count }, () => input.baristas[Math.floor(rand() * input.baristas.length)].id))
    for (const day of clearDays) {
      for (const shift of h.byDay[day]) {
        if (h.locked.has(shift.id) || !trial[shift.id]) continue
        trial[shift.id] = trial[shift.id].filter((id) => !people.has(id))
      }
    }
    fill(input, h, trial, rand)
    const score = scoreSchedule(input, trial).score
    if (score <= bestScore) {
      best = trial
      bestScore = score
    }
  }

  const { score, problems } = scoreSchedule(input, best)
  // Drop empty lists so the saved file stays tidy.
  const assignments = Object.fromEntries(Object.entries(best).filter(([, v]) => v.length > 0))
  return { assignments, score, problems }
}
