import { parseSemesterFile, serialize } from './model/semesterFile'
import type { SemesterFile } from './model/types'

const KEY = 'hiccup-scheduler/semester'

/** The browser keeps a working copy between visits. The saved file is the real record. */
export function loadWorkingCopy(): SemesterFile | null {
  const text = localStorage.getItem(KEY)
  if (!text) return null
  try {
    return parseSemesterFile(text)
  } catch {
    return null
  }
}

export function saveWorkingCopy(file: SemesterFile): void {
  localStorage.setItem(KEY, serialize(file))
}

export function downloadText(name: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
