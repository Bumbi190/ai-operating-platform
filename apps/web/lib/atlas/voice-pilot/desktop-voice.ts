const actions = new Map([
  ['öppna kalkylatorn', 'calculator'],
  ['öppna miniräknaren', 'calculator'],
  ['öppna anteckningar', 'notes'],
  ['öppna brave', 'browser'],
  ['öppna webbläsaren', 'browser'],
  ['öppna gmail', 'gmail'],
  ['öppna kalendern', 'calendar'],
  ['höj volymen', 'up'],
  ['sänk volymen', 'down'],
  ['spela eller pausa', 'pausePlay'],
  ['nästa låt', 'nextTrack'],
  ['läs gmail', 'google'],
  ['läs min privata inkorg', 'google'],
  ['läs mina privata mejl', 'google'],
  ['läs min gmail', 'google'],
  ['läs mina mejl i gmail', 'google'],
  ['läs mejlen i gmail', 'google'],
  ['läs handlarbörsen', 'hb'],
  ['läs mejl från handlarbörsen', 'hb'],
  ['läs handlarbörsens mejl', 'hb'],
  ['läs handlarbörsens inkorg', 'hb'],
  ['läs mejlen i handlarbörsen', 'hb'],
  ['läs strato', 'webmail'],
  ['läs företagets inkorg', 'webmail'],
  ['läs mina jobbmejl', 'webmail'],
  ['läs min jobbmejl', 'webmail'],
  ['läs mina mejl i strato', 'webmail'],
  ['öppna strato', 'strato'],
  ['läs mina mejl', 'choose'],
  ['läs mejl', 'choose'],
  ['läs mejlen', 'choose'],
  ['fortsätt läsa', 'more'],
  ['läs vidare', 'more'],
] as const)
type Action = typeof actions extends Map<infer _K, infer V> ? V : never
type Command = Action | number
export function desktopCommand(raw: string): Command | null {
  const s = raw
    .toLowerCase()
    .trim()
    .replace(/^(?:hej[ ,.]+)?atlas[ ,.!-]+/, '')
    .replace(/[.!?]+$/, '')
    .replace(/\be[- ]?post\b/g, 'mejl')
    .replace(/\bg (?:mail|mejl)\b/g, 'gmail')
    .replace(/\bmail/g, 'mejl')
    .replace(/\s+/g, ' ')
    // Swedish STT may join a verb to the next word. Still require the complete allowlisted phrase.
    .replace(/^läs(?=handlarbörsen|gmail|strato|nummer|mejl)/, 'läs ')
    .replace(/^(höj|sänk)(?=volymen$)/, '$1 ')
    .replace(/\bjobb ?(?:mail|mejl)\b/g, 'jobbmejl')
  const n = /^läs (?:mejl(?:et)? (?:nummer )?|nummer )(ett|en|två|tre|[123])$/.exec(s)?.[1]
  if (n) return /ett|en|1/.test(n) ? 1 : /två|2/.test(n) ? 2 : 3
  return (actions as ReadonlyMap<string, Action>).get(s) ?? null
}
type Header = { from: string; subject: string; snippet?: string; id?: string }
type Result = {
  messages?: Header[]
  body?: string | null
  cut?: boolean
  lastSyncedAt?: string | null
  ok?: boolean
  strato?: boolean
}
type Runtime = { sendMessage: (id: string, data: object) => Promise<Result | null> }
const extensionId = 'lhlmoocfcmmncljipnchbbpepkncfdom'
async function extension(op: string, key: string, source?: string) {
  const runtime = (window as Window & { chrome?: { runtime?: Runtime } }).chrome?.runtime
  try {
    return await runtime?.sendMessage(extensionId, { op, key, source })
  } catch {
    return null
  }
}
async function owner(signal: AbortSignal, scope = 'operator', id?: string): Promise<Result> {
  const response = await fetch('/api/atlas/desktop-voice', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'X-Atlas-Read': scope, ...(id ? { 'X-Atlas-Message': id } : {}) },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  })
  if (!response.ok) throw Error('owner')
  return response.json()
}
async function local(path: string, data: object, signal: AbortSignal, token?: string) {
  const response = await fetch('http://127.0.0.1:19355/' + path, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    keepalive: path === 'disconnect',
    referrerPolicy: 'no-referrer',
    targetAddressSpace: 'loopback',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(data),
    signal: AbortSignal.any([signal, AbortSignal.timeout(path === 'connect' ? 68000 : 5000)]),
  } as RequestInit)
  if (!response.ok) throw Error('controller-' + response.status)
  return response.json()
}
const clean = (value: unknown, max = 8192) =>
  typeof value === 'string'
    ? value
        .replace(/https?:\/\/\S+/gi, 'länk')
        .replace(/[\p{C}\s]+/gu, ' ')
        .trim()
        .slice(0, max)
    : ''
export function excerpt(text: string) {
  const end = text.length <= 270 ? text.length : Math.max(180, text.lastIndexOf(' ', 270))
  const rest = text.slice(end).trim()
  return { spoken: text.slice(0, end) + (rest ? ' … Säg ”Hej Atlas, fortsätt läsa”.' : ''), rest }
}
export class DesktopVoice {
  private token = ''
  private key = crypto.randomUUID()
  private sequence = 0
  private timer?: ReturnType<typeof setTimeout>
  private abort = new AbortController()
  private list: Header[] = []
  private rest = ''
  private source: 'google' | 'webmail' | 'hb' | '' = ''
  async connect(code: number, expired: () => void) {
    const { signal } = this.abort
    if (!(await owner(signal).catch(() => null))?.ok) throw Error('owner')
    const result = await local('connect', { code }, signal)
    if (typeof result.token !== 'string' || !/^[\w-]{43}$/.test(result.token)) throw Error('token')
    this.token = result.token
    if (signal.aborted) {
      this.close()
      return
    }
    this.timer = setTimeout(expired, 599000)
  }
  close() {
    this.abort.abort()
    clearTimeout(this.timer)
    this.forget()
    if (this.token) {
      void local('disconnect', {}, AbortSignal.timeout(2500), this.token).catch(() => {})
      void extension('stop', this.key)
    }
    this.token = ''
  }
  forget() {
    this.source = ''
    this.list = []
    this.rest = ''
  }
  private async check(action = 'check') {
    const { signal } = this.abort
    const allowed = await owner(signal)
    if (
      !allowed.ok ||
      !this.token ||
      !(await local('control', { action, sequence: ++this.sequence }, signal, this.token)).ok
    )
      throw Error('denied')
    signal.throwIfAborted()
    return allowed
  }
  async arm() {
    await this.check()
    this.forget()
    return (await extension('arm', this.key))?.ok
  }
  private read(value: string) {
    const { spoken, rest } = excerpt(value)
    this.rest = rest
    return spoken
  }
  async perform(cmd: Command) {
    if (cmd === 'choose')
      return 'Säg ”Hej Atlas, läs mina privata mejl” för Gmail eller ”Hej Atlas, läs mina jobbmejl” för Strato.'
    if (cmd === 'more') {
      const rest = this.rest
      this.rest = ''
      const access = await this.check()
      if (this.source === 'hb' && !access.strato) throw Error('disabled')
      if (this.source && this.source !== 'hb' && !(await extension('check', this.key, this.source))?.ok)
        throw Error('released')
      return this.read(rest || 'Det finns ingen fortsättning.')
    }
    this.rest = ''
    if (typeof cmd === 'number') {
      const row = this.list[cmd - 1]
      if (!row) return 'Be först om en mejllista och välj ett nummer i listan.'
      const access = await this.check()
      if (this.source === 'google' || this.source === 'webmail') {
        if (!(await extension('check', this.key, this.source))?.ok) throw Error('released')
        return row.snippet
          ? this.read('Förhandsvisning. ' + clean(row.snippet, 160))
          : 'Öppna mejlet i fliken och be mig läsa den igen.'
      }
      if (this.source !== 'hb' || !row.id || !access.strato) throw Error('mail')
      const result = await owner(this.abort.signal, 'strato', row.id)
      return this.read(
        clean(result.body) ||
          'Hela mejlet är inte tillgängligt. Bara komplett mejltext som du valt för läsning kan läsas upp.',
      )
    }
    this.forget()
    if (cmd !== 'google' && cmd !== 'webmail' && cmd !== 'hb') {
      await this.check(cmd)
      return 'Kommandot skickades till Hultgren.'
    }
    const access = await this.check()
    if (cmd === 'hb' && !access.strato) return 'Läsning av Handlarbörsens sparade mejl är avstängd.'
    const data =
      cmd !== 'hb' ? await extension('read', this.key, cmd) : await owner(this.abort.signal, 'strato')
    this.abort.signal.throwIfAborted()
    if (!data)
      return 'Jag hittar ingen läsbar text. Koppla mejlfliken och visa inkorgen eller ett öppet mejl.'
    const name = cmd === 'google' ? 'Gmail' : 'Strato'
    if (cmd !== 'hb' && typeof data.body === 'string') {
      this.source = cmd
      return this.read(
        name + '. ' + (clean(data.body) || 'Ingen läsbar text.') + (data.cut ? ' Här slutar utdraget.' : ''),
      )
    }
    if (!Array.isArray(data.messages)) throw Error('mail')
    this.source = cmd
    this.list = data.messages.slice(0, 3)
    const sync = data.lastSyncedAt
      ? new Date(data.lastSyncedAt).toLocaleString('sv-SE', {
          timeZone: 'Europe/Stockholm',
          dateStyle: 'short',
          timeStyle: 'short',
        })
      : 'okänd'
    const title =
      cmd !== 'hb'
        ? name + ', visad lista. '
        : 'Handlarbörsen, sparade mejl. Senaste synkronisering ' + sync + '. '
    const stale =
      cmd === 'hb' && (!data.lastSyncedAt || Date.now() - Date.parse(data.lastSyncedAt) > 86400000)
    return (
      (stale ? 'Listan kan vara inaktuell. ' : '') +
      title +
      (this.list
        .map(
          (row, i) =>
            i +
            1 +
            '. ' +
            (clean(row.from, 35) || 'Okänd avsändare') +
            '. ' +
            (clean(row.subject, 62) || 'Utan ämne') +
            '.',
        )
        .join(' ') || 'Inga mejl i listan.')
    )
  }
}

export function pairingMessage(error: unknown) {
  switch (error instanceof Error ? error.message : '') {
    case 'owner':
      return 'Omnira kunde inte verifiera din behörighet. Kontrollera inloggningen och försök igen.'
    case 'controller-403':
      return 'Windows godkände inte anslutningen. Försök igen och jämför koden med Atlas Live.'
    case 'controller-409':
      return 'En anslutning pågår eller avslutades nyss. Stäng den gamla Windows-rutan och vänta fem sekunder.'
    case 'controller-408':
      return 'Tiden gick ut. Tryck på Anslut Hultgren igen och jämför koden i Windows inom en minut.'
    case 'controller-503':
      return 'Atlas Styrning kunde inte öppna Windows-rutan. Starta om Atlas Styrning på Hultgren.'
  }
  if (error instanceof Error && error.name === 'TimeoutError')
    return 'Hultgren svarade inte i tid. Försök igen och kontrollera Windows-rutan.'
  return 'Omnira når inte Hultgren. Starta Atlas Styrning på datorn och tillåt lokalt nätverk i Brave.'
}
