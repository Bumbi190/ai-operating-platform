import { actor } from './atlas-owner-preview-supabase'
export async function resolveAtlasVoiceAccess({expectedUserId,strict}:{expectedUserId?:string;strict?:boolean}) {
 if(!strict||!actor.userId||actor.userId!==expectedUserId) return new Response(null,{status:403})
 return {userId:actor.userId}
}
