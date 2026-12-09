import { createServer as httpServer } from 'node:http'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'
import {WebSocketServer} from 'ws'
const root = process.cwd()
const real=process.env.ATLAS_OWNER_BROWSER_REAL==='1'&&process.env.ATLAS_ONE_SHOT_BILLING_VERIFIED==='1'&&Boolean(process.env.ATLAS_ONE_SHOT_TEST_KEY);let spent=false
const server = httpServer()
const vite = await createServer({
  configFile: false,
  root,
  appType: 'custom',
  esbuild: { jsx: 'automatic' },
  css: { postcss: {} },
  resolve: {
    alias: [
      {
        find: 'next/navigation',
        replacement: resolve(root, 'e2e/atlas-overview-messenger-navigation.ts')
      },
      {
        find: 'next/link',
        replacement: resolve(root, 'e2e/atlas-overview-messenger-link.tsx')
      },
      {
        find: 'next/image',
        replacement: resolve(root, 'e2e/atlas-entry-image.tsx')
      },
      {
        find: '@/lib/supabase/client',
        replacement: resolve(root, 'e2e/atlas-overview-messenger-auth.ts')
      },
      {
        find: 'server-only',
        replacement: resolve(root, 'lib/qa/__stubs__/server-only.ts')
      },
      { find: '@', replacement: root }
    ]
  },
  server: { middlewareMode: true, host: '127.0.0.1', hmr: { server } }
})
// Serve the speech detector's pinned ES modules unchanged, as Next does in production.
server.on('request', async (req, res) => {
  const { pathname } = new URL(req.url, 'http://127.0.0.1:59161')
  if(pathname==='/api/atlas/gemini-owner'){
   const allowed=req.headers.cookie?.split('; ').includes('fixture-role=owner')
   res.writeHead(allowed?200:404,{'content-type':'application/json','cache-control':'no-store'})
   res.end(allowed?JSON.stringify({mode:'owner-preview',providerConnected:false,grantConfigured:req.headers.cookie?.split('; ').includes('fixture-grant=1')}):'{}')
   return
  }
  const assets = {
    '/atlas-vad/ort.wasm.min.mjs': 'application/javascript',
    '/atlas-vad/ort-wasm-simd-threaded.mjs': 'application/javascript',
    '/atlas-vad/ort-wasm-simd-threaded.wasm': 'application/wasm',
    '/atlas-vad/silero_vad_v5.onnx': 'application/octet-stream',
  }
  if (Object.hasOwn(assets, pathname)) {
    try {
      const file = await readFile(resolve(root, 'public' + pathname))
      res.writeHead(200, { 'content-type': assets[pathname] }).end(file)
    } catch { res.writeHead(404).end() }
    return
  }
  vite.middlewares(req, res, async () => {
    res.setHeader('content-type', 'text/html')
    res.end(
      await vite.transformIndexHtml(
        req.url,
        '<!doctype html><html lang="sv"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}body{margin:0;background:#080e18;color:#dce6f3;font:14px system-ui}nav{display:flex;flex-wrap:wrap;gap:8px;padding:16px}nav button{color:#9eb3c8;background:#152235;border:1px solid #334155;padding:8px;border-radius:8px}main{padding:32px}button,textarea{font:inherit}*{box-sizing:border-box}</style><div id="root"></div><script type="module" src="/e2e/atlas-owner-preview-messenger-entry.tsx"></script></html>'
      )
    )
  })
})
server.on('error', (error) => {
  console.error(error)
  process.exit(1)
})
const testSocket=new WebSocketServer({noServer:true,maxPayload:6400})
server.on('upgrade',(req,socket,head)=>{
 if(req.url!=='/api/atlas/gemini-owner/stream')return
 if(req.headers.origin!=='http://127.0.0.1:59161'||!req.headers.cookie?.split('; ').includes('fixture-role=owner')||!req.headers.cookie?.split('; ').includes('fixture-grant=1')){socket.destroy();return}
 testSocket.handleUpgrade(req,socket,head,async w=>{
  if(real){if(spent){w.close(1008);return};spent=true;const m=await vite.ssrLoadModule('/lib/atlas/voice-pilot/owner-gemini-stream.ts');await m.serveOwnerGeminiVoice(w,process.env.ATLAS_ONE_SHOT_TEST_KEY,Date.now()+32000,new AbortController().signal);return}
  let audio=false;w.send(JSON.stringify({type:'ready'}))
  w.on('message',(data,binary)=>{if(binary&&!audio&&data.length>=2){audio=true;w.send(Buffer.alloc(4800),{binary:true})}})
 })
})
server.listen(59161, '127.0.0.1')
async function close() {
  server.close()
  await vite.close()
  process.exit(0)
}
process.on('SIGTERM', close)
process.on('SIGINT', close)
