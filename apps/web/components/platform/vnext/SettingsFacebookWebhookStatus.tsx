'use client'

import { useState } from 'react'
import styles from './SettingsSurface.module.css'

function statusMessage(httpStatus: number, body: { status?: unknown; reason?: unknown } | null): string {
  if (httpStatus === 401) return 'Sessionen har gått ut. Logga in och försök igen.'
  if (httpStatus === 403) return 'Du har inte behörighet att kontrollera det här projektet.'
  if (body?.status === 'active') return 'Sidans feed-prenumeration är aktiv. Leveransen till Atlas är inte testad.'
  if (body?.status === 'missing') return 'Sidans feed-prenumeration saknas för den konfigurerade appen.'
  if (body?.status === 'access_denied') return 'Meta nekar åtkomst till sidans prenumerationer.'
  if (body?.reason === 'meta_app_unconfigured') return 'Omniras Meta-app är inte konfigurerad för den här kontrollen.'
  if (body?.reason === 'connection_unverified') return 'Projektets Facebook-anslutning kunde inte verifieras.'
  return 'Webhookstatusen kunde inte kontrolleras just nu. Försök igen.'
}

export function SettingsFacebookWebhookStatus({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function check() {
    if (working) return
    setWorking(true)
    setMessage(null)
    try {
      const params = new URLSearchParams({ project_id: projectId })
      const result = await fetch('/api/media/social-accounts/facebook-webhook-status?' + params, { cache: 'no-store' })
      const body = await result.json().catch(() => null)
      setMessage(statusMessage(result.status, body))
    } catch {
      setMessage(statusMessage(0, null))
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className={styles.verify}>
      <button
        type="button"
        className={styles.secondary}
        onClick={check}
        disabled={working}
        aria-label={'Kontrollera Facebook-webhookstatus för ' + projectName}
      >
        {working ? 'Kontrollerar …' : 'Kontrollera webhookstatus'}
      </button>
      <span className={styles.outcome} role="status">{message}</span>
    </div>
  )
}
