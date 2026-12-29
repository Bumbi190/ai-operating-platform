import {cookies} from 'next/headers'
import {notFound} from 'next/navigation'
import {resolvePlatformOperator} from '@/lib/auth/platform-operator'
import {fetchPixelOverview,PIXEL_CHANNEL_ID} from '@/lib/media/pixel-alibi-analytics'
import {exchangePixelGrant} from '@/lib/media/pixel-alibi-google'
import {decodeSession,pixelOAuthConfig,PIXEL_OAUTH_ROUTE,PIXEL_GRANT_COOKIE} from '@/lib/media/pixel-alibi-session'
export const dynamic='force-dynamic'
export const runtime='nodejs'
export const metadata={title:'Pixel Alibi – YouTube-statistik',robots:{index:false,follow:false}}
const notices=new Map([
  ['wrong_channel','Fel kanal valdes. Välj Pixel Alibi i Google.'],
  ['wrong_scope','Google lämnade inte exakt de två läsrättigheterna. Ingen koppling sparades.'],
  ['state_invalid','Anslutningen hann gå ut. Börja om från den här sidan.'],
  ['denied','Ingen YouTube-anslutning sparades.'],
  ['authorization_failed','YouTube-anslutningen kunde inte verifieras.'],
  ['disconnected','Kopplingen togs bort från den här webbläsaren.'],
])
const nf=new Intl.NumberFormat('sv-SE')
export default async function PixelAlibiAnalytics({searchParams}:{searchParams?:{result?:string}}){
  const actor=await resolvePlatformOperator()
  if(!actor.ok) notFound()
  const config=pixelOAuthConfig()
  const session=config ? decodeSession(config,'grant',cookies().get(PIXEL_GRANT_COOKIE)?.value,actor.actor) : null
  let stats:Awaited<ReturnType<typeof fetchPixelOverview>>=null
  let readFailed=false
  if(config && session) {
    try {
      const grant=await exchangePixelGrant(config,{refresh:session.value})
      stats=await fetchPixelOverview(grant.accessToken)
    } catch { readFailed=true }
  }
  const notice=searchParams?.result ? notices.get(searchParams.result) : null
  return <section className="mx-auto max-w-3xl space-y-5 p-6">
    <h1 className="text-2xl font-semibold">Pixel Alibi · YouTube-statistik</h1>
    <p>Visningar, tittartid och prenumeranter för de senaste 28 avslutade dagarna. Omnira kan bara läsa.</p>
    {notice && <p role="status">{notice}</p>}
    {!config && <p>Statistikanslutningen är inte konfigurerad än.</p>}
    {config && !session && <p>Välj Pixel Alibi i Google för att läsa statistiken i den här webbläsaren.</p>}
    {readFailed && <p role="alert">YouTube-statistiken gick inte att läsa. Ladda om eller anslut igen.</p>}
    {session && !stats && !readFailed && <p>YouTube har ännu inga rapporterade värden för perioden.</p>}
    {stats && <><dl className="grid gap-3 sm:grid-cols-2">
      <div><dt>Visningar</dt><dd>{nf.format(stats.views)}</dd></div>
      <div><dt>Tittartid (minuter)</dt><dd>{nf.format(stats.watchMinutes)}</dd></div>
      <div><dt>Nya prenumeranter</dt><dd>{nf.format(stats.subscribersGained)}</dd></div>
      <div><dt>Förlorade prenumeranter</dt><dd>{nf.format(stats.subscribersLost)}</dd></div>
    </dl><p>Senaste rapporterade dag: <time dateTime={stats.through}>{stats.through}</time></p></>}
    {config && <form method="post" action={PIXEL_OAUTH_ROUTE} className="flex flex-wrap gap-3">
      {(!session || readFailed) && <button className="rounded border px-3 py-2" name="action" value="connect">{session?'Anslut på nytt':'Anslut YouTube-statistik'}</button>}
      {session && <button className="rounded border px-3 py-2" name="action" value="disconnect">Koppla från i webbläsaren</button>}
    </form>}
    <a className="underline" href={'https://studio.youtube.com/channel/'+PIXEL_CHANNEL_ID+'/analytics/tab-overview/period-default'}>Öppna YouTube Studio</a>
  </section>
}
