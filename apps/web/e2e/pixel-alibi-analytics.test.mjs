import test from 'node:test'
import assert from 'node:assert/strict'
import { PIXEL_CHANNEL_ID, readOnlyScopes, fetchPixelOverview } from '../lib/media/pixel-alibi-analytics.ts'

const scope = 'https://www.googleapis.com/auth/'
test('only the two allowed Google read scopes are accepted', () => {
  assert.equal(readOnlyScopes(scope+'youtube.readonly '+scope+'yt-analytics.readonly'), true)
  assert.equal(readOnlyScopes(scope+'youtube.readonly'), false)
  assert.equal(readOnlyScopes(scope+'youtube.readonly '+scope+'yt-analytics.readonly '+scope+'youtube.upload'), false)
})
test('stats requests use verified identity and only GET; rows by column name', async () => {
  let n=0
  const get=async (url, opts) => {
    n++
    assert.equal(opts.method,'GET')
    assert.equal(opts.headers.Authorization,'Bearer fixture')
    if(n===1) return Response.json({items:[{id:PIXEL_CHANNEL_ID}]})
    assert.equal(url.searchParams.get('ids'),'channel=='+PIXEL_CHANNEL_ID)
    assert.equal(url.searchParams.get('dimensions'),'day')
    return Response.json({columnHeaders:['estimatedMinutesWatched','day','views','subscribersLost','subscribersGained'].map(name=>({name})),rows:[[250,'2026-12-19',55,1,3],[40,'2026-12-18',6,0,1]]})
  }
  assert.deepEqual(await fetchPixelOverview('fixture',new Date('2026-12-20T14:00:00Z'),get), {views:61,watchMinutes:290,subscribersGained:4,subscribersLost:1,through:'2026-12-19'})
  assert.equal(n,2)
})
test('wrong channel never reaches analytics', async () => {
  let n=0
  await assert.rejects(fetchPixelOverview('fixture',new Date(),async()=>{n++;return Response.json({items:[{id:'wrong'}]})}), /wrong_channel/)
  assert.equal(n,1)
})
test('missing data remains null, and errors do not expose response bodies', async () => {
  const mock=(second)=>async url=>url.pathname.endsWith('/channels')?Response.json({items:[{id:PIXEL_CHANNEL_ID}]}):second
  assert.equal(await fetchPixelOverview('fixture',new Date(),mock(Response.json({rows:[]}))),null)
  await assert.rejects(fetchPixelOverview('fixture',new Date(),mock(new Response('secret message',{status:403}))),{message:'analytics_unavailable'})
})
