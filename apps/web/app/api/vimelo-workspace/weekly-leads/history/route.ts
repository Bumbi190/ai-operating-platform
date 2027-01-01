import {exactFields,readScopeCookie,readScopePost,rejectScope,scopeReply} from '@/lib/auth/vimelo-scoped-server'
import {scopedWeeklyHistory} from '@/lib/vimelo-sales/scoped-weekly-server'
export const dynamic='force-dynamic'
export const runtime='nodejs'
export async function POST(request:Request){
 const token=readScopeCookie(request)
 if(!token)return rejectScope(403)
 const input=await readScopePost(request)
 if(!input.ok)return rejectScope(input.status)
 if(!exactFields(input.body,['id','before'])||typeof input.body.id!=='string'||!(input.body.before===null||typeof input.body.before==='number'))return rejectScope(400)
 const r=await scopedWeeklyHistory(token,input.body.id,input.body.before)
 if(r.state==='ready')return scopeReply(r.history,200)
 return rejectScope(r.state==='not_found'?404:r.state==='invalid'?400:r.state==='rate_limited'?429:503)
}
