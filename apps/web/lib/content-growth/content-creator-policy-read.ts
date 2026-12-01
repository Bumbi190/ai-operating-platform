import 'server-only'
import type { createClient } from '../supabase/server'
import { assertProjectAllowed } from '../atlas/isolation'
import { stockholmDate } from '../calendar/time'
import { creatorCalendarWindow, type CreatorCalendarPreview } from './content-creator-calendar-bridge'
import { projectFamilyDailyReservations, dailyReservationPreview } from './content-creator-daily-reservations'

type SessionDb = Pick<Awaited<ReturnType<typeof createClient>>, 'auth'|'from'>
// Same existing project-specific boundary as the Family weekly preparation workflow.
const FAMILY_PROJECT_ID='77cda551-57c9-4dc0-b019-1bb6438777f7'
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v)

/**
 * Operations Center policy-only panel. Never calls a service-role client,
 * external provider, schedule reader, conversation RPC or mutation.
 * The current daily policy is planning metadata, not publication evidence.
 * This is not a substitute for the evidence-bound Creator proposal reader.
 */
export async function readFamilyCreatorPolicyPreview(
  sessionDb:SessionDb,allowedProjectIds:string[],nowUtc=new Date().toISOString(),
):Promise<CreatorCalendarPreview|null>{
  if(!Array.isArray(allowedProjectIds)||!allowedProjectIds.every(uuid)||
      !assertProjectAllowed(FAMILY_PROJECT_ID,allowedProjectIds))return null
  try{
    const {data,error}=await sessionDb.auth.getUser()
    const userId=data?.user?.id
    if(error||!uuid(userId))return null
    const window=creatorCalendarWindow(stockholmDate(nowUtc),nowUtc)
    // Exact owned project, session RLS, and only the relevant policy projection.
    const row=await sessionDb.from('projects')
      .select('id,owner_id,slug,daily_policy:settings->family_daily_social')
      .eq('id',FAMILY_PROJECT_ID).eq('owner_id',userId).eq('slug','familje-stunden').maybeSingle()
    if(row.error||!row.data||row.data.id!==FAMILY_PROJECT_ID||
        row.data.owner_id!==userId||row.data.slug!=='familje-stunden')return null
    const daily=projectFamilyDailyReservations(row.data.daily_policy,window)
    const blocked=(gaps:string[],reserved?:number):CreatorCalendarPreview=>({
      status:'blocked',range:window.range,gaps,plannedOccasions:0,reservedOccasions:0,preparedWeeks:0,
      ...(reserved===undefined?{}:{policyReservedDays:reserved,policySnapshotRead:true as const}),
      projection:null,authorizesPublication:false,allowedSpendSek:0,requiresReview:true,
    })
    if(daily.status==='unknown')return blocked([daily.reason])
    const full=dailyReservationPreview(window,daily)
    const hold=(!daily.active||daily.paused)?['daily_policy_paused_or_disabled']:[]
    if(full)return {...full,policySnapshotRead:true,gaps:[...full.gaps,...hold]}
    // A partial/expired policy may not establish vacancies or propose anything.
    return blocked(['external_schedule_coverage_missing',...hold],daily.reserved.length)
  }catch{return null}
}
