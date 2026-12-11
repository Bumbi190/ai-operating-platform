export type OwnerGeminiGrant = {id:string;userId:string;key:string;until:number;oneShot?:boolean}
export function resolveOwnerGeminiGrant(env:Record<string,string|undefined>,userId:string|undefined,now?:number):OwnerGeminiGrant|null
export function claimOwnerGeminiSession<T>(input:{grant:OwnerGeminiGrant|null;claim:(p:{id:string;userId:string})=>boolean|Promise<boolean>;open:(deadline:number)=>T|Promise<T>;now?:()=>number;signal?:AbortSignal}):Promise<T|null>
