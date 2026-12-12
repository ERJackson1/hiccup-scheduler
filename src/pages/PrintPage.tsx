import { formatSpan, postedWeek } from '../model/exportSchedule'
import { DAY_LABELS, type ScheduleKind, type SemesterFile } from '../model/types'

const TITLES: Record<ScheduleKind, string> = { semester: 'Weekly schedule', finals: 'Finals week schedule' }

/** A clean page to print or save as PDF and post for staff. No roles are shown. */
export function PrintPage({ file, kind }: { file: SemesterFile; kind: ScheduleKind }) {
  const week = postedWeek(file, kind)
  return (
    <main className="print-page">
      <div className="no-print row">
        <button type="button" onClick={() => window.print()}>
          Print or save as PDF
        </button>
        <a href="#">Back to the scheduler</a>
      </div>
      <h1>
        The Hiccup: {TITLES[kind]}
      </h1>
      <p className="muted">{file.semesterName}</p>
      <div className="posted-week">
        {week.map(({ day, shifts }) => (
          <section key={day} className="posted-day">
            <h2>{DAY_LABELS[day]}</h2>
            {shifts.length === 0 ? (
              <p className="muted">Nobody scheduled</p>
            ) : (
              <table>
                <tbody>
                  {shifts.map((s, i) => (
                    <tr key={i}>
                      <td className="when">{formatSpan(s.start, s.end)}</td>
                      <td>{s.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        ))}
      </div>
    </main>
  )
}
