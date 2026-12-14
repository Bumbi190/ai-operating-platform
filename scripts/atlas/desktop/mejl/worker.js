const store = chrome.storage.session
const web = 'https://app.omniraos.se'
function account(url) {
  const google = /^https:\/\/mail\.google\.com\/mail\/u\/[0-9]+\//.exec(url)?.[0]
  const strato = /^https:\/\/webmail\.strato\.(?:com|de)\/appsuite\//.exec(url)?.[0]
  if (google) return { prefix: google, source: 'google' }
  if (strato && !url.includes('/signin')) return { prefix: strato, source: 'webmail' }
}
async function clear(b) {
  await store.remove('binding')
  for (const slot of [b?.google, b?.webmail])
    if (slot) await chrome.action.setBadgeText({ text: '', tabId: slot.id }).catch(() => {})
}
chrome.action.onClicked.addListener(async (tab) => {
  const { binding: b } = await store.get('binding')
  const site = account(tab.url)
  if (!site || !b) return
  if (b[site.source]?.id === tab.id) {
    await clear(b)
    return
  }
  if (b.armUntil < Date.now() || b[site.source]) return
  await store.set({ binding: { ...b, [site.source]: { id: tab.id, prefix: site.prefix } } })
  await chrome.action.setBadgeText({ text: 'PÅ', tabId: tab.id })
})
chrome.tabs.onRemoved.addListener(async (id) => {
  const { binding: b } = await store.get('binding')
  if (b && [b.tab, b.google?.id, b.webmail?.id].includes(id)) await clear(b)
})

// Isolated world in the explicitly chosen tab. Do not follow links or click on mail.
function readMail(prefix, source) {
  if (!location.href.startsWith(prefix) || location.href.includes('/signin')) return null
  const visible = (e) =>
    e &&
    e.getClientRects().length &&
    getComputedStyle(e).visibility === 'visible' &&
    !e.closest('[aria-hidden=true],[hidden]')
  const google = source === 'google'
  const main = Array.from(
    document.querySelectorAll(google ? '[role=main]' : '.io-ox-mail-window, .mail-detail-pane, [role=main]'),
  ).find(visible)
  if (!main || main.querySelector('[contenteditable=true]:focus')) return null
  const bodies = Array.from(
    main.querySelectorAll(
      google
        ? 'div.a3s'
        : '.mail-detail .mail-text, .mail-detail .mail-content, .mail-detail-content .mail-text, .mail-detail-frame',
    ),
  ).filter(visible)
  if (bodies.length) {
    const body = bodies.at(-1)
    const text = body.tagName === 'IFRAME' ? body.contentDocument?.body?.innerText : body.innerText
    return text ? { body: text.slice(0, 8192), cut: text.length > 8192 } : null
  }
  const rows = Array.from(
    main.querySelectorAll(google ? 'tr.zA' : '.mail-item, .list-item.mail, .list-view.mail .list-item'),
  )
    .filter(visible)
    .slice(0, 3)
  if (!rows.length) return null
  const messages = rows.map((row) => ({
    from:
      row.querySelector(google ? '.yW [email], .yW' : '.from, .sender, .person')?.innerText.slice(0, 80) ||
      '',
    subject: row.querySelector(google ? '.bog' : '.subject')?.innerText.slice(0, 140) || '',
    snippet: row.querySelector(google ? '.y2' : '.preview, .teaser')?.innerText.slice(0, 160) || '',
  }))
  return messages.some((m) => m.from || m.subject) ? { messages } : null
}
async function respond(message, sender) {
  if (
    sender.origin !== web ||
    sender.frameId !== 0 ||
    !sender.tab?.id ||
    !sender.documentId ||
    !/^https:\/\/app\.omniraos\.se\/atlas(?:[/?#]|$)/.test(sender.url)
  )
    return null
  const { binding: b } = await store.get('binding')
  const matches = b && b.tab === sender.tab.id && b.doc === sender.documentId && b.key === message.key
  if (message.op === 'arm' && /^[a-f0-9-]{36}$/.test(message.key)) {
    await clear(b)
    await store.set({
      binding: {
        tab: sender.tab.id,
        doc: sender.documentId,
        key: message.key,
        armUntil: Date.now() + 90000,
        until: Date.now() + 600000,
      },
    })
    return { ok: true }
  }
  if (!matches) return null
  if (message.op === 'stop' || Date.now() >= b.until) {
    await clear(b)
    return null
  }
  const name = message.source
  if (!['google', 'webmail'].includes(name) || !b[name]) return null
  const slot = b[name]
  if (message.op === 'check') return { ok: true }
  if (message.op !== 'read') return null
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: slot.id },
    func: readMail,
    args: [slot.prefix, name],
  })
  const current = (await store.get('binding')).binding
  return current?.key === b.key && Date.now() < b.until && current[name]?.id === slot.id
    ? result.result
    : null
}
chrome.runtime.onMessageExternal.addListener((message, sender, send) => {
  respond(message, sender).then(send, () => send(null))
  return true
})
