import 'server-only'
import { projectFamilyDailyReservations, dailyReservationPreview } from './content-creator-daily-reservations'
import type { CalendarReadDeps } from '../calendar/types'
import { readCalendarWeek } from '../calendar/read'
import { readSocialLaunchPlan } from '../social-launch/store'
import { getWeeklyContext } from '../social-launch/weekly/service'
import { creatorCalendarWindow, projectCreatorCalendar, type CreatorCalendarPreview, type CreatorEvidence, type CreatorWindow } from './content-creator-calendar-bridge'

type Request = {projectId:string;conversationId:string;startDate:string}
type ReadResult =
  | {status:'denied'|'unsupported'|'unavailable'|'invalid_request'|'needs_evidence'|'plan_review'|'daily_policy_review';preview:null}
  | {status:'ok';preview:CreatorCalendarPreview}
export type CreatorEvidenceReader = (scope:{
  projectId:string;userId:string;conversationId:string;window:CreatorWindow
})=>Promise<CreatorEvidence|null>
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(s)
const failure=(status:Exclude<ReadResult['status'],'ok'>):ReadResult=>({status,preview:null})
/**
 * Unmounted server-side integration candidate. Authenticated owner and exact
 * project must be resolved from the request session before any context reads.
 * The evidence reader is trusted server code, NOT user/body/LLM input. No
 * evidence loader has yet been admitted for production schedule coverage.
 * Uses existing read paths only; no draft writes, jobs, publication or spend.
 */
export async function readCreatorCalendarPreview(
  deps:CalendarReadDeps,input:Request,readEvidence:CreatorEvidenceReader|null,
  nowUtc=new Date().toISOString(),
):Promise<ReadResult>{
  if(!input||!uuid(input.projectId)||!uuid(input.conversationId))return failure('invalid_request')
  let window:CreatorWindow
  try{window=creatorCalendarWindow(input.startDate,nowUtc)}catch{return failure('invalid_request')}
  try{
    const {data,error}=await deps.sessionDb.auth.getUser()
    const userId=data?.user?.id
    if(error||!uuid(userId))return failure('denied')
    const row=await deps.sessionDb.from('projects').select('id,slug,daily_policy:settings->family_daily_social').eq('id',input.projectId).eq('owner_id',userId).maybeSingle()
    if(row.error)return failure('unavailable')
    if(!row.data||row.data.id!==input.projectId)return failure('denied')
    // The existing weekly reader is a Family-only image-pair workflow.
    if(row.data.slug!=='familje-stunden')return failure('unsupported')
    const principal={userId,allowedProjectIds:[input.projectId]}
    // Existing RPC also verifies ownership and supplied conversation.
    const plan=await readSocialLaunchPlan(deps.adminDb,principal,{projectId:input.projectId,conversationId:input.conversationId})
    if(plan.project?.id!==input.projectId)return failure('denied')
    const daily=projectFamilyDailyReservations(row.data.daily_policy,window)
    if(daily.status==='unknown')return failure('daily_policy_review')
    const reservedPreview=dailyReservationPreview(window,daily)
    if(reservedPreview)return {status:'ok',preview:reservedPreview}
    const revision=plan.currentRevision,decision=plan.decision
    if(!revision||!decision||decision.decision!=='approve'||decision.revisionId!==revision.id||decision.sha256!==revision.sha256)return failure('plan_review')
    if(!readEvidence)return failure('needs_evidence')
    const evidence=await readEvidence({projectId:input.projectId,userId,conversationId:input.conversationId,window})
    if(!evidence||evidence.projectId!==input.projectId||evidence.complete!==true||
       evidence.scheduleCoverage?.projectId!==input.projectId||
       evidence.scheduleCoverage.status!=='verified'||
       evidence.scheduleCoverage.fromDate!==window.range.fromDate||
       evidence.scheduleCoverage.toDateExclusive!==window.range.toDateExclusive||
       !Array.isArray(evidence.scheduleCoverage.evidenceRefs)||!evidence.scheduleCoverage.evidenceRefs.length)return failure('needs_evidence')
    const [calendar,...weeks]=await Promise.all([
      readCalendarWeek(deps,{...principal,projectScopeAvailable:true},window.range),
      ...window.weekStarts.map(weekStart=>getWeeklyContext(deps.adminDb,principal,{
        projectId:input.projectId,conversationId:input.conversationId,weekStart
      },nowUtc)),
    ] as const)
    const preview=projectCreatorCalendar({principal,projectId:input.projectId,startDate:input.startDate,
      nowUtc,channelPlan:plan,calendar,weeks,evidence,policyReservedDates:daily.reserved.map(d=>d.date)})
    return preview?{status:'ok',preview}:failure('denied')
  }catch{return failure('unavailable')}
}
