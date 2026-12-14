export const PCM_RATE = 16000
export const PCM_MAX_BYTES = PCM_RATE * 2 * 90

/** Weighted averaging retains fractional source position across worklet frames. */
export function createPcmResampler(sourceRate: number) {
  if (!Number.isFinite(sourceRate) || sourceRate < 8000 || sourceRate > 192000) throw new Error('unsupported_sample_rate')
  const width = sourceRate / PCM_RATE
  let weight = 0, sum = 0
  return (input: Float32Array): Float32Array => {
    const output: number[] = []
    for (const sample of input) {
      let remaining = 1
      while (remaining > 1e-9) {
        const used = Math.min(remaining, width - weight)
        sum += (Number.isFinite(sample) ? sample : 0) * used
        weight += used; remaining -= used
        if (weight >= width - 1e-9) { output.push(sum / width); sum = weight = 0 }
      }
    }
    return new Float32Array(output)
  }
}

export function pcm16(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2), view = new DataView(bytes.buffer)
  samples.forEach((sample, i) => {
    const value = Math.max(-1, Math.min(1, Number.isFinite(sample) ? sample : 0))
    view.setInt16(i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
  })
  return bytes
}

/** After a clean close only, finish audio already queued on this device. */
export function ownerVoiceClosePlan(code: number, ready: boolean, receivedAudio: boolean, next: number, now: number, queued: number): {
  status: 'ended' | 'denied' | 'no-answer', drainMs: number
} {
  if (code !== 1000 || !ready) return { status: 'denied', drainMs: 0 }
  if (!receivedAudio) return { status: 'no-answer', drainMs: 0 }
  const remainingMs = queued > 0 && Number.isFinite(next - now) ? Math.round((next - now) * 1000) : 0
  return { status: 'ended', drainMs: Math.max(0, Math.min(25000, remainingMs)) }
}

/** Do not open an owner voice session while this browser cannot play audio. */
export async function waitForOwnerAudioPlayback(
  audio: { readonly state: string },
  resume: Promise<void>,
  timeoutMs = 1200,
): Promise<boolean> {
  const settled = resume.then(() => undefined, () => undefined)
  if (audio.state === 'running') return true
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([settled, new Promise<void>(resolve => { timer = setTimeout(resolve, timeoutMs) })])
    return audio.state === 'running'
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
