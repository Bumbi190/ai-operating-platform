'use client'

import { useEffect, useRef, useState } from 'react'
import { AtlasSearchResult, type LiveSearchResult } from '@/components/platform/vnext/AtlasSearchResult'

export function PublicSearch() {
  const [result, setResult] = useState<LiveSearchResult | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  return (
    <section className="space-y-3 rounded-2xl border border-sky-200/20 bg-slate-950/60 p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Börsen och webben</h2>
      <p className="text-sm text-slate-300">
        Samma sökning som under samtalet. Google får sökfrågan och kan debitera den via Atlas Live. Skriv bara
        offentliga uppgifter. Google sparar sökunderlaget i 30 dagar. Börskurser kan vara fördröjda.
      </p>
      <form
        method="post"
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!e.nativeEvent.isTrusted || request.current) return
          const input = e.currentTarget.elements.namedItem('question') as HTMLInputElement
          const query = input.value.trim()
          if (!query) return
          const controller = new AbortController()
          request.current = controller
          setBusy(true)
          setStatus('Söker efter källor…')
          setResult(null)
          try {
            const res = await fetch('/api/atlas/gemini-owner/search', {
              method: 'POST',
              credentials: 'same-origin',
              cache: 'no-store',
              redirect: 'error',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ query }),
              signal: controller.signal,
            })
            if (!res.ok) {
              setStatus(
                res.status === 400
                  ? 'Skriv en kort, offentlig fråga utan länkar eller kontaktuppgifter.'
                  : res.status === 429
                    ? 'Vänta några sekunder och försök igen.'
                    : 'Jag kunde inte verifiera ett svar med källor.',
              )
              return
            }
            const data = await res.json()
            if (!controller.signal.aborted) {
              setResult(data)
              setStatus('')
            }
          } catch {
            if (!controller.signal.aborted) setStatus('Sökningen kunde inte slutföras.')
          } finally {
            request.current = null
            if (!controller.signal.aborted) setBusy(false)
          }
        }}
      >
        <input
          type="search"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-xl border border-sky-200/30 bg-slate-900 px-4 py-3 text-white"
          aria-label="Offentlig sökfråga"
          name="question"
          maxLength={180}
          required
          placeholder="Hur stängde OMXS30 senast?"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-cyan-200 px-5 py-3 font-semibold text-slate-950 disabled:opacity-60"
        >
          Sök på webben
        </button>
      </form>
      {status && <p role="status">{status}</p>}
      {result && <AtlasSearchResult result={result} />}
    </section>
  )
}
