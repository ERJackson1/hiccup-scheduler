/**
 * Updates the manager guide: builds the app, retakes every screenshot with made-up staff,
 * and re-renders docs/manager-guide.pdf. Run with `npm run guide` after any visual change.
 * Needs Google Chrome or Chromium; set CHROME_PATH if it isn't at /usr/bin/google-chrome.
 */
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { build, preview } from 'vite'

const IMG = fileURLToPath(new URL('../docs/guide/img/', import.meta.url))
const GUIDE = fileURLToPath(new URL('../docs/guide/guide.html', import.meta.url))
const PDF = fileURLToPath(new URL('../docs/manager-guide.pdf', import.meta.url))
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'

await build({ logLevel: 'warn' })
const server = await preview({ preview: { port: 4173, strictPort: true } })
const browser = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 2 })
await page.goto('http://localhost:4173/')
await page.waitForFunction(() => localStorage.getItem('hiccup-scheduler/semester'))
// Made-up staff and availability.
await page.evaluate(() => {
  const f = JSON.parse(localStorage.getItem('hiccup-scheduler/semester'))
  f.semesterName = 'Spring 2027'
  const names = ['Alex Rivera', 'Blair Chen', 'Casey Park', 'Devon Moss', 'Emery Shah', 'Finley Ortiz', 'Gray Lowe', 'Harper Kim', 'Indy Patel', 'Jules Novak', 'Kai Brooks', 'Lane Ito', 'Morgan Diaz', 'Noa Frey']
  const roles = ['manager', 'manager', 'veteran', 'veteran', 'veteran', 'veteran', 'veteran', 'veteran', 'veteran', 'newHire', 'newHire', 'newHire', 'veteran', 'veteran']
  f.baristas = names.map((n, i) => ({ id: 'p' + i, name: n, role: roles[i] }))
  f.baristas[3].minHours = 6
  const times = ['morning', 'afternoon', 'night']
  for (const [i, b] of f.baristas.entries()) {
    const hours = JSON.parse(JSON.stringify(f.schedules.semester.hours))
    for (const [di, day] of ['mon', 'tue', 'wed', 'thu', 'fri'].entries()) {
      if ((i + di) % 3 === 0) hours[day] = hours[day].filter((r) => r.start >= 1020)
      if ((i + di) % 5 === 1) hours[day] = []
    }
    f.schedules.semester.responses[b.id] = { baristaId: b.id, kind: 'semester', available: hours, preferredTimes: [times[i % 3]], workWith: [], preferNotWith: [], submittedAt: '2027-01-10T00:00:00.000Z' }
  }
  delete f.schedules.semester.responses['p13'] // one person still waiting
  localStorage.setItem('hiccup-scheduler/semester', JSON.stringify(f))
})
await page.reload()
const section = async (title) => {
  const handle = await page.evaluateHandle((t) => [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent.startsWith(t)), title)
  return handle
}
async function shotSection(title, name, maxH) {
  const h = await section(title)
  const box = await h.boundingBox()
  await page.screenshot({ path: `${IMG}${name}.png`, clip: { x: box.x - 8, y: box.y - 4, width: box.width + 16, height: Math.min(box.height + 8, maxH ?? 99999) }, captureBeyondViewport: true })
}
await shotSection('Semester', 'semester')
await shotSection('Baristas', 'baristas')
await shotSection('Semester template: shop hours', 'hours', 520)
await shotSection('Semester template: shifts', 'shifts', 520)
await shotSection('Scheduling rules', 'rules')
await shotSection('Semester template: availability', 'availability-manager')
// Build automatically with a fixed result
await page.evaluate(() => { Date.now = () => 42 })
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Build schedule automatically')).click())
await new Promise((r) => setTimeout(r, 1500))
// Hand-set one shift to show the lock
{ const sel = 'select[aria-label="Add someone to Wednesday 11 AM to 12 PM"]'
  const v = await page.$eval(sel, (s) => [...s.options].map((o) => o.value).filter(Boolean)[0])
  await page.select(sel, v) }
await new Promise((r) => setTimeout(r, 300))
await shotSection('Semester template: schedule', 'schedule', 760)
const sched = await section('Semester template: schedule')
const rc = await page.evaluateHandle((s) => { const h = [...s.querySelectorAll('h3')].find((x) => x.textContent === 'Hours per barista'); return h }, sched)
const b1 = await rc.boundingBox(); const sb = await sched.boundingBox()
await page.screenshot({ path: `${IMG}rulecheck.png`, clip: { x: sb.x - 8, y: b1.y - 6, width: sb.width + 16, height: sb.y + sb.height - b1.y + 10 }, captureBeyondViewport: true })
// Who's free panel for one shift
await page.click('button[aria-label="Who\'s free for Tuesday 4 PM to 5 PM"]')
await new Promise((r) => setTimeout(r, 300))
await (await page.$('.free-panel')).screenshot({ path: `${IMG}whos-free.png` })
await page.evaluate(() => [...document.querySelectorAll('.free-panel button')].find((b) => b.textContent === 'Close').click())
// Notice text
console.log('notice:', await page.$eval('.notice', (n) => n.textContent).catch(() => 'none'))
// Availability link -> barista page on a phone
const link = await page.$eval('input[aria-label="Availability link"]', (i) => i.value)
const phone = await browser.newPage()
await phone.emulate({ viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, userAgent: 'Mozilla/5.0 (iPhone) Mobile' })
await phone.goto(link)
await phone.select('select[aria-label="Your name"]', 'p4')
const c = async (k) => { const b = await (await phone.$(`[data-slot="${k}"]`)).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
for (const [day, from, to] of [['mon', 420, 540], ['wed', 720, 900], ['thu', 1140, 1200]]) {
  const s = await c(`${day}-${from}`), e = await c(`${day}-${to}`)
  await phone.touchscreen.touchStart(s.x, s.y)
  for (let i = 1; i <= 8; i++) await phone.touchscreen.touchMove(s.x, s.y + ((e.y - s.y) * i) / 8)
  await phone.touchscreen.touchEnd()
}
await phone.evaluate(() => [...document.querySelectorAll('label')].find((l) => l.textContent.includes('Morning')).querySelector('input').click())
await phone.screenshot({ path: `${IMG}barista-phone.png`, fullPage: true })
await phone.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Get my response link')).click())
await phone.screenshot({ path: `${IMG}barista-link.png` })
// Print page
await page.goto('http://localhost:4173/#print/semester'); await page.reload()
await page.setViewport({ width: 1300, height: 900, deviceScaleFactor: 2 })
await page.screenshot({ path: `${IMG}print.png`, fullPage: true })
await browser.close()
await server.close()

execFileSync(CHROME, ['--headless=new', '--no-sandbox', '--no-pdf-header-footer', `--print-to-pdf=${PDF}`, GUIDE], {
  stdio: 'ignore',
})
console.log('Updated the guide screenshots and docs/manager-guide.pdf.')
