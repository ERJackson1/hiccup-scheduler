import { useState } from 'react'
import { responseHash, type AvailabilityRequest } from '../model/links'
import { formatTime12 } from '../model/time'
import { CopyButton } from './ManagerPage'
import { DAYS, DAY_LABELS, TIMES_OF_DAY, type AvailabilityResponse, type Day, type TimeOfDay } from '../model/types'

/** Hour-long slots inside the shop's open hours, for each day. */
function slotsFor(request: AvailabilityRequest): Record<Day, number[]> {
  const slots = {} as Record<Day, number[]>
  for (const day of DAYS) {
    slots[day] = []
    for (const range of request.hours[day] ?? []) {
      for (let start = range.start; start < range.end; start += 60) slots[day].push(start)
    }
  }
  return slots
}

/** Turns ticked slot starts back into time ranges, merging neighbours. */
function slotsToRanges(starts: number[], openEnds: { start: number; end: number }[]) {
  const ranges: { start: number; end: number }[] = []
  for (const start of [...starts].sort((a, b) => a - b)) {
    const open = openEnds.find((r) => r.start <= start && r.end > start)
    const end = Math.min(start + 60, open ? open.end : start + 60)
    const last = ranges[ranges.length - 1]
    if (last && last.end === start) last.end = end
    else ranges.push({ start, end })
  }
  return ranges
}

export function AvailabilityPage({ request }: { request: AvailabilityRequest }) {
  const slots = slotsFor(request)
  const [baristaId, setBaristaId] = useState('')
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [preferredTimes, setPreferredTimes] = useState<TimeOfDay[]>([])
  const [workWith, setWorkWith] = useState<string[]>([])
  const [preferNotWith, setPreferNotWith] = useState<string[]>([])
  const [link, setLink] = useState<string | null>(null)

  const others = request.roster.filter((p) => p.id !== baristaId)
  const scheduleLabel = request.kind === 'finals' ? 'finals week' : 'the semester'

  function toggle<T>(list: T[], item: T): T[] {
    return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
  }

  function submit() {
    const available = {} as AvailabilityResponse['available']
    for (const day of DAYS) {
      const starts = slots[day].filter((s) => ticked.has(`${day}-${s}`))
      available[day] = slotsToRanges(starts, request.hours[day] ?? [])
    }
    const response: AvailabilityResponse = {
      baristaId,
      kind: request.kind,
      available,
      preferredTimes,
      workWith,
      preferNotWith: preferNotWith.filter((id) => !workWith.includes(id)),
      submittedAt: new Date().toISOString(),
    }
    setLink(`${location.origin}${location.pathname}${responseHash(response)}`)
  }

  if (link) {
    return (
      <main>
        <h1>Almost done</h1>
        <p>Copy this link and send it to your manager. Your availability is not saved until they open it.</p>
        <div className="row">
          <input readOnly value={link} className="wide" aria-label="Your response link" />
          <CopyButton text={link} />
        </div>
        <button type="button" className="link" onClick={() => setLink(null)}>
          Go back and change my answers
        </button>
      </main>
    )
  }

  return (
    <main>
      <h1>Hiccup availability</h1>
      <p>
        {request.semesterName}, {scheduleLabel}. Tick every hour you can work. Nothing is sent until you copy the link
        at the end.
      </p>

      <section>
        <h2>Who are you?</h2>
        <select value={baristaId} onChange={(e) => setBaristaId(e.target.value)} aria-label="Your name">
          <option value="">Choose your name</option>
          {request.roster.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <p className="muted">Not on the list? Ask your manager to add you and send a new link.</p>
      </section>

      <section>
        <h2>When can you work?</h2>
        {DAYS.filter((day) => slots[day].length > 0).map((day) => (
          <fieldset key={day}>
            <legend>{DAY_LABELS[day]}</legend>
            {slots[day].map((start) => {
              const key = `${day}-${start}`
              return (
                <label key={key} className="slot">
                  <input
                    type="checkbox"
                    checked={ticked.has(key)}
                    onChange={() => {
                      const next = new Set(ticked)
                      if (next.has(key)) next.delete(key)
                      else next.add(key)
                      setTicked(next)
                    }}
                  />
                  {formatTime12(start)}
                </label>
              )
            })}
          </fieldset>
        ))}
      </section>

      <section>
        <h2>Which times do you prefer?</h2>
        {TIMES_OF_DAY.map((time) => (
          <label key={time} className="slot">
            <input
              type="checkbox"
              checked={preferredTimes.includes(time)}
              onChange={() => setPreferredTimes(toggle(preferredTimes, time))}
            />
            {time[0].toUpperCase() + time.slice(1)}
          </label>
        ))}
      </section>

      <section>
        <h2>Who do you like working with?</h2>
        <PeoplePicker people={others} chosen={workWith} onToggle={(id) => setWorkWith(toggle(workWith, id))} />
        <h2>Who would you prefer not to work with?</h2>
        <p className="muted">Only your manager sees this. It is a preference, not a guarantee.</p>
        <PeoplePicker
          people={others.filter((p) => !workWith.includes(p.id))}
          chosen={preferNotWith}
          onToggle={(id) => setPreferNotWith(toggle(preferNotWith, id))}
        />
      </section>

      <button type="button" disabled={!baristaId || ticked.size === 0} onClick={submit}>
        Get my response link
      </button>
    </main>
  )
}

function PeoplePicker({
  people,
  chosen,
  onToggle,
}: {
  people: { id: string; name: string }[]
  chosen: string[]
  onToggle: (id: string) => void
}) {
  if (people.length === 0) return <p className="muted">Nobody else is on the roster yet.</p>
  return (
    <div>
      {people.map((p) => (
        <label key={p.id} className="slot">
          <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => onToggle(p.id)} />
          {p.name}
        </label>
      ))}
    </div>
  )
}
