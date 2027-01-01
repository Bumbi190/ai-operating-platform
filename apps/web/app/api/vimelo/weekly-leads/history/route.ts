import { NextResponse } from 'next/server'
import {loadWeeklyHistory} from '@/lib/vimelo-sales/weekly-leads-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=15
const headers={'Cache-Control':'private, no-store'}
export async function GET(request:Request){
 const query=new URL(request.url).searchParams,id=query.get('id'),raw=query.get('before')
 if(!id||query.getAll('id').length!==1||query.getAll('before').length>1||Array.from(query.keys()).some(k=>k!=='id'&&k!=='before')||
   (raw!==null&&!/^[1-9][0-9]{0,9}$/.test(raw)))return NextResponse.json({status:'invalid'},{status:400,headers})
 const result=await loadWeeklyHistory(id,raw===null?null:Number(raw))
 if(result.state==='ready')return NextResponse.json(result.history,{headers})
 return NextResponse.json({status:result.state},{status:result.state==='not_found'?404:result.state==='invalid'?400:result.state==='disabled'?409:503,headers})
}
