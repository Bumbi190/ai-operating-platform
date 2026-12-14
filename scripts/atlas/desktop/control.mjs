import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

const origin = 'https://app.omniraos.se'
const programsPath = 'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
const programs = new Map([
  ['calculator', ['C:\\Windows\\System32\\calc.exe']],
  ['notes', ['C:\\Windows\\System32\\notepad.exe']],
  ['strato', [programsPath, 'https://webmail.strato.com/appsuite/signin']],
  ['browser', [programsPath]],
  ['gmail', [programsPath, 'https://mail.google.com/mail/u/0/#inbox']],
  ['calendar', [programsPath, 'https://calendar.google.com/']],
])
const media = new Map([
  ['up', 175],
  ['down', 174],
  ['pausePlay', 179],
  ['nextTrack', 176],
])
const powershell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
async function prompt(code) {
  const script =
    "$w=New-Object -ComObject WScript.Shell; $answer=$w.Popup('Godkänn bara om Fråga Atlas i app.omniraos.se visar samma kod " +
    code +
    ". Atlas får öppna program och styra ljud på Hultgren i högst tio minuter. Andra personer i närheten kan ge röstkommandon. Mejlen kan läsas högt. Tillåter du det?',60,'Atlas på Hultgren',292); Write-Output $answer"
  const { stdout } = await promisify(execFile)(
    powershell,
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, timeout: 65000 },
  )
  return stdout.trim() === '6'
}
async function run(action) {
  if (media.has(action)) {
    const key = media.get(action)
    await promisify(execFile)(
      'C:\\Python312\\python.exe',
      [
        '-I',
        '-c',
        'import ctypes; f=ctypes.windll.user32.keybd_event; f(' + key + ',0,0,0); f(' + key + ',0,2,0)',
      ],
      { windowsHide: true, timeout: 3000 },
    )
    return
  }
  const [file, ...args] = programs.get(action)
  await new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: 'ignore', detached: true })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}
export function controller({ approve = prompt, execute = run, now = Date.now } = {}) {
  let token = null,
    until = 0,
    pending = false,
    nextPair = 0,
    nextAction = 0,
    sequence = 0
  const server = createServer(
    { requestTimeout: 8000, headersTimeout: 5000, maxHeaderSize: 4096 },
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const deny = (status = 403) => {
        res.writeHead(status)
        res.end()
      }
      const send = (data) => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(data))
      }
      if (
        req.headers.host !== '127.0.0.1:' + server.address().port ||
        req.headers.origin !== origin ||
        !['/connect', '/control', '/disconnect'].includes(req.url)
      )
        return deny()
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      res.setHeader('Access-Control-Allow-Methods', 'POST')
      res.setHeader('Access-Control-Allow-Private-Network', 'true')
      if (req.method === 'OPTIONS') return deny(204)
      if (
        req.method !== 'POST' ||
        req.headers['content-type'] !== 'application/json' ||
        !Number.isInteger(Number(req.headers['content-length'])) ||
        Number(req.headers['content-length']) > 256
      )
        return deny()
      try {
        let raw = ''
        for await (const part of req) raw += part
        const data = JSON.parse(raw)
        if (!data || typeof data !== 'object' || Array.isArray(data)) return deny()
        if (req.url === '/connect') {
          if (
            pending ||
            now() < nextPair ||
            Object.keys(data).length !== 1 ||
            !Number.isInteger(data.code) ||
            data.code < 100000 ||
            data.code > 999999
          )
            return deny()
          pending = true
          nextPair = now() + 5000
          try {
            if (!(await approve(data.code)) || res.destroyed) return deny()
            token = randomBytes(32).toString('base64url')
            sequence = 0
            until = now() + 600000
            return send({ token })
          } finally {
            pending = false
          }
        }
        if (!token || now() >= until || req.headers.authorization !== 'Bearer ' + token) return deny()
        if (req.url === '/disconnect') {
          token = null
          return send({ ok: true })
        }
        if (
          Object.keys(data).length !== 2 ||
          !Number.isSafeInteger(data.sequence) ||
          data.sequence <= sequence ||
          now() < nextAction ||
          (!programs.has(data.action) && !media.has(data.action) && data.action !== 'check')
        )
          return deny()
        sequence = data.sequence
        if (data.action !== 'check') {
          nextAction = now() + 350
          await execute(data.action)
        }
        send({ ok: true })
      } catch {
        deny(400)
      }
    },
  )
  return server
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = controller()
  server.once('error', () => process.exit(1))
  server.listen(19355, '127.0.0.1')
}
