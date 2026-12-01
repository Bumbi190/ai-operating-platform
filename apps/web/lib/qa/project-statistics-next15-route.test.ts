import { describe,it,expect,vi,beforeEach,afterEach } from 'vitest'
import * as React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import StatisticsPage from '../../app/(platform)/projects/[slug]/statistics/page'
import {readProjectStatistics} from '@/lib/overview/project-statistics-reader'
const mock=vi.hoisted(()=>({notFound:vi.fn(()=>{throw Error('NOT_FOUND')})}))
vi.mock('next/navigation',()=>({notFound:mock.notFound}))
vi.mock('@/lib/overview/project-statistics-reader',()=>({readProjectStatistics:vi.fn()}))
vi.mock('@/components/platform/overview/ProjectStatistics',()=>({ProjectStatistics:()=>null}))
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal('React',React)})
afterEach(()=>vi.unstubAllGlobals())
const stats={name:'Fixture',slug:'test',period:7 as const,dates:[],costs:null,running:null,agents:null}
describe('Next 15 project statistics route',()=>{
 it('awaits both route promises and preserves the 30-day choice',async()=>{
   vi.mocked(readProjectStatistics).mockResolvedValue({...stats,period:30})
   renderToStaticMarkup(await StatisticsPage({params:Promise.resolve({slug:'test'}),searchParams:Promise.resolve({period:'30'})}))
   expect(readProjectStatistics).toHaveBeenCalledWith('test',30)
 })
 it('keeps the existing seven-day fallback for absent and other values',async()=>{
   vi.mocked(readProjectStatistics).mockResolvedValue(stats)
   for(const value of [undefined,'invalid',['30','7']]){
     renderToStaticMarkup(await StatisticsPage({params:Promise.resolve({slug:'test'}),searchParams:Promise.resolve({period:value})}))
   }
   expect(vi.mocked(readProjectStatistics).mock.calls).toEqual([['test',7],['test',7],['test',7]])
 })
 it('preserves the not-found boundary when the existing scoped reader returns null',async()=>{
   vi.mocked(readProjectStatistics).mockResolvedValue(null)
   await expect(StatisticsPage({params:Promise.resolve({slug:'not-owned'}),searchParams:Promise.resolve({})})).rejects.toThrow('NOT_FOUND')
   expect(mock.notFound).toHaveBeenCalledOnce()
 })
})
