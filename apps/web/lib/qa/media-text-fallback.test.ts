import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ primaryContext: vi.fn(), anthropic: vi.fn(), openai: vi.fn() }))
vi.mock('@/lib/ai/anthropic', () => ({
  getAnthropic: (ctx: unknown) => {
    mocks.primaryContext(ctx)
    return { messages: { create: mocks.anthropic } }
  },
}))
vi.mock('@/lib/ai/openai-client', () => ({ openAIChatCompletion: mocks.openai }))

import { getMediaTextClient } from '@/lib/media/text-client'
import { projectScope } from '@/lib/governance/execution-stop'

const ctx = {
  project: { projectSlug: 'ai-media-automation' },
  execution: { context: 'AUTONOMOUS' as const, scope: projectScope({ projectSlug: 'ai-media-automation' }) },
  agent: 'Script Writer', operation: 'Generate Script',
}
const input = {
  model: 'claude-sonnet-4-6', max_tokens: 2000, system: 'Return the requested JSON only.',
  messages: [{ role: 'user' as const, content: 'Write a script grounded in this source.' }],
}
function creditError() {
  return Object.assign(new Error('400 Anthropic credit balance is too low'), {
    status: 400,
    error: { type: 'error', error: {
      type: 'invalid_request_error',
      message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.',
    } },
  })
}
function invalidApiKeyError() {
  return Object.assign(new Error('Anthropic rejected API credentials'), {
    status: 401,
    error: { type: 'error', error: {
      type: 'authentication_error', message: 'invalid x-api-key',
    } },
  })
}
function completion(text = '{"hook":"A source-grounded hook"}', finish = 'stop', refusal: string | null = null) {
  return { choices: [{ finish_reason: finish, message: { content: text, refusal } }] }
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('OPENAI_API_KEY', 'test-key')
  vi.stubEnv('ATLAS_TEXT_FAILOVER_ENABLED', 'false')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  mocks.openai.mockResolvedValue(completion())
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('media text credit recovery', () => {
  it('keeps successful Anthropic responses and never dispatches the reserve', async () => {
    const result = { content: [{ type: 'text', text: 'primary' }] }
    mocks.anthropic.mockResolvedValue(result)
    expect(await getMediaTextClient(ctx).messages.create(input)).toBe(result)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it('recovers the explicit Anthropic billing refusal through the governed OpenAI boundary', async () => {
    mocks.anthropic.mockRejectedValue(creditError())
    const result = await getMediaTextClient(ctx).messages.create(input)
    expect(result.content).toEqual([{ type: 'text', text: '{"hook":"A source-grounded hook"}', citations: null }])
    expect(mocks.openai).toHaveBeenCalledTimes(1)
    expect(mocks.openai).toHaveBeenCalledWith(ctx, {
      model: 'gpt-5.4-mini', max_completion_tokens: 2000, reasoning_effort: 'none',
      messages: [{ role: 'system', content: input.system }, ...input.messages],
    })
  })

  it('keeps invalid Anthropic credentials as a hard failure unless The Prompt fallback is enabled', async () => {
    const failure = invalidApiKeyError()
    mocks.anthropic.mockRejectedValue(failure)
    await expect(getMediaTextClient({ ...ctx, agent: 'News Hunter', operation: 'Analyze News' }).messages.create(input)).rejects.toBe(failure)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it('uses the governed OpenAI reserve once for a proven 401 in The Prompt news hunter when explicitly enabled', async () => {
    vi.stubEnv('MEDIA_NEWS_ANTHROPIC_AUTH_FALLBACK_ENABLED', 'true')
    mocks.anthropic.mockRejectedValue(invalidApiKeyError())
    const newsCtx = { ...ctx, agent: 'News Hunter', operation: 'Analyze News' }
    const value = await getMediaTextClient(newsCtx).messages.create(input)
    expect(value.content[0]).toMatchObject({ type: 'text', text: '{"hook":"A source-grounded hook"}' })
    expect(mocks.anthropic).toHaveBeenCalledTimes(1)
    expect(mocks.openai).toHaveBeenCalledTimes(1)
    expect(mocks.openai).toHaveBeenCalledWith(newsCtx, expect.objectContaining({ model: 'gpt-5.4-mini' }))
    expect(JSON.stringify((console.warn as ReturnType<typeof vi.fn>).mock?.calls ?? [])).not.toContain('x-api-key')
  })

  it.each([
    { name: 'other media agent', change: { agent: 'Script Writer', operation: 'Generate Script' } },
    { name: 'other project', change: { project: { projectSlug: 'familje-stunden' } } },
    { name: 'manual request', change: { execution: { context: 'USER' as const, scope: projectScope({ projectSlug: 'ai-media-automation' }) } } },
  ])('refuses an auth-key fallback for $name', async ({ change }) => {
    vi.stubEnv('MEDIA_NEWS_ANTHROPIC_AUTH_FALLBACK_ENABLED', 'true')
    const failure = invalidApiKeyError()
    mocks.anthropic.mockRejectedValue(failure)
    await expect(getMediaTextClient({ ...ctx, agent: 'News Hunter', operation: 'Analyze News', ...change } as typeof ctx).messages.create(input)).rejects.toBe(failure)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it('never falls back on an ambiguous 401 even with the auth-reserve flag', async () => {
    vi.stubEnv('MEDIA_NEWS_ANTHROPIC_AUTH_FALLBACK_ENABLED', 'true')
    const error = Object.assign(new Error('unauthorized'), { status: 401 })
    mocks.anthropic.mockRejectedValue(error)
    await expect(getMediaTextClient({ ...ctx, agent: 'News Hunter', operation: 'Analyze News' }).messages.create(input)).rejects.toBe(error)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it('requires the OpenAI reserve credential even with explicit fallback approval', async () => {
    vi.stubEnv('MEDIA_NEWS_ANTHROPIC_AUTH_FALLBACK_ENABLED', 'true')
    vi.stubEnv('OPENAI_API_KEY', '')
    const error = invalidApiKeyError()
    mocks.anthropic.mockRejectedValue(error)
    await expect(getMediaTextClient({ ...ctx, agent: 'News Hunter', operation: 'Analyze News' }).messages.create(input)).rejects.toBe(error)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it('preserves OpenAI budget refusal on an opted-in invalid-key fallback', async () => {
    vi.stubEnv('MEDIA_NEWS_ANTHROPIC_AUTH_FALLBACK_ENABLED', 'true')
    const refusal = Object.assign(new Error('budget denied'), { name: 'SpendRefusedError', reason: 'budget_exceeded' })
    mocks.anthropic.mockRejectedValue(invalidApiKeyError())
    mocks.openai.mockRejectedValue(refusal)
    await expect(getMediaTextClient({ ...ctx, agent: 'News Hunter', operation: 'Analyze News' }).messages.create(input)).rejects.toBe(refusal)
    expect(mocks.openai).toHaveBeenCalledTimes(1)
  })

  it('does not discard the provider error when the reserve credential is absent', async () => {
    vi.stubEnv('OPENAI_API_KEY', '')
    const error = creditError()
    mocks.anthropic.mockRejectedValue(error)
    await expect(getMediaTextClient(ctx).messages.create(input)).rejects.toBe(error)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it.each([
    Object.assign(new Error('budget refused'), { name: 'SpendRefusedError', reason: 'budget_exceeded' }),
    Object.assign(new Error('project paused'), { name: 'ExecutionStoppedError', reason: 'project_paused' }),
    Object.assign(new Error('authority unavailable'), { name: 'GovernanceDispatchUnknownError' }),
    Object.assign(new Error('timeout'), { status: 504 }),
    Object.assign(new Error('overloaded'), { status: 529 }),
    Object.assign(new Error('invalid prompt'), { status: 400, error: { error: { type: 'invalid_request_error', message: 'invalid prompt' } } }),
    Object.assign(new Error('Your credit balance is too low to access the Anthropic API.'), { status: 400 }),
    Object.assign(new Error('authentication failed'), { status: 401 }),
  ])('does not turn governance or unrelated failures into another provider call: %s', async error => {
    mocks.anthropic.mockRejectedValue(error)
    await expect(getMediaTextClient(ctx).messages.create(input)).rejects.toBe(error)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it('allows text-only image planning without a system message', async () => {
    mocks.anthropic.mockRejectedValue(creditError())
    mocks.openai.mockResolvedValue(completion('A story-specific thumbnail prompt'))
    const { system: _, ...plain } = input
    const result = await getMediaTextClient(ctx).messages.create(plain)
    expect(result.content[0]).toMatchObject({ text: 'A story-specific thumbnail prompt' })
    expect(mocks.openai.mock.calls[0][1].messages).toEqual(plain.messages)
  })

  it.each([
    completion('partial JSON', 'length'),
    completion('', 'stop'),
    completion('blocked', 'content_filter'),
    completion('text', 'stop', 'cannot comply'),
    { choices: [] },
  ])('rejects incomplete or refused reserve output without another retry', async response => {
    mocks.anthropic.mockRejectedValue(creditError())
    mocks.openai.mockResolvedValue(response)
    await expect(getMediaTextClient(ctx).messages.create(input)).rejects.toThrow('MEDIA_TEXT_FALLBACK_INCOMPLETE')
    expect(mocks.openai).toHaveBeenCalledTimes(1)
  })

  it('preserves a budget or stop refusal from the reserve boundary', async () => {
    const refusal = Object.assign(new Error('OpenAI budget refused'), { name: 'SpendRefusedError' })
    mocks.anthropic.mockRejectedValue(creditError())
    mocks.openai.mockRejectedValue(refusal)
    await expect(getMediaTextClient(ctx).messages.create(input)).rejects.toBe(refusal)
    expect(mocks.anthropic).toHaveBeenCalledTimes(1)
    expect(mocks.openai).toHaveBeenCalledTimes(1)
  })
})

describe('The Prompt scheduled writer output contract', () => {
  it('passes a shortening deadline to both governed providers', async () => {
    const { signal } = new AbortController()
    mocks.anthropic.mockRejectedValueOnce(creditError())
    await getMediaTextClient({ ...ctx, operation: 'Rewrite Script', signal }).messages.create(input, 'prompt_script_v1')
    expect(mocks.primaryContext.mock.calls[0][0].signal).toBe(signal)
    expect(mocks.openai.mock.calls[0][2].signal).toBe(signal)
  })

  it('does not start a reserve after cancellation or dispatch an expired request', async () => {
    const controller = new AbortController()
    const writer = getMediaTextClient({ ...ctx, operation: 'Rewrite Script', signal: controller.signal })
    mocks.anthropic.mockImplementationOnce(async () => { controller.abort(); throw creditError() })
    await expect(writer.messages.create(input, 'prompt_script_v1')).rejects.toMatchObject({ name: 'AbortError' })
    await expect(writer.messages.create(input, 'prompt_script_v1')).rejects.toMatchObject({ name: 'AbortError' })
    expect(mocks.anthropic).toHaveBeenCalledTimes(1)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it.each(['Generate Script', 'Rewrite Script'])('requests strict Anthropic JSON for %s without changing the model or the token ceiling', async operation => {
    const reply = { stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }] }
    mocks.anthropic.mockResolvedValue(reply)
    await expect(getMediaTextClient({ ...ctx, operation }).messages.create(input, 'prompt_script_v1')).resolves.toBe(reply)
    expect(mocks.anthropic).toHaveBeenCalledWith({
      ...input, output_config: { format: { type: 'json_schema', schema: expect.objectContaining({
        required: ['hook', 'script', 'captions', 'hashtags', 'cta', 'tone', 'estimated_duration', 'difficulty'],
        additionalProperties: false,
      }) } },
    })
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it('uses the same strict schema only on the already-existing checked credit reserve', async () => {
    mocks.anthropic.mockRejectedValue(creditError())
    await expect(getMediaTextClient(ctx).messages.create(input, 'prompt_script_v1'))
      .resolves.toMatchObject({ stop_reason: 'end_turn' })
    expect(mocks.openai).toHaveBeenCalledTimes(1)
    const fallback = mocks.openai.mock.calls[0][1]
    expect(fallback.response_format).toMatchObject({
      type: 'json_schema', json_schema: {
        name: 'prompt_script_v1', strict: true, schema: mocks.anthropic.mock.calls[0][0].output_config.format.schema,
      },
    })
    expect(fallback.max_completion_tokens).toBe(2000)
  })

  it('never sends a second request if the provider refuses the schema or a response is incomplete', async () => {
    const failure = Object.assign(new Error('unsupported schema'), {
      status: 400, error: { type: 'error', error: { type: 'invalid_request_error', message: 'unsupported schema' }},
    })
    mocks.anthropic.mockRejectedValueOnce(failure).mockResolvedValueOnce({ stop_reason: 'max_tokens', content: [] })
    const writer = getMediaTextClient(ctx).messages
    await expect(writer.create(input, 'prompt_script_v1')).rejects.toBe(failure)
    await expect(writer.create(input, 'prompt_script_v1')).resolves.toMatchObject({ stop_reason: 'max_tokens' })
    expect(mocks.anthropic).toHaveBeenCalledTimes(2)
    expect(mocks.openai).not.toHaveBeenCalled()
  })

  it('refuses format use outside the same project and scheduled script roles before any dispatch', async () => {
    for (const outside of [
      { ...ctx, operation: 'Analyze News' },
      { ...ctx, project: { projectSlug: 'familje-stunden' } },
      { ...ctx, execution: { ...ctx.execution, scope: projectScope({ projectSlug: 'familje-stunden' }) } },
    ]) {
      await expect(getMediaTextClient(outside).messages.create(input, 'prompt_script_v1'))
        .rejects.toThrow('MEDIA_TEXT_FORMAT_NOT_ALLOWED')
    }
    expect(mocks.anthropic).not.toHaveBeenCalled()
    expect(mocks.openai).not.toHaveBeenCalled()
  })
})
