import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { authUrl, encodeSession, decodeSession } from '../lib/media/pixel-alibi-session.ts'
const cfg={clientId:'fixture-client',clientSecret:'fixture-secret',origin:'https://app.omniraos.se',key:randomBytes(32)}
test('Google consent never reuses publisher app access or asks for upload',()=>{
  const url=authUrl(cfg,'test-state','test-challenge')
  assert.equal(url.origin,'https://accounts.google.com')
  assert.equal(url.searchParams.get('include_granted_scopes'),'false')
  assert.equal(url.searchParams.get('code_challenge_method'),'S256')
  assert.equal(url.searchParams.get('scope').includes('upload'),false)
  assert.equal(url.searchParams.get('redirect_uri'),'https://app.omniraos.se/api/media/pixel-alibi-analytics')
})
test('cookies refuse wrong operator, purpose, expired or modified payloads',()=>{
  const payload={actor:'user:first',until:60000,value:'fixture-refresh-secret'}
  const sealed=encodeSession(cfg,'grant',payload)
  assert.ok(!sealed.includes(payload.value))
  assert.equal(decodeSession(cfg,'grant',sealed,'user:first',59999)?.value,payload.value)
  assert.equal(decodeSession(cfg,'grant',sealed,'user:other',59999),null)
  assert.equal(decodeSession(cfg,'state',sealed,'user:first',59999),null)
  assert.equal(decodeSession(cfg,'grant',sealed,'user:first',60000),null)
  const [iv,tag,body]=sealed.split('.')
  const corrupt=iv+'.'+tag+'.'+(body[0]==='A'?'B':'A')+body.slice(1)
  assert.equal(decodeSession(cfg,'grant',corrupt,'user:first',59999),null)
})
