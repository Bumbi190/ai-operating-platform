import { describe, expect, it } from 'vitest'
import { classifyTransportFailure, ProviderDispatchUnknownError } from '@/lib/media/job/dispatch'
const safe = () => ({ code: 'ENOTFOUND' })
const reset = () => ({ code: 'ECONNRESET' })
const wrapper = (cause: unknown) => Object.assign(new TypeError('fetch failed'), { cause })
describe('transport proof is complete rather than a single favorable code', () => {
  it.each([
    ['mixed aggregate', () => wrapper(new AggregateError([safe(), reset()]))],
    ['reverse mixed aggregate', () => wrapper(new AggregateError([reset(), safe()]))],
    ['unknown aggregate member', () => wrapper(new AggregateError([safe(), new Error('unclassified')]))],
    ['contradictory outer code', () => Object.assign(new Error('reset'), { code: 'ECONNRESET', cause: safe() })],
    ['contradictory inner code', () => Object.assign(new Error('dns'), { code: 'ENOTFOUND', cause: reset() })],
    ['outer abort', () => Object.assign(new Error('aborted'), { name: 'AbortError', cause: safe() })],
    ['nested timeout', () => wrapper(Object.assign(new Error('timed out'), { name: 'TimeoutError', cause: safe() }))],
    ['explicit prior ambiguity', () => new ProviderDispatchUnknownError({provider:'fixture',observation:'response_lost',detail:'fixture',cause:safe()})],
    ['malformed non-array errors property', () => ({ code: 'ENOTFOUND', errors: {} })],
    ['empty aggregate with safe outer code', () => Object.assign(new AggregateError([]),{code:'ENOTFOUND'})],
    ['cycle', () => { const x:{code:string;cause?:unknown}={code:'ENOTFOUND'}; x.cause=x;return x }],
    ['truncated chain', () => ({code:'ENOTFOUND',cause:Array.from({length:8}).reduce<unknown>(x=>({cause:x}),reset())})],
    ['oversized aggregate', () => wrapper(new AggregateError(Array.from({length:33},safe)))],
    ['throwing accessor', () => ({code:'ENOTFOUND',get cause(){throw Error('fixture getter')}})],
    ['response marker', () => ({code:'ENOTFOUND',status:502})],
    ['dispatch marker', () => ({code:'ENOTFOUND',mayHaveDispatched:true})],
  ] as const)('rejects %s', (_label,make) => expect(classifyTransportFailure(make()).sent).toBe('unknown'))
  it.each([
    ['single code', () => safe()],
    ['fetch wrapper', () => wrapper(safe())],
    ['all connect failures', () => wrapper(new AggregateError([safe(),{code:'ECONNREFUSED'}]))],
    ['nested wrappers', () => wrapper(wrapper(safe()))],
    ['dense plain aggregate with own safe outer code', () => ({code:'ENOTFOUND',errors:[safe()]})],
  ] as const)('preserves %s', (_label,make) => expect(classifyTransportFailure(make())).toEqual({sent:false,code:'ENOTFOUND'}))
})


import { runInNewContext } from 'node:vm'
describe('descriptor-safe transport evidence', () => {
  it('does not execute an iterator that hides a contradictory aggregate member', () => {
    let calls=0
    const err=new AggregateError([safe(),reset()])
    Object.defineProperty(err.errors, Symbol.iterator, { value: function*(){calls++;yield safe()}, configurable: true })
    const verdict=classifyTransportFailure(err)
    expect(verdict.sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('does not let an empty custom iterator license a safe outer code', () => {
    let calls=0
    const err=Object.assign(new AggregateError([reset()]),{code:'ENOTFOUND'})
    Object.defineProperty(err.errors, Symbol.iterator, { value: function*(){calls++}, configurable: true })
    expect(classifyTransportFailure(err).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('does not execute an own getter that supplies a favorable code', () => {
    let calls=0
    const err={get code(){calls++;return 'ENOTFOUND'}}
    expect(classifyTransportFailure(err).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('does not execute an inherited getter', () => {
    let calls=0
    const err=Object.create({get code(){calls++;return 'ENOTFOUND'}})
    expect(classifyTransportFailure(err).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('does not execute a cause getter that hides evidence', () => {
    let calls=0
    const err={code:'ENOTFOUND',get cause(){calls++;return undefined}}
    expect(classifyTransportFailure(err).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('rejects holes and accessor-backed aggregate members', () => {
    let calls=0
    const sparse=new Array(2);sparse[0]=safe()
    expect(classifyTransportFailure({errors:sparse}).sent).toBe('unknown')
    const members=[safe(),reset()]
    Object.defineProperty(members,'1',{get(){calls++;return safe()}})
    expect(classifyTransportFailure({errors:members}).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('rejects accessors for native aggregate entries without reading them', () => {
    let calls=0
    const err=new AggregateError([safe(),reset()])
    Object.defineProperty(err.errors,'1',{get(){calls++;return safe()}})
    expect(classifyTransportFailure(err).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it.each(['unknown',null,undefined,1,{}])('rejects present malformed dispatch marker %j', marker => {
    expect(classifyTransportFailure({code:'ENOTFOUND',mayHaveDispatched:marker}).sent).toBe('unknown')
  })
  it('rejects proxies without triggering reflection or property traps', () => {
    let calls=0
    const err=new Proxy(safe(),{
      get(t,p,r){calls++;return Reflect.get(t,p,r)},
      getOwnPropertyDescriptor(t,p){calls++;return Reflect.getOwnPropertyDescriptor(t,p)},
      getPrototypeOf(t){calls++;return Reflect.getPrototypeOf(t)},
    })
    expect(classifyTransportFailure(err).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('rejects a proxy-backed prototype without invoking traps', () => {
    let calls=0
    const proto=new Proxy({},{
      get(t,p,r){calls++;return Reflect.get(t,p,r)},
      getOwnPropertyDescriptor(t,p){calls++;return Reflect.getOwnPropertyDescriptor(t,p)},
    })
    const err=Object.assign(Object.create(proto),safe())
    expect(classifyTransportFailure(err).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('rejects proxy-backed aggregate storage without invoking traps', () => {
    let calls=0
    const errors=new Proxy([safe()],{get(t,p,r){calls++;return Reflect.get(t,p,r)}})
    expect(classifyTransportFailure({errors}).sent).toBe('unknown')
    expect(calls).toBe(0)
  })
  it('rejects inherited data evidence rather than treating it as proof', () => {
    expect(classifyTransportFailure(Object.create(safe())).sent).toBe('unknown')
  })
  it('supports dense plain and cross-realm aggregate evidence when all entries agree', () => {
    expect(classifyTransportFailure({errors:[safe(),{code:'ECONNREFUSED'}]})).toEqual({sent:false,code:'ENOTFOUND'})
    const err=runInNewContext("new AggregateError([{code:'ENOTFOUND'},{code:'ECONNREFUSED'}])")
    expect(classifyTransportFailure(err)).toEqual({sent:false,code:'ENOTFOUND'})
  })
  it('allows only an explicit false data marker and rejects recorded response observations', () => {
    expect(classifyTransportFailure({...safe(),mayHaveDispatched:false})).toEqual({sent:false,code:'ENOTFOUND'})
    for(const value of [{...safe(),observation:'response_lost'},{...safe(),dispatchObservation:'remote_confirmed'},{...safe(),response:undefined}])
      expect(classifyTransportFailure(value).sent).toBe('unknown')
  })
})
