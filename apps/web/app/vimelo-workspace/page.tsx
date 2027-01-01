import type {Metadata} from 'next'
import {cookies} from 'next/headers'
import {resolveVimeloWorkspaceSession,accessEnabled} from '@/lib/auth/vimelo-scoped-server'
import {VIMELO_SCOPE_COOKIE} from '@/lib/auth/vimelo-scoped-paths'
import {VimeloWeeklyLeads} from '@/components/platform/vnext/VimeloWeeklyLeads'
import {scopedWeeklyView} from '@/lib/vimelo-sales/scoped-weekly-server'
import {AccessForm} from './access-form'
export const metadata:Metadata={title:'VIMELO | Samarbete',robots:{index:false,follow:false},referrer:'no-referrer'}
export const dynamic='force-dynamic'
export default async function VimeloWorkspace(){
 const cookie=(await cookies()).get(VIMELO_SCOPE_COOKIE)?.value
 const scope=await resolveVimeloWorkspaceSession(cookie)
 const result=scope?await scopedWeeklyView(cookie):null; return <><AccessForm enabled={accessEnabled()} displayName={scope?.displayName??null} hasCookie={Boolean(cookie)}/>{result&&<VimeloWeeklyLeads result={result} guest canAssignGuest/>}</>
}
