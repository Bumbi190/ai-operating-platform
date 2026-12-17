import {describe,expect,it} from 'vitest'
import {interpolate,shots,lookBrief,finishes} from './showroom'

describe('showroom',()=>{
  it('uses the shorter path over the angular seam',()=>{
    const a={...shots[0],yaw:175}, b={...shots[0],yaw:-175}
    expect(interpolate(a,b,.5).yaw).toBe(180)
    expect(interpolate(b,a,.5).yaw).toBe(-180)
  })
  it('eases in and clamps camera motion',()=>{
    expect(interpolate(shots[0],shots[1],-1)).toEqual({yaw:0,pitch:9,distance:1})
    expect(interpolate(shots[0],shots[1],.01).yaw).toBeCloseTo(0,2)
    expect(interpolate(shots[0],shots[1],1.2).pitch).toBeCloseTo(shots[1].pitch)
  })
  it('keeps material changes independent and excludes originals',()=>{
    const brief=lookBrief(1,[1,0,3])
    expect(brief).toContain('Profil')
    expect(brief).toContain('yta 1')
    expect(brief).not.toContain('yta 2')
    expect(brief).toContain(finishes[3].color)
    expect(lookBrief(0,[0,0])).not.toContain('yta ')
  })
})
