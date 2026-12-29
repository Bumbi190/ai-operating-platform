import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { compileFunction, createContext } from 'node:vm'
import ts from 'typescript'

// Exercise the actual entry in a VM without any browser, network or audio devices.
const entry = new URL('../components/platform/vnext/AtlasGeminiOwnerEntry.tsx', import.meta.url)
const { outputText } = ts.transpileModule(readFileSync(entry, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
})
const approved = { mode: 'owner-preview', assistant: true, paidDemo: true, grantConfigured: true }
const trusted = { isTrusted: true }
const noop = () => {}

function mount(t, options = {}) {
  const direct = { current: null }
  const events = [], sockets = [], cleanups = [], buffers=[],refs=[]
  let inputNode
  const hooks = {
    useCallback: fn => fn,
    useRef: current => {const r={current};refs.push(r);return r},
    useState: initial => [initial, noop],
    useEffect: fn => cleanups.push(fn()),
    useImperativeHandle: (ref, create) => { if (ref) ref.current = create() },
  }
  const imports = {
    react: hooks,
    'react/jsx-runtime': { jsx: noop, jsxs: noop },
    './AtlasLiveContext': { useLiveNavigation: () => ({}) },
    './AtlasLiveAids': {},
    './AtlasSearchResult': {},
    '@/lib/atlas/voice-pilot/live-strato-draft': {},
    './AtlasHomeVNext.module.css': { default: {} },
    'lucide-react': {},
    '@/lib/atlas/voice-pilot/live-turn': {},
    '@/lib/atlas/voice-pilot/owner-call': { startOwnerRingback: () => noop },
    '@/lib/atlas/voice-pilot/pcm': { waitForOwnerAudioPlayback: async () => true, createPcmResampler: () => pcm=>pcm, pcm16:pcm=>new Uint8Array(pcm.length*2) },
  }
  const node = () => ({ gain: {}, connect: noop, disconnect: noop })
  class AudioContext {
    resume() { events.push('resume'); return Promise.resolve() }
    close() { events.push('release'); return Promise.resolve() }
    createMediaStreamSource() { events.push('connected'); return node() }
    createGain = node
    sampleRate=16000
    currentTime=1
    createScriptProcessor(){inputNode=node();return inputNode}
    createBuffer(channels,length,rate){return {duration:length/rate,getChannelData:()=>new Float32Array(length)}}
    createBufferSource(){
      const src={...node(),start:noop,stop(){src.stopped=true}}
      buffers.push(src)
      return src
    }
  }
  class WebSocket {
    readyState = 1
    listeners = {}
    constructor(url) { this.url = new URL(url); sockets.push(this) }
    addEventListener(name, fn) { this.listeners[name] = fn }
    sent=[]
    send(d){this.sent.push(d)}
    audio(){this.listeners.message({data:new ArrayBuffer(960)})}
    control(type){this.listeners.message({data:JSON.stringify({type})})}
    ready() { this.listeners.message({ data: JSON.stringify({ type: 'ready-call' }) }) }
    close() { this.readyState = 3 }
  }
  async function fetch(url) {
    events.push('owner')
    assert.equal(url, '/api/atlas/gemini-owner')
    const config = await (options.check ? options.check() : approved)
    return { ok: !!config, json: async () => config }
  }
  async function getUserMedia() {
    events.push('mic')
    await options.permission?.()
    return { getTracks: () => [{ stop: () => events.push('stop') }] }
  }
  const location = { href: 'https://test.invalid/atlas?ui=vnext&live=1' }
  const navigator = { mediaDevices: { getUserMedia } }
  const window = { location, navigator, AudioContext, addEventListener: noop, removeEventListener: noop }
  const parsingContext = createContext({
    window, navigator, location, fetch, AudioContext, WebSocket, URL, AbortController, AbortSignal,
    performance, setTimeout, clearTimeout, setInterval, clearInterval, ArrayBuffer, DataView, Float32Array,
  })
  const api = {}
  compileFunction(outputText, ['exports', 'require'], { parsingContext })(api, name => {
    assert.ok(Object.hasOwn(imports, name), name)
    return imports[name]
  })
  api.AtlasGeminiOwnerEntry({ direct, onActive: noop, call: options.call })
  t.after(() => { direct.current?.close(); for (const cleanup of cleanups) cleanup?.() })
  return { dial: direct.current, events, sockets, buffers, refs,
    mic:level=>inputNode.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(512).fill(level)}})
  }
}

test('mount, URL and untrusted events never dial; one trusted gesture resumes immediately and starts only one call', async t => {
  const { dial, events, sockets } = mount(t)
  dial.start({ isTrusted: false })
  await tick()
  assert.deepEqual(events, [])
  assert.equal(sockets.length, 0)
  dial.start(trusted)
  assert.equal(events[0], 'resume')
  dial.start(trusted)
  await tick()
  assert.deepEqual(events, ['resume', 'owner', 'mic'])
  assert.equal(sockets.length, 1)
  const [ws] = sockets
  assert.equal(ws.url.pathname, '/api/atlas/gemini-owner/stream')
  assert.deepEqual(Object.fromEntries(ws.url.searchParams), { call: '1', assist: 'system', memory: '1' })
  ws.ready()
  assert.ok(events.includes('connected'))
  dial.close()
  assert.equal(ws.readyState, 3)
  assert.ok(events.includes('stop') && events.includes('release'))
})

test('hangup while checking access or waiting for the microphone discards delayed results', async t => {
  for (const phase of ['owner', 'mic']) {
    let finish
    const pending = new Promise(resolve => { finish = resolve })
    const { dial, events, sockets } = mount(t, phase === 'owner' ? { check: () => pending } : { permission: () => pending })
    dial.start(trusted)
    await tick()
    assert.equal(events.at(-1), phase)
    dial.close()
    finish(approved)
    await tick()
    assert.ok(events.includes('release'))
    assert.equal(events.includes('mic'), phase === 'mic')
    assert.equal(events.includes('stop'), phase === 'mic')
    assert.equal(sockets.length, 0)
  }
})

test('failed or incomplete owner verification blocks media; a fresh audio-only start can retry', async t => {
  const denied = [null, { mode: 'preview' }, { assistant: false }, { paidDemo: false }, { grantConfigured: false }]
  const { dial, events, sockets } = mount(t, { check: () => {
    const patch = denied.shift()
    return patch === null ? null : { ...approved, ...patch }
  } })
  for (let i = 0; i < 5; i++) {
    dial.start(trusted)
    await tick()
    assert.equal(events.includes('mic'), false)
    assert.equal(sockets.length, 0)
  }
  dial.start(trusted, 'audio')
  await tick()
  assert.equal(sockets.length, 1)
  assert.deepEqual(Object.fromEntries(sockets[0].url.searchParams), { call: '1', assist: 'audio' })
})

test('microphone denial releases playback and a later click can retry', async t => {
  let denied = true
  const { dial, events, sockets } = mount(t, { permission: () => { if (denied) throw Error('denied') } })
  dial.start(trusted)
  await tick()
  assert.deepEqual(events, ['resume', 'owner', 'mic', 'release'])
  assert.equal(sockets.length, 0)
  denied = false
  dial.start(trusted)
  await tick()
  assert.equal(sockets.length, 1)
})

test('open microphone during greeting, lookups and playback, immediate cancellation, then a clean next reply',async t=>{
  for(const mode of ['system','audio']){
    const {dial,sockets,mic,buffers}=mount(t)
    dial.start(trusted,mode);await tick()
    const ws=sockets[0];ws.ready()
    ws.audio();mic(.09)
    assert.equal(ws.sent.length,1)
    ws.control('interrupt')
    assert.ok(buffers[0].stopped)
    ws.control('greeting-complete')
    ws.control('lookup');mic(.09);ws.control('lookup-finished')
    assert.equal(ws.sent.length,2)
    ws.audio();ws.audio();mic(.04)
    assert.equal(ws.sent.length,3)
    assert.equal(buffers.length,3)
    ws.control('interrupt');ws.control('turn-complete')
    assert.ok(buffers.every(b=>b.stopped&&b.onended===null))
    ws.audio();ws.control('turn-complete')
    assert.equal(buffers.length,4)
    mic(.09);mic(0);mic(0);mic(0)
    assert.ok(!buffers[3].stopped)
    for(let i=0;i<5;i++)mic(.08)
    assert.equal(buffers[3].stopped,true)
    ws.audio();assert.equal(buffers.length,5)
    dial.close()
    const n=ws.sent.length;mic(.5);assert.equal(ws.sent.length,n)
  }
})
test('manual stop drops late chunks of the old answer but does not close the socket or mute the mic',async t=>{
 const {dial,sockets,mic,buffers,refs}=mount(t)
 dial.start(trusted);await tick()
 const ws=sockets[0];ws.ready();ws.control('greeting-complete')
 ws.audio()
 const stop=refs.find(r=>r.current?.name==='stopAnswer')
 assert.ok(stop);stop.current()
 assert.equal(buffers[0].stopped,true)
 ws.audio();mic(.05)
 assert.equal(buffers.length,1)
 assert.equal(ws.sent.length,1)
 ws.control('turn-complete');ws.audio()
 assert.equal(buffers.length,2)
 assert.equal(ws.readyState,1)
 dial.close();assert.equal(stop.current,null)
})

test('a stale local desktop connection cannot hijack a direct call', async t => {
  let local = false
  const call = { disabled: true, startLocal: async () => { local = true }, cancel: {}, uplink: {}, onReady: noop }
  const { dial, sockets } = mount(t, { call })
  dial.start(trusted)
  await tick()
  assert.equal(local, false)
  assert.equal(sockets.length, 1)
})
