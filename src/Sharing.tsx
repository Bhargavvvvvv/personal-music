import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Link2, Unlink } from 'lucide-react'
import { request } from './client'

export function Sharing() {
  const [link, setLink] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(true)
  const [confirm, setConfirm] = useState(false)
  const [ready, setReady] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  async function update(action = '') {
    setBusy(true)
    setStatus('')
    try {
      const data = await request<{ link: string | null }>('sharing' + action, !!action)
      setLink(data.link ? location.origin + '/#listen=' + data.link : '')
      setReady(true)
      setConfirm(false)
      if (action === '/revoke') setStatus('Access revoked. The previous link no longer works.')
    } catch {
      setStatus('Could not update sharing. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void update()
  }, [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setStatus('Link copied')
    } catch {
      field.current?.focus()
      field.current?.select()
      setStatus('Select Copy to share this link.')
    }
  }
  return (
    <div className="share-panel">
      <Link2 aria-hidden="true" />
      <h2>{link ? 'Anyone with the link' : 'Guest listening'}</h2>
      <p>
        Guests can listen to your whole library without signing in, including music you add later. They
        can forward the link or save the audio. Only you can sync Drive and manage access.
      </p>
      {link && (
        <input
          aria-label="Listening link"
          readOnly
          value={link}
          ref={field}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      {confirm ? (
        <>
          <p>Turn off this link for everyone? Already buffered audio may finish playing.</p>
          <div>
            <button disabled={busy} className="album-action" onClick={() => update('/revoke')}>
              Turn off link
            </button>
            <button onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <div>
          {link ? (
            <>
              <button disabled={busy} className="album-action" onClick={copy}>
                {status === 'Link copied' ? <Check /> : <Copy />}Copy link
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setStatus('')
                  setConfirm(true)
                }}
              >
                <Unlink />
                Revoke link
              </button>
            </>
          ) : (
            <button
              disabled={busy}
              className="album-action"
              onClick={() => update(ready ? '/enable' : '')}
            >
              {busy ? 'Loading…' : ready ? 'Create listening link' : 'Try again'}
            </button>
          )}
        </div>
      )}
      <p role="status">{status}</p>
    </div>
  )
}
