'use client'

import { useState } from 'react'

export function AtlasGeminiOwnerEntry() {
  const [status, setStatus] = useState<'idle'|'checking'|'preview'|'denied'>('idle')
  async function check() {
    setStatus('checking')
    try {
      const r = await fetch('/api/atlas/gemini-owner',{credentials:'same-origin',cache:'no-store',redirect:'error'})
      const body = r.ok ? await r.json() : null
      setStatus(body?.mode === 'owner-preview' && body.providerConnected === false ? 'preview' : 'denied')
    } catch { setStatus('denied') }
  }
  return <div>
    <button type="button" onClick={check} disabled={status==='checking'}>Gemini Live (privat förhandsprov)</button>
    {status==='preview' && <p role="status">Privat åtkomst verifierad. Charon och delning av valda flikar är inte aktiverade i förhandsversionen.</p>}
    {status==='denied' && <p role="status">Det privata förhandsprovet är inte tillgängligt.</p>}
  </div>
}
