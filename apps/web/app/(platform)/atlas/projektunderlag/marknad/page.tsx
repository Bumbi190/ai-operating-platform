import { PublicSearch } from './PublicSearch'
import { notFound } from 'next/navigation'
import { ArrowLeft, AudioLines, RefreshCw } from 'lucide-react'
import { liveCarMarket } from '@/lib/atlas/voice-pilot/live-owner-data'
import { readCryptoQuote } from '@/lib/atlas/voice-pilot/live-crypto-quote'
import { runtimeAssistantConfig } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-free.mjs'
import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Marknad · Atlas Live', robots: { index: false, follow: false } }

const path = '/atlas/projektunderlag'
const assets = ['BTC', 'ETH', 'SOL', 'XRP']
const currencies = ['USD', 'EUR', 'USDT']
const link = 'inline-flex items-center gap-2 text-sm text-cyan-200 hover:underline underline-offset-4'
const card = 'flex min-w-0 flex-col gap-4 rounded-2xl border border-sky-200/20 bg-slate-950/60 p-5 sm:p-6'
const clock = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Europe/Stockholm',
})
const timestamp = (iso: string) => <time dateTime={iso}>{clock.format(new Date(iso))}</time>
const marketUrl = (asset: string, currency: string) =>
  path + '/marknad?asset=' + asset + '&currency=' + currency

function Choices({
  selected,
  options,
  href,
  label,
}: {
  selected: string
  options: string[]
  href: (value: string) => string
  label: string
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {options.map((value) => (
        <a
          key={value}
          href={href(value)}
          aria-current={value === selected ? 'true' : undefined}
          className={
            'rounded-lg border px-3 py-2 text-sm font-medium ' +
            (value === selected
              ? 'border-cyan-200 bg-cyan-200 text-slate-950'
              : 'border-sky-200/25 text-cyan-100 hover:bg-sky-100/10')
          }
        >
          {value}
        </a>
      ))}
    </nav>
  )
}

function Figures({ rows }: { rows: [string, number | null][] }) {
  return (
    <dl className="divide-y divide-sky-100/10 text-sm">
      {rows.map(([label, count]) => (
        <div key={label} className="flex items-baseline justify-between gap-3 py-2">
          <dt className="text-slate-300">{label}</dt>
          <dd className="font-semibold tabular-nums">{count?.toLocaleString('sv-SE') ?? 'Okänt'}</dd>
        </div>
      ))}
    </dl>
  )
}

export default async function Market({
  searchParams,
}: {
  searchParams?: { asset?: string | string[]; currency?: string | string[] }
}) {
  const config = runtimeAssistantConfig(process.env)
  if (!config?.owner || !(await resolveOwnerGeminiPreview(config.owner))) notFound()
  const asset = searchParams?.asset ?? 'BTC'
  const currency = searchParams?.currency ?? 'USD'
  if (
    typeof asset !== 'string' ||
    !assets.includes(asset) ||
    typeof currency !== 'string' ||
    !currencies.includes(currency)
  )
    notFound()

  const signal = AbortSignal.timeout(12500)
  const [quote, market] = await Promise.all([
    readCryptoQuote(asset, currency, signal).catch(() => null),
    liveCarMarket(config.owner, signal).catch(() => null),
  ])
  const { inventory, dealers } = market ?? {}
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 text-slate-100 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a className={link} href={path}>
          <ArrowLeft size={16} aria-hidden />
          Projektunderlag
        </a>
        <a className={link} href={marketUrl(asset, currency)}>
          <RefreshCw size={16} aria-hidden />
          Hämta igen
        </a>
      </div>
      <header className="space-y-3">
        <p className="flex items-center gap-2 text-sm font-medium text-cyan-200">
          <AudioLines size={18} aria-hidden />
          Atlas Live
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-white">Marknad</h1>
        <p className="text-slate-300">
          Uppgifterna hämtas när du öppnar sidan eller väljer ett nytt par. Alla tider visas i svensk tid.
        </p>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className={card}>
          <h2 className="text-xl font-semibold text-white">Kryptokurs</h2>
          <Choices
            label="Kryptotillgång"
            options={assets}
            selected={asset}
            href={(a) => marketUrl(a, currency)}
          />
          <Choices
            label="Pris i"
            options={currencies}
            selected={currency}
            href={(c) => marketUrl(asset, c)}
          />
          {quote ? (
            <div className="space-y-2 border-t border-sky-100/15 pt-4">
              <p className="text-sm text-cyan-200">
                {quote.symbol} · {quote.source}
              </p>
              <p className="break-words text-3xl font-semibold tabular-nums">
                {quote.price.toLocaleString('sv-SE', { maximumFractionDigits: 12 })} {quote.currency}
              </p>
              <p className="text-sm text-slate-300">Senaste avslut · {timestamp(quote.timestamp)}</p>
              {(quote.stale || Date.now() - Date.parse(quote.timestamp) > 60_000) && (
                <p className="text-sm text-amber-200">
                  Avslutet var äldre än en minut när uppgifterna hämtades.
                </p>
              )}
            </div>
          ) : (
            <p role="status" className="text-amber-200">
              Ingen aktuell kurs kunde bekräftas för {asset}/{currency}.
            </p>
          )}
          <p className="text-sm text-slate-300">
            Priset gäller en genomförd affär på Kraken. Du kan inte lägga order här.
          </p>
        </section>
        <section className={card}>
          <h2 className="text-xl font-semibold text-white">Handlarbörsen</h2>
          {inventory ? (
            <div className="space-y-2">
              <p className="text-sm text-cyan-200">Fordonsmarknad · {timestamp(inventory.observedAt)}</p>
              <Figures
                rows={[
                  ['Publicerade fordon', inventory.activeVehicles],
                  ['Reserverade fordon', inventory.reservedVehicles],
                  ['Nya fordon senaste dygnet', inventory.newVehicles24h],
                  ['Bud senaste dygnet', inventory.bids24h],
                  ['Slutförda affärer senaste dygnet', inventory.deals24h],
                ]}
              />
              <p className="text-sm text-slate-300">
                Källan utesluter bara testbolag i karantän. Andra testbolag och interna bolag kan ingå.
              </p>
            </div>
          ) : (
            <p className="text-sm text-amber-200">
              Aktuella uppgifter om fordon, bud och affärer kunde inte verifieras.
            </p>
          )}
          {dealers ? (
            <div className="space-y-2 border-t border-sky-100/15 pt-4">
              <p className="text-sm text-cyan-200">Externa bilhandlare · {timestamp(dealers.observedAt)}</p>
              <Figures
                rows={[
                  ['Registrerade', dealers.registered],
                  ['Varav verifierade', dealers.verified],
                ]}
              />
              <p className="text-sm text-slate-300">
                Testbolag, interna bolag och {dealers.unclassified} oklassificerade bolag är undantagna från
                handlarantalet.
              </p>
            </div>
          ) : (
            <p className="text-sm text-amber-200">Antalet externa bilhandlare kunde inte verifieras.</p>
          )}
        </section>
      </div>
      <PublicSearch />
    </div>
  )
}
