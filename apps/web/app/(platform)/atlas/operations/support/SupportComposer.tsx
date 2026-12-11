'use client'

import { useState } from 'react'
import { composeSupportDraft, MAX_SUPPORT_TEXT, type SupportDraft, type SupportProjectSlug, type SupportSource } from '@/lib/atlas/support-draft'

export type SupportComment = {
  id: string; platform: string; comment_text: string; reply_status: string; sourceUrl?: string | null
}

export function SupportComposer({ project, comments }: { project: SupportProjectSlug; comments: SupportComment[] }) {
  const [text, setText] = useState('')
  const [source, setSource] = useState<SupportSource>('message')
  const [result, setResult] = useState<SupportDraft | null>(null)
  const [copied, setCopied] = useState(false)
  const reset = () => { setResult(null); setCopied(false) }

  return (
    <div className="space-y-5">
      {comments.length > 0 && (
        <section aria-label="Senaste kommentarer" className="space-y-2">
          <h2 className="font-semibold">Senaste kommentarer</h2>
          <ul className="space-y-2">
            {comments.map(comment => (
              <li key={comment.id} className="rounded-lg border border-border p-3 break-words">
                <p className="text-xs text-muted-foreground">
                  {comment.platform}
                  {comment.sourceUrl && ' · Manuellt importerad'}
                  {comment.reply_status === 'replied' && ' · Besvarad'}
                  {comment.reply_status === 'manual_review' && ' · Behöver granskas'}
                </p>
                <p className="my-1 text-sm">{comment.comment_text}</p>
                {comment.sourceUrl && (
                  <a className="mr-3 text-sm underline" href={comment.sourceUrl} target="_blank" rel="noopener noreferrer">
                    Öppna Instagram-inlägget
                  </a>
                )}
                <button type="button" className="text-sm underline" onClick={() => {
                  reset()
                  setSource('comment')
                  setText(comment.comment_text)
                }}>Använd i svarsutkast</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault()
        setCopied(false)
        setResult(composeSupportDraft(project, source, text))
      }}>
        <label className="block text-sm">
          Typ
          <select className="mt-1 block rounded-md border border-border bg-background px-2 py-1"
            value={source} onChange={event => { reset(); setSource(event.target.value === 'comment' ? 'comment' : 'message') }}>
            <option value="message">Supportmeddelande</option>
            <option value="comment">Kommentar</option>
          </select>
        </label>
        <label className="block text-sm">
          Inkommande text
          <textarea className="mt-1 block w-full rounded-md border border-border bg-background p-3"
            rows={4} value={text} required maxLength={MAX_SUPPORT_TEXT}
            onChange={event => { reset(); setText(event.target.value) }} />
        </label>
        <button type="submit" className="rounded-md border border-border bg-card px-3 py-2 text-sm font-medium disabled:opacity-50"
          disabled={!text.trim()}>Ta fram svarsutkast</button>
      </form>
      {result?.kind === 'review' && (
        <p role="status" className="rounded-lg border border-border p-3 text-sm">Behöver granskas manuellt.</p>
      )}
      {result?.kind === 'draft' && (
        <section aria-label="Svarsutkast" className="space-y-2 rounded-lg border border-border p-3">
          <h2 className="font-semibold">Svarsutkast</h2>
          <p role="status" className="text-sm break-words">{result.reply}</p>
          <button type="button" className="text-sm underline" onClick={async () => {
            try {
              await navigator.clipboard.writeText(result.reply)
              setCopied(true)
            } catch {
              setCopied(false)
            }
          }}>{copied ? 'Kopierat' : 'Kopiera svar'}</button>
        </section>
      )}
    </div>
  )
}
