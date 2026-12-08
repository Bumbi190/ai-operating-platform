import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  createAdminClient: vi.fn(),
  voice: vi.fn(),
  render: vi.fn(),
  images: vi.fn(),
  uploadAudio: vi.fn(),
  uploadTiming: vi.fn(),
  uploadImage: vi.fn(),
  logRun: vi.fn(),
  alert: vi.fn(),
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: fake.createAdminClient }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: {
  getUser: async () => ({ data: { user: { id: 'synthetic-owner' } } }),
} }) }))
vi.mock('@/lib/atlas/isolation', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/atlas/isolation')>()),
  getAllowedProjectIds: async () => [projectId],
}))
vi.mock('@/lib/media/lambda-render', () => ({ startLambdaRender: fake.render }))
vi.mock('@/lib/media/elevenlabs', () => ({ generateVoiceover: fake.voice }))
vi.mock('@/lib/media/ideogram', () => ({ generateNewsImages: fake.images }))
vi.mock('@/lib/media/storage', () => ({
  uploadAudio: fake.uploadAudio,
  uploadTimingData: fake.uploadTiming,
  uploadSceneImage: fake.uploadImage,
}))
vi.mock('@/lib/media/run-log', () => ({ logRun: fake.logRun }))
vi.mock('@/lib/media/alert', () => ({ sendPipelineAlert: fake.alert }))
vi.mock('@/lib/media/retry', () => ({ withRetry: (fn: () => unknown) => fn(), nextRetryDelayMs: () => 1000, isPermanentByStatusText: () => false }))
import { voiceCanaryContentSha256 } from '@/lib/media/voice-canary-policy'
import { POST as runManualVoice } from '@/app/api/media/voice/route'
import { POST as runManualRender } from '@/app/api/media/render/start/route'
import { GET as runStep3 } from '@/app/api/media/cron/step3/route'
import { GET as runStep2 } from '@/app/api/media/cron/step2/route'
import { GET as runRetry } from '@/app/api/media/cron/pipeline-retry/route'
import { validatedVoiceOrphanRecoveryStartAt } from '@/lib/media/voice-orphan-recovery-policy'

const projectId = 'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'
const scriptId = 'd95b077a-a977-4a48-b596-b89459f0518e'
const latestScript = {
  id: scriptId, project_id: projectId, hook: 'A source-grounded news hook',
  script: 'Short sourced news summary.', voice_status: 'none',
  voice_attempts: 0, version: 7, generated_at: '2026-10-23T10:00:00.000Z', updated_at: '2026-10-23T10:07:00.000Z',
  quality_score: { passed: true }, video_status: 'none', media_news_items: { title: 'News title' },
}
type Recorded = { table: string; method: string; args: unknown[] }
const operations: Recorded[] = []
let step2Script: typeof latestScript | null = { ...latestScript }
let claimResult: { data: { id: string; video_status?: string; project_id?: string; audio_url?: string; timing_url?: string } | null; error: { message: string } | null } = { data: { id: scriptId }, error: null }
let claimQueue: Array<typeof claimResult> | null = null
let clockAtClaim: string | null = null
let orphanCandidates: Array<{ id: string }> = [{ id: scriptId }]
let orphanCreatedAt = '2026-10-23T10:00:00.000Z'
let missingPromptProject = false
function query(table: string) {
  const filters: Recorded[] = []
  const q = {
    select(...args: unknown[]) { operations.push({ table, method: 'select', args });return q },
    update(...args: unknown[]) { operations.push({ table, method: 'update', args });return q },
    in(...args: unknown[]) { operations.push({ table, method: 'in', args }); filters.push({ table, method: 'in', args }); return q },
    eq(...args: unknown[]) { operations.push({ table, method: 'eq', args }); filters.push({ table, method: 'eq', args });return q },
    neq(...args: unknown[]) { operations.push({ table, method: 'neq', args });filters.push({table,method:'neq',args});return q },
    is(...args: unknown[]) { operations.push({ table, method: 'is', args });filters.push({table,method:'is',args});return q },
    or(...args: unknown[]) { operations.push({ table, method: 'or', args });filters.push({table,method:'or',args});return q },
    lt(...args: unknown[]) { operations.push({table,method:'lt',args});filters.push({table,method:'lt',args});return q },
    gte(...args: unknown[]) { operations.push({table,method:'gte',args});filters.push({table,method:'gte',args});return q },
    order(...args: unknown[]) { operations.push({table,method:'order',args});return q },
    limit(...args: unknown[]) { operations.push({table,method:'limit',args}); return q },
    async single() { return {data:step2Script,error:null} },
    async maybeSingle() {
      if (table==='projects') return {data:missingPromptProject?null:{id:projectId},error:null}
      if (clockAtClaim) { vi.setSystemTime(new Date(clockAtClaim)); clockAtClaim = null }
      return claimQueue?.shift() ?? claimResult
    },
    then(resolve: (x: unknown)=>unknown, reject?:(e:unknown)=>unknown) {
      const isVoiceOrphan=table==='media_scripts'&&filters.some(f=>f.method==='or' && f.args[0]==='voice_status.eq.none,voice_status.is.null')
      const lower = filters.filter(f=>f.method==='gte'&&f.args[0]==='generated_at')
        .map(f=>Date.parse(String(f.args[1])))
      const upper = filters.filter(f=>f.method==='lt'&&f.args[0]==='generated_at')
        .map(f=>Date.parse(String(f.args[1])))
      const time = Date.parse(orphanCreatedAt)
      const isWithinRange = lower.every(v=>time>=v) && upper.every(v=>time<v)
      return Promise.resolve({data:isVoiceOrphan?(isWithinRange?orphanCandidates:[]):null,error:null}).then(resolve,reject)
    },
  }
  return q
}
const db = { from: vi.fn((table:string)=>query(table)) }
beforeEach(() => {
  vi.clearAllMocks();operations.length=0
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-23T10:20:00Z'))
  vi.stubEnv('CRON_SECRET','synthetic-cron-secret')
  vi.stubEnv('NEXT_PUBLIC_SITE_URL','https://app.omniraos.se')
  vi.stubEnv('H1_SPEND_GATE','1')
  vi.stubEnv('MEDIA_PROMPT_VOICE_CANARY_RECEIPT','')
  vi.stubEnv('MEDIA_PROMPT_VOICE_ORPHAN_RECOVERY_ENABLED','true')
  vi.stubEnv('MEDIA_PROMPT_VOICE_ORPHAN_RECOVERY_FROM_UTC','2026-10-23T10:00:00.000Z')
  step2Script={...latestScript}
  claimResult={data:{id:scriptId},error:null}
  claimQueue=null
  clockAtClaim=null
  orphanCandidates=[{id:scriptId}]
  orphanCreatedAt='2026-10-23T10:00:00.000Z'
  missingPromptProject=false
  fake.createAdminClient.mockReturnValue(db)
  fake.voice.mockResolvedValue({audioBuffer:Buffer.from('SYNTHETIC'),durationMs:9000,words:[]})
  fake.images.mockResolvedValue(['https://fixture.test/scene'])
  fake.uploadAudio.mockResolvedValue('storage://audio')
  fake.uploadTiming.mockResolvedValue('storage://timing')
  fake.uploadImage.mockResolvedValue('storage://image')
  fake.logRun.mockResolvedValue({})
  fake.alert.mockResolvedValue(undefined)
})
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals()})
function request(path:string){return new Request('https://app.omniraos.se'+path,{headers:{Authorization:'Bearer synthetic-cron-secret'}})}

describe('Step2 never duplicates paid voice/image generation',()=>{
  it('denies missing cron secret before any database or provider call',async()=>{
    const x=await runStep2(new Request('https://app.omniraos.se/api/media/cron/step2'))
    expect(x.status).toBe(401)
    expect(fake.createAdminClient).not.toHaveBeenCalled()
    expect(fake.voice).not.toHaveBeenCalled()
  })
  it('an existing ready voice cannot be regenerated by a scriptId override',async()=>{
    step2Script={...latestScript,voice_status:'ready'}
    const res=await runStep2(request('/api/media/cron/step2?scriptId='+scriptId))
    expect((await res.json()).status).toBe('nothing_to_do')
    expect(fake.voice).not.toHaveBeenCalled()
    expect(fake.images).not.toHaveBeenCalled()
  })
  it('a lost compare-and-set claim stops before any provider dispatch',async()=>{
    claimResult={data:null,error:null}
    const res=await runStep2(request('/api/media/cron/step2?scriptId='+scriptId))
    expect((await res.json()).status).toBe('nothing_to_do')
    expect(fake.voice).not.toHaveBeenCalled()
    expect(fake.images).not.toHaveBeenCalled()
    expect(operations.some(o=>o.method==='update'&&JSON.stringify(o.args).includes('generating'))).toBe(true)
    expect(operations.some(o=>o.method==='eq'&&o.args[0]==='voice_status'&&o.args[1]==='none')).toBe(true)
  })
  it('two concurrent claimants trigger only one paid voice/image request',async()=>{
    claimQueue=[{data:{id:scriptId},error:null},{data:null,error:null}]
    const [a,b]=await Promise.all([
      runStep2(request('/api/media/cron/step2?scriptId='+scriptId)),
      runStep2(request('/api/media/cron/step2?scriptId='+scriptId)),
    ])
    const statuses=[(await a.json()).status,(await b.json()).status].sort()
    expect(statuses).toEqual(['nothing_to_do','step2_done'])
    expect(fake.voice).toHaveBeenCalledTimes(1)
    expect(fake.images).toHaveBeenCalledTimes(1)
  })
  it('a database claim error fails closed before dispatch',async()=>{
    claimResult={data:null,error:{message:'synthetic-db-failure'}}
    const res=await runStep2(request('/api/media/cron/step2?scriptId='+scriptId))
    expect(res.status).toBe(503)
    expect(fake.voice).not.toHaveBeenCalled()
    expect(fake.images).not.toHaveBeenCalled()
  })
  it('successful claim dispatches one voice and one image request',async()=>{
    const res=await runStep2(request('/api/media/cron/step2?scriptId='+scriptId))
    expect((await res.json()).status).toBe('step2_done')
    expect(fake.voice).toHaveBeenCalledTimes(1)
    expect(fake.images).toHaveBeenCalledTimes(1)
    expect(operations.some(o=>o.method==='eq'&&o.args[0]==='project_id'&&o.args[1]===projectId)).toBe(true)
    expect(['published_at','audio_url','timing_url'].every(col => operations.some(o=>o.method==='is'&&o.args[0]===col&&o.args[1]===null))).toBe(true)
  })
  it('manual failed retry cannot exceed three attempts',async()=>{
    step2Script={...latestScript,voice_status:'failed',voice_attempts:3}
    const res=await runStep2(request('/api/media/cron/step2?scriptId='+scriptId))
    expect((await res.json()).status).toBe('nothing_to_do')
    expect(fake.voice).not.toHaveBeenCalled()
  })
  it('a recoverable failed attempt can be claimed with an observed attempt count',async()=>{
    step2Script={...latestScript,voice_status:'failed',voice_attempts:2}
    const res=await runStep2(request('/api/media/cron/step2?scriptId='+scriptId))
    expect((await res.json()).status).toBe('step2_done')
    expect(operations.some(o=>o.method==='eq'&&o.args[0]==='voice_attempts'&&o.args[1]===2)).toBe(true)
  })
})

describe('The Prompt pipeline retry finds late approved voice orphans only',()=>{
  it('never runs a provider without a valid cron authorization',async()=>{
    const res=await runRetry(new Request('https://app.omniraos.se/api/media/cron/pipeline-retry'))
    expect(res.status).toBe(401)
    expect(fake.createAdminClient).not.toHaveBeenCalled()
  })
  it('recovers a delayed approved voice-less script after ten minutes, scoped to The Prompt',async()=>{
    const calls:string[]=[]
    vi.stubGlobal('fetch',vi.fn(async(input:string)=>{calls.push(input);return new Response('{}',{status:200})}))
    const response=await runRetry(request('/api/media/cron/pipeline-retry'))
    const body=await response.json()
    expect(body.voiceOrphanRescued).toEqual([{scriptId,ok:true,status:200}])
    expect(calls).toEqual(['https://app.omniraos.se/api/media/cron/step2?scriptId='+scriptId])
    expect(operations.some(o=>o.method==='eq'&&o.args[0]==='project_id'&&o.args[1]===projectId)).toBe(true)
    expect(operations.some(o=>o.method==='is'&&o.args[0]==='audio_url'&&o.args[1]===null)).toBe(true)
    expect(operations.some(o=>o.method==='is'&&o.args[0]==='published_at'&&o.args[1]===null)).toBe(true)
    expect(operations.some(o=>o.method==='lt'&&o.args[0]==='generated_at'&&o.args[1]===new Date('2026-10-23T10:10:00Z').toISOString())).toBe(true)
    expect(operations.some(o=>o.method==='gte'&&o.args[0]==='generated_at'&&o.args[1]===new Date('2026-10-23T04:20:00Z').toISOString())).toBe(true)
  })
  it('simulates one fresh approved script through competing retry ticks and the real step2 handler', async () => {
    // Each tick can observe the same pre-claim fixture. Only one conditional
    // update succeeds. All provider, storage and database calls are test doubles.
    claimQueue = [{ data: { id: scriptId }, error: null }, { data: null, error: null }]
    const responses: string[] = []
    const internalFetch = vi.fn(async (input: string, init?: RequestInit) => {
      const expected = 'https://app.omniraos.se/api/media/cron/step2?scriptId=' + scriptId
      expect(String(input)).toBe(expected)
      const req = new Request(input, init)
      expect(req.headers.get('authorization')).toBe('Bearer synthetic-cron-secret')
      const res = await runStep2(req)
      responses.push((await res.clone().json()).status)
      return res
    })
    vi.stubGlobal('fetch', internalFetch)

    const ticks = await Promise.all([
      runRetry(request('/api/media/cron/pipeline-retry')),
      runRetry(request('/api/media/cron/pipeline-retry')),
    ])
    expect(ticks.map(tick => tick.status)).toEqual([200, 200])
    expect(responses.sort()).toEqual(['nothing_to_do', 'step2_done'])
    expect(internalFetch).toHaveBeenCalledTimes(2)
    expect(fake.voice).toHaveBeenCalledTimes(1)
    expect(fake.images).toHaveBeenCalledTimes(1)
    expect(fake.uploadAudio).toHaveBeenCalledTimes(1)
  })
  it('requires an explicit UTC activation lower bound even if the paid flag and spend gate are enabled',async()=>{
    vi.stubEnv('MEDIA_PROMPT_VOICE_ORPHAN_RECOVERY_FROM_UTC','')
    const calls=vi.fn()
    vi.stubGlobal('fetch',calls)
    const res=await runRetry(request('/api/media/cron/pipeline-retry'))
    const body=await res.json()
    expect(body.voiceOrphanCandidates).toBe(1)
    expect(body.voiceOrphanRescued).toEqual([])
    expect(calls).not.toHaveBeenCalled()
  })
  it.each(['garbage','2026-10-23T12:00:00+02:00','2026-02-30T10:00:00Z','2026-10-23T10:15:00Z'])('refuses malformed, local-time or premature recovery cutover %s',async (startAt)=>{
    vi.stubEnv('MEDIA_PROMPT_VOICE_ORPHAN_RECOVERY_FROM_UTC',startAt)
    const calls=vi.fn()
    vi.stubGlobal('fetch',calls)
    const res=await runRetry(request('/api/media/cron/pipeline-retry'))
    expect((await res.json()).voiceOrphanRescued).toEqual([])
    expect(calls).not.toHaveBeenCalled()
  })
  it('does not backfill a historical 11 AM script created before a newly approved cutover',async()=>{
    orphanCreatedAt='2026-10-23T09:00:55.596Z'
    const calls=vi.fn()
    vi.stubGlobal('fetch',calls)
    const res=await runRetry(request('/api/media/cron/pipeline-retry'))
    const body=await res.json()
    expect(body.voiceOrphanCandidates).toBe(0)
    expect(body.voiceOrphanRescued).toEqual([])
    expect(calls).not.toHaveBeenCalled()
    expect(operations.some(o=>o.method==='gte' && o.args[0]==='generated_at' && o.args[1]==='2026-10-23T10:00:00.000Z')).toBe(true)
  })
  it('preserves pre-cutover monitoring when the paid feature remains disabled',async()=>{
    vi.stubEnv('MEDIA_PROMPT_VOICE_ORPHAN_RECOVERY_ENABLED','')
    orphanCreatedAt='2026-10-23T09:00:55.596Z'
    const calls=vi.fn()
    vi.stubGlobal('fetch',calls)
    const body=await (await runRetry(request('/api/media/cron/pipeline-retry'))).json()
    expect(body.voiceOrphanCandidates).toBe(1)
    expect(body.voiceOrphanRescued).toEqual([])
    expect(calls).not.toHaveBeenCalled()
  })
  it('validates ISO UTC cutovers and refuses invalid or too-recent timestamps',()=>{
    const now=new Date('2026-10-23T10:20:00Z')
    expect(validatedVoiceOrphanRecoveryStartAt('2026-10-23T10:00:00Z',now)).toBe('2026-10-23T10:00:00.000Z')
    expect(validatedVoiceOrphanRecoveryStartAt('2026-10-23T10:00:00.000Z',now)).toBe('2026-10-23T10:00:00.000Z')
    for(const invalid of ['', 'tomorrow','2026-10-23T12:00:00+02:00','2026-02-30T10:00:00Z','2026-10-23T10:11:00Z']) {
      expect(validatedVoiceOrphanRecoveryStartAt(invalid,now)).toBeNull()
    }
  })
  it('does not dispatch a paid voice recovery by default, but reports a safe candidate count',async()=>{
    vi.stubEnv('MEDIA_PROMPT_VOICE_ORPHAN_RECOVERY_ENABLED','')
    const calls=vi.fn()
    vi.stubGlobal('fetch',calls)
    const res=await runRetry(request('/api/media/cron/pipeline-retry'))
    const body=await res.json()
    expect(body.voiceOrphanRescued).toEqual([])
    expect(body.voiceOrphanCandidates).toBe(1)
    expect(calls).not.toHaveBeenCalled()
  })
  it('refuses paid recovery when the hard spend gate is not enforced',async()=>{
    vi.stubEnv('H1_SPEND_GATE','0')
    const calls=vi.fn()
    vi.stubGlobal('fetch',calls)
    const res=await runRetry(request('/api/media/cron/pipeline-retry'))
    expect((await res.json()).voiceOrphanRescued).toEqual([])
    expect(calls).not.toHaveBeenCalled()
  })
  it('does nothing if the The Prompt project cannot be resolved',async()=>{
    missingPromptProject=true
    const calls=vi.fn()
    vi.stubGlobal('fetch',calls)
    const res=await runRetry(request('/api/media/cron/pipeline-retry'))
    expect((await res.json()).voiceOrphanRescued).toEqual([])
    expect(calls).not.toHaveBeenCalled()
  })
})

describe('one-script voice canary', () => {
  const expiry = '2026-10-23T10:40:00.000Z'
  const ticket = (params = {}) => vi.stubEnv('MEDIA_PROMPT_VOICE_CANARY_RECEIPT',
    JSON.stringify({ scriptId, version: 7, expiresAt: expiry,
      contentSha256: voiceCanaryContentSha256(latestScript.hook, latestScript.script), ...params }))
  const voice = (params = '?voiceCanary=1&scriptId=' + scriptId) =>
    runStep2(request('/api/media/cron/step2' + params))
  const writes = () => operations.filter(op => op.method === 'update').map(op => op.args[0])
  const hold = { status: 'draft', video_status: 'voice_canary_hold', voice_status: 'generating' }

  it('refuses an authenticated request when no owner-configured ticket exists', async () => {
    expect((await voice()).status).toBe(409)
    expect(fake.createAdminClient).not.toHaveBeenCalled()
  })

  it('refuses wrong or repeated IDs, expired tickets and a disabled spend gate before DB access', async () => {
    ticket()
    expect((await voice('?voiceCanary=1&scriptId=another')).status).toBe(409)
    expect((await voice('?voiceCanary=1&scriptId=' + scriptId + '&scriptId=' + scriptId)).status).toBe(409)
    ticket({ expiresAt: '2026-10-23T10:19:00.000Z' })
    expect((await voice()).status).toBe(409)
    ticket()
    vi.stubEnv('H1_SPEND_GATE', '0')
    expect((await voice()).status).toBe(409)
    expect(fake.createAdminClient).not.toHaveBeenCalled()
    expect(fake.voice).not.toHaveBeenCalled()
  })

  it('selects and claims the exact version, sets a render hold and writes no publishable approval', async () => {
    ticket()
    fake.voice.mockImplementationOnce(async () => {
      expect(writes()).toEqual([hold])
      return {audioBuffer: Buffer.from('SYNTHETIC'), durationMs: 9000, words: []}
    })
    const response = await voice()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'voice_canary_held', rendering: false, scriptId })
    expect(operations.some(op => op.method === 'eq' && op.args[0] === 'version' && op.args[1] === 7)).toBe(true)
    expect(operations.some(op => op.method === 'eq' && op.args[0] === 'updated_at' && op.args[1] === latestScript.updated_at)).toBe(true)
    expect(writes()[1]).toMatchObject({ voice_status: 'ready' })
    expect(writes()[1]).not.toHaveProperty('status')
    expect(writes()[1]).not.toHaveProperty('video_status')
    expect(fake.voice).toHaveBeenCalledTimes(1)
    expect(fake.images).toHaveBeenCalledTimes(1)
  })

  it('does not claim a stale, unreviewed, different-version or foreign row', async () => {
    ticket()
    for (const patch of [
      { generated_at: '2026-10-22T10:00:00.000Z' },
      { version: 8 },
      { script: 'Different text at the same version' },
      { hook: 'Different hook at the same version' },
      { quality_score: { passed: false } },
      { project_id: 'foreign-project' },
    ]) {
      step2Script = { ...latestScript, ...patch }
      expect((await voice()).status).toBe(409)
    }
    expect(writes()).toEqual([])
    expect(fake.voice).not.toHaveBeenCalled()
  })

  it('reserves the selected script from ordinary cron and named step2 calls', async () => {
    ticket()
    expect(await (await voice('?scriptId=' + scriptId)).json()).toMatchObject({ status: 'nothing_to_do' })
    expect(await (await voice('')).json()).toMatchObject({ status: 'nothing_to_do' })
    expect(operations.some(op => op.method === 'neq' && op.args[0] === 'id' && op.args[1] === scriptId)).toBe(true)
    expect(fake.voice).not.toHaveBeenCalled()
  })

  it('releases the ordinary reservation after expiry for a script not yet held', async () => {
    ticket({ expiresAt: '2026-10-23T10:19:00.000Z' })
    expect(await (await voice('?scriptId=' + scriptId)).json()).toMatchObject({ status: 'step2_done' })
    expect(fake.voice).toHaveBeenCalledTimes(1)
    expect(writes()[0]).toEqual({ voice_status: 'generating' })
  })

  it('preserves the applied hold across ticket expiry and refuses new paid attempts', async () => {
    ticket()
    clockAtClaim = '2026-10-23T10:40:00.000Z'
    const result = await voice()
    expect(await result.json()).toMatchObject({ status: 'voice_canary_reconcile', rendering: false })
    expect(writes()).toEqual([hold])
    expect(fake.voice).not.toHaveBeenCalled()
    expect(fake.images).not.toHaveBeenCalled()
    step2Script = { ...latestScript, video_status: 'voice_canary_hold' }
    expect(await (await voice('?scriptId=' + scriptId)).json()).toMatchObject({ status: 'nothing_to_do' })
    expect(writes()).toEqual([hold])
  })

  it('refuses manual voice for a reserved or held script, even after expiry if already held', async () => {
    const manualVoice = () => runManualVoice(new Request('https://app.omniraos.se/api/media/voice', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ script_id: scriptId, text: 'synthetic' }),
    }))
    ticket()
    claimResult = { data: { id: scriptId, project_id: projectId, video_status: 'none' }, error: null }
    expect((await manualVoice()).status).toBe(409)
    ticket({ expiresAt: '2026-10-23T10:19:00.000Z' })
    claimResult = { data: { id: scriptId, project_id: projectId, video_status: 'voice_canary_hold' }, error: null }
    expect((await manualVoice()).status).toBe(409)
    expect(writes()).toEqual([])
    expect(fake.voice).not.toHaveBeenCalled()
    expect(fake.uploadAudio).not.toHaveBeenCalled()
  })

  it('holds a provider failure without changing the row to a retryable state', async () => {
    ticket()
    fake.voice.mockRejectedValueOnce(new Error('synthetic provider failure'))
    const response = await voice()
    expect(response.status).toBe(500)
    expect(await response.json()).toMatchObject({ status: 'voice_canary_reconcile', rendering: false })
    expect(writes()).toEqual([hold])
    expect(fake.alert).not.toHaveBeenCalled()
  })

  it('never retries or calls a provider after a lost atomic canary claim', async () => {
    ticket()
    claimResult = { data: null, error: null }
    expect(await (await voice()).json()).toMatchObject({ status: 'nothing_to_do' })
    expect(writes()).toEqual([hold])
    expect(fake.voice).not.toHaveBeenCalled()
    expect(fake.images).not.toHaveBeenCalled()
  })

  it('refuses an authenticated manual render for a held script with ready assets', async () => {
    claimResult = { data: { id: scriptId, project_id: projectId, video_status: 'voice_canary_hold',
      audio_url: 'https://fixture.test/audio', timing_url: 'https://fixture.test/timing' }, error: null }
    const response = await runManualRender(new Request('https://app.omniraos.se/api/media/render/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scriptId }),
    }))
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Voice canary render hold' })
    expect(fake.render).not.toHaveBeenCalled()
    expect(writes()).toEqual([])
  })

  it('refuses named step3 even if a held script has been selected', async () => {
    step2Script = { ...latestScript, video_status: 'voice_canary_hold', voice_status: 'ready' }
    const response = await runStep3(request('/api/media/cron/step3?scriptId=' + scriptId))
    expect(await response.json()).toEqual({ status: 'nothing_to_do', reason: 'Voice canary render hold' })
    expect(writes()).toEqual([])
    expect(fake.images).not.toHaveBeenCalled()
  })
})
