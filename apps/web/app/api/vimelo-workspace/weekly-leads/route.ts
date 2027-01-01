import {readScopeCookie,readScopePost,rejectScope,scopeReply} from '@/lib/auth/vimelo-scoped-server'
import {scopedWeeklyMutation} from '@/lib/vimelo-sales/scoped-weekly-server'
export const dynamic='force-dynamic'
export const runtime='nodejs'
export async function POST(request:Request){
 const token=readScopeCookie(request)
 if(!token)return rejectScope(403)
 const input=await readScopePost(request,4096)
 if(!input.ok)return rejectScope(input.status)
 const status=await scopedWeeklyMutation(token,input.body)
 const code={saved:200,unchanged:200,conflict:409,not_found:404,invalid:400,disabled:503,unavailable:503,rate_limited:429}[status]??503
 return scopeReply({status},code)
}
