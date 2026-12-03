import {describe,expect,it} from 'vitest'
import type {SupabaseClient} from '@supabase/supabase-js'
import {resolveExecutionStop,resolveExecutionStopForContract,projectScope,GLOBAL_ONLY} from '@/lib/governance/execution-stop'
const PROJECT='11111111-1111-1111-8111-111111111111'
const row={global_paused:false,global_paused_at:null,global_paused_reason:null,project_requested:true,project_found:true,project_paused:false,project_paused_at:null,project_paused_reason:null}
const db=(data:unknown)=>({rpc:async()=>({data,error:null})}) as unknown as SupabaseClient
const enforcing=['AUTONOMOUS','OPERATOR_EXECUTION'] as const
describe('stop_state decision evidence must be explicit',()=>{
  it.each([
    ['missing global',[{}]],
    ['null global',[{global_paused:null}]],
    ['numeric global',[{global_paused:0}]],
    ['string global',[{global_paused:'true'}]],
    ['primitive row',[false]],
    ['nested array',[[{global_paused:false}]]],
    ['multiple rows',[{global_paused:false},{global_paused:true}]],
  ] as const)('refuses %s across both enforcing contexts',async(_name,data)=>{
    for(const context of enforcing)expect(await resolveExecutionStop(db(data),{context})).toMatchObject({allowed:false,reason:'stop_state_unavailable',resolution:'UNRESOLVED',globalPaused:null})
    expect(await resolveExecutionStop(db(data),{context:'OPERATOR_INTERACTIVE'})).toMatchObject({allowed:true,reason:null,resolution:'UNRESOLVED',globalPaused:null})
  })
  it.each([
    ['wrong scope',{project_requested:false}],
    ['missing scope',{project_requested:undefined}],
    ['nonboolean scope',{project_requested:'true'}],
    ['truthy found',{project_found:'true'}],
    ['missing paused',{project_paused:undefined}],
    ['null paused',{project_paused:null}],
    ['string paused',{project_paused:'true'}],
    ['numeric paused',{project_paused:0}],
  ] as const)('refuses project work with %s, without affecting global-only work',async(_name,patch)=>{
    const client=db([{...row,...patch}])
    for(const context of enforcing){
      expect(await resolveExecutionStopForContract(client,{context,scope:projectScope({projectId:PROJECT})},async()=>PROJECT)).toMatchObject({allowed:false,reason:'stop_state_unavailable',resolution:'UNRESOLVED',globalPaused:false,projectPaused:null})
      expect(await resolveExecutionStopForContract(client,{context,scope:GLOBAL_ONLY},async()=>null)).toMatchObject({allowed:true,resolution:'RESOLVED',globalPaused:false,projectPaused:null})
    }
    expect(await resolveExecutionStop(client,{context:'OPERATOR_INTERACTIVE',projectId:PROJECT})).toMatchObject({allowed:true,reason:null,resolution:'UNRESOLVED',projectPaused:null})
  })
  it('preserves the known broader pause when project evidence is malformed',async()=>{
    expect(await resolveExecutionStop(db([{...row,global_paused:true,project_paused:null}]),{context:'OPERATOR_EXECUTION',projectId:PROJECT})).toMatchObject({allowed:false,reason:'global_automation_paused',globalPaused:true,projectPaused:null,resolution:'UNRESOLVED'})
  })
  it('keeps clear and paused typed project decisions, and the existing singleton compatibility',async()=>{
    for(const context of enforcing){
      expect(await resolveExecutionStop(db(row),{context,projectId:PROJECT})).toMatchObject({allowed:true,resolution:'RESOLVED',projectPaused:false})
      expect(await resolveExecutionStop(db([{...row,project_paused:true}]),{context,projectId:PROJECT})).toMatchObject({allowed:false,reason:'project_execution_paused',resolution:'RESOLVED'})
    }
  })
  it('does not expose malformed display values as stop observations',async()=>{
    const result=await resolveExecutionStop(db([{...row,global_paused_at:123,global_paused_reason:{private:'fixture'},project_paused_reason:['fixture']}]),{context:'AUTONOMOUS',projectId:PROJECT})
    expect(result).toMatchObject({allowed:true,observed:{globalPausedAt:null,globalPausedReason:null,projectPausedReason:null}})
  })
})
