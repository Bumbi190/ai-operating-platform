// Run from the trusted owner workstation. Use the private Omnira cron relay
// for this GET only, then pass the matching response's sealed value on stdin.
// No provider or cron credentials are required here. No local files or sockets.
import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto'
import { createInterface } from 'node:readline'

const ttl = 120000
const started = Date.now()
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 })
const recipient = publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
const input = createInterface({ input: process.stdin, terminal: false })
const timer = setTimeout(() => { console.error('Receipt expired'); process.exit(1) }, ttl)
console.log('/api/media/cron/mira-voice-balance?recipient=' + recipient)
const count = n => Number.isSafeInteger(n) && n >= 0
try {
  const { value } = await input[Symbol.asyncIterator]().next()
  if (!value || !/^[A-Za-z0-9_-]{512}$/.test(value)) throw Error()
  const data = JSON.parse(privateDecrypt({
    key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
  }, Buffer.from(value, 'base64url')).toString('utf8'))
  const { state, at, limit, used, remaining, reset, overage } = data
  if (!count(at) || at < started - 15000 || at > Date.now() + 15000 || Date.now() - at > ttl) throw Error()
  if (state === 'denied' || state === 'unavailable') {
    console.log(JSON.stringify({ state, at }))
  } else {
    if (state !== 'ok' || ![limit, used, remaining].every(count) || remaining !== Math.max(0, limit - used) ||
      !['disabled', 'enabled', 'unknown'].includes(overage) || !(reset === null || count(reset))) throw Error()
    console.log(JSON.stringify({ state, at, limit, used, remaining, reset, overage }))
  }
} catch {
  console.error('No valid current receipt')
  process.exitCode = 1
} finally {
  clearTimeout(timer)
  input.close()
}
