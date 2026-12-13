# Hiccup Scheduler

Barista scheduler for the Hiccup, the student-run coffee shop on campus.

It collects each barista's availability, shift-time preference (morning, afternoon, night) and who they like working with, then builds two schedules a semester: a one-week template that repeats, and a separate finals-week schedule.

The app is a static web app with no database or server, hosted free on GitHub Pages. This code repository is public and must never contain staff names or other personal data.

All staff data lives in semester files kept in a separate **private** repository, `hiccup-scheduler-data`. Managers save the semester file from the app and upload it there.

## How it works

1. The manager adds the baristas (or presses Start next semester to keep last semester's roster).
2. The manager copies the availability link and sends it to every barista.
3. Each barista picks their name, paints the hours they can work and their preferences, and sends back their personal response link.
4. The manager opens each response link (or pastes it in), and the app adds it to the semester.
5. Build schedule runs a quick search, then the HiGHS solver (WebAssembly, in a background worker) improves on it, so the result has as few problems as the availability allows.
6. The manager saves the semester file and uploads it to the private `hiccup-scheduler-data` repository, never to this one.

The scheduler builds two schedules a semester: a one-week template that repeats, and a separate finals-week schedule.

## Scheduling rules

These are built in (`SHOP_RULES` in `src/model/defaults.ts`), not settings.

- Shifts are one hour long, except 7 to 9 AM, which is one opening shift. Shift times can be changed per day if needed.
- Usual staffing: 3 on most hours, and 2 at 4 PM Monday to Thursday (3 on Friday).
- The opening shift (7 to 9 AM) and the 7 PM hour after dinner always have exactly 2 baristas.
- Semester hours: 7 AM to 5 PM (closed 10 to 11 AM Mon, Wed, Fri) and 7 to 9 PM Mon to Thu. Usual finals hours: Mon to Wed 7 AM to 5 PM and 7 to 9 PM, Thu 7 AM to noon.
- A barista works at most 2 hours in a row. A single hour is fine.
- A barista's hours on one day are kept together rather than spread out.
- Whoever closes one day does not open the next.
- Every shift with a new hire includes a manager or veteran. A plain "Barista" label is for anyone the other labels don't fit; they don't count as the experienced person for a new hire.
- Each barista stays within their minimum and maximum weekly hours. If their availability can't cover the minimum under these rules, they are scheduled for what they can work and flagged for attention, not as a must-fix. When the minimums add up to more hours than the week has, someone up to 1 hour under their minimum is also flagged for attention, not a must-fix. Finals week has no minimum.
- "Prefer not to work with" (from old-scheduler data) is a preference, not a strict rule.
- A shift changed by hand keeps everyone on it. Build fills its open spots, but never with someone the manager took off it.

Availability links carry the semester's cycle id, so a response to an earlier semester's link is refused with a clear message.

## Updating the manager guide

After any visual change to the app, run `npm run guide`. It builds the app, retakes the guide's screenshots with made-up staff and re-renders `docs/manager-guide.pdf`. It needs Google Chrome or Chromium (set `CHROME_PATH` if it isn't at `/usr/bin/google-chrome`). Commit the new images and PDF with the change.

## Development

```sh
npm install
npm run dev     # local app at http://localhost:5173
npm run check   # type check, lint and tests
npm run build   # production build in dist/
```

Every push to `main` runs the checks and publishes the app to GitHub Pages. Turn Pages on once under Settings, Pages, Source: GitHub Actions.

## Manager guide

[docs/manager-guide.pdf](docs/manager-guide.pdf) walks a new manager through a full scheduling cycle and the handoff. Its source is `docs/guide/guide.html` (screenshots use made-up names). To update it, edit the HTML and print it to PDF from Chrome, or run:

```sh
google-chrome --headless --no-pdf-header-footer --print-to-pdf=docs/manager-guide.pdf docs/guide/guide.html
```
