import { parseSemesterFile, serialize } from './model/semesterFile'
import type { SemesterFile } from './model/types'

const KEY = 'hiccup-scheduler/semester'
/** The text of the semester file as last saved or opened, to tell whether there are unsaved changes. */
const SAVED_KEY = 'hiccup-scheduler/last-saved'
/** A working copy that couldn't be read is moved here instead of being thrown away. */
const UNREADABLE_KEY = 'hiccup-scheduler/unreadable-copy'

/**
 * The browser keeps a working copy between visits. The saved file is the real record.
 * If the copy can't be read, it is set aside (not deleted) and `unreadable` is true.
 */
export function loadWorkingCopy(): { file: SemesterFile | null; unreadable: boolean } {
  const text = localStorage.getItem(KEY)
  if (!text) return { file: null, unreadable: false }
  try {
    return { file: parseSemesterFile(text), unreadable: false }
  } catch {
    localStorage.setItem(UNREADABLE_KEY, text)
    return { file: null, unreadable: true }
  }
}

export function saveWorkingCopy(file: SemesterFile): void {
  localStorage.setItem(KEY, serialize(file))
}

export function lastSavedText(): string | null {
  return localStorage.getItem(SAVED_KEY)
}

export function rememberSaved(file: SemesterFile): string {
  const text = serialize(file)
  localStorage.setItem(SAVED_KEY, text)
  return text
}

export function downloadText(name: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // Give the browser a moment to start the download before the link is released.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
