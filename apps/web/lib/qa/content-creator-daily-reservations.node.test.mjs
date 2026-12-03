import test from 'node:test'
import assert from 'node:assert/strict'
import {projectFamilyDailyReservations as project,dailyReservationPreview} from '../content-growth/content-creator-daily-reservations.ts'
const range={fromDate:'2026-12-01',toDateExclusive:'2026-12-31',timeZone:'Europe/Stockholm'},window={range,weekStarts:[]}
const policy=()=>{
 const days=Array.from({length:31},(_,i)=>'2026-12-'+String(i+1).padStart(2,'0'))
 return {enabled:true,startsOn:'2026-12-01',endsOn:'2026-12-31',timeZone:'Europe/Stockholm',publishLocal:'20:30',maxOccasionsPerLocalDay:1,manualPublicationCountsTowardDailyLimit:true,ownerPublicationHold:{paused:false},
 topicPlan:days.map(date=>({date,publishLocal:'20:30',channels:['facebook','instagram'],status:'planned_requires_generation_and_review'})),
 calendarProductionEvents:days.map((date,i)=>({date,eventId:'51000000-0000-4000-8000-'+String(i+1).padStart(12,'0')}))}
}
test('30 of 31 dates covered by existing daily policy with no invented recurrence',()=>{const r=project(policy(),window);assert.equal(r.status,'known');assert.equal(r.reserved.length,30);assert.equal(r.fullyReserved,true);assert.equal(r.reserved.at(-1).date,'2026-12-30');assert.ok(r.reserved.every(d=>d.state==='reserved_policy'&&d.localTime==='20:30'))})
test('fully reserved policy produces no new proposals and is not queue evidence',()=>{const r=dailyReservationPreview(window,project(policy(),window));assert.equal(r.status,'no_proposals');assert.equal(r.policyReservedDays,30);assert.equal(r.reservedOccasions,0);assert.equal(r.plannedOccasions,0);assert.equal(r.projection,null);assert.equal(r.authorizesPublication,false);assert.equal(r.allowedSpendSek,0)})
test('paused and disabled plans are not silently freed',()=>{const p=policy();p.enabled=false;p.ownerPublicationHold.paused=true;const r=project(p,window);assert.equal(r.active,false);assert.equal(r.paused,true);assert.equal(r.reserved.length,30)})
test('missing policy is unknown, never a free window',()=>assert.equal(project(null,window).status,'unknown'))
test('missing day in topic plan is unknown',()=>{const p=policy();p.topicPlan.shift();assert.equal(project(p,window).status,'unknown')})
test('missing production event reference is unknown',()=>{const p=policy();p.calendarProductionEvents.shift();assert.equal(project(p,window).status,'unknown')})
test('duplicate topic dates or production refs are rejected',()=>{const p=policy();p.topicPlan.push(p.topicPlan[0]);assert.equal(project(p,window).status,'unknown');const q=policy();q.calendarProductionEvents[1].eventId=q.calendarProductionEvents[0].eventId;assert.equal(project(q,window).status,'unknown')})
test('invalid channel pair or policy timezone is rejected',()=>{const p=policy();p.topicPlan[0].channels=['facebook','linkedin'];assert.equal(project(p,window).status,'unknown');assert.equal(project({...policy(),timeZone:'UTC'},window).status,'unknown')})
test('nonmatching daily limits or manual capacity policy are rejected',()=>{assert.equal(project({...policy(),maxOccasionsPerLocalDay:2},window).status,'unknown');assert.equal(project({...policy(),manualPublicationCountsTowardDailyLimit:false},window).status,'unknown')})
test('invalid dates, invalid local time and inconsistent topic timing rejected',()=>{assert.equal(project({...policy(),startsOn:'2026-11-31'},window).status,'unknown');assert.equal(project({...policy(),publishLocal:'24:00'},window).status,'unknown');const p=policy();p.topicPlan[0].publishLocal='17:00';assert.equal(project(p,window).status,'unknown')})
test('inclusive end date and partial overlap reserve only in-policy dates',()=>{const r=project(policy(),{...window,range:{...range,fromDate:'2026-12-30',toDateExclusive:'2027-01-29'}});assert.equal(r.status,'known');assert.deepEqual(r.reserved.map(d=>d.date),['2026-12-30','2026-12-31']);assert.equal(r.fullyReserved,false);assert.equal(dailyReservationPreview(window,r),null)})
test('expired owner plan reserves no invented January dates',()=>{const r=project(policy(),{...window,range:{...range,fromDate:'2027-01-01',toDateExclusive:'2027-01-31'}});assert.equal(r.status,'known');assert.equal(r.reserved.length,0);assert.equal(r.fullyReserved,false)})
