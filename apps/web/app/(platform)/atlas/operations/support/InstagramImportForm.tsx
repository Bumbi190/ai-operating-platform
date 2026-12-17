'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { MAX_SUPPORT_TEXT } from '@/lib/atlas/support-draft'

const fieldClass = 'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2'

export function InstagramImportForm() {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const fields = new FormData(form)
    setPending(true)
    setNotice('')
    try {
      const response = await fetch('/api/atlas/support/instagram-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postUrl: fields.get('postUrl'), commentText: fields.get('commentText'), commenter: fields.get('commenter'),
        }),
      })
      if (response.status === 201 || response.status === 200) {
        form.reset()
        setNotice(response.status === 201
          ? 'Kommentaren ligger nu i manuell granskning. Inget svar skickades.'
          : 'Kommentaren finns redan i Atlas. Ingen dubblett skapades.')
        router.refresh()
      } else if (response.status === 400) {
        setNotice('Kontrollera Instagram-länken, texten och det eventuella användarnamnet.')
      } else if (response.status === 401) {
        setNotice('Logga in igen och försök sedan på nytt.')
      } else {
        setNotice('Det gick inte att spara kommentaren. Försök igen.')
      }
    } catch {
      setNotice('Det gick inte att bekräfta att kommentaren sparades. Du kan försöka igen.')
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={submit} aria-labelledby="instagram-import-title"
      className="space-y-3 rounded-lg border border-border p-3">
      <h2 id="instagram-import-title" className="font-semibold">Importera Instagram-kommentar</h2>
      <p className="text-sm text-muted-foreground">
        Klistra in en kommentar från ett inlägg på @theprompt.news. Den sparas för manuell granskning.
        Atlas hämtar inget från Instagram och skickar inget svar.
      </p>
      <fieldset disabled={pending} className="min-w-0 space-y-3">
        <label className="block text-sm">
          Länk till inlägget eller kommentaren
          <input name="postUrl" type="url" required maxLength={1024} className={fieldClass}
            placeholder="https://www.instagram.com/reel/…" />
        </label>
        <label className="block text-sm">
          Kommentar
          <textarea name="commentText" required maxLength={MAX_SUPPORT_TEXT} rows={3} className={fieldClass} />
        </label>
        <label className="block text-sm">
          Användarnamn (valfritt)
          <input name="commenter" maxLength={31} className={fieldClass} placeholder="@användarnamn" />
        </label>
        <button type="submit"
          className="rounded-md border border-border bg-card px-3 py-2 text-sm font-medium disabled:opacity-50">
          {pending ? 'Sparar…' : 'Lägg i manuell granskning'}
        </button>
      </fieldset>
      <p role="status" className="text-sm text-muted-foreground">{notice}</p>
    </form>
  )
}
