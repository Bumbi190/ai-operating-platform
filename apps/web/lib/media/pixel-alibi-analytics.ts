/** Pixel Alibi Analytics: read-only provider client; no publisher credentials or routes. */
export const PIXEL_CHANNEL_ID = 'UCMwQt5LpVye6qIVo5uS-z_w'
const SCOPE = 'https://www.googleapis.com/auth/'
export const PIXEL_READ_SCOPES = [SCOPE+'youtube.readonly', SCOPE+'yt-analytics.readonly'] as const
export function readOnlyScopes(value: unknown): boolean {
  if(typeof value !== 'string') return false
  const scopes=new Set(value.trim().split(/\s+/))
  return scopes.size===PIXEL_READ_SCOPES.length && PIXEL_READ_SCOPES.every(s=>scopes.has(s))
}

type Overview = {views:number; watchMinutes:number; subscribersGained:number; subscribersLost:number; through:string}
const metrics=['views','estimatedMinutesWatched','subscribersGained','subscribersLost'] as const
const dayMs=86_400_000
const date=(v: number)=> new Date(v).toISOString().slice(0,10)
const callOpts=(token: string): RequestInit=>({method:'GET',headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8_000)})
async function read(url:URL, token:string, get:typeof fetch, failure:string): Promise<unknown> {
  try {
    const response=await get(url,callOpts(token))
    if(response.ok) return await response.json()
  } catch { /* provider bodies and credentials must never be exposed */ }
  throw new Error(failure)
}
export async function assertPixelChannel(token:string,get:typeof fetch=fetch):Promise<void> {
  const identity=new URL('https://www.googleapis.com/youtube/v3/channels')
  identity.searchParams.set('part','id')
  identity.searchParams.set('mine','true')
  const result=await read(identity,token,get,'identity_unavailable') as {items?:{id?:string}[];nextPageToken?:unknown}|null
  if(!Array.isArray(result?.items) || result.items.length!==1 || result.nextPageToken || result.items[0]?.id!==PIXEL_CHANNEL_ID) throw new Error('wrong_channel')
}
export async function fetchPixelOverview(token:string,now=new Date(),get:typeof fetch=fetch): Promise<Overview|null> {
  await assertPixelChannel(token,get)
  const report=new URL('https://youtubeanalytics.googleapis.com/v2/reports')
  const from=date(now.getTime()-28*dayMs), to=date(now.getTime()-dayMs)
  for(const [key,value] of Object.entries({ids:'channel=='+PIXEL_CHANNEL_ID,startDate:from,endDate:to,metrics:metrics.join(','),dimensions:'day',maxResults:'28'})) report.searchParams.set(key,value)
  const result=await read(report,token,get,'analytics_unavailable') as {rows?:unknown;columnHeaders?:{name?:string}[]}|null
  if(!result || (result.rows!==undefined && !Array.isArray(result.rows))) throw new Error('invalid_report')
  if(!result.rows?.length) return null
  const names=result.columnHeaders?.map(h=>h?.name)
  if(!names || new Set(names).size!==names.length) throw new Error('invalid_report')
  const columns=['day',...metrics].map(name=>names.indexOf(name))
  if(columns.some(i=>i<0) || result.rows.length>28) throw new Error('invalid_report')
  const total={views:0,watchMinutes:0,subscribersGained:0,subscribersLost:0,through:''}
  const seen=new Set<string>()
  for(const row of result.rows) {
    if(!Array.isArray(row)) throw new Error('invalid_report')
    const [day,views,minutes,gained,lost]=columns.map(i=>row[i])
    if(typeof day!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day<from || day>to || seen.has(day) ||
       [views,minutes,gained,lost].some(v=>typeof v!=='number' || !Number.isSafeInteger(v) || v<0)) throw new Error('invalid_report')
    seen.add(day)
    total.views+=views
    total.watchMinutes+=minutes
    total.subscribersGained+=gained
    total.subscribersLost+=lost
    if(day>total.through) total.through=day
  }
  return total
}
