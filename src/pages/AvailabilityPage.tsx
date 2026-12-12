import { useState } from 'react'
import { PaintGrid } from '../components/PaintGrid'
import { slotKey, slotRanges, slotsToHours } from '../model/availability'
import { responseHash, type AvailabilityRequest } from '../model/links'
import { TIMES_OF_DAY, type AvailabilityResponse, type TimeOfDay } from '../model/types'
import { CopyButton, ShareButton } from '../components/CopyButton'
import { DAYS } from '../model/types'

export function AvailabilityPage({ request }: { request: AvailabilityRequest }) {
  const slots = slotRanges(request.hours, request.shiftTimes)
  const [baristaId, setBaristaId] = useState('')
  const [painted, setPainted] = useState<Set<string>>(new Set())
  const [preferredTimes, setPreferredTimes] = useState<TimeOfDay[]>([])
  const [workWith, setWorkWith] = useState<string[]>([])
  const [link, setLink] = useState<string | null>(null)

  const others = request.roster.filter((p) => p.id !== baristaId)
  const scheduleLabel = request.kind === 'finals' ? 'finals week' : 'the regular weekly schedule'
  const paintedHours = DAYS.flatMap((day) => slots[day].filter((r) => painted.has(slotKey(day, r.start)))).reduce(
    (sum, r) => sum + (r.end - r.start) / 60,
    0,
  )

  function toggle<T>(list: T[], item: T): T[] {
    return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
  }

  function submit() {
    const response: AvailabilityResponse = {
      baristaId,
      kind: request.kind,
      available: slotsToHours(painted, request.hours, request.shiftTimes),
      preferredTimes,
      workWith,
      preferNotWith: [],
      submittedAt: new Date().toISOString(),
      ...(request.cycle ? { cycle: request.cycle } : {}),
    }
    setLink(`${location.origin}${location.pathname}${responseHash(response)}`)
  }

  if (link) {
    return (
      <main className="availability">
        <header>
          <h1>Almost done</h1>
          <p>Send this link to your manager. Your availability is not saved until they open it.</p>
        </header>
        <section>
          <div className="row">
            <input readOnly value={link} className="wide" aria-label="Your response link" onFocus={(e) => e.target.select()} />
          </div>
          <div className="row">
            <ShareButton url={link} title="My Hiccup availability" />
            <CopyButton text={link} />
          </div>
        </section>
        <button type="button" className="link" onClick={() => setLink(null)}>
          Go back and change my answers
        </button>
      </main>
    )
  }

  return (
    <main className="availability">
      <header>
        <h1>Hiccup availability</h1>
        <p>
          {request.semesterName}: your availability for {scheduleLabel}. Nothing is sent until you send the link at the
          end.
        </p>
      </header>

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
        <p className="muted">
          Press and drag across the hours you can work. Start on a filled hour and drag to erase. Tap one hour to
          switch just that one. The 7 to 9 AM opening is one shift, so it is one box. On a phone, swipe on the times
          down the left side to scroll.
        </p>
        <PaintGrid slots={slots} painted={painted} onChange={setPainted} />
        <p className="muted">
          {Math.round(paintedHours * 10) / 10} hour{paintedHours === 1 ? '' : 's'} selected.{' '}
          {painted.size > 0 && (
            <button type="button" className="link" onClick={() => setPainted(new Set())}>
              Clear all
            </button>
          )}
        </p>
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
        {others.length === 0 ? (
          <p className="muted">Nobody else is on the roster yet.</p>
        ) : (
          others.map((p) => (
            <label key={p.id} className="slot">
              <input type="checkbox" checked={workWith.includes(p.id)} onChange={() => setWorkWith(toggle(workWith, p.id))} />
              {p.name}
            </label>
          ))
        )}
      </section>

      <button type="button" disabled={!baristaId || painted.size === 0} onClick={submit}>
        Get my response link
      </button>
    </main>
  )
}
