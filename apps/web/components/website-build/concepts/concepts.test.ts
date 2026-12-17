import {describe,it,expect} from 'vitest'
import {parseBatch,brief} from './concepts'
const lead={name:'Kafé A',city:'Osby',sector:'Kafé',source:'https://example.org/',title:'Dagens fika',body:'Välj fika',fact:'Kafé i Osby',cta:'Välj',idea:'en meny med veckodagar',layout:0,tone:'Ros',photo:'data:image/jpeg;base64,/9j/2Q=='}
const read=(items:unknown[])=>parseBatch(JSON.stringify({version:1,items}))
describe('Atlas local concept review',()=>{
 it('starts in review and keeps generated drafts out of the builder',()=>{
  const [x]=read([lead])
  expect(x.stage).toBe('Ny')
  expect(x.draft).toContain(lead.idea)
  expect(brief(x)).not.toContain(x.draft)
  expect(brief(x)).not.toContain(x.photo)
  expect(read([{...x,note:'Färger'}])[0].note).toBe('Färger')
 })
 it('rejects duplicate names, remote preview images, unsafe sources and excessive counts',()=>{
  expect(()=>read([lead,{...lead,name:' kafé A '}])).toThrow()
  for(const change of [{source:'javascript:alert(1)'},{source:'https://auth@example.org'},{photo:'https://example.org'},{tone:'constructor'},{layout:3}])expect(()=>read([{...lead,...change}])).toThrow()
  expect(()=>read(Array.from({length:21},(_,i)=>({...lead,name:String(i)})))).toThrow()
 })
})
