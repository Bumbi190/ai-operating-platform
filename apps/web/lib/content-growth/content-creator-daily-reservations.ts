/**
 * Projection of the existing project settings.family_daily_social owner plan.
 * A reservation is an approved/planned day, NOT a job or publication receipt.
 * No recurrence is created here. Never infer vacancy from a missing job,
 * a pause flag, or an expired/malformed policy.
 */
import type { CreatorWindow, CreatorCalendarPreview } from './content-creator-calendar-bridge'

type Reservation = {date:string;localTime:string;state:'reserved_policy'}
type DailyReservationResult =
  | {status:'unknown';reserved:readonly Reservation[];reason:'daily_policy_missing'|'daily_policy_invalid'}
  | {status:'known';reserved:readonly Reservation[];active:boolean;paused:boolean;fullyReserved:boolean}
const exactDate=(v:unknown):v is string=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v
const next=(d:string)=>new Date(Date.parse(d+'T12:00:00Z')+86400000).toISOString().slice(0,10)
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v)
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const pair=(v:unknown)=>Array.isArray(v)&&v.length===2&&new Set(v).size===2&&v.includes('facebook')&&v.includes('instagram')
const unknown=(reason:'daily_policy_missing'|'daily_policy_invalid'):DailyReservationResult=>({status:'unknown',reserved:[],reason})
const statusAllowed=['planned_requires_generation_and_review','manual_publication_confirmed_by_owner']
/** The requested range comes from creatorCalendarWindow, not caller dates. */
export function projectFamilyDailyReservations(raw:unknown,window:CreatorWindow):DailyReservationResult{
  if(raw==null)return unknown('daily_policy_missing')
  if(!record(raw))return unknown('daily_policy_invalid')
  const {enabled,startsOn,endsOn,timeZone,publishLocal,maxOccasionsPerLocalDay,manualPublicationCountsTowardDailyLimit,ownerPublicationHold,topicPlan,calendarProductionEvents}=raw
  if(typeof enabled!=='boolean'||!exactDate(startsOn)||!exactDate(endsOn)||startsOn>endsOn||
     (Date.parse(endsOn)-Date.parse(startsOn))/86400000>366||
     timeZone!=='Europe/Stockholm'||typeof publishLocal!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(publishLocal)||
     maxOccasionsPerLocalDay!==1||manualPublicationCountsTowardDailyLimit!==true||
     !record(ownerPublicationHold)||typeof ownerPublicationHold.paused!=='boolean'||
     !Array.isArray(topicPlan)||topicPlan.length>367||!Array.isArray(calendarProductionEvents)||calendarProductionEvents.length>367)
    return unknown('daily_policy_invalid')
  const {range}=window
  if(!exactDate(range.fromDate)||!exactDate(range.toDateExclusive)||range.timeZone!==timeZone||
      (Date.parse(range.toDateExclusive)-Date.parse(range.fromDate))/86400000!==30)return unknown('daily_policy_invalid')
  const dates=new Set<string>(),events=new Set<string>(),ids=new Set<string>()
  for(const entry of topicPlan){
    if(!record(entry)||!exactDate(entry.date)||dates.has(entry.date)||entry.publishLocal!==publishLocal||
       !pair(entry.channels)||!statusAllowed.includes(String(entry.status)))return unknown('daily_policy_invalid')
    dates.add(entry.date)
  }
  for(const entry of calendarProductionEvents){
    if(!record(entry)||!exactDate(entry.date)||events.has(entry.date)||!uuid(entry.eventId)||ids.has(entry.eventId))return unknown('daily_policy_invalid')
    events.add(entry.date);ids.add(entry.eventId)
  }
  const reserved:Reservation[]=[]
  for(let d=range.fromDate;d<range.toDateExclusive;d=next(d)){
    if(d<startsOn||d>endsOn)continue
    // Daily policy is authoritative only if both the topic and the existing
    // production-event reference are present. Missing evidence is not a gap
    // available for new content. The referenced event is not a publish receipt.
    if(!dates.has(d)||!events.has(d))return unknown('daily_policy_invalid')
    reserved.push({date:d,localTime:publishLocal,state:'reserved_policy'})
  }
  return {status:'known',reserved,active:enabled,paused:ownerPublicationHold.paused,fullyReserved:reserved.length===30}
}
/** Read-only result when ALL 30 days are already reserved in the owner plan.
 * This intentionally says nothing about whether actual calendar/queue feeds
 * are complete or whether any delivery succeeded. No approval is implied.
 */
export function dailyReservationPreview(window:CreatorWindow,reservations:Extract<DailyReservationResult,{status:'known'}>):CreatorCalendarPreview|null{
  if(!reservations.fullyReserved||reservations.reserved.length!==30)return null
  return {status:'no_proposals',range:window.range,gaps:['daily_policy_reserved'],plannedOccasions:0,
    reservedOccasions:0,preparedWeeks:0,policyReservedDays:reservations.reserved.length,
    projection:null,authorizesPublication:false,allowedSpendSek:0,requiresReview:true}
}
