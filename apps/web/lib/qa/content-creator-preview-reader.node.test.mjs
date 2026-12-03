import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const lib=new URL('../',import.meta.url)
const local=p=>new URL(p,lib).href
const reader=local('content-growth/content-creator-preview-reader.ts')
const edges=new Map([
 [reader,['../social-launch/store','../social-launch/weekly/service','./content-creator-calendar-bridge','./content-creator-daily-reservations']],
 [local('social-launch/store.ts'),['./catalog']],
 [local('social-launch/weekly/service.ts'),['../content/validate','./planning','../scheduling/time']],
 [local('social-launch/content/validate.ts'),['./types','../catalog']],
 [local('social-launch/weekly/planning.ts'),['../scheduling/time']],
 [local('social-launch/scheduling/time.ts'),['./types']],
 [local('content-growth/content-creator-calendar-bridge.ts'),['../social-launch/catalog','./content-creator-advisory']],
 [local('content-growth/content-creator-advisory.ts'),['../social-launch/catalog']],
])
// Real plan and weekly readers + planner; only the external calendar read and
// server-only marker are substituted. DB is an inert RPC fixture, never live.
const hooks=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='server-only'&&edges.has(context.parentURL))return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 if(context.parentURL===reader&&specifier==='../calendar/read')return {url:'data:text/javascript,export%20const%20readCalendarWeek%3D(...args)%3D%3EglobalThis.__creatorCalendarRead(...args)',shortCircuit:true}
 if(edges.get(context.parentURL)?.includes(specifier))return nextResolve(new URL(specifier+'.ts',context.parentURL).href,context)
 return nextResolve(specifier,context)
}})
const {readCreatorCalendarPreview:read}=await import(reader)
hooks.deregister()
const now='2026-11-30T17:00:00.000Z'
const projectId='77cda551-57c9-4dc0-b019-1bb6438777f7'
const userId='51000000-0000-4000-8000-000000000001',conversationId='51000000-0000-4000-8000-000000000002',rid='51000000-0000-4000-8000-000000000003',sha='a'.repeat(64)
const request={projectId,conversationId,startDate:'2026-12-01'}
function fixture(){
 const calls=[]
 const project={id:projectId,slug:'familje-stunden',name:'Fixture',daily_policy:{enabled:false,startsOn:'2026-11-15',endsOn:'2026-11-30',timeZone:'Europe/Stockholm',publishLocal:'20:30',maxOccasionsPerLocalDay:1,manualPublicationCountsTowardDailyLimit:true,ownerPublicationHold:{paused:false},topicPlan:[],calendarProductionEvents:[]}}
 const choices=['facebook','instagram'].map(channel=>({channel,purpose:'Family activities',format:'image',cadence:'daily'}))
 const f={calls,project,userId,plan:{project,currentRevision:{id:rid,sha256:sha,choices},decision:{revisionId:rid,sha256:sha,decision:'approve'},workspaceUrl:'/fixture'},rpcError:null}
 const q={select(){return q},eq(key,value){calls.push(['owner_filter',key,value]);return q},async maybeSingle(){return {data:f.project,error:null}}}
 const deps={sessionDb:{auth:{async getUser(){return {data:{user:f.userId?{id:f.userId}:null},error:null}}},from(table){calls.push(['table',table]);return q}},
  adminDb:{async rpc(name,args){calls.push(['rpc',name,args]);if(f.rpcError)return {data:null,error:f.rpcError}
   if(name==='social_launch_plan_read')return {data:f.plan,error:null}
   if(name==='social_weekly_context')return {data:{contextHash:sha,content:{project,currentPlanRevisionId:rid,planApproved:true,plannedChannels:choices,posts:[],workspaceUrl:'/fixture'},profile:{revision:{profile:{description:'Fixture facts'},sha256:sha}},jobs:[],history:[],bindings:choices.map(c=>({channel:c.channel,blocked:false,verification:'provider_attested'})),describedAssets:[{id:'asset-1'}],monthlyRuleEnabled:false,preparation:null},error:null}
   throw Error('Unexpected RPC '+name)
  }}}
 globalThis.__creatorCalendarRead=async(_deps,actor,range)=>{
  calls.push(['calendar',actor,range])
  return {range,projects:[{id:projectId}],entries:[],availability:{manual:true,social:true,workflows:true,buffer:true},truncated:{manual:false,social:false,workflows:false,buffer:false},mediaEvents:{available:true,truncated:false,undated:[]}}
 }
 const evidence=async scope=>{calls.push(['evidence',scope]);const range=scope.window.range
  return {projectId,complete:true,sources:Array.from({length:15},(_,i)=>({id:'asset-'+i,projectId,topic:'Approved image '+i,kind:'asset',approval:'approved',evidenceRefs:['asset:proof-'+i],allowedChannels:['facebook','instagram'],validUntilUtc:null})),scheduleCoverage:{projectId,fromDate:range.fromDate,toDateExclusive:range.toDateExclusive,status:'verified',evidenceRefs:['fixture:external-proof']}}
 }
 return Object.assign(f,{deps,evidence})
}
test('invalid request is rejected before session or RPC reads',async()=>{const f=fixture();assert.equal((await read(f.deps,{...request,conversationId:'not-a-uuid'},f.evidence,now)).status,'invalid_request');assert.deepEqual(f.calls,[])})
test('anonymous session is denied before owner, plan and evidence reads',async()=>{const f=fixture();f.userId=null;assert.equal((await read(f.deps,request,f.evidence,now)).status,'denied');assert.deepEqual(f.calls,[])})
test('missing owned project is denied without privileged reads',async()=>{const f=fixture();f.project=null;assert.equal((await read(f.deps,request,f.evidence,now)).status,'denied');assert.ok(f.calls.every(c=>c[0]!=='rpc'&&c[0]!=='evidence'))})
test('unsupported projects do not enter family preparation',async()=>{const f=fixture();f.project={id:projectId,slug:'handlarborsen'};assert.equal((await read(f.deps,request,f.evidence,now)).status,'unsupported');assert.ok(f.calls.every(c=>c[0]!=='rpc'&&c[0]!=='evidence'))})
test('failed plan or conversation RPC denies further evidence and calendar reads',async()=>{const f=fixture();f.rpcError={code:'42501',message:'Denied'};assert.equal((await read(f.deps,request,f.evidence,now)).status,'unavailable');assert.ok(!f.calls.some(c=>['calendar','evidence'].includes(c[0])))})
test('approval must match the current revision before evidence is accessed',async()=>{const f=fixture();f.plan.decision.sha256='b'.repeat(64);assert.equal((await read(f.deps,request,f.evidence,now)).status,'plan_review');assert.ok(!f.calls.some(c=>['calendar','evidence'].includes(c[0])))})
test('missing trusted evidence reader prevents calendar and weekly reads',async()=>{const f=fixture();assert.equal((await read(f.deps,request,null,now)).status,'needs_evidence');assert.deepEqual(f.calls.filter(c=>c[0]==='rpc').map(c=>c[1]),['social_launch_plan_read']);assert.ok(!f.calls.some(c=>c[0]==='calendar'))})
test('unverified schedule coverage prevents planning reads',async()=>{const f=fixture();const evidence=async scope=>{const e=await f.evidence(scope);e.scheduleCoverage.status='unknown';return e};assert.equal((await read(f.deps,request,evidence,now)).status,'needs_evidence');assert.ok(!f.calls.some(c=>c[0]==='calendar'||c[1]==='social_weekly_context'))})
test('existing scoped plan and weekly RPCs compose a paired preview with no writes',async()=>{const f=fixture();const r=await read(f.deps,request,f.evidence,now);assert.equal(r.status,'ok');assert.equal(r.preview.status,'review');assert.ok(r.preview.plannedOccasions>0);assert.equal(r.preview.projection.proposals.length,r.preview.plannedOccasions*2);assert.equal(r.preview.authorizesPublication,false);assert.equal(r.preview.allowedSpendSek,0);
 const rpc=f.calls.filter(c=>c[0]==='rpc');assert.equal(rpc[0][1],'social_launch_plan_read');assert.equal(rpc.filter(c=>c[1]==='social_weekly_context').length,5);assert.ok(rpc.every(c=>['social_launch_plan_read','social_weekly_context'].includes(c[1])&&c[2].p_input.projectId===projectId&&c[2].p_input.conversationId===conversationId&&c[2].p_principal.allowedProjectIds.length===1&&c[2].p_principal.allowedProjectIds[0]===projectId));
 const cal=f.calls.find(c=>c[0]==='calendar');assert.deepEqual(cal[1].allowedProjectIds,[projectId]);assert.equal(cal[2].fromDate,'2026-12-01');assert.equal(cal[2].toDateExclusive,'2026-12-31');assert.ok(f.calls.some(c=>c[0]==='owner_filter'&&c[1]==='owner_id'&&c[2]===userId));assert.ok(f.calls.findIndex(c=>c[0]==='evidence')>f.calls.findIndex(c=>c[0]==='rpc'))})

test('missing daily policy cannot be treated as free calendar',async()=>{const f=fixture();f.project.daily_policy=null;assert.equal((await read(f.deps,request,f.evidence,now)).status,'daily_policy_review');assert.ok(!f.calls.some(c=>['calendar','evidence'].includes(c[0])))})
test('fully reserved daily window returns no proposals and no provider or evidence reads',async()=>{const f=fixture();const policy={...f.project.daily_policy,enabled:true,startsOn:'2026-12-01',endsOn:'2026-12-31',topicPlan:[],calendarProductionEvents:[]};for(let i=1;i<=31;i++){const date='2026-12-'+String(i).padStart(2,'0');policy.topicPlan.push({date,publishLocal:'20:30',channels:['facebook','instagram'],status:'planned_requires_generation_and_review'});policy.calendarProductionEvents.push({date,eventId:'51000000-0000-4000-8000-'+String(i).padStart(12,'0')})}f.project.daily_policy=policy;const result=await read(f.deps,request,null,now);assert.equal(result.status,'ok');assert.equal(result.preview.status,'no_proposals');assert.equal(result.preview.policyReservedDays,30);assert.equal(result.preview.projection,null);assert.equal(result.preview.authorizesPublication,false);assert.ok(!f.calls.some(c=>['calendar','evidence'].includes(c[0])||c[1]==='social_weekly_context'))})
