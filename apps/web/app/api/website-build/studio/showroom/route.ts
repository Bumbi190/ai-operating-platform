import {createHash} from 'node:crypto'
import {resolveProjectAccess} from '@/lib/auth/project-access'
import {createAdminClient} from '@/lib/supabase/admin'
import {assertSameOrigin} from '@/lib/atlas/executive/http'
import {acceptanceTargetDenial} from '@/lib/website-build/acceptance-target'
import {parseScene,maxPacked,maxParts,partSize} from '@/lib/website-build/studio/cloud-showroom'

export const dynamic='force-dynamic'
export const runtime='nodejs'
const headers={'cache-control':'private, no-store'}
const reply=(status:number)=>new Response(null,{status,headers})
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const bucket='media-assets-private'

export async function POST(request:Request){
  const blocked=acceptanceTargetDenial('studio-showroom')
  if(blocked)return blocked
  const denied=assertSameOrigin(request)
  if(denied)return denied
  const access=await resolveProjectAccess()
  if(!access.ok)return access.response
  const params=new URL(request.url).searchParams
  const project=params.get('project')??'',action=params.get('action')??''
  if([...params.keys()].sort().join()!=='action,project'||!uuid.test(project)||!uuid.test(access.userId))return reply(400)
  if(!access.allowedProjectIds.includes(project))return reply(403)
  const parts=Array.from({length:maxParts},(_,i)=>'part'+i)
  if(!['delete','load','commit',...parts].includes(action))return reply(400)
  try {
    const db=createAdminClient()
    const owner=access.userId
    const row=await db.from('projects').select('id,execution_paused').eq('id',project).eq('owner_id',owner).maybeSingle()
    if(row.error||!row.data||row.data.execution_paused!==false)return reply(403)
    // The generated client predates this relation. Keep the adapter local to this query.
    type LifecycleQuery={eq(field:'project_id'|'owner_id',id:string):LifecycleQuery;maybeSingle():Promise<{data:{state:string}|null;error:unknown}>}
    const lifecycle=db as unknown as {from(name:'project_lifecycle'):{select(fields:'state'):LifecycleQuery}}
    const life=await lifecycle.from('project_lifecycle').select('state').eq('project_id',project).eq('owner_id',owner).maybeSingle()
    if(life.error||(life.data&&life.data.state!=='active'))return reply(403)
    const info=await db.storage.getBucket(bucket)
    if(info.error||info.data?.public!==false)return reply(503)
    const storage=db.storage.from(bucket)
    const dir='studio-private-v1/'+owner+'/'+project+'/'
    const target=dir+'scene.bin'
    const temporary=parts.map(part=>dir+part+'.bin')
    if(action==='delete'){
      const result=await storage.remove([target,...temporary])
      return reply(result.error?503:204)
    }
    if(action==='load'){
      const listing=await storage.list(dir.slice(0,-1),{search:'scene.bin',limit:10})
      if(listing.error)return reply(503)
      if(!listing.data.some(item=>item.name==='scene.bin'))return reply(204)
      const signed=await storage.createSignedUrl(target,60)
      if(signed.error||!signed.data?.signedUrl)return reply(503)
      return Response.json({url:signed.data.signedUrl},{headers})
    }
    const length=Number(request.headers.get('content-length'))
    if(!Number.isInteger(length)||length<1||length>partSize||request.headers.get('content-type')!=='application/octet-stream')return reply(400)
    const bytes=await request.arrayBuffer()
    if(bytes.byteLength!==length)return reply(400)
    const options={contentType:'application/octet-stream',cacheControl:'0',upsert:true}
    if(action!=='commit'){
      const result=await storage.upload(temporary[parts.indexOf(action)],bytes,options)
      return reply(result.error?503:204)
    }
    if(length!==36)return reply(400)
    const size=new DataView(bytes).getUint32(0)
    if(size<5||size>maxPacked)return reply(400)
    const packed=new Uint8Array(size)
    for(let i=0;i*partSize<size;i++){
      const part=await storage.download(temporary[i])
      if(part.error||part.data?.size!==Math.min(size-i*partSize,partSize))return reply(409)
      packed.set(new Uint8Array(await part.data.arrayBuffer()),i*partSize)
    }
    // Concurrent, incomplete or stale uploads must never overwrite the existing draft.
    if(!createHash('sha256').update(packed).digest().equals(new Uint8Array(bytes,4)))return reply(409)
    try {parseScene(packed.buffer)} catch {return reply(422)}
    const result=await storage.upload(target,packed.buffer,options)
    if(result.error)return reply(503)
    await storage.remove(temporary)
    return reply(204)
  } catch {return reply(503)}
}
