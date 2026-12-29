import Link from 'next/link'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { isPlatformOperatorEmail } from '@/lib/auth/platform-operator'

export default async function OmniraOfficePage() {
  let canViewResearch = false
  try {
    const db = await createClient()
    const { data: { user }, error } = await db.auth.getUser()
    canViewResearch = !error && !!user && isPlatformOperatorEmail(user.email)
  } catch { /* Fail closed for the optional research link; Office remains available. */ }
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 text-white sm:px-8">
      <Link href="/atlas" className="inline-flex items-center gap-2 text-sm text-cyan-200">
        <ArrowLeft size={16} aria-hidden="true" /> Tillbaka till Atlas
      </Link>
      <h1 className="mt-9 text-3xl font-semibold tracking-tight sm:text-4xl">Omnira Office</h1>
      <p id="current-office-help" className="mt-3 text-slate-300">
        Besök Nova och Pling i Unreal-kontoret på Hultgren. Öppna länken på den datorn och välj Öppna om webbläsaren frågar.
      </p>
      <a href="omnira-office-current://open" aria-describedby="current-office-help"
        className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-600/25 px-4 py-2 font-medium text-cyan-100">
        Öppna Unreal-kontoret <ExternalLink size={17} aria-hidden="true" />
      </a>
      {canViewResearch && <section className="mt-8 rounded-xl border border-white/10 bg-slate-900/60 p-4"><h2 className="font-semibold">Crypto Lab</h2><p className="mt-1 text-sm text-slate-300">Följ dina separata forskningsportföljer, paper trades och senaste verifierade rapport.</p><Link href="/crypto-lab/research" className="mt-3 inline-flex text-cyan-200 underline">Öppna forskningsportföljer</Link></section>}
      <details className="mt-10 text-sm text-slate-300">
        <summary className="cursor-pointer text-cyan-200">Äldre kontorsmiljöer</summary>
        <ul className="mt-3 space-y-3">
          <li><a href="omnira-office://visit" aria-describedby="office-visit-help" className="underline">Öppna tidigare Office med agentanslutning</a>
            <p id="office-visit-help" className="mt-1">Välj figur, projekt och agent och sedan ”Anslut för kontorsbesöket”. När anslutningen är bekräftad kan du stänga sidan. Besöket avslutas när Office stängs, senast efter fyra timmar.</p>
          </li>
          <li><a href="omnira-office://open" className="underline">Öppna tidigare Office utan agentanslutning</a></li>
          <li><a href="http://127.0.0.1:4180/atlas/campus-preview" className="underline">Öppna klassiska HQ på den lokala webbservern</a></li>
        </ul>
      </details>
    </main>
  )
}
