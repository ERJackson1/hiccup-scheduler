import type { Highs } from 'highs'
import type { EngineInput, EngineResult } from './engine'
import { generateSchedule, scoreSchedule, WEIGHTS } from './engine'
import { minimumsExceedWeek, reachableHours, SHORT_ALLOWED } from './rules'
import { covers, durationHours } from './time'
import { hasExactStaff } from './defaults'
import { DAYS, isSenior, type Day, type ShiftBlock } from './types'

/**
 * The exact scheduler. It writes the week as a yes/no puzzle (who works which shift) and hands it to
 * the HiGHS solver, which finds the schedule with the fewest problems. The same input always gives the
 * same schedule.
 *
 * Costs, from most to least important:
 * - A barista's own limit broken (an hour over their maximum, more than 2 hours in a row, a closer
 *   opening): 10000 each, so an open spot is left for the manager rather than break one of these to fill it.
 * - Any other must-fix rule broken (a short shift, a new hire without a manager or veteran,
 *   someone under a minimum they could reach): 1000 each.
 * - An hour short of someone's minimum: 10 each.
 * - Hours on a day split into separate stretches: 20 for each extra stretch.
 * - Working with someone they'd rather not: 30. Outside their preferred time of day: 3 an hour.
 *   With someone they like working with: 2 off.
 * - Hours above someone's minimum cost a little more for each extra hour, so hours are shared out.
 *
 * Shifts the manager set by hand are kept exactly as they are.
 */

const STRICT = 1000
/** Over a maximum, more than 2 hours in a row, or a closer opening: only when hand-set shifts leave no choice. */
const LIMIT = WEIGHTS.brokenLimit

export interface SolveOptions {
  /** Stop after this many seconds with the best schedule found so far. */
  timeLimitSeconds?: number
  /** Stop once the schedule is provably within this fraction of the best possible. */
  gap?: number
  /** A schedule to start from (such as the quick search's), so a good answer exists from the start. */
  start?: Record<string, string[]>
}

export function solveSchedule(input: EngineInput, highs: Highs, options: SolveOptions = {}): EngineResult {
  const { timeLimitSeconds = 12, gap = 0.005, start } = options
  const { schedule, baristas, rules, defaults } = input
  const locked = new Set(schedule.lockedShifts)
  const known = new Set(baristas.map((b) => b.id))
  const byDay = Object.fromEntries(
    DAYS.map((d) => [d, schedule.shifts.filter((s) => s.day === d).sort((a, b) => a.start - b.start)]),
  ) as Record<Day, ShiftBlock[]>

  const objective: string[] = []
  const rows: string[] = []
  const binaries: string[] = []
  const bounds: string[] = []
  const varNames = new Map<string, string>()
  let rowCount = 0

  /** A term for "barista b works shift s": a variable, a fixed 1 for a hand-set shift, or nothing. */
  const lockedOn = (b: string, s: ShiftBlock) => locked.has(s.id) && (schedule.assignments[s.id] ?? []).includes(b)
  const canWork = (b: string, s: ShiftBlock) => covers(schedule.responses[b]?.available[s.day] ?? [], s)
  /** A hand-set shift that still has open spots: they can be filled, but never with someone taken off it by hand. */
  const handSetCount = (s: ShiftBlock) => new Set(schedule.assignments[s.id] ?? []).size
  function x(b: string, s: ShiftBlock): string | 1 | null {
    if (locked.has(s.id)) {
      if (lockedOn(b, s)) return 1
      if (handSetCount(s) >= s.needed || schedule.removedByHand?.[s.id]?.includes(b)) return null
    }
    if (!canWork(b, s)) return null
    const key = `${b}|${s.id}`
    let name = varNames.get(key)
    if (!name) {
      name = `x${varNames.size}`
      varNames.set(key, name)
      binaries.push(name)
    }
    return name
  }
  let extraCount = 0
  const extra = (prefix: string, cost: number, upper?: number) => {
    const name = `${prefix}${extraCount++}`
    if (cost !== 0) objective.push(`${cost >= 0 ? '+' : '-'} ${Math.abs(cost)} ${name}`)
    if (upper !== undefined) bounds.push(`0 <= ${name} <= ${upper}`)
    return name
  }
  /** Adds `sum(terms) + lhsExtra  op  rhs`, moving fixed 1s to the right-hand side. */
  function row(terms: (string | 1 | null)[], op: '<=' | '>=' | '=', rhs: number, coefs?: number[]) {
    let constant = 0
    const parts: string[] = []
    terms.forEach((t, i) => {
      const c = coefs?.[i] ?? 1
      if (t === null) return
      if (t === 1) constant += c
      else parts.push(`${c >= 0 ? '+' : '-'} ${fmt(Math.abs(c))} ${t}`)
    })
    if (parts.length === 0) return
    rows.push(` r${rowCount++}: ${parts.join(' ')} ${op} ${fmt(rhs - constant)}`)
  }

  const people = baristas.map((b) => b.id)
  // When the minimums add up to more than the week has, a little under a minimum is allowed.
  const allowedShort = minimumsExceedWeek(schedule, baristas, defaults) ? SHORT_ALLOWED : 0

  // Staffing, and a manager or veteran with every new hire.
  for (const s of schedule.shifts) {
    const terms = people.map((b) => x(b, s))
    if (!terms.some((t) => typeof t === 'string')) continue
    const short = extra('u', STRICT)
    // A hand-set shift may already have more than it needs; then nobody is added.
    const exact = hasExactStaff(s) && !locked.has(s.id)
    row([...terms, short], exact ? '=' : '>=', s.needed)
    row(terms, '<=', Math.max(s.needed, locked.has(s.id) ? handSetCount(s) : 0))
    const seniors = baristas.filter((b) => isSenior(b.role)).map((b) => x(b.id, s))
    const newHires = baristas.filter((b) => b.role === 'newHire').map((b) => x(b.id, s)).filter((t) => t !== null)
    if (newHires.length > 0) {
      const alone = extra('n', STRICT, 1)
      for (const nh of newHires) row([nh, ...seniors, alone], '<=', 0, [1, ...seniors.map(() => -1), -1])
    }
  }

  for (const b of baristas) {
    const all = schedule.shifts.map((s) => x(b.id, s))
    if (!all.some((t) => typeof t === 'string')) continue
    const durations = schedule.shifts.map(durationHours)

    // Maximum hours.
    const max = b.maxHours ?? defaults.maxHours
    row([...all, extra('m', LIMIT)], '<=', max, [...durations, -1])

    // Minimum hours (semester only), and sharing hours out above it.
    const min = schedule.kind === 'finals' ? 0 : (b.minHours ?? defaults.minHours)
    const reachable = reachableHours(schedule, b.id, rules, max) >= min
    if (min > 0) {
      const short = extra('s', 10)
      row([...all, short], '>=', min, [...durations, 1])
      if (reachable) {
        const under = extra('w', STRICT)
        binaries.push(under)
        row([short, under], '<=', allowedShort, [1, -min])
      }
    }
    // Hours above the minimum: the first 2 cost 1 each, the next 2 cost 3, the rest 6.
    const tiers = [extra('a', 1, 2), extra('a', 3, 2), extra('a', 6)]
    row([...all, ...tiers], '<=', min, [...durations, -1, -1, -1])

    const response = schedule.responses[b.id]
    for (const day of DAYS) {
      const shifts = byDay[day]
      const terms = shifts.map((s) => x(b.id, s))
      if (!terms.some((t) => typeof t === 'string')) continue
      // At most `maxConsecutiveHours` back to back: no run of shifts longer than that.
      for (let i = 0; i < shifts.length; i++) {
        let hours = 0
        for (let k = i; k < shifts.length; k++) {
          if (k > i && shifts[k - 1].end !== shifts[k].start) break
          hours += durationHours(shifts[k])
          if (hours > rules.maxConsecutiveHours) {
            const run = terms.slice(i, k + 1)
            if (run.some((t) => typeof t === 'string')) row([...run, extra('c', LIMIT)], '<=', k - i, [...run.map(() => 1), -1])
            break
          }
        }
      }
      // Keep the day's hours together: count where each stretch starts.
      if (rules.keepHoursTogether) {
        const starts: string[] = []
        shifts.forEach((s, i) => {
          const t = terms[i]
          if (t === null) return
          const prev = i > 0 && shifts[i - 1].end === s.start ? terms[i - 1] : null
          const start = extra('t', 0, 1)
          starts.push(start)
          row([start, t, prev], '>=', 0, [1, -1, 1])
        })
        if (starts.length > 1) row([...starts, extra('k', 20)], '<=', 1, [...starts.map(() => 1), -1])
      }
      // Time-of-day preference.
      if (response && response.preferredTimes.length > 0) {
        shifts.forEach((s, i) => {
          const t = terms[i]
          if (typeof t === 'string' && !response.preferredTimes.includes(s.timeOfDay)) objective.push(`+ 3 ${t}`)
        })
      }
    }

    // Whoever closes one day doesn't open the next.
    if (rules.closersDontOpen) {
      DAYS.forEach((day, i) => {
        const today = byDay[day]
        const next = byDay[DAYS[(i + 1) % DAYS.length]]
        if (today.length === 0 || next.length === 0) return
        const pair = [x(b.id, today[today.length - 1]), x(b.id, next[0])]
        if (pair.some((t) => typeof t === 'string')) row([x(b.id, today[today.length - 1]), x(b.id, next[0]), extra('o', LIMIT)], '<=', 1, [1, 1, -1])
      })
    }
  }

  // Working with people they like, or would rather not.
  for (const b of baristas) {
    const response = schedule.responses[b.id]
    if (!response) continue
    for (const s of schedule.shifts) {
      const mine = x(b.id, s)
      if (mine === null) continue
      for (const other of response.workWith) {
        const theirs = known.has(other) ? x(other, s) : null
        if (theirs === null || other === b.id) continue
        const together = extra('p', -2, 1)
        row([together, mine], '<=', 0, [1, -1])
        row([together, theirs], '<=', 0, [1, -1])
      }
      for (const other of response.preferNotWith) {
        const theirs = known.has(other) ? x(other, s) : null
        if (theirs === null || other === b.id) continue
        row([mine, theirs, extra('q', 30)], '<=', 1, [1, 1, -1])
      }
    }
  }

  // Start from the hand-set shifts: everyone on them stays, and solver picks are added after them.
  const assignments: Record<string, string[]> = {}
  for (const id of schedule.lockedShifts) {
    const list = schedule.assignments[id]
    if (list?.length) assignments[id] = [...list]
  }
  const handSet = Object.fromEntries(Object.entries(assignments).map(([id, list]) => [id, list.length]))

  if (varNames.size > 0) {
    const lp = [
      'Minimize',
      ` obj: ${objective.length ? objective.join(' ') : '0 x0'}`,
      'Subject To',
      ...rows,
      'Bounds',
      ...bounds,
      'Binary',
      ` ${binaries.join(' ')}`,
      'End',
    ].join('\n')
    const model = highs.createModel({ format: 'lp', data: lp })
    try {
      model.options.set({ time_limit: timeLimitSeconds, mip_rel_gap: gap, output_flag: false })
      // Start from the quick search's schedule, so the solver has a good answer from the first moment
      // and only has to improve it.
      const keys = [...varNames.keys()]
      const indices: number[] = []
      const values: number[] = []
      for (const [key, name] of varNames) {
        const [b, shiftId] = splitKey(key)
        indices.push(model.getColByName(name))
        values.push(start?.[shiftId]?.includes(b) ? 1 : 0)
      }
      if (start) model.setSolution({ indices, values })
      model.run()
      const solution = model.getSolution().colValue
      indices.forEach((col, i) => {
        if (solution[col] > 0.5) {
          const [b, shiftId] = splitKey(keys[i])
          ;(assignments[shiftId] ??= []).push(b)
        }
      })
    } finally {
      model.dispose()
    }
  }

  // Keep the roster order within each shift, so the grid reads the same way every time.
  const order = new Map(people.map((id, i) => [id, i]))
  for (const [id, list] of Object.entries(assignments)) {
    const kept = handSet[id] ?? 0
    const added = list.slice(kept).sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    assignments[id] = [...list.slice(0, kept), ...added]
  }
  const { score, problems } = scoreSchedule(input, assignments)
  return { assignments, score, problems }
}

function splitKey(key: string): [string, string] {
  const at = key.lastIndexOf('|')
  return [key.slice(0, at), key.slice(at + 1)]
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(6).replace(/0+$/, '')
}

/**
 * The schedule Build uses: a quick search first, then the solver improves on it. If the solver can't
 * beat the quick search in the time allowed, the quick search's schedule is kept.
 */
export function bestSchedule(input: EngineInput, highs: Highs, options: Omit<SolveOptions, 'start'> = {}): EngineResult {
  const quick = generateSchedule(input, { rounds: 150, seed: 1 })
  const exact = solveSchedule(input, highs, { ...options, start: quick.assignments })
  return exact.score <= quick.score ? exact : quick
}
