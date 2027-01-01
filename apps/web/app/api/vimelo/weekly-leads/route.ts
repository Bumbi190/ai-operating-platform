import {NextResponse} from 'next/server'
import {assertSameOrigin} from '@/lib/atlas/executive/http'
import {mutateWeeklyLead} from '@/lib/vimelo-sales/weekly-leads-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=15
const headers={'Cache-Control':'private, no-store'}
const response=(status:number,result:string)=>NextResponse.json({status:result},{status,headers})
async function boundedBody(request:Request):Promise<unknown>{
 const declared=request.headers.get('content-length')
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>4096))throw new Error('size')
 const reader=request.body?.getReader()
 if(!reader)throw new Error('body')
 const pieces:Uint8Array[]=[];let size=0
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();throw new Error('size')}pieces.push(value)}
 }finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0
 for(const part of pieces){bytes.set(part,offset);offset+=part.byteLength}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
}
export async function POST(request:Request){
 const denied=assertSameOrigin(request)
 if(denied)return denied
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??'')||new URL(request.url).search)return response(400,'invalid')
 let raw:unknown;try{raw=await boundedBody(request)}catch{return response(400,'invalid')}
 const result=await mutateWeeklyLead(raw)
 return response(result==='added'?201:result==='saved'||result==='unchanged'?200:
  result==='not_found'?404:result==='invalid'?422:result==='unavailable'?503:409,result)
}
