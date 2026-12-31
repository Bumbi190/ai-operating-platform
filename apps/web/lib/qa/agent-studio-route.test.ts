import {describe,it,expect,vi,beforeEach} from 'vitest'
const state=vi.hoisted(()=>({user:null as null|{id:string}, error:null as unknown, db:{marker:'test-db'},calls:[] as unknown[]}))
vi.mock('@/lib/supabase/server',()=>({createClient:async()=>({auth:{getUser:async()=>({data:{user:state.user},error:state.error})}})}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>{state.calls.push('admin');return state.db}}))
vi.mock('next/navigation',()=>({redirect:(path:string)=>{throw Error('REDIRECT '+path)}}))
vi.mock('@/lib/agent-studio/model',()=>({buildAgentStudioModel:async(db:unknown,id:string)=>{state.calls.push([db,id]);return {projects:[],available:{projects:true,agents:true,workflows:true,runs:true},generatedAt:'2026-12-31T12:00:00Z'}}}))
vi.mock('@/components/platform/vnext/AgentStudioView',()=>({AgentStudioView:()=>null}))
import AgentStudioPage from '@/app/(platform)/organisation/agent-studio/page'
beforeEach(()=>{state.user=null;state.error=null;state.calls.length=0})
describe('native route entry',()=>{
 it('redirects unauthenticated without opening an admin DB',async()=>{await expect(AgentStudioPage()).rejects.toThrow('REDIRECT /login');expect(state.calls).toEqual([])})
 it('redirects on session error even if user field present',async()=>{state.user={id:'owner'};state.error='failed';await expect(AgentStudioPage()).rejects.toThrow('REDIRECT /login');expect(state.calls).toEqual([])})
 it('passes only verified session ID to read model, produces actual view props',async()=>{state.user={id:'owner'};const element=await AgentStudioPage();expect(state.calls).toEqual(['admin',[state.db,'owner']]);expect(element.props.model.projects).toEqual([])})
})
