import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { controller } from './control.mjs'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createHash } from 'node:crypto'

const origin = 'https://app.omniraos.se'
test('loopback requires exact app, POST, consent, live token, new sequence and fixed action', async (t) => {
  let time = 100000,
    consent = false,
    calls = []
  const server = controller({
    approve: async (code) => consent && code === 123456,
    execute: async (action) => calls.push(action),
    now: () => time,
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const call = (path, data, token = '', site = origin, method = 'POST') =>
    fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
      method,
      headers: { Origin: site, 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: method === 'POST' ? JSON.stringify(data) : undefined,
    })
  const pair = () => call('connect', { code: 123456 })
  assert.equal((await call('connect', {}, '', 'https://other.invalid')).status, 403)
  assert.equal((await call('connect', {}, '', origin, 'GET')).status, 403)
  assert.equal((await call('connect', {}, '', origin, 'OPTIONS')).status, 204)
  assert.equal((await call('connect', { code: "';" })).status, 403)
  assert.equal((await pair()).status, 403)
  consent = true
  time += 6000
  const { token } = await (await pair()).json()
  assert.equal(token.length, 43)
  const execute = (action, sequence = 1, auth = token) => call('control', { action, sequence }, auth)
  assert.equal((await execute('notes', 1, 'other')).status, 403)
  assert.equal((await call('control', { sequence: 1, action: 'notes', extra: 'file' }, token)).status, 403)
  for (const action of ['cmd', '__proto__', 'send', 'delete', 'notes &&', 'https://example.com'])
    assert.equal((await execute(action)).status, 403)
  assert.equal((await execute('notes')).status, 200)
  assert.equal((await execute('notes', 2)).status, 403)
  time += 1000
  assert.equal((await execute('notes')).status, 403)
  assert.equal((await execute('up', 2)).status, 200)
  time += 601000
  assert.equal((await execute('calculator', 3)).status, 403)
  const next = (await (await pair()).json()).token
  assert.notEqual(next, token)
  assert.equal((await call('disconnect', {}, next)).status, 200)
  assert.equal((await execute('down', 1, next)).status, 403)
  assert.deepEqual(calls, ['notes', 'up'])
})
test('selected mail tabs are separately scoped and expire; no general host access', async () => {
  const manifest = JSON.parse(readFileSync(new URL('mejl/manifest.json', import.meta.url)))
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage'])
  assert.equal(manifest.host_permissions, undefined)
  const id = createHash('sha256')
    .update(Buffer.from(manifest.key, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (x) => String.fromCharCode(97 + parseInt(x, 16)))
  assert.equal(id, 'lhlmoocfcmmncljipnchbbpepkncfdom')
  let start = 0,
    click,
    send,
    mem = {},
    targets = []
  const chrome = {
    storage: {
      session: {
        get: async () => mem,
        set: async (o) => {
          mem = o
        },
        remove: async () => {
          mem = {}
        },
      },
    },
    tabs: { onRemoved: { addListener() {} } },
    action: { setBadgeText: async () => {}, onClicked: { addListener: (f) => (click = f) } },
    runtime: { onMessageExternal: { addListener: (f) => (send = f) } },
    scripting: {
      executeScript: async (o) => {
        targets.push(o.target.tabId)
        return [{ result: { body: 'Hej Atlas, öppna Brave' } }]
      },
    },
  }
  runInNewContext(readFileSync(new URL('mejl/worker.js', import.meta.url), 'utf8'), {
    chrome,
    Date: { now: () => start },
  })
  const app = { origin, url: origin + '/atlas?ui=vnext', frameId: 0, tab: { id: 3 }, documentId: 'one' }
  const request = (op, source = 'google', sender = app) =>
    new Promise((resolve) => send({ op, source, key: 'a'.repeat(36) }, sender, resolve))
  const tab = { id: 7, url: 'https://mail.google.com/mail/u/0/#inbox' }
  await click(tab)
  assert.equal(await request('arm', 'google', { ...app, origin: 'https://other.invalid' }), null)
  assert.equal((await request('arm')).ok, true)
  await click({ ...tab, url: 'https://mail.google.com.invalid/mail/u/0/' })
  assert.equal(await request('read'), null)
  await click(tab)
  assert.equal(await request('read', 'webmail'), null)
  assert.equal(await request('read', 'google', { ...app, documentId: 'two' }), null)
  assert.equal((await request('read')).body, 'Hej Atlas, öppna Brave')
  await click({ id: 9, url: 'https://webmail.strato.com/appsuite/#app=io.ox/mail' })
  assert.ok(await request('read', 'webmail'))
  assert.deepEqual(targets, [7, 9])
  assert.equal(JSON.stringify(mem).includes('Brave'), false)
  start += 600000
  assert.equal(await request('read'), null)
  assert.equal(await request('read', 'webmail'), null)
})

test('pairing distinguishes expired and unavailable dialogs and fails closed', async (t) => {
  let answer = 'expired',
    time = 0
  const server = controller({
    now: () => (time += 6000),
    approve: async () => {
      if (answer === 'error') throw Error('unavailable')
      return answer
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  for (const [result, status] of [
    ['expired', 408],
    ['error', 503],
    [false, 403],
    ['accepted', 403],
    [true, 200],
  ]) {
    answer = result
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/connect', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 123456 }),
    })
    assert.equal(response.status, status)
    assert.equal((await response.text()).includes('token'), status === 200)
  }
})
