import { useEffect, useRef, useState } from 'react'
import { newSemesterFile } from './model/defaults'
import { parseHash, type ParsedHash } from './model/links'
import { addResponse, serialize } from './model/semesterFile'
import type { ScheduleKind, SemesterFile } from './model/types'
import { AvailabilityPage } from './pages/AvailabilityPage'
import { ManagerPage } from './pages/ManagerPage'
import { PrintPage } from './pages/PrintPage'
import { lastSavedText, loadWorkingCopy, rememberSaved, saveWorkingCopy } from './storage'

function useHashRoute(): ParsedHash {
  const [route, setRoute] = useState(() => parseHash(location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseHash(location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

const SCHEDULE_NAMES = { semester: 'the semester template', finals: 'finals week' } as const

export default function App() {
  const route = useHashRoute()
  const [initial] = useState(loadWorkingCopy)
  const [file, setFile] = useState<SemesterFile>(() => initial.file ?? newSemesterFile('New semester'))
  const [savedText, setSavedText] = useState(lastSavedText)
  const [notice, setNotice] = useState<string | null>(() =>
    initial.unreadable
      ? "The copy kept in this browser couldn't be read, so the scheduler started empty. Open your latest semester file to carry on. (The unreadable copy was set aside, not deleted; Ethan can recover it.)"
      : null,
  )
  // Kept here, not on the manager page, so coming back from the print page returns to the same tab.
  const [kind, setKind] = useState<ScheduleKind>('semester')
  const latest = useRef(file)
  useEffect(() => {
    latest.current = file
    saveWorkingCopy(file)
  }, [file])

  // A barista's response link opened in the manager's browser: add it, then show the manager page.
  useEffect(() => {
    if (route.page !== 'response') return
    let message: string
    let next: SemesterFile | null = null
    try {
      next = addResponse(latest.current, route.response)
      latest.current = next
      const name = next.baristas.find((b) => b.id === route.response.baristaId)?.name || 'A barista'
      message = `Added ${name}'s availability to ${SCHEDULE_NAMES[route.response.kind]}.`
    } catch (error) {
      // Never let a bad link break the page: say what went wrong instead.
      message = (error as Error).message
    }
    queueMicrotask(() => {
      if (next) setFile(next)
      setNotice(message)
    })
    history.replaceState(null, '', location.pathname)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }, [route])

  const printKind = /^#print\/(semester|finals)$/.exec(location.hash)?.[1] as 'semester' | 'finals' | undefined
  if (printKind) return <PrintPage file={file} kind={printKind} />
  if (route.page === 'availability') return <AvailabilityPage request={route.request} />
  if (route.page === 'invalid') {
    return (
      <main>
        <h1>Link problem</h1>
        <p>{route.reason}</p>
      </main>
    )
  }
  return (
    <ManagerPage
      file={file}
      onChange={setFile}
      kind={kind}
      onKind={setKind}
      // A file with nobody on the roster has nothing worth saving yet.
      saved={file.baristas.length === 0 || savedText === serialize(file)}
      onSaved={(saved) => setSavedText(rememberSaved(saved))}
      notice={notice}
      onNotice={setNotice}
    />
  )
}
