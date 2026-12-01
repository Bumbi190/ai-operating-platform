import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
const webLib=new URL('../',import.meta.url)
const entry=new URL('content-growth/content-creator-advisory.ts',webLib).href
const drafterUrl=new URL('marketing/drafter.ts',webLib).href
const guidanceUrl=new URL('content-growth/guidance.ts',webLib).href
const hooks=registerHooks({resolve(specifier,context,nextResolve){
  const from=context.parentURL
  if(from===entry&&specifier==='../social-launch/catalog')return nextResolve(specifier+'.ts',context)
  if(from===drafterUrl&&specifier==='@/lib/content-growth/guidance')return nextResolve(guidanceUrl,context)
  if(from===drafterUrl&&specifier==='@/lib/content-growth/content-creator-advisory')return nextResolve(entry,context)
  if(from===drafterUrl&&specifier==='./kb/marketing-canon')return nextResolve(specifier+'.ts',context)
  if(from===guidanceUrl&&specifier==='./instagram-agent')return nextResolve(specifier+'.ts',context)
  return nextResolve(specifier,context)
}})
const {buildContentCreatorAdvisory:build,creatorFormatGuidance}=await import(entry)
const {buildDrafterUserMessage}=await import(drafterUrl)
hooks.deregister()
const now='2026-11-30T17:00:00.000Z',p='project-1'
const at=(d,h='17')=>`${d}T${h}:00:00.000Z`
const slot=(id,channel='instagram',format='video',creative='reel',stamp=at('2026-12-01'))=>({id,projectId:p,channel,format,creative,atUtc:stamp,status:'available'})
const source=(id='source-1')=>({id,projectId:p,topic:'Verified demo',kind:'asset',approval:'approved',evidenceRefs:['asset:1'],allowedChannels:['instagram','facebook','linkedin'],validUntilUtc:null})
const base=()=>({projectId:p,allowedProjectIds:[p],planRevisionId:'plan-1',snapshotComplete:true,planApproved:true,nowUtc:now,startDate:'2026-12-01',choices:[{channel:'instagram',format:'video',cadence:'daily'},{channel:'facebook',format:'video',cadence:'daily'},{channel:'linkedin',format:'text',cadence:'weekly'}],slots:[slot('s1')],sources:[source()]})
test('authorized scope only; deny before inspecting payload',()=>assert.equal(build({projectId:p,allowedProjectIds:[]}),null))
test('30 local calendar days, draft-only, no budget or publication authority',()=>{const r=build(base());assert.equal(r.fromDate,'2026-12-01');assert.equal(r.toDateExclusive,'2026-12-31');assert.equal(r.proposals.length,1);assert.equal(r.allowedSpendSek,0);assert.equal(r.authorizesPublication,false);assert.equal(r.requiresReview,true)})
test('incomplete snapshot fails closed',()=>assert.deepEqual(build({...base(),snapshotComplete:false}).proposals,[]))
test('unapproved channel plan fails closed',()=>assert.deepEqual(build({...base(),planApproved:false}).proposals,[]))
test('no calendar slots means no invented posting schedule',()=>assert.deepEqual(build({...base(),slots:[]}).proposals,[]))
test('reserved slot remains untouched',()=>assert.deepEqual(build({...base(),slots:[{...slot('s1'),status:'reserved'}]}).proposals,[]))
test('past timestamp is not planned',()=>assert.equal(build({...base(),startDate:'2026-11-30',slots:[slot('s1','instagram','video','reel',at('2026-11-30','16'))]}).proposals.length,0))
test('exclusive end boundary follows Stockholm local date',()=>assert.equal(build({...base(),slots:[slot('s1','instagram','video','reel',at('2026-12-30','23'))]}).proposals.length,0))
test('includes last local day before midnight',()=>assert.equal(build({...base(),slots:[slot('s1','instagram','video','reel',at('2026-12-30','22'))]}).proposals.length,1))
test('rejects invalid date rollovers',()=>assert.throws(()=>build({...base(),startDate:'2026-02-30'}),/INVALID_WINDOW/))
test('denies cross-project sources',()=>assert.throws(()=>build({...base(),sources:[{...source(),projectId:'other'}]}),/CROSS_PROJECT_SOURCE/))
test('denies cross-project calendar slots',()=>assert.throws(()=>build({...base(),slots:[{...slot('s1'),projectId:'other'}]}),/CROSS_PROJECT_SLOT/))
test('duplicate slot ID is invalid',()=>assert.throws(()=>build({...base(),slots:[slot('s1'),slot('s1','facebook')]}),/INVALID_SLOT/))
test('conflicting channel/time slots fail closed',()=>assert.throws(()=>build({...base(),slots:[slot('s1'),slot('s2')]}),/CONFLICTING_SLOT/))
test('duplicate source ID rejected',()=>assert.throws(()=>build({...base(),sources:[source(),source()]}),/INVALID_SOURCE/))
test('source needing approval is not used',()=>assert.equal(build({...base(),sources:[{...source(),approval:'review'}]}).proposals.length,0))
test('missing evidence is explicit gap',()=>assert.ok(build({...base(),sources:[{...source(),evidenceRefs:[]}]}).gaps.includes('source_needs_evidence:source-1')))
test('trend requires a validity limit',()=>assert.equal(build({...base(),sources:[{...source(),kind:'trend'}]}).proposals.length,0))
test('expired trend cannot fill future slot',()=>assert.equal(build({...base(),sources:[{...source(),kind:'trend',validUntilUtc:now}]}).proposals.length,0))
test('fresh evidenced trend can be used as advisory',()=>assert.equal(build({...base(),sources:[{...source(),kind:'trend',validUntilUtc:at('2026-12-02')}]}).proposals.length,1))
test('reuse same source across approved channels but not twice on same channel',()=>{const r=build({...base(),slots:[slot('s1'),slot('s2','facebook'),slot('s3','instagram','video','reel',at('2026-12-02'))]});assert.equal(r.proposals.length,2);assert.equal(r.proposals[0].reuseGroup,r.proposals[1].reuseGroup);assert.ok(r.gaps.includes('no_eligible_source:s3'))})
test('source channel restriction respected',()=>assert.equal(build({...base(),sources:[{...source(),allowedChannels:['facebook']}]}).proposals.length,0))
test('manual cadence never expanded',()=>assert.equal(build({...base(),choices:[{channel:'instagram',format:'video',cadence:'manual'}]}).proposals.length,0))
test('unknown or incompatible channel format blocked by existing catalog',()=>assert.throws(()=>build({...base(),slots:[slot('s1','youtube','text','standard')]}),/INVALID_SLOT/))
test('unapproved slot format does not override plan',()=>assert.ok(build({...base(),slots:[slot('s1','instagram','image','standard')]}).gaps.includes('channel_plan_review:s1')))
test('carousel is editorial preview only, not a generic publish format',()=>{const r=build({...base(),choices:[{channel:'instagram',format:'image',cadence:'daily'}],slots:[slot('s1','instagram','image','carousel')]});assert.equal(r.proposals[0].delivery,'carousel_preview_only');assert.equal(r.authorizesPublication,false)})
test('channel-native copy and source-bound hook directions',()=>{assert.match(creatorFormatGuidance('reel','instagram').join(' '),/First three seconds/);assert.match(creatorFormatGuidance('standard','linkedin').join(' '),/business insight/);assert.match(creatorFormatGuidance('carousel','instagram').join(' '),/editorial preview/)})
test('stable output order and no input mutations',()=>{const x={...base(),slots:[slot('s2','facebook'),slot('s1')]};const before=JSON.stringify(x);assert.deepEqual(build(x),build(x));assert.equal(JSON.stringify(x),before);assert.equal(build(x).proposals[0].slotId,'s1')})

const theme={name:'Vinter',monthSv:'december',symbols:['snow'],focus:'activity',themeKey:'winter',mustNot:[]}
const brief=(format,channel='instagram')=>({format,channel,beat:'launch',objective:'save',cta:{label:'See activity'}})
test('actual Family drafter preserves reel contract and adds source-grounded directions',()=>{const r=buildDrafterUserMessage(brief('reel'),theme);assert.match(r,/REEL STORYBOARD DIRECTION/);assert.match(r,/First three seconds/);assert.match(r,/"reel_spec"/);assert.match(r,/"caption_rendered"/)})
test('actual carousel drafter preserves slides schema and marks editorial preview',()=>{const r=buildDrafterUserMessage(brief('carousel'),theme);assert.match(r,/editorial preview/);assert.match(r,/"carousel_slides"/);assert.match(r,/"caption_rendered"/)})
test('actual Facebook drafter adapts captions without injecting reel or carousel contract',()=>{const r=buildDrafterUserMessage(brief('fb_post','facebook'),theme);assert.match(r,/Reuse the source, not a verbatim caption/);assert.match(r,/"fb_post"/);assert.doesNotMatch(r,/REEL STORYBOARD DIRECTION|carousel_slides/)})
