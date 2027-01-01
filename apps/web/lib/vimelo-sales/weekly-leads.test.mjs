import test from 'node:test'
import assert from 'node:assert/strict'
import { parseWeeklyAction, parseWeeklyView } from './weekly-leads.mjs'

const lead={companyName:'Fiktiv Verkstad AB',orgnr:'559999-0008',websiteUrl:'https://fixture-company-5599990008.se/',sourceUrl:'https://fixture-source-5599990008.se/company',industry:'fordon',observation:'Fiktivt bolagsunderlag, ej verklig kandidat.',legalEntityConfirmed:true}

test('manual AB identity and public source only; reject contact and client controlled dates',()=>{
 const parsed=parseWeeklyAction({action:'add',lead})
 assert.equal(parsed?.lead.orgnr,'5599990008')
 assert.equal(parsed?.lead.websiteUrl,'https://fixture-company-5599990008.se/')
 for(const value of [
   {...lead,legalEntityConfirmed:false}, {...lead,orgnr:'5599990009'}, {...lead,companyName:'Enskild person'},
   {...lead,sourceUrl:'https://fixture-source-5599990008.se/?email=foo'}, {...lead,sourceUrl:'https://user:pass@fixture-source-5599990008.se/'},
   {...lead,websiteUrl:'http://fixture-company-5599990008.se/'}, {...lead,observation:'foo@example.com'}, {...lead,email:'x'},
 ]) assert.equal(parseWeeklyAction({action:'add',lead:value}),null)
 assert.equal(parseWeeklyAction({action:'add',lead,weekStart:'2027-01-01'}),null)
})

test('review uses explicit desired state and expected version, never client owner or project',()=>{
 const action={action:'review',id:'11111111-2222-4333-8444-555555555555',reviewed:true,expectedVersion:1}
 assert.deepEqual(parseWeeklyAction(action),action)
 assert.equal(parseWeeklyAction({...action,expectedVersion:0}),null)
 assert.equal(parseWeeklyAction({...action,reviewed:'yes'}),null)
 assert.equal(parseWeeklyAction({...action,projectId:'another'}),null)
})

test('empty canonical state is not unavailable; malformed response cannot show fabricated zero',()=>{
 assert.equal(parseWeeklyView(null),null)
 assert.equal(parseWeeklyView({weekStart:'2026-12-28',current:[],carryover:[],history:[],carryoverCount:0})?.current.length,0)
 assert.equal(parseWeeklyView({weekStart:'2026-12-28',current:[],carryover:[],history:[]}),null)
 assert.equal(parseWeeklyView({weekStart:'2026-12-28',current:[],carryover:[],history:[],carryoverCount:-1}),null)
})

test('progress records one business-only step and explicit next action, not actor identity or unverified assignee',()=>{
 const p={action:'progress',id:'11111111-2222-4333-8444-555555555555',expectedVersion:2,status:'demo_prepared',note:'Fiktiv demo planerad',nextAction:'Granska demot',assignee:'owner'}
 assert.deepEqual(parseWeeklyAction(p),p)
 for(const x of [{...p,actorId:'fake'},{...p,assignee:'rodde'},{...p,status:'sent_automatically'},{...p,note:'Kontakt foo@example.com'},{...p,nextAction:'+46 701234567'},{...p,note:''}])assert.equal(parseWeeklyAction(x),null)
})
test('history page validates one actor-role label, monotonic versions and exact requested lead',async()=>{
 const {parseWeeklyHistory}=await import('./weekly-leads.mjs')
 const id='11111111-2222-4333-8444-555555555555'
 const event={version:2,occurredAt:'2027-01-01T10:00:00Z',actorRole:'owner',kind:'progress',status:'research',reviewed:false,note:'Syntetisk historik',nextAction:'Planera',assignee:'owner'}
 const raw={leadId:id,events:[event],nextBefore:null}
 assert.deepEqual(parseWeeklyHistory(raw,id,null),raw)
 assert.equal(parseWeeklyHistory({...raw,leadId:'22222222-2222-4333-8444-555555555555'},id,null),null)
 assert.equal(parseWeeklyHistory({...raw,events:[event,event]},id,null),null)
 assert.equal(parseWeeklyHistory({...raw,events:[{...event,actorRole:'unknown'}]},id,null),null)
})
