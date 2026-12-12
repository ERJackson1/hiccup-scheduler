import type { AvailabilityResponse, ScheduleKind, SemesterFile, WeeklyHours } from './types'

/**
 * Availability works without a server through two links:
 * 1. The manager shares a request link. It carries the roster and the shop hours,
 *    so a barista can pick their name and see when the shop is open.
 * 2. The barista fills in the page and sends back a response link carrying their answers.
 * Both are JSON packed into the part of the URL after "#", which never leaves the browser.
 */

export interface AvailabilityRequest {
  semesterName: string
  kind: ScheduleKind
  roster: { id: string; name: string }[]
  hours: WeeklyHours
  /** The shift times, when the schedule uses them, so baristas paint whole shifts. */
  shiftTimes?: WeeklyHours
  /** Which semester this request belongs to, echoed back in the response. */
  cycle?: string
}

const REQUEST_PREFIX = 'availability/'
const RESPONSE_PREFIX = 'response/'

function encode(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decode(code: string): unknown {
  const base64 = code.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(bytes))
}

export function buildRequest(file: SemesterFile, kind: ScheduleKind): AvailabilityRequest {
  return {
    semesterName: file.semesterName,
    kind,
    roster: file.baristas.map(({ id, name }) => ({ id, name })),
    hours: file.schedules[kind].hours,
    ...(file.schedules[kind].shiftTimes ? { shiftTimes: file.schedules[kind].shiftTimes } : {}),
    ...(file.cycle ? { cycle: file.cycle } : {}),
  }
}

export function requestHash(request: AvailabilityRequest): string {
  return `#${REQUEST_PREFIX}${encode(request)}`
}

export function responseHash(response: AvailabilityResponse): string {
  return `#${RESPONSE_PREFIX}${encode(response)}`
}

export type ParsedHash =
  | { page: 'manager' }
  | { page: 'availability'; request: AvailabilityRequest }
  | { page: 'response'; response: AvailabilityResponse }
  | { page: 'invalid'; reason: string }

/** Reads a location hash, or a whole pasted link, into the page it points to. */
export function parseHash(hashOrLink: string): ParsedHash {
  const hashIndex = hashOrLink.indexOf('#')
  const hash = hashIndex >= 0 ? hashOrLink.slice(hashIndex + 1) : hashOrLink
  try {
    if (hash.startsWith(REQUEST_PREFIX)) {
      const request = decode(hash.slice(REQUEST_PREFIX.length))
      if (!isRequest(request)) return { page: 'invalid', reason: 'This availability link is damaged.' }
      return { page: 'availability', request }
    }
    if (hash.startsWith(RESPONSE_PREFIX)) {
      const response = decode(hash.slice(RESPONSE_PREFIX.length))
      if (!isResponse(response)) return { page: 'invalid', reason: 'This response link is damaged.' }
      return { page: 'response', response }
    }
  } catch {
    return { page: 'invalid', reason: 'This link is damaged or incomplete. Ask for it to be sent again.' }
  }
  return { page: 'manager' }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isKind(value: unknown): value is ScheduleKind {
  return value === 'semester' || value === 'finals'
}

function isRequest(value: unknown): value is AvailabilityRequest {
  return (
    isObject(value) &&
    typeof value.semesterName === 'string' &&
    isKind(value.kind) &&
    Array.isArray(value.roster) &&
    isObject(value.hours) &&
    (value.shiftTimes === undefined || isObject(value.shiftTimes)) &&
    (value.cycle === undefined || typeof value.cycle === 'string')
  )
}

function isResponse(value: unknown): value is AvailabilityResponse {
  return (
    isObject(value) &&
    typeof value.baristaId === 'string' &&
    isKind(value.kind) &&
    isObject(value.available) &&
    Array.isArray(value.preferredTimes) &&
    Array.isArray(value.workWith) &&
    Array.isArray(value.preferNotWith) &&
    typeof value.submittedAt === 'string' &&
    (value.cycle === undefined || typeof value.cycle === 'string')
  )
}
