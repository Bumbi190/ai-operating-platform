import {describe,it,expect} from 'vitest'
import {readFileSync} from 'node:fs'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {CompanyMetricsVisibility,businessMetricsPreferenceKey,readBusinessMetricsHidden,writeBusinessMetricsHidden} from '@/components/platform/overview/CompanyMetricsVisibility'
type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>
function memory():StorageLike&{entries:Map<string,string>}{
 const entries=new Map<string,string>()
 return {entries,getItem:k=>entries.get(k)??null,setItem:(k,v)=>{entries.set(k,v)},removeItem:k=>{entries.delete(k)}}
}
describe('business metrics visibility preference',()=>{
 it('starts visible and does not store any preference until interaction',()=>{
  const storage=memory();expect(readBusinessMetricsHidden(storage,'dashboard')).toBe(false);expect(readBusinessMetricsHidden(storage,'project-statistics')).toBe(false);expect(storage.entries.size).toBe(0)
 })
 it('stores only a fixed view flag; project preference is distinct from dashboard',()=>{
  const storage=memory();writeBusinessMetricsHidden(storage,'dashboard',true)
  expect(readBusinessMetricsHidden(storage,'dashboard')).toBe(true)
  expect(readBusinessMetricsHidden(storage,'project-statistics')).toBe(false)
  expect([...storage.entries]).toEqual([[businessMetricsPreferenceKey('dashboard'),'1']])
  writeBusinessMetricsHidden(storage,'project-statistics',true);writeBusinessMetricsHidden(storage,'dashboard',false)
  expect(readBusinessMetricsHidden(storage,'dashboard')).toBe(false);expect(readBusinessMetricsHidden(storage,'project-statistics')).toBe(true)
  expect([...storage.entries]).toEqual([[businessMetricsPreferenceKey('project-statistics'),'1']])
 })
 it('treats malformed values, missing storage and blocked access as visible default',()=>{
  const storage=memory();storage.setItem(businessMetricsPreferenceKey('dashboard'),'unexpected')
  expect(readBusinessMetricsHidden(storage,'dashboard')).toBe(false)
  const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}}
  expect(readBusinessMetricsHidden(blocked,'dashboard')).toBe(false);expect(()=>writeBusinessMetricsHidden(blocked,'dashboard',true)).not.toThrow();expect(()=>writeBusinessMetricsHidden(blocked,'dashboard',false)).not.toThrow()
  expect(readBusinessMetricsHidden(null,'dashboard')).toBe(false)
 })
 it('SSR keeps the body hidden until the browser has checked preferences to avoid a flash',()=>{
  const html=renderToStaticMarkup(React.createElement(CompanyMetricsVisibility,{view:'dashboard',children:React.createElement('section',null,'Teststatistik')}))
  expect(html).toContain('aria-expanded="false"')
  expect(html).toContain('disabled=""')
  expect(html).toContain('hidden=""')
  expect(html).toContain('Läser visningsval')
  expect(html).toContain('Teststatistik')
 })
 it('both actual entry components wrap the business slot only, keeping operations outside',()=>{
  const dashboard=readFileSync('components/platform/overview/OverviewDashboard.tsx','utf8')
  const project=readFileSync('components/platform/overview/ProjectStatistics.tsx','utf8')
  expect(dashboard).toContain('<CompanyMetricsVisibility view="dashboard">')
  expect(project).toContain('<CompanyMetricsVisibility view="project-statistics">')
  expect(dashboard.indexOf('</CompanyMetricsVisibility>')).toBeLessThan(dashboard.indexOf('aria-label="Dina projekt"'))
  expect(project.indexOf('</CompanyMetricsVisibility>')).toBeLessThan(project.indexOf('aria-label="Tidsperiod"'))
 })
})
