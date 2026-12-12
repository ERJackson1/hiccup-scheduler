import { useState } from 'react'

/**
 * Copies a link. Some phone browsers (such as the one inside Instagram or GroupMe) block copying;
 * then the link is selected and the person is told how to copy it themselves.
 */
export function CopyButton({ text, label = 'Copy link' }: { text: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            setState('copied')
            setTimeout(() => setState('idle'), 2000)
          } catch {
            setState('failed')
          }
        }}
      >
        {state === 'copied' ? 'Copied' : label}
      </button>
      {state === 'failed' && (
        <span className="muted" role="status">
          Couldn't copy here. Press and hold the link above, then choose Copy.
        </span>
      )}
    </>
  )
}

/** Opens the phone's share sheet (Messages, email and so on) where the browser has one. */
export function ShareButton({ url, title }: { url: string; title: string }) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return null
  return (
    <button
      type="button"
      onClick={() => {
        navigator.share({ title, url }).catch(() => {
          // Closing the share sheet without sending is fine.
        })
      }}
    >
      Send it
    </button>
  )
}
