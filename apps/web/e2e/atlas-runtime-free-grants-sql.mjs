import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
const modulePath=process.argv[2]
if(!modulePath)throw Error('Provide the PGlite module entry file')
const {PGlite}=await import(pathToFileURL(modulePath).href)
const db=new PGlite()
const owner='3b372d65-3247-4abc-963f-fc259fe6dd78', other='38bce2ef-fbd0-4b54-a65c-3a4ca7ca22bf', grant='4e8ba37e-b419-4d93-bd8a-f81a29dc65c4'
const table='public.atlas_gemini_free_trial_grants'
try {
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls; create schema auth;create table auth.users(id uuid primary key);')
 await db.exec(await readFile(new URL('../supabase/migrations/20261211113000_atlas_gemini_free_trial_grants.sql',import.meta.url),'utf8'))
 await db.query('insert into auth.users(id) values($1),($2)',[owner,other])
 await assert.rejects(db.query('insert into '+table+"(user_id,expires_at) values($1,now()+interval '6 minutes')",[owner]),e=>e.code==='23514')
 await db.query('insert into '+table+"(grant_id,user_id,expires_at) values($1,$2,now()+interval '2 minutes')",[grant,owner])
 await assert.rejects(db.query('insert into '+table+"(user_id,expires_at) values($1,now()+interval '2 minutes')",[owner]),e=>e.code==='23505')
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role)
  await assert.rejects(db.query('select grant_id from '+table),e=>e.code==='42501')
  await assert.rejects(db.query('update '+table+' set claimed_at=now()'),e=>e.code==='42501')
 }
 await db.exec('set role service_role')
 await assert.rejects(db.query('insert into '+table+"(user_id,expires_at) values($1,now()+interval '2 minutes')",[owner]),e=>e.code==='42501')
 await assert.rejects(db.query('update '+table+' set expires_at=now()'),e=>e.code==='42501')
 const sql='update '+table+' set claimed_at=now() where grant_id=$1 and user_id=$2 and claimed_at is null and expires_at>now() returning grant_id'
 assert.equal((await db.query(sql,[grant,other])).rows.length,0)
 const attempts=await Promise.all([db.query(sql,[grant,owner]),db.query(sql,[grant,owner])])
 assert.deepEqual(attempts.map(x=>x.rows.length).sort(),[0,1])
 console.log('PASS: database only admits one owner claim, grants expire, anonymous and authenticated roles cannot read or write')
}finally{await db.close()}
