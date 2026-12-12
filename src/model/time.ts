import type { TimeRange } from './types'

/** "07:30" -> 450 */
export function parseTime(text: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim())
  if (!match) throw new Error(`Not a time: "${text}"`)
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) {
    throw new Error(`Not a time: "${text}"`)
  }
  return hours * 60 + minutes
}

/** 450 -> "07:30" */
export function formatTime(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** 450 -> "7:30 AM" */
export function formatTime12(minutes: number): string {
  const h24 = Math.floor(minutes / 60) % 24
  const m = minutes % 60
  const suffix = h24 < 12 ? 'AM' : 'PM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`
}

export function formatRange(range: TimeRange): string {
  return `${formatTime12(range.start)} to ${formatTime12(range.end)}`
}

/** Sorts ranges and merges any that overlap or touch. */
export function normalizeRanges(ranges: TimeRange[]): TimeRange[] {
  const sorted = ranges
    .filter((r) => r.end > r.start)
    .map((r) => ({ ...r }))
    .sort((a, b) => a.start - b.start)
  const merged: TimeRange[] = []
  for (const range of sorted) {
    const last = merged[merged.length - 1]
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end)
    } else {
      merged.push(range)
    }
  }
  return merged
}

/** True when `inner` sits entirely inside one of `ranges`. */
export function covers(ranges: TimeRange[], inner: TimeRange): boolean {
  return normalizeRanges(ranges).some((r) => r.start <= inner.start && r.end >= inner.end)
}

export function durationHours(range: TimeRange): number {
  return (range.end - range.start) / 60
}
