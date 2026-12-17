import 'server-only'
import { getVercelOidcToken } from '@vercel/functions/oidc'
import { getVerifiedFreeKey, type RuntimeFreeConfig, type RuntimePaidDemoConfig } from './owner-gemini-runtime-free.mjs'

export function reportAtlasRuntimeFreeFailure(stage:Parameters<NonNullable<Parameters<typeof getVerifiedFreeKey>[4]>>[0],httpStatus?:number):void{
 console.warn('[atlas-free-verification]',{stage,...(typeof httpStatus==='number'?{httpStatus}:{})})
}

const atlasAudience='https://app.omniraos.se/atlas/free-live'
export async function readAtlasRuntimeFreeSubject():Promise<string|null>{
 try{return await getVercelOidcToken({audience:atlasAudience})}catch{return null}
}
export async function canVerifyAtlasRuntimeFreeProvider(config:RuntimeFreeConfig|RuntimePaidDemoConfig,signal:AbortSignal):Promise<boolean>{
 try{
  return Boolean(await getVerifiedFreeKey(config,readAtlasRuntimeFreeSubject,fetch,signal,reportAtlasRuntimeFreeFailure))
 }catch{return false}
}
