/** Pure validation for the owner-only VIMELO weekly worklist. No source fetch or send. */
export const WEEKLY_LIMIT = 5
export const INDUSTRIES = Object.freeze([
 ['ytvard','Ytvård'],['fordon','Fordon'],['skonhet','Skönhet & hälsa'],['stad','Städ & flytt'],
 ['bygg','Bygg & hantverk'],['restaurang','Restaurang & hospitality'],['fastighet','Fastighet & hemservice'],['other','Annat'],
])
export const PROGRESS_STATES = Object.freeze([
 ['planned','Planerad'],['research','Företagsgranskning'],['demo_prepared','Demo förberedd'],['contact_planned','Kontakt planerad'],
 ['contact_recorded','Kontakt noterad manuellt'],['followup','Uppföljning'],['waiting','Väntar'],['not_relevant','Ej relevant'],
])
const industryIds=new Set(INDUSTRIES.map(([key])=>key))
const statuses=new Set(PROGRESS_STATES.map(([key])=>key))
const assignee=v=>v==='owner'||v==='unassigned'||v==='collaborator'
const version=v=>Number.isSafeInteger(v)&&v>=1&&v<=2147483646
const progressText=(v,max,optional=false)=>{
 if(optional&&v==='')return ''
 const s=clean(v,max);return s&&!/(?:\+46[ -]*\d{7,}|0\d{1,3}[ -]*\d{6,})/.test(s)?s:null
}
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const clean=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f@]/.test(v)?v.trim():null
function org(v) {
 if(typeof v!=='string'||v.length>24)return null
 let s=v.trim().replace(/[ -]/g,'')
 if(s.length===12&&s.startsWith('16'))s=s.slice(2)
 if(!/^5[0-9]{9}$/.test(s)||Number(s[2])<2)return null
 let sum=0
 for(let i=0;i<10;i++){const n=Number(s[i])*(i%2===0?2:1);sum+=Math.floor(n/10)+n%10}
 return sum%10===0?s:null
}
function url(v) {
 if(typeof v!=='string'||v.length>500||!v.startsWith('https://')||/[\s\x00-\x1f\x7f\\]/.test(v))return null
 try{
  const u=new URL(v)
  const authority=v.slice(8).split('/')[0]
  if(u.username||u.password||u.port||u.search||u.hash||v.includes('?')||v.includes('#')||authority.includes(':')||authority.includes('@')||
   !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(u.hostname)||
   /\.(localhost|local|internal|lan|home|test|invalid|example|onion|arpa)$/.test(u.hostname)||
   /(?:^|\.)example\.(com|net|org)$/.test(u.hostname))return null
  return u.href
 }catch{return null}
}
function validLead(v) {
 if(!exact(v,['companyName','orgnr','websiteUrl','sourceUrl','industry','observation','legalEntityConfirmed'])||v.legalEntityConfirmed!==true)return null
 const companyName=clean(v.companyName,150),orgnr=org(v.orgnr),sourceUrl=url(v.sourceUrl),observation=clean(v.observation,250)
 const websiteUrl=v.websiteUrl===''?'':url(v.websiteUrl)
 const nameKey=companyName?.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+(ab|aktiebolag)\.?$/i,'').replace(/&/g,' och ').replace(/[^a-z0-9]+/g,' ').trim()
 if(!companyName||!nameKey||!/(?:\s+)(?:ab|aktiebolag)\.?$/i.test(companyName)||!orgnr||!sourceUrl||websiteUrl===null||!observation||!industryIds.has(v.industry))return null
 return {companyName,orgnr,sourceUrl,websiteUrl,industry:v.industry,observation,legalEntityConfirmed:true}
}
export function parseWeeklyAction(v) {
 if(!object(v))return null
 if(v.action==='add'&&exact(v,['action','lead'])){
  const lead=validLead(v.lead);return lead?{action:'add',lead}:null
 }
 if(v.action==='progress'&&exact(v,['action','id','expectedVersion','status','note','nextAction','assignee'])&&uuid(v.id)&&version(v.expectedVersion)&&statuses.has(v.status)&&assignee(v.assignee)){
  const note=progressText(v.note,500),nextAction=progressText(v.nextAction,250,true)
  if(note===null||nextAction===null)return null
  return {action:'progress',id:v.id,expectedVersion:v.expectedVersion,status:v.status,note,nextAction,assignee:v.assignee}
 }
 if(v.action==='review'&&exact(v,['action','id','reviewed','expectedVersion'])&&uuid(v.id)&&typeof v.reviewed==='boolean'&&Number.isSafeInteger(v.expectedVersion)&&v.expectedVersion>=1&&v.expectedVersion<=2147483646)
  return {action:'review',id:v.id,reviewed:v.reviewed,expectedVersion:v.expectedVersion}
 return null
}
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(Date.parse(v))
const monday=v=>date(v)&&new Date(v).getUTCDay()===1
function parseRow(r) {
 if(!object(r)||!uuid(r.id)||!monday(r.weekStart)||!Number.isSafeInteger(r.slot)||r.slot<1||r.slot>WEEKLY_LIMIT||
    !version(r.version)||!statuses.has(r.status)||!assignee(r.assignee)||progressText(r.nextAction,250,true)===null||!(r.reviewedAt===null||instant(r.reviewedAt))||!instant(r.createdAt)||r.sourceKind!=='owner_reviewed_public_source')return null
 const lead=validLead({companyName:r.companyName,orgnr:r.orgnr,sourceUrl:r.sourceUrl,websiteUrl:r.websiteUrl??'',industry:r.industry,observation:r.observation,legalEntityConfirmed:true})
 if(!lead)return null
 return {id:r.id,weekStart:r.weekStart,slot:r.slot,version:r.version,reviewedAt:r.reviewedAt,createdAt:r.createdAt,sourceKind:r.sourceKind,status:r.status,assignee:r.assignee,nextAction:r.nextAction,...lead}
}
export function parseWeeklyView(v) {
 if(!object(v)||!monday(v.weekStart)||!Array.isArray(v.current)||!Array.isArray(v.carryover)||!Array.isArray(v.history)||
   v.current.length>WEEKLY_LIMIT||v.carryover.length>100||v.history.length>20||!Number.isSafeInteger(v.carryoverCount)||v.carryoverCount<v.carryover.length)return null
 const current=v.current.map(parseRow),carryover=v.carryover.map(parseRow),history=v.history.map(parseRow)
 if(current.some(r=>!r||r.weekStart!==v.weekStart)||carryover.some(r=>!r||r.weekStart>=v.weekStart||r.reviewedAt!==null)||
  history.some(r=>!r||r.weekStart>=v.weekStart||r.reviewedAt===null))return null
 const ids=[...current,...carryover,...history].map(r=>r.id)
 if(new Set(ids).size!==ids.length||new Set(current.map(r=>r.slot)).size!==current.length)return null
 return {weekStart:v.weekStart,current,carryover,history,carryoverCount:v.carryoverCount}
}

export function parseWeeklyHistory(v,id,before) {
 if(!uuid(id)||!(before===null||version(before))||!object(v)||v.leadId!==id||!Array.isArray(v.events)||v.events.length>20||
  !(v.nextBefore===null||version(v.nextBefore)))return null
 const events=[]
 let previous=before??2147483647
 for(const e of v.events){
  if(!object(e)||!version(e.version)||e.version>=previous||!instant(e.occurredAt)||!['owner','previous_owner','scoped_member'].includes(e.actorRole)||
   !['added','progress','review','reopen'].includes(e.kind)||!statuses.has(e.status)||typeof e.reviewed!=='boolean'||!assignee(e.assignee)||
   progressText(e.note,500,e.kind!=='progress')===null||progressText(e.nextAction,250,true)===null)return null
  previous=e.version
  events.push({version:e.version,occurredAt:e.occurredAt,actorRole:e.actorRole,kind:e.kind,status:e.status,reviewed:e.reviewed,note:e.note,nextAction:e.nextAction,assignee:e.assignee})
 }
 if(v.nextBefore!==null&&(events.length!==20||events.at(-1)?.version!==v.nextBefore))return null
 return {leadId:id,events,nextBefore:v.nextBefore}
}
