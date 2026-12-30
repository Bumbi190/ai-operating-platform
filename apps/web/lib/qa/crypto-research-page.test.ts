import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest'
const mock=vi.hoisted(()=>({getUser:vi.fn(),isOperator:vi.fn(),read:vi.fn()}))
vi.mock('@/lib/supabase/server',()=>({createClient:async()=>({auth:{getUser:mock.getUser}})}))
vi.mock('@/lib/auth/platform-operator',()=>({isPlatformOperatorEmail:mock.isOperator}))
vi.mock('@/lib/crypto-lab/research-owner-snapshot',()=>({readResearchSnapshot:mock.read}))
vi.mock('@/components/platform/crypto-lab/ResearchAutoRefresh',()=>({ResearchAutoRefresh:()=>null}))
vi.mock('@/components/platform/os/OSPage',()=>({OSPage:({children}:{children:React.ReactNode})=>React.createElement('main',null,children)}))
vi.mock('next/navigation',()=>({notFound:()=>{throw Error('NOT_FOUND')}}))
import Page from '../../app/(platform)/crypto-lab/research/page'
describe('research dashboard owner page',()=>{
 beforeEach(()=>{mock.getUser.mockReset();mock.isOperator.mockReset();mock.read.mockReset();mock.getUser.mockResolvedValue({data:{user:{id:'owner',email:'owner@example.test'}},error:null});mock.isOperator.mockReturnValue(true)})
 it('does not read storage before operator authentication',async()=>{mock.isOperator.mockReturnValue(false);await expect(Page()).rejects.toThrow('NOT_FOUND');expect(mock.read).not.toHaveBeenCalled()})
 it('shows no invented positions if snapshot missing',async()=>{mock.read.mockResolvedValue(null);const html=renderToStaticMarkup(await Page());expect(html).toContain('Ingen verifierad synk ännu');expect(html).not.toContain('LONG');expect(mock.read).toHaveBeenCalledWith(expect.anything(),'owner')})
 it('renders only observed entry details with explicit unavailable marks, stale report',async()=>{
   const at='2026-12-15T13:00:00.000Z'; const f={at,priceUsd:123,quantity:1,feeUsd:1}
   mock.read.mockResolvedValue({asOf:'2020-12-15T13:00:00.000Z',openCount:1,closedOOS:1,formalForwardClosed:0,source:{iteration:'iteration-1-observed-continuity'},strategies:[{id:'mean',name:'Mean Reversion',frequency:'1h',equityUsd:9990,returnPct:-0.1,closedOOS:1,openPosition:f,closedTrades:[{entry:f,exit:{...f,priceUsd:120},pnlUsd:-5}]}]})
   const html=renderToStaticMarkup(await Page());expect(html).toContain('Inaktuell snapshot');expect(html).toContain('Mean Reversion');expect(html).toContain('LONG');expect(html).toContain('Ej verifierat');expect(html).toContain('Avslutade OOS-affärer');expect(html).not.toContain('Verifierat lönsamma strategier: 1')
 })
})
afterEach(()=>vi.unstubAllGlobals())
it('prices a fresh long net of entry fee and hides stale quotes',async()=>{
 const now=Date.now(),at=new Date(now-30000).toISOString()
 mock.getUser.mockResolvedValue({data:{user:{id:'owner',email:'owner@example.test'}},error:null})
 mock.isOperator.mockReturnValue(true)
 mock.read.mockResolvedValue({asOf:at,openCount:1,closedOOS:0,source:{iteration:'ledger-'+(now-30000)},strategies:[{id:'mean',name:'Mean Reversion',frequency:'1h',equityUsd:10000,returnPct:0,closedOOS:0,openPosition:{at,priceUsd:100,quantity:2,feeUsd:1},closedTrades:[]}]})
 for(const age of [1000,120000]){
  vi.stubGlobal('fetch',async()=>({ok:true,json:async()=>({error:[],result:{XXBTZUSD:[['110','1',(now-age)/1000]]}})}))
  const html=renderToStaticMarkup(await Page())
  expect(html.includes('19,00')).toBe(age===1000)
 }
})
