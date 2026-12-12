import { useEffect, useState } from 'react'
import { newSemesterFile } from './model/defaults'
import { parseHash, type ParsedHash } from './model/links'
import { addResponse } from './model/semesterFile'
import type { SemesterFile } from './model/types'
import { AvailabilityPage } from './pages/AvailabilityPage'
import { ManagerPage } from './pages/ManagerPage'
import { PrintPage } from './pages/PrintPage'
import { loadWorkingCopy, saveWorkingCopy } from './storage'

function useHashRoute(): ParsedHash {
  const [route, setRoute] = useState(() => parseHash(location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseHash(location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

export default function App() {
  const route = useHashRoute()
  const [file, setFile] = useState<SemesterFile>(() => loadWorkingCopy() ?? newSemesterFile('New semester'))
  const [importNote, setImportNote] = useState<string | null>(null)

  useEffect(() => saveWorkingCopy(file), [file])

  // A barista's response link opened in the manager's browser: add it, then show the manager page.
  useEffect(() => {
    if (route.page !== 'response') return
    try {
      setFile((current) => addResponse(current, route.response))
      setImportNote('Added a barista response.')
    } catch (error) {
      setImportNote((error as Error).message)
    }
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
    <>
      {importNote && (
        <p className="notice" role="status">
          {importNote}
        </p>
      )}
      <ManagerPage file={file} onChange={setFile} />
    </>
  )
}
