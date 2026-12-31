import React from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildAgentStudioModel } from '@/lib/agent-studio/model'
import { AgentStudioView } from '@/components/platform/vnext/AgentStudioView'
export const dynamic='force-dynamic'
export default async function AgentStudioPage(){
 const session=await createClient()
 const {data:{user},error}=await session.auth.getUser()
 if(error||!user)redirect('/login')
 const model=await buildAgentStudioModel(createAdminClient(),user.id)
 return <AgentStudioView model={model}/>
}
