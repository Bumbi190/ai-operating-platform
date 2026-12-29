// The existing activeTab extension grants the destination when André clicks its
// icon on Strato. No desktop token, mailbox reads, address fields or send action.
const extensionId = 'lhlmoocfcmmncljipnchbbpepkncfdom'
type Runtime = { sendMessage: (id: string, message: object) => Promise<unknown> }
export type DraftState =
  | 'pending'
  | 'filled'
  | 'not_found'
  | 'not_empty'
  | 'expired'
  | 'failed'
  | 'unavailable'
const outcomes = new Set(['pending', 'filled', 'not_found', 'not_empty', 'expired', 'failed'])

export const stratoLabels: Record<DraftState, string> = {
  pending:
    'Öppna ett tomt Nytt meddelande i Strato. Klicka på Atlas-tillägget i den fliken inom 90 sekunder för att fylla i. Inget skickas.',
  filled: 'Ämne och text är infogade i Strato. Kontrollera utkastet där. Inget har skickats.',
  not_found: 'Hittade inget entydigt tomt skrivfönster i Strato. Utkastet finns kvar här.',
  not_empty: 'Fönstret innehåller redan text. Atlas skriver inte över den.',
  expired: 'Infogningen avbröts eller tiden gick ut. Utkastet finns kvar här.',
  failed: 'Infogningen kunde inte bekräftas. Kontrollera utkastet i Strato.',
  unavailable:
    'Strato-tillägget svarar inte. Kontrollera att Atlas-tillägget är uppdaterat i Brave. Texten finns här så länge.',
}

export async function offerStratoDraft(
  draft: { subject: string; body: string },
  signal: AbortSignal,
  update: (s: DraftState) => void,
  runtime = (window as Window & { chrome?: { runtime?: Runtime } }).chrome?.runtime,
): Promise<DraftState> {
  if (!runtime?.sendMessage || signal.aborted) return 'unavailable'
  const key = crypto.randomUUID()
  let finished = false
  let timer: ReturnType<typeof setTimeout> | undefined
  async function send(op: string): Promise<DraftState> {
    let deadline: ReturnType<typeof setTimeout> | undefined
    try {
      const payload =
        op === 'offerDraft' ? { op, key, subject: draft.subject, body: draft.body } : { op, key }
      const reply = (await Promise.race([
        runtime!.sendMessage(extensionId, payload),
        new Promise<null>((resolve) => {
          deadline = setTimeout(() => resolve(null), 3000)
        }),
      ])) as { ok?: boolean; status?: DraftState } | null
      return reply?.ok === true && reply.status && outcomes.has(reply.status) ? reply.status : 'unavailable'
    } catch {
      return 'unavailable'
    } finally {
      clearTimeout(deadline)
    }
  }
  function finish(state: DraftState) {
    if (finished) return
    finished = true
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    if (state === 'expired' || state === 'unavailable') void send('stopDraft')
    if (!signal.aborted) update(state)
  }
  function cancel() {
    finish('expired')
  }
  signal.addEventListener('abort', cancel, { once: true })
  const until = Date.now() + 90000
  async function poll() {
    if (finished) return
    if (Date.now() > until + 2500) {
      finish('expired')
      return
    }
    const result = await send('draftStatus')
    if (finished) return
    if (result === 'pending') timer = setTimeout(poll, 1200)
    else finish(result)
  }
  const first = await send('offerDraft')
  if (finished) {
    void send('stopDraft')
    return 'expired'
  }
  if (first === 'pending') {
    update(first)
    timer = setTimeout(poll, 1200)
  } else finish(first)
  return first
}
