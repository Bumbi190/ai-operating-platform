export const actor={userId:'',role:'owner',revoked_at:null as string|null,dbError:false}
export async function createClient(){
  return {from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:actor.dbError?null:{role:actor.role,revoked_at:actor.revoked_at},error:actor.dbError?new Error('fixture'):null})})})})}
}
