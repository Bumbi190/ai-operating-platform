export const actor={userId:'',role:'owner',revoked_at:null as string|null,dbError:false}
export async function createClient(){
  return {from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:actor.dbError?null:{role:actor.role,revoked_at:actor.revoked_at},error:actor.dbError?new Error('fixture'):null})})})})}
}

export const freeTrial={available:false,verified:false}
export async function canVerifyAtlasRuntimeFreeProvider(){return freeTrial.verified}
export async function readAtlasRuntimeFreeGrant(config:{owner:string}){
  return freeTrial.available?{id:'4e8ba37e-b419-4d93-bd8a-f81a29dc65c4',userId:config.owner,until:Date.now()+10000}:null
}
