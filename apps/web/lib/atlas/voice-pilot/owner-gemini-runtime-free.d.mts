export type RuntimeFreeConfig = {owner:string;wif:string;account:string;key:string}
export type RuntimeFreeGrant = {id:string;userId:string;until:number}
export function runtimeFreeConfig(env:Record<string,string|undefined>): RuntimeFreeConfig|null
export function usableFreeGrant(row:unknown,owner:string,now?:number): RuntimeFreeGrant|null
export function getVerifiedFreeKey(config:RuntimeFreeConfig,getSubjectToken:()=>string|null|Promise<string|null>,fetcher?:typeof fetch,outerSignal?:AbortSignal,onFailure?:(stage:'config'|'vercel-oidc'|'sts'|'service-account'|'billing'|'key',httpStatus?:number)=>void):Promise<string|null>
export function claimVerifiedFreeGrant<T>(input:{grant:RuntimeFreeGrant|null;verify:()=>Promise<string|null>;claim:(grant:RuntimeFreeGrant)=>Promise<boolean>;open:(key:string,deadline:number)=>T|Promise<T>;now?:()=>number;signal?:AbortSignal}):Promise<T|null>
