import {describe,expect,it} from 'vitest'
import {localKey,validScene,type LocalScene} from './local-showroom'

const scene:LocalScene={file:null,demo:'car',turn:103,zoom:135,shot:2,night:true,looks:[0,3]}

describe('local showroom',()=>{
  it('keeps owner and project separate even with delimiters',()=>{
    expect(localKey({operator:'a:b',project:'c'})).not.toEqual(localKey({operator:'a',project:'b:c'}))
    expect(()=>localKey({operator:'',project:'abc'})).toThrow()
    expect(()=>localKey({operator:'a',project:' '})).toThrow()
  })
  it('validates camera and finish selections before restoration',()=>{
    expect(validScene(scene)).toBe(true)
    for(const patch of [{turn:-1},{zoom:176},{shot:99},{looks:[-1]},{looks:[1.5]}]){
      expect(validScene({...scene,...patch})).toBe(false)
    }
  })
})
