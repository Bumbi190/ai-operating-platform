import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const {PGlite}=await import(pathToFileURL(process.argv[2]).href)
const db=new PGlite()
const migrations=new URL('../supabase/migrations/',import.meta.url)
const apply=async suffix=>{const f=readdirSync(migrations).find(x=>x.endsWith('_'+suffix+'.sql'));assert.ok(f);await db.exec(readFileSync(new URL(f,migrations),'utf8'))}
const owner='ebd22222-2222-4222-8222-222222222222'
const member='ebd33333-3333-4333-8333-333333333333'
const from=new Date(Date.now()-3600000).toISOString()
const until=new Date(Date.now()+3600000).toISOString()
await db.exec("create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create table public.omnira_organization_memberships(user_id uuid,role text,revoked_at timestamptz)")
await apply('atlas_gemini_free_trial_grants')
await db.query("insert into auth.users values ($1),($2)",[owner,member])
await db.query("insert into public.omnira_organization_memberships values ($1,'owner',null),($2,'member',null)",[owner,member])
const call=async (id,start=from,end=until)=>(await db.query('select public.admit_atlas_gemini_paid_demo($1::uuid,$2::timestamptz,$3::timestamptz) as until',[id,start,end])).rows[0].until
if(process.argv.includes('--without-migration'))await call(owner)
await apply('atlas_gemini_paid_demo_admission')
for(const role of ['anon','authenticated']){
  await db.exec('set role '+role)
  await assert.rejects(call(owner),/permission denied/)
  await db.exec('reset role')
}
await db.exec('set role service_role')
assert.equal(await call(member),null)
assert.equal(await call(owner,new Date(Date.now()+60000).toISOString(),until),null)
const claims=await Promise.all([call(owner),call(owner),call(owner)])
assert.equal(claims.filter(Boolean).length,1)
await db.exec('reset role')
const expire=()=>db.query("update public.atlas_gemini_free_trial_grants set created_at=now()-interval '61 seconds',claimed_at=now()-interval '61 seconds',expires_at=now()-interval '1 second' where user_id=$1",[owner])
for(let n=0;n<5;n++){
 await expire();await db.exec('set role service_role');assert.ok(await call(owner));await db.exec('reset role')
}
await expire();await db.exec('set role service_role');assert.equal(await call(owner),null);await db.exec('reset role')
await db.query("update public.omnira_organization_memberships set revoked_at=now() where user_id=$1",[owner])
await db.exec('set role service_role')
assert.equal(await call(owner,new Date(Date.now()-10000).toISOString(),until),null)
await db.exec('reset role')
assert.equal((await db.query('select count(*)::int as n from public.atlas_gemini_free_trial_grants')).rows[0].n,6)
await db.close()
console.log('PASS client roles denied, member denied, future blocked, one at a time, repeat allowed, six total and revoke blocks')
