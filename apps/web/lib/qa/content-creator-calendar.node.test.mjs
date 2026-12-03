import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
const webLib=new URL('../',import.meta.url)
const local=(p)=>new URL(p,webLib).href
const bridgeUrl=local('content-growth/content-creator-calendar-bridge.ts')
const advisorUrl=local('content-growth/content-creator-advisory.ts')
const presentationUrl=local('content-growth/content-creator-presentation.ts')
const plannerUrl=local('social-launch/weekly/planning.ts')
const timeUrl=local('social-launch/scheduling/time.ts')
const hooks=registerHooks({resolve(specifier,context,nextResolve){
  const from=context.parentURL
  if([bridgeUrl,advisorUrl].includes(from)&&specifier==='../social-launch/catalog')return nextResolve(local('social-launch/catalog.ts'),context)
  if(from===bridgeUrl&&specifier==='./content-creator-advisory')return nextResolve(advisorUrl,context)
  if(from===plannerUrl&&specifier==='../scheduling/time')return nextResolve(timeUrl,context)
  if(from===timeUrl&&specifier==='./types')return nextResolve(local('social-launch/scheduling/types.ts'),context)
  return nextResolve(specifier,context)
}})
const {creatorCalendarWindow,projectCreatorCalendar:project}=await import(bridgeUrl)
const {presentCreatorCalendarPreview:present}=await import(presentationUrl)
const {planMarketingWeek}=await import(plannerUrl)
hooks.deregister()
const now='2026-11-30T17:00:00.000Z',startDate='2026-12-01',p='project-1',rid='revision-1',sha='a'.repeat(64)
const principal={userId:'owner-1',allowedProjectIds:[p]}
const choices=['facebook','instagram'].map(channel=>({channel,purpose:'Family activities',format:'image',cadence:'daily'}))
const source=(id='asset-1')=>({id,projectId:p,topic:'Approved image '+id,kind:'asset',approval:'approved',evidenceRefs:['asset:'+id],allowedChannels:['facebook','instagram'],validUntilUtc:null})
const base=()=>{
 const {range,weekStarts}=creatorCalendarWindow(startDate,now)
 return {principal,projectId:p,startDate,nowUtc:now,
  channelPlan:{project:{id:p,name:'Demo',slug:'familje-stunden'},currentRevision:{id:rid,sha256:sha,choices},decision:{revisionId:rid,sha256:sha,decision:'approve'}},
  calendar:{range,projects:[{id:p}],entries:[],availability:{manual:true,social:true,workflows:true,buffer:true},truncated:{manual:false,social:false,workflows:false,buffer:false},mediaEvents:{available:true,truncated:false,undated:[]}},
  weeks:weekStarts.map(weekStart=>({project:{id:p},contextHash:sha,channelPlan:{revisionId:rid,approved:true,choices},plan:planMarketingWeek(weekStart,now,[],false),missing:[],preparation:null})),
  evidence:{projectId:p,complete:true,sources:Array.from({length:15},(_,i)=>source('asset-'+i)),scheduleCoverage:{projectId:p,fromDate:range.fromDate,toDateExclusive:range.toDateExclusive,status:'verified',evidenceRefs:['schedule:proof']}}}
}
const blocked=(x,reason)=>{const r=project(x);assert.equal(r.status,'blocked');assert.equal(r.projection,null);assert.ok(r.gaps.includes(reason));assert.equal(r.authorizesPublication,false);return r}
const first=(x)=>project(x).projection.proposals[0]
const point=(stamp,projectId=p,kind='social')=>({projectId,source:{kind,projectId},time:{kind:'timed',startUtc:stamp,endUtc:null,timeZone:'Europe/Stockholm'},pendingChange:null})
test('real weekly planner supplies 30-day paired image suggestions, not daily invented slots',()=>{const x=base(),r=project(x);assert.equal(r.status,'review');assert.equal(r.range.toDateExclusive,'2026-12-31');assert.ok(r.plannedOccasions>0);assert.ok(r.plannedOccasions<30);assert.equal(r.projection.proposals.length,r.plannedOccasions*2);assert.equal(r.authorizesPublication,false);assert.equal(r.allowedSpendSek,0);for(const q of r.projection.proposals){assert.equal(q.format,'image');assert.ok(x.weeks.some(w=>w.plan.slots.some(s=>s.scheduledAt===q.proposedAtUtc)));assert.ok(q.localDate>=startDate&&q.localDate<'2026-12-31')}})
test('deny before payload reads',()=>{const x={projectId:p,principal:{allowedProjectIds:[]},get channelPlan(){throw Error('must not read')}};assert.equal(project(x),null)})
test('current revision approval required',()=>{const x=base();x.channelPlan.decision.sha256='b'.repeat(64);blocked(x,'channel_plan_unapproved')})
test('manual channel plan does not grant weekly cadence',()=>{const x=base();x.channelPlan.currentRevision.choices=choices.map(c=>({...c,cadence:'manual'}));blocked(x,'weekly_channel_plan_incompatible')})
test('calendar empty is not proof of external coverage',()=>{const x=base();x.evidence.scheduleCoverage.status='unknown';blocked(x,'external_schedule_coverage_missing')})
test('coverage must bind the entire requested window',()=>{const x=base();x.evidence.scheduleCoverage.toDateExclusive='2026-12-30';blocked(x,'external_schedule_coverage_missing')})
test('coverage without evidence is not accepted',()=>{const x=base();x.evidence.scheduleCoverage.evidenceRefs=[];blocked(x,'external_schedule_coverage_missing')})
test('calendar feed unavailable blocks the plan',()=>{const x=base();x.calendar.availability.social=false;blocked(x,'calendar_incomplete')})
test('truncated external calendar feed blocks the plan',()=>{const x=base();x.calendar.truncated.buffer=true;blocked(x,'calendar_incomplete')})
test('undated own media blocks the plan',()=>{const x=base();x.calendar.mediaEvents.undated=[{source:{kind:'media',projectId:p}}];blocked(x,'undated_media_review')})
test('calendar must contain exact target project and date range',()=>{const x=base();x.calendar.projects=[{id:'foreign'}];blocked(x,'calendar_incomplete')})
test('mismatched project source is denied',()=>{const x=base();x.evidence.sources.push({...source(),projectId:'foreign'});blocked(x,'project_scope_mismatch')})
test('week coverage cannot omit a week',()=>{const x=base();x.weeks.pop();blocked(x,'week_context_incomplete')})
test('changed weekly snapshot across reads blocks plan',()=>{const x=base();x.weeks[1].contextHash='c'.repeat(64);blocked(x,'week_context_changed')})
test('channel plan changed in weekly reader blocks plan',()=>{const x=base();x.weeks[0].channelPlan.revisionId='changed';blocked(x,'channel_plan_changed')})
test('already prepared weeks remain unchanged',()=>{const x=base();const r=project(x);x.weeks[0].preparation={posts:[]};const n=project(x);assert.equal(n.preparedWeeks,1);assert.ok(n.plannedOccasions<r.plannedOccasions);assert.ok(n.gaps.includes('week_already_prepared'))})
test('weekly provider verification gap prevents proposals in that week',()=>{const x=base();x.weeks[0].missing=['account_unverified:facebook'];const r=project(x);assert.ok(r.gaps.includes('weekly_review_required'));assert.ok(r.projection.proposals.every(q=>q.localDate>=x.weeks[0].plan.weekEndExclusive))})
test('existing calendar publication on same local date reserves both channels',()=>{const x=base(),a=first(x);x.calendar.entries=[point(a.localDate+'T08:00:00.000Z')];const r=project(x);assert.ok(r.reservedOccasions>0);assert.ok(!r.projection.proposals.some(q=>q.localDate===a.localDate))})
test('pending calendar move reserves target date',()=>{const x=base(),a=first(x);const e=point('2026-12-31T08:00:00.000Z');e.pendingChange={time:point(a.localDate+'T09:00:00.000Z').time};x.calendar.entries=[e];assert.ok(project(x).projection.proposals.every(q=>q.localDate!==a.localDate))})
test('other project calendar content is not returned or used',()=>{const x=base(),a=first(x);x.calendar.entries=[{...point(a.proposedAtUtc,'foreign'),title:'SECRET-FOREIGN'}];const r=project(x);assert.equal(r.reservedOccasions,0);assert.equal(r.projection.proposals[0].proposedAtUtc,a.proposedAtUtc);assert.ok(!JSON.stringify(r).includes('SECRET-FOREIGN'))})
test('conflicting calendar source identity fails closed',()=>{const x=base(),a=first(x);x.calendar.entries=[{...point(a.proposedAtUtc,'foreign'),source:{kind:'social',projectId:p}}];blocked(x,'project_scope_mismatch')})
test('all-day owned calendar entry reserves its date',()=>{const x=base(),a=first(x);x.calendar.entries=[{projectId:p,source:{kind:'manual'},time:{kind:'all_day',startDate:a.localDate,endDateExclusive:new Date(Date.parse(a.localDate+'T00:00:00Z')+86400000).toISOString().slice(0,10),timeZone:'Europe/Stockholm'},pendingChange:null}];assert.ok(project(x).projection.proposals.every(q=>q.localDate!==a.localDate))})
test('single-channel reuse rights are insufficient for paired workflow',()=>{const x=base();x.evidence.sources=[{...source(),allowedChannels:['facebook']}];const r=project(x);assert.equal(r.plannedOccasions,0);assert.ok(r.gaps.includes('approved_paired_asset_missing'))})
test('old post review does not grant reuse or publication',()=>{const x=base();x.evidence.sources=[{...source(),approval:'review'}];assert.equal(project(x).projection.proposals.length,0)})
test('incomplete source snapshot blocks',()=>{const x=base();x.evidence.complete=false;blocked(x,'source_snapshot_incomplete')})
test('monthly release slot never expands into ordinary content',()=>{const x=base();for(const w of x.weeks)w.plan=planMarketingWeek(w.plan.weekStart,now,[],true);const r=project(x);assert.ok(r.projection.proposals.every(q=>!q.slotId.includes('month_release')))})
test('missing planner slots do not synthesize posts',()=>{const x=base();for(const w of x.weeks)w.plan.slots=[];assert.equal(project(x).status,'no_proposals')})
test('presentation explicitly marks planning stopped and hides internal evidence ids',()=>{const x=base();x.evidence.scheduleCoverage.status='unknown';const v=present(project(x));assert.match(v.status,/stoppad/);assert.match(v.note,/Inget har skapats/);assert.equal(v.rows.length,0);assert.ok(!JSON.stringify(v).includes('schedule:proof'))})
test('presentation shows actual Stockholm time, channel and review status',()=>{const r=project(base()),v=present(r);assert.equal(v.rows.length,r.projection.proposals.length);assert.equal(v.rows[0].time,r.projection.proposals[0].slotId.slice(11,16));assert.match(v.rows[0].state,/granskning/);assert.ok(!JSON.stringify(v).includes('asset:asset-'))})
test('invalid dates rejected',()=>assert.throws(()=>creatorCalendarWindow('2026-02-30',now),/INVALID_WINDOW/))

test('policy-reserved days are never proposed even with complete evidence and empty calendar',()=>{const x=base(),a=first(x);x.policyReservedDates=[a.localDate];const r=project(x);assert.equal(r.policyReservedDays,1);assert.ok(r.gaps.includes('daily_policy_reserved'));assert.ok(r.projection.proposals.every(q=>q.localDate!==a.localDate))})
test('invalid or duplicate reservation dates block',()=>{const x=base();x.policyReservedDates=['2026-12-01','2026-12-01'];blocked(x,'daily_policy_invalid')})
test('unread calendar metrics are missing values, not verified zeros',()=>{const x=base();x.evidence.scheduleCoverage.status='unknown';const v=present(project(x));assert.equal(v.counts.reserved,null);assert.equal(v.counts.prepared,null);assert.equal(v.counts.policyReserved,null);assert.match(v.metricsNote,/ej kontrollerat/)})
test('fully reserved policy distinguishes zero proposals from unchecked queue',()=>{const r={status:'no_proposals',range:{fromDate:'2026-12-01',toDateExclusive:'2026-12-31',timeZone:'Europe/Stockholm'},gaps:['daily_policy_reserved'],plannedOccasions:0,reservedOccasions:0,preparedWeeks:0,policyReservedDays:30,projection:null,authorizesPublication:false,allowedSpendSek:0,requiresReview:true};const v=present(r);assert.equal(v.counts.occasions,0);assert.equal(v.counts.reserved,null);assert.equal(v.counts.prepared,null);assert.equal(v.counts.policyReserved,30);assert.match(v.status,/reserverad/);assert.match(v.metricsNote,/inte bekräftade publiceringar/);assert.equal(v.gapHeading,'Befintlig innehållsplan')})
