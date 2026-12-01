import { describe,it,expect,vi,beforeEach,afterEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import * as React from 'react'
import { readFamilyCreatorPolicyPreview } from '@/lib/content-growth/content-creator-policy-read'
import { presentCreatorCalendarPreview } from '@/lib/content-growth/content-creator-presentation'
import AtlasOperations from '../../app/(platform)/atlas/operations/page'

const mock=vi.hoisted(()=>({
  session:null as any,allowed:[] as string[],admin:{tag:'existing-admin'},
  load:vi.fn(),insights:vi.fn(),redirect:vi.fn((path:string)=>{throw Error('REDIRECT:'+path)}),
}))
vi.mock('@/lib/supabase/server',()=>({createClient:async()=>mock.session}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>mock.admin}))
vi.mock('@/lib/atlas/isolation',async importOriginal=>{
  const actual=await importOriginal<typeof import('@/lib/atlas/isolation')>()
  return {...actual,getAllowedProjectIds:async()=>mock.allowed}
})
vi.mock('@/lib/atlas/operations',()=>({getOperations:mock.load}))
vi.mock('@/lib/content-growth/instagram-read',()=>({readInstagramGrowthPanels:mock.insights}))
vi.mock('next/navigation',()=>({redirect:mock.redirect}))
vi.mock('@/components/platform/os',async()=>{
  const React=await import('react')
  return {OSPage:({children}:any)=>React.createElement('main',null,children),
    OSLayer:({children}:any)=>React.createElement('section',null,children)}
})
vi.mock('../../app/(platform)/atlas/activity/LiveRefresh',()=>({LiveRefresh:()=>null}))
vi.mock('../../app/(platform)/atlas/operations/InstagramGrowthCard',()=>({InstagramGrowthCard:()=>null}))

const projectId='77cda551-57c9-4dc0-b019-1bb6438777f7'
const owner='51000000-0000-4000-8000-000000000001'
const other='51000000-0000-4000-8000-000000000002'
const now='2026-11-30T23:15:00.000Z' // Stockholm Dec 1
function policy(){
  const topicPlan=[],calendarProductionEvents=[]
  for(let i=1;i<=31;i++){
    const date='2026-12-'+String(i).padStart(2,'0')
    topicPlan.push({date,publishLocal:'20:30',channels:['facebook','instagram'],status:'planned_requires_generation_and_review',privateNote:'DO_NOT_RENDER'})
    calendarProductionEvents.push({date,eventId:'51000000-0000-4000-8000-'+String(i).padStart(12,'0')})
  }
  return {enabled:true,startsOn:'2026-12-01',endsOn:'2026-12-31',timeZone:'Europe/Stockholm',
    publishLocal:'20:30',maxOccasionsPerLocalDay:1,manualPublicationCountsTowardDailyLimit:true,
    ownerPublicationHold:{paused:false},topicPlan,calendarProductionEvents}
}
function fixture(){
  const f={userId:owner as string|null,authError:null as unknown,row:{id:projectId,owner_id:owner,slug:'familje-stunden',daily_policy:policy()} as any,
    rowError:null as unknown,calls:[] as unknown[][]}
  const chain={
    select(value:string){f.calls.push(['select',value]);return chain},
    eq(key:string,value:string){f.calls.push(['eq',key,value]);return chain},
    async maybeSingle(){f.calls.push(['maybeSingle']);return {data:f.row,error:f.rowError}},
  }
  const sessionDb={
    auth:{async getUser(){f.calls.push(['auth']);return {data:{user:f.userId?{id:f.userId}:null},error:f.authError}}},
    from(table:string){f.calls.push(['from',table]);if(table!=='projects')throw Error('unexpected table');return chain},
    rpc(){throw Error('RPC must not be used by policy panel')},
  }
  return Object.assign(f,{sessionDb})
}
async function read(f:ReturnType<typeof fixture>,allowed=[projectId],stamp=now){
  return readFamilyCreatorPolicyPreview(f.sessionDb as any,allowed,stamp)
}
beforeEach(()=>{
  vi.stubGlobal('React',React)
  vi.clearAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(now))
  mock.allowed=[projectId]
  mock.load.mockResolvedValue({
    prompt:{failed24h:0,publishedToday:0,waitingRender:0,rendering:0,waitingPublish:0,archived:0,retrying:0,pipelineErrors:0,views:{instagram:0,youtube:0,facebook:0},latestPublished:null},
    familje:{failed24h:0,activeSubscribers:null,mrrSek:null,newSubscribers:null,trialing:null,churnRatePct:null,leads:0},
    gainpilot:{failed24h:0,betaUsers:null,activeUsers:null,leads:0},
    system:{costTodaySek:0,costMonthSek:0,activeWorkflows:0,stuckWorkflows:0,failedWorkflows:0,lastError:null},tokens:[],heartbeat:[],
  })
  mock.insights.mockResolvedValue({})
})
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})

describe('owner-scoped Creator policy read',()=>{
  it('only reads the exact owned Family policy via session, never RPC or provider',async()=>{
    const f=fixture(),p=await read(f)
    expect(p).toMatchObject({status:'no_proposals',range:{fromDate:'2026-12-01',toDateExclusive:'2026-12-31',timeZone:'Europe/Stockholm'},policyReservedDays:30,policySnapshotRead:true,projection:null,authorizesPublication:false,allowedSpendSek:0,plannedOccasions:0})
    expect(f.calls).toEqual([['auth'],['from','projects'],['select','id,owner_id,slug,daily_policy:settings->family_daily_social'],['eq','id',projectId],['eq','owner_id',owner],['eq','slug','familje-stunden'],['maybeSingle']])
    expect(presentCreatorCalendarPreview(p!).counts).toEqual({occasions:0,reserved:null,prepared:null,policyReserved:30})
    expect(JSON.stringify(p)).not.toContain('DO_NOT_RENDER')
  })
  it('rejects empty, foreign and malformed scope before any read',async()=>{
    for(const ids of [[],[other],[projectId,'broken']]){
      const f=fixture();expect(await read(f,ids)).toBeNull();expect(f.calls).toEqual([])
    }
  })
  it('denies absent or failed authentication before querying the project',async()=>{
    const f=fixture();f.userId=null;expect(await read(f)).toBeNull();expect(f.calls).toEqual([['auth']])
    const g=fixture();g.authError=new Error('auth');expect(await read(g)).toBeNull();expect(g.calls).toEqual([['auth']])
  })
  it('rechecks returned owner, exact id and slug rather than trusting an allow-list',async()=>{
    for(const change of [{owner_id:other},{id:other},{slug:'handlarborsen'}]){
      const f=fixture();Object.assign(f.row,change);expect(await read(f)).toBeNull()
    }
    const f=fixture();f.row=null;expect(await read(f)).toBeNull()
  })
  it('handles database failure without fabricated counts or cross-project leakage',async()=>{
    const f=fixture();f.rowError=new Error('unavailable');expect(await read(f)).toBeNull()
    const g=fixture();g.sessionDb.from=()=>{throw Error('unavailable')};expect(await read(g)).toBeNull()
  })
  it('shows missing or malformed policy as blocked and unverified counts',async()=>{
    for(const value of [null,{enabled:true}]){
      const f=fixture();f.row.daily_policy=value
      const p=await read(f);expect(p?.status).toBe('blocked')
      expect(p?.gaps).toContain(value===null?'daily_policy_missing':'daily_policy_invalid')
      expect(presentCreatorCalendarPreview(p!).counts.policyReserved).toBeNull()
      expect(p?.projection).toBeNull()
    }
  })
  it('reserves partial policy days but never treats remaining dates as vacancies',async()=>{
    const p=await read(fixture(),[projectId],'2026-12-20T12:00:00.000Z')
    expect(p).toMatchObject({status:'blocked',policyReservedDays:12,plannedOccasions:0,projection:null,authorizesPublication:false})
    expect(p?.gaps).toContain('external_schedule_coverage_missing')
    expect(presentCreatorCalendarPreview(p!).counts.policyReserved).toBe(12)
  })
  it('an expired policy cannot open new slots',async()=>{
    const p=await read(fixture(),[projectId],'2027-01-01T12:00:00.000Z')
    expect(p).toMatchObject({status:'blocked',policyReservedDays:0,plannedOccasions:0,projection:null,authorizesPublication:false})
    expect(presentCreatorCalendarPreview(p!).counts.policyReserved).toBe(0)
  })
  it('paused or disabled plans remain reserved and visibly marked',async()=>{
    for(const change of [{enabled:false},{ownerPublicationHold:{paused:true}}]){
      const f=fixture();Object.assign(f.row.daily_policy,change);const p=await read(f)
      expect(p?.policyReservedDays).toBe(30);expect(p?.gaps).toContain('daily_policy_paused_or_disabled')
      expect(presentCreatorCalendarPreview(p!).gaps.join(' ')).toContain('pausad eller inaktiv')
    }
  })
  it('rejects an invalid clock without reading policy',async()=>{
    const f=fixture();expect(await read(f,[projectId],'bad-clock')).toBeNull();expect(f.calls).toEqual([['auth']])
  })
})
describe('actual Operations Center server page mount',()=>{
  it('renders actual Growth and Creator cards for the authenticated owner',async()=>{
    const f=fixture();mock.session=f.sessionDb
    const html=renderToStaticMarkup(await AtlasOperations())
    expect(html).toContain('Content Creator – 30-dagarsplan')
    expect(html).toContain('Perioden är redan reserverad')
    expect(html).toContain('30</dd>')
    expect(html).toContain('Streck betyder ej kontrollerat')
    expect(html).not.toContain('DO_NOT_RENDER')
    expect(html).not.toContain(owner)
    expect(html).not.toContain('Visa innehållsförslag')
    expect(mock.load).toHaveBeenCalledWith(mock.admin,[projectId])
    expect(mock.insights).toHaveBeenCalledWith(mock.admin,[projectId])
    expect(f.calls.filter(c=>c[0]==='from')).toEqual([['from','projects']])
  })
  it('does not render a Creator panel for another project owner',async()=>{
    const f=fixture();mock.session=f.sessionDb;mock.allowed=[other]
    const html=renderToStaticMarkup(await AtlasOperations())
    expect(html).not.toContain('Content Creator – 30-dagarsplan')
    expect(f.calls).toEqual([['auth']])
  })
  it('redirects an anonymous page request before reading the panel',async()=>{
    const f=fixture();f.userId=null;mock.session=f.sessionDb
    await expect(AtlasOperations()).rejects.toThrow('REDIRECT:/login')
    expect(f.calls).toEqual([['auth']]);expect(mock.load).not.toHaveBeenCalled()
  })
  it('keeps Operations Center available when Creator data is unavailable',async()=>{
    const f=fixture();f.rowError=new Error('unavailable');mock.session=f.sessionDb
    const html=renderToStaticMarkup(await AtlasOperations())
    expect(html).toContain('Operations Center')
    expect(html).not.toContain('Content Creator – 30-dagarsplan')
  })
})
