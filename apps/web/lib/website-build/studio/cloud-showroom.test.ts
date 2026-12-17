import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest'
import {createHash,randomUUID} from 'node:crypto'
import {POST} from '../../../app/api/website-build/studio/showroom/route'
import {cloudScene,packScene,partSize} from './cloud-showroom'
import type {LocalScene} from './local-showroom'
function glb(overrides:Record<string,unknown>={}) {
  const json=JSON.stringify({
    asset:{version:'2.0'},buffers:[{byteLength:partSize}],bufferViews:[{buffer:0,byteLength:partSize}],
    accessors:[{componentType:5126,type:'VEC3',count:3,bufferView:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],nodes:[{mesh:0}],scenes:[{nodes:[0]}],
    ...overrides
  })
  const bytes=new TextEncoder().encode(json.padEnd(Math.ceil(json.length/4)*4))
  const data=new ArrayBuffer(28+bytes.length+partSize)
  new Uint32Array(data,0,5).set([0x46546c67,2,data.byteLength,bytes.length,0x4e4f534a])
  new Uint8Array(data,20).set(bytes)
  new Uint32Array(data,20+bytes.length,2).set([partSize,0x004e4942])
  return Buffer.from(data)
}

const fake=vi.hoisted(()=>({db:null as unknown,access:null as unknown,blocked:false}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>fake.db}))
vi.mock('@/lib/auth/project-access',()=>({resolveProjectAccess:async()=>fake.access}))
vi.mock('../acceptance-target',()=>({acceptanceTargetDenial:()=>fake.blocked?new Response(null,{status:503}):null}))
const owner=randomUUID(),project=randomUUID(),scope={operator:owner,project}
const scene:LocalScene={file:null,demo:'bottle',turn:134,zoom:128,shot:1,night:true,looks:[2,0]}
const objects=new Map<string,Blob>()
const storage={
  upload:async(path:string,data:ArrayBuffer)=>{objects.set(path,new Blob([data]));return {error:null}},
  download:async(path:string)=>({data:objects.get(path)}),
  list:async(dir:string)=>({data:objects.has(dir+'/scene.bin')?[{name:'scene.bin'}]:[]}),
  createSignedUrl:async(path:string,seconds:number)=>({data:{signedUrl:'https://test.invalid/'+path+'?ttl='+seconds}}),
  remove:async(paths:string[])=>{paths.forEach(path=>objects.delete(path));return {error:null}}
}
let paused=false,archived=false,isPublic=false
const db={
  from:(table:string)=>{
    const conditions:Record<string,string>={}
    return {eq(key:string,value:string){conditions[key]=value;return this},select(){return this},
      async maybeSingle(){
        if(conditions.owner_id!==owner)throw Error('No owner constraint')
        if(table==='projects'&&conditions.id===project)return {data:{id:project,execution_paused:paused}}
        if(table==='project_lifecycle'&&conditions.project_id===project)return {data:{state:archived?'archived':'active'}}
        throw Error('Wrong project')
      }}
  },
  storage:{getBucket:async()=>({data:{public:isPublic}}),from:(bucket:string)=>{expect(bucket).toBe('media-assets-private');return storage}}
}
const req=(action:string,data?:Uint8Array,origin='http://localhost',id=project)=>POST(new Request('http://localhost/api/website-build/studio/showroom?project='+id+'&action='+action,{
  method:'POST',headers:{host:'localhost',origin,'content-length':String(data?.length??0),'content-type':'application/octet-stream'},body:data?new Uint8Array(data):undefined
}))
beforeEach(()=>{
  fake.db=db;fake.access={ok:true,userId:owner,allowedProjectIds:[project]};fake.blocked=false
  paused=archived=isPublic=false;objects.clear()
  vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
    if(url.startsWith('https://test.invalid/')){
      expect(new URL(url).search).toBe('?ttl=60')
      return new Response(objects.get(new URL(url).pathname.slice(1)))
    }
    const action=new URL(url,'http://localhost').searchParams.get('action')!
    return req(action,init.body?new Uint8Array(await (init.body as Blob).arrayBuffer()):undefined)
  })
})
afterEach(()=>{vi.unstubAllGlobals()})
describe('private Studio drafts',()=>{
  it('rejects unsafe previews, cross-origin requests, bad scopes and anonymous sessions',async()=>{
    fake.blocked=true;expect((await req('load')).status).toBe(503);fake.blocked=false
    expect((await req('delete',undefined,'https://other.invalid')).status).toBe(403)
    expect((await req('load',undefined,undefined,randomUUID())).status).toBe(403)
    expect((await req('part8')).status).toBe(400)
    expect((await req('part0',new Uint8Array(partSize+1))).status).toBe(400)
    fake.access={ok:false,response:new Response(null,{status:401})}
    expect((await req('commit')).status).toBe(401)
    expect(objects.size).toBe(0)
  })
  it('fails closed on archived, paused and public storage',async()=>{
    paused=true;expect((await req('load')).status).toBe(403)
    paused=false;archived=true;expect((await req('delete')).status).toBe(403)
    archived=false;isPublic=true;expect((await req('part0',new Uint8Array(8))).status).toBe(503)
    expect(objects.size).toBe(0)
  })
  it('restores a multi-part GLB and camera, and removes all copies',async()=>{
    const car=glb()
    expect(car.length).toBeGreaterThan(partSize)
    const file=new File([new Uint8Array(car)],'private.glb')
    expect(await cloudScene(scope)).toBeUndefined()
    await cloudScene(scope,{...scene,file})
    expect([...objects.keys()]).toEqual(['studio-private-v1/'+owner+'/'+project+'/scene.bin'])
    const restored=await cloudScene(scope)
    expect({...restored,file:null}).toEqual(scene)
    expect(Buffer.from(await restored!.file!.arrayBuffer()).equals(car)).toBe(true)
    await cloudScene(scope,null);expect(objects.size).toBe(0)
  })
  it('preserves the prior draft on corrupted, missing or invalid content',async()=>{
    await cloudScene(scope,scene)
    const packed=await packScene({...scene,turn:59})
    const end=new Uint8Array(36)
    new DataView(end.buffer).setUint32(0,packed.length)
    expect((await req('commit',end)).status).toBe(409)
    packed[5]=0
    await req('part0',packed)
    expect((await req('commit',end)).status).toBe(409)
    end.set(createHash('sha256').update(packed).digest(),4)
    expect((await req('commit',end)).status).toBe(422)
    expect(await cloudScene(scope)).toEqual(scene)
  })
})
