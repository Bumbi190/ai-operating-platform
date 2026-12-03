/**
 * Bind the existing weekly preparation and calendar projections to the offline
 * Creator advisory. Server-attested inputs only; NOT an authentication boundary.
 * Absence of a calendar entry is never proof of a free publishing slot.
 */
import type { SocialLaunchView, SocialLaunchPrincipal } from '../social-launch/types'
import type { WeeklyPlan } from '../social-launch/weekly/types'
import { parseSocialLaunchChoices } from '../social-launch/catalog'
import { buildContentCreatorAdvisory, type CreatorSource, type CreatorSlot } from './content-creator-advisory'

type Range = {fromDate:string;toDateExclusive:string;timeZone:'Europe/Stockholm'}
type Time = {kind:'timed';startUtc:string;endUtc:string|null;timeZone:'Europe/Stockholm'} |
  {kind:'all_day';startDate:string;endDateExclusive:string;timeZone:'Europe/Stockholm'}
type Source = {kind:string;projectId?:string}
type Entry = {projectId:string|null;source:Source;time:Time;pendingChange:{time:Time}|null}
type Feed = 'manual'|'social'|'workflows'|'buffer'
export type CreatorCalendar = {
  range:Range;projects:readonly {id:string}[];entries:readonly Entry[]
  availability:Partial<Record<Feed,boolean>>;truncated:Partial<Record<Feed,boolean>>
  mediaEvents?:{available:boolean;truncated:boolean;undated:readonly {source:Source}[]}
}
export type CreatorWeek = {
  project:{id:string};contextHash:string;plan:WeeklyPlan;missing:readonly string[]
  preparation:unknown;channelPlan:{revisionId:string|null;approved:boolean;choices:unknown}
}
export type CreatorEvidence = {
  projectId:string;complete:boolean;sources:readonly CreatorSource[]
  // A separate attestation from trusted server code; no request-body booleans.
  // Calendar projections alone cannot establish external automation coverage.
  scheduleCoverage:{projectId:string;fromDate:string;toDateExclusive:string;
    status:'verified'|'unknown';evidenceRefs:readonly string[]}
}
export type CreatorWindow = {range:Range;weekStarts:string[]}
const hex=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const ref=(s:unknown):s is string=>typeof s==='string'&&/^[a-zA-Z0-9._:-]{1,160}$/.test(s)
const utc=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s
const date=(s:unknown):s is string=>typeof s==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s
const day=(stamp:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp))
const minute=(stamp:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp)).replace(' ','T')
const plus=(d:string,n:number)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10)
const monday=(d:string)=>plus(d,-((new Date(d+'T12:00:00Z').getUTCDay()+6)%7))
export function creatorCalendarWindow(startDate:string,nowUtc:string):CreatorWindow {
  if(!date(startDate)||!utc(nowUtc)||startDate<day(nowUtc)||startDate>plus(day(nowUtc),336))throw Error('INVALID_WINDOW')
  const toDateExclusive=plus(startDate,30)
  const weekStarts:string[]=[]
  for(let d=monday(startDate);d<toDateExclusive;d=plus(d,7))weekStarts.push(d)
  return {range:{fromDate:startDate,toDateExclusive,timeZone:'Europe/Stockholm'},weekStarts}
}
type Projection = NonNullable<ReturnType<typeof buildContentCreatorAdvisory>>
export type CreatorCalendarPreview = {
  status:'review'|'no_proposals'|'blocked';range:Range;gaps:string[]
  plannedOccasions:number;reservedOccasions:number;preparedWeeks:number;policyReservedDays?:number;policySnapshotRead?:true
  projection:Projection|null;authorizesPublication:false;allowedSpendSek:0;requiresReview:true
}
const result=(range:Range,gaps:string[],projection:Projection|null=null,reservedOccasions=0,preparedWeeks=0,policyReservedDays=0):CreatorCalendarPreview=>({
  status:projection===null?'blocked':projection.proposals.length?'review':'no_proposals',
  range,gaps:[...new Set(gaps)],plannedOccasions:new Set(projection?.proposals.map(p=>p.proposedAtUtc)??[]).size,
  reservedOccasions,preparedWeeks,policyReservedDays,projection,authorizesPublication:false,allowedSpendSek:0,requiresReview:true,
})
const pair=['facebook','instagram'] as const
const feeds:Feed[]=['manual','social','workflows','buffer']
const kinds=['manual','social','monthly','media','workflow','buffer']
const publishing=new Set(['social','monthly','media','buffer'])
function validTime(t:Time):boolean {
  return !!t&&t.timeZone==='Europe/Stockholm'&&(t.kind==='timed'
    ?utc(t.startUtc)&&(t.endUtc===null||utc(t.endUtc)&&t.endUtc>t.startUtc)
    :t.kind==='all_day'&&date(t.startDate)&&date(t.endDateExclusive)&&t.startDate<t.endDateExclusive)
}
function collision(t:Time,stamp:string,wholeDay:boolean):boolean {
  const local=day(stamp)
  if(t.kind==='all_day')return local>=t.startDate&&local<t.endDateExclusive
  if(wholeDay){
    if(t.endUtc===null)return day(t.startUtc)===local
    return day(t.startUtc)<=local&&day(new Date(Date.parse(t.endUtc)-1).toISOString())>=local
  }
  return t.endUtc===null?t.startUtc===stamp:t.startUtc<=stamp&&t.endUtc>stamp
}
function choices(value:unknown){
  try{return parseSocialLaunchChoices(value)}catch{return null}
}
/** Pure projection, safe for local replay. Authenticated server reader must bind
 * exact owner, plan, week snapshots and coverage evidence before calling it. */
export function projectCreatorCalendar(input:{
  principal:SocialLaunchPrincipal;projectId:string;startDate:string;nowUtc:string
  channelPlan:SocialLaunchView;calendar:CreatorCalendar;weeks:readonly CreatorWeek[];evidence:CreatorEvidence;policyReservedDates?:readonly string[]
}):CreatorCalendarPreview|null {
  const p=input?.projectId
  if(!ref(p)||!Array.isArray(input.principal?.allowedProjectIds)||!input.principal.allowedProjectIds.includes(p))return null
  const {range,weekStarts}=creatorCalendarWindow(input.startDate,input.nowUtc)
  const blocked=(gap:string)=>result(range,[gap])
  const policyDates=input.policyReservedDates??[]
  if(!Array.isArray(policyDates)||policyDates.length>30||policyDates.some(d=>!date(d)||d<range.fromDate||d>=range.toDateExclusive)||new Set(policyDates).size!==policyDates.length)return blocked('daily_policy_invalid')
  const policyReserved=new Set(policyDates)
  const plan=input.channelPlan,rev=plan?.currentRevision,decision=plan?.decision
  if(plan?.project?.id!==p)return blocked('project_scope_mismatch')
  if(!rev||!decision||!ref(rev.id)||!hex(rev.sha256)||decision.decision!=='approve'||
      decision.revisionId!==rev.id||decision.sha256!==rev.sha256)return blocked('channel_plan_unapproved')
  const c=choices(rev.choices)
  if(!c||!pair.every(ch=>c.some(x=>x.channel===ch&&x.format==='image'&&x.cadence!=='manual')))return blocked('weekly_channel_plan_incompatible')
  const evidence=input.evidence,coverage=evidence?.scheduleCoverage
  if(evidence?.projectId!==p||coverage?.projectId!==p)return blocked('project_scope_mismatch')
  if(coverage.status!=='verified'||coverage.fromDate!==range.fromDate||coverage.toDateExclusive!==range.toDateExclusive||
      !Array.isArray(coverage.evidenceRefs)||!coverage.evidenceRefs.length||coverage.evidenceRefs.length>40||
      !coverage.evidenceRefs.every(ref))return blocked('external_schedule_coverage_missing')
  if(evidence.complete!==true||!Array.isArray(evidence.sources)||evidence.sources.length>200)return blocked('source_snapshot_incomplete')
  if(evidence.sources.some(s=>!s||s.projectId!==p))return blocked('project_scope_mismatch')
  const cal=input.calendar
  if(!cal||cal.range?.fromDate!==range.fromDate||cal.range?.toDateExclusive!==range.toDateExclusive||
     cal.range?.timeZone!==range.timeZone||!Array.isArray(cal.projects)||!cal.projects.some(x=>x.id===p)||
     !Array.isArray(cal.entries)||cal.entries.length>2000||
     !feeds.every(f=>cal.availability?.[f]===true&&cal.truncated?.[f]===false)||
     cal.mediaEvents?.available!==true||cal.mediaEvents.truncated!==false||
     !Array.isArray(cal.mediaEvents.undated))return blocked('calendar_incomplete')
  if(cal.mediaEvents.undated.some(x=>x.source?.projectId===p))return blocked('undated_media_review')
  const own:Entry[]=[]
  for(const e of cal.entries){
    if(!e||!e.source)return blocked('calendar_incomplete')
    if(e.source.projectId===p&&e.projectId!==p)return blocked('project_scope_mismatch')
    if(e.projectId!==p)continue
    if(!kinds.includes(e.source.kind)||(e.source.kind!=='manual'&&e.source.projectId!==p)||
       !validTime(e.time)||(e.pendingChange!==null&&(!e.pendingChange||!validTime(e.pendingChange.time))))return blocked('calendar_incomplete')
    own.push(e)
  }
  if(!Array.isArray(input.weeks)||input.weeks.length!==weekStarts.length)return blocked('week_context_incomplete')
  const weekMap=new Map(input.weeks.map(w=>[w?.plan?.weekStart,w]))
  if(weekMap.size!==weekStarts.length||!weekStarts.every(d=>weekMap.has(d)))return blocked('week_context_incomplete')
  const hashes=new Set<string>(),slots:CreatorSlot[]=[],seen=new Set<string>(),gaps:string[]=[]
  let reserved=0,prepared=0
  for(const start of weekStarts){
    const w=weekMap.get(start)!
    if(w.project?.id!==p)return blocked('project_scope_mismatch')
    if(!hex(w.contextHash))return blocked('week_context_incomplete')
    hashes.add(w.contextHash)
    const wc=choices(w.channelPlan?.choices)
    if(w.channelPlan?.revisionId!==rev.id||w.channelPlan.approved!==true||!wc||
       JSON.stringify(wc)!==JSON.stringify(c))return blocked('channel_plan_changed')
    if(w.plan.weekEndExclusive!==plus(start,7)||!Array.isArray(w.plan.slots)||w.plan.slots.length>3||
       !Array.isArray(w.plan.existing)||w.plan.existing.length>100||!Array.isArray(w.missing)||
       !Array.isArray(w.plan.missing))return blocked('week_context_incomplete')
    if(w.preparation!=null){prepared++;gaps.push('week_already_prepared');continue}
    const missing=[...w.missing,...w.plan.missing]
    if(missing.some(x=>typeof x!=='string'))return blocked('week_context_incomplete')
    if(missing.some(x=>!x.startsWith('ordinary_slots_unavailable:'))){
      gaps.push('weekly_review_required');continue
    }
    const occupiedDates=new Set<string>()
    for(const o of w.plan.existing){
      if(!o||!utc(o.scheduledAt)||!['ordinary','month_release'].includes(o.kind))return blocked('week_context_incomplete')
      const d=day(o.scheduledAt)
      if(d<start||d>=plus(start,7))return blocked('week_context_incomplete')
      occupiedDates.add(d)
    }
    for(const s of w.plan.slots){
      if(!s||!utc(s.scheduledAt)||!['ordinary','month_release'].includes(s.kind)||minute(s.scheduledAt)!==s.localMinute||
         s.key!==s.localMinute+':'+s.kind||seen.has(s.key))return blocked('week_context_incomplete')
      seen.add(s.key)
      const d=day(s.scheduledAt)
      if(d<start||d>=plus(start,7))return blocked('week_context_incomplete')
      if(s.kind!=='ordinary'||s.releaseMonth!==null||d<range.fromDate||d>=range.toDateExclusive||s.scheduledAt<=input.nowUtc)continue
      if(policyReserved.has(d)){gaps.push('daily_policy_reserved');continue}
      if(occupiedDates.has(d)||own.some(e=>collision(e.time,s.scheduledAt,publishing.has(e.source.kind))||
           (e.pendingChange!==null&&collision(e.pendingChange.time,s.scheduledAt,publishing.has(e.source.kind))))){
        reserved++;gaps.push('calendar_occasion_reserved');continue
      }
      // The weekly workflow is paired image preparation only. Never invent
      // video, carousel, LinkedIn, daily cadence or new publication times.
      for(const channel of pair)slots.push({id:s.key+':'+channel,projectId:p,channel,
        format:'image',creative:'standard',atUtc:s.scheduledAt,status:'available'})
    }
  }
  if(hashes.size!==1)return blocked('week_context_changed')
  // An old approval for a post is not a reuse grant. Only independently
  // admitted owned images with explicit permission for BOTH channels qualify.
  const sources=evidence.sources.filter(s=>s.kind==='asset'&&s.approval==='approved'&&Array.isArray(s.allowedChannels)&&pair.every(ch=>s.allowedChannels.includes(ch)))
  if(!sources.length&&slots.length)gaps.push('approved_paired_asset_missing')
  let projection:Projection|null
  try{
    projection=buildContentCreatorAdvisory({projectId:p,allowedProjectIds:[p],planRevisionId:rev.id,
      snapshotComplete:true,planApproved:true,nowUtc:input.nowUtc,startDate:range.fromDate,choices:c,slots,sources})
  }catch{return blocked('source_or_slot_invalid')}
  if(!projection)return blocked('project_scope_mismatch')
  const groups=new Map<string,typeof projection.proposals>()
  for(const item of projection.proposals)groups.set(item.proposedAtUtc,[...(groups.get(item.proposedAtUtc)??[]),item])
  if([...groups.values()].some(items=>items.length!==2||items[0].sourceId!==items[1].sourceId||
     !pair.every(ch=>items.some(i=>i.channel===ch))))return blocked('paired_proposal_incomplete')
  if(projection.gaps.length)gaps.push('source_or_slot_review')
  return result(range,gaps,projection,reserved,prepared,policyReserved.size)
}
