import 'server-only'
import { getVercelOidcToken } from '@vercel/functions/oidc'
import { getVerifiedFreeKey, type RuntimeFreeConfig } from './owner-gemini-runtime-free.mjs'

const atlasAudience='https://app.omniraos.se/atlas/free-live'
export async function readAtlasRuntimeFreeSubject():Promise<string|null>{
 try{return await getVercelOidcToken({audience:atlasAudience})}catch{return null}
}
export async function canVerifyAtlasRuntimeFreeProvider(config:RuntimeFreeConfig,signal:AbortSignal):Promise<boolean>{
 try{
  const subject=await readAtlasRuntimeFreeSubject()
  return Boolean(subject&&await getVerifiedFreeKey(config,()=>subject,fetch,signal))
 }catch{return false}
}
