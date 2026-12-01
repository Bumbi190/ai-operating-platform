/**
 * Offline editorial advisory for the existing Growth Engine.
 * No database, provider, model, scheduler, or publication side effects.
 * Caller must independently authorize project, plan, slot and source snapshots.
 */
export const CREATOR_ADVISORY_VERSION = 'growth-content-creator-v1' as const
import { SOCIAL_LAUNCH_CHANNELS } from '../social-launch/catalog'
import type { SocialLaunchChannelId as Channel, SocialLaunchFormat as Format, SocialLaunchChoice } from '../social-launch/types'

type Creative = 'standard'|'reel'|'carousel'
export type CreatorChannelChoice = Pick<SocialLaunchChoice,'channel'|'format'|'cadence'>
export type CreatorSlot = {
  id:string; projectId:string; channel:Channel; format:Format; creative:Creative
  atUtc:string; status:'available'|'reserved'
}
export type CreatorSource = {
  id:string; projectId:string; topic:string; kind:'asset'|'fact'|'brand_canon'|'trend'
  approval:'approved'|'review'; evidenceRefs:readonly string[]
  allowedChannels:readonly Channel[]; validUntilUtc:string|null
}
export type CreatorInput = {
  projectId:string; allowedProjectIds:readonly string[]; planRevisionId:string
  snapshotComplete:boolean; planApproved:boolean; nowUtc:string; startDate:string
  choices:readonly CreatorChannelChoice[]; slots:readonly CreatorSlot[]; sources:readonly CreatorSource[]
}
const token=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,160}$/.test(v)
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v
const day=(v:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v))
const addDays=(v:string,n:number)=>new Date(Date.parse(v+'T12:00:00Z')+n*86400000).toISOString().slice(0,10)
const validDate=(v:unknown):v is string=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&addDays(v,0)===v
const supported=(c:unknown,f:unknown)=>SOCIAL_LAUNCH_CHANNELS.some(x=>x.id===c&&x.formats.includes(f as Format))
const isChannel=(c:unknown):c is Channel=>SOCIAL_LAUNCH_CHANNELS.some(x=>x.id===c)
export function creatorFormatGuidance(creative:Creative,channel:Channel):readonly string[]{
  const common=[
    'Use only project-approved facts, assets, brand rules and CTA; do not invent claims, offers, sources, URLs or engagement.',
    'Write a distinct channel-native opening, useful body and at most one approved CTA. Reuse the source, not a verbatim caption.',
    'Use relevant keywords and only project-appropriate hashtags; never promise virality.',
  ]
  if(creative==='reel')return [...common,'First three seconds: concrete hook and visible action; align every scene, voice and on-screen line with the verified source.']
  if(creative==='carousel')return [...common,'Plan a readable 5–10-slide editorial preview: hook, practical insights, verified examples, useful conclusion. Generic carousel transport is not authorized.']
  return [...common,channel==='linkedin'?'Lead with a practical business insight and evidence, not consumer-style clickbait.':'Adapt wording and length to the selected channel and approved audience.']
}
export function buildContentCreatorAdvisory(input:CreatorInput){
  // Scope denial precedes payload inspection; caller-supplied scope is not authentication.
  if(!input||!token(input.projectId)||!Array.isArray(input.allowedProjectIds)||!input.allowedProjectIds.includes(input.projectId))return null
  const p=input.projectId
  if(!token(input.planRevisionId)||!timestamp(input.nowUtc)||!validDate(input.startDate)||input.startDate<day(input.nowUtc)||input.startDate>addDays(day(input.nowUtc),336))throw Error('INVALID_WINDOW')
  const end=addDays(input.startDate,30)
  const base={version:CREATOR_ADVISORY_VERSION,projectId:p,planRevisionId:input.planRevisionId,fromDate:input.startDate,toDateExclusive:end,timeZone:'Europe/Stockholm' as const,mode:'offline_advisory' as const,authorizesPublication:false as const,allowedSpendSek:0 as const,requiresReview:true as const}
  const gaps:string[]=[]
  const proposals:{slotId:string;proposedAtUtc:string;localDate:string;sourceId:string;topic:string;sourceKind:CreatorSource['kind'];evidenceRefs:string[];reuseGroup:string;channel:Channel;format:Format;creative:Creative;delivery:'draft_only'|'carousel_preview_only';guidance:readonly string[]}[]=[]
  if(input.snapshotComplete!==true||input.planApproved!==true)return {...base,proposals,gaps:['calendar_or_plan_unverified']}
  if(!Array.isArray(input.choices)||input.choices.length>6||!Array.isArray(input.slots)||input.slots.length>400||!Array.isArray(input.sources)||input.sources.length>200)throw Error('INVALID_SNAPSHOT')
  const choices=new Map<Channel,CreatorChannelChoice>()
  for(const c of input.choices){
    if(!c||!supported(c.channel,c.format)||choices.has(c.channel)||!['manual','weekly','twice_weekly','daily'].includes(c.cadence))throw Error('INVALID_CHOICE')
    choices.set(c.channel,c)
  }
  const sources:CreatorSource[]=[];const sourceIds=new Set<string>()
  for(const s of input.sources){
    if(!s||s.projectId!==p)throw Error('CROSS_PROJECT_SOURCE')
    if(!token(s.id)||sourceIds.has(s.id)||typeof s.topic!=='string'||!s.topic.trim()||s.topic.length>200||/[\u0000-\u001f\u007f]/.test(s.topic)||!['asset','fact','brand_canon','trend'].includes(s.kind)||!['approved','review'].includes(s.approval)||!Array.isArray(s.evidenceRefs)||s.evidenceRefs.length>20||s.evidenceRefs.some((r:unknown)=>!token(r))||!Array.isArray(s.allowedChannels)||s.allowedChannels.length>6||s.allowedChannels.some((c:unknown)=>!isChannel(c))||!(s.validUntilUtc===null||timestamp(s.validUntilUtc)))throw Error('INVALID_SOURCE')
    sourceIds.add(s.id)
    if(s.approval==='approved'&&s.evidenceRefs.length>0&&(s.kind!=='trend'||s.validUntilUtc!==null))sources.push(s)
    else gaps.push('source_needs_evidence:'+s.id)
  }
  const slotIds=new Set<string>(),slotKeys=new Set<string>(),slots:CreatorSlot[]=[]
  for(const s of input.slots){
    if(!s||s.projectId!==p)throw Error('CROSS_PROJECT_SLOT')
    if(!token(s.id)||slotIds.has(s.id)||!timestamp(s.atUtc)||!supported(s.channel,s.format)||!['available','reserved'].includes(s.status)||!['standard','reel','carousel'].includes(s.creative)||(s.creative==='reel'&&s.format!=='video')||(s.creative==='carousel'&&(s.format!=='image'||s.channel!=='instagram')))throw Error('INVALID_SLOT')
    const key=s.channel+':'+s.atUtc
    if(slotKeys.has(key))throw Error('CONFLICTING_SLOT')
    slotKeys.add(key);slotIds.add(s.id);slots.push(s)
  }
  const used=new Set<string>()
  for(const slot of slots.sort((a,b)=>a.atUtc.localeCompare(b.atUtc)||a.id.localeCompare(b.id))){
    const localDate=day(slot.atUtc)
    if(localDate<input.startDate||localDate>=end||slot.atUtc<=input.nowUtc||slot.status==='reserved')continue
    const choice=choices.get(slot.channel)
    if(!choice||choice.format!==slot.format||choice.cadence==='manual'||!SOCIAL_LAUNCH_CHANNELS.some(x=>x.id===slot.channel&&x.connectionAdapter)){gaps.push('channel_plan_review:'+slot.id);continue}
    const source=sources.find(s=>s.allowedChannels.includes(slot.channel)&&!used.has(s.id+':'+slot.channel)&&(s.validUntilUtc===null||s.validUntilUtc>=slot.atUtc))
    if(!source){gaps.push('no_eligible_source:'+slot.id);continue}
    used.add(source.id+':'+slot.channel)
    proposals.push({slotId:slot.id,proposedAtUtc:slot.atUtc,localDate,sourceId:source.id,topic:source.topic,sourceKind:source.kind,evidenceRefs:[...new Set(source.evidenceRefs)],reuseGroup:source.id,channel:slot.channel,format:slot.format,creative:slot.creative,delivery:slot.creative==='carousel'?'carousel_preview_only':'draft_only',guidance:creatorFormatGuidance(slot.creative,slot.channel)})
  }
  return {...base,proposals,gaps:[...new Set(gaps)]}
}
