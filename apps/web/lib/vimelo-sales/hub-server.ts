import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { ResolvedProject } from '@/lib/project/get-project'
import type { ProjectCommandCenterModel } from '@/lib/os/project-command-center'
import { isVimeloProject, buildVimeloHubView, type VimeloCounts, type VimeloHubView } from './hub.mjs'

// The sales tables are migrated but not yet part of the current generated
// TypeScript Database type. Narrow this local projection to head/count reads;
// there is no query method for fetching contact contents or writing.
type CountQuery = PromiseLike<{ count:number|null;error:unknown }> & {
  eq(column:string, value:string|boolean): CountQuery
  is(column:string, value:null): CountQuery
  in(column:string, values:string[]): CountQuery
}
type CountDb = { from(table:string): { select(columns:'project_id', options:{head:true;count:'exact'}): CountQuery } }
type CountKey = keyof VimeloCounts
type Spec = { key:CountKey;table:string;sessionScoped?:boolean;ownerScoped?:boolean;filter?:(query:CountQuery)=>CountQuery }
const specs: Spec[] = [
  { key:'prospects',table:'website_prospects',sessionScoped:true },
  { key:'discoveryCandidates',table:'sales_discovery_candidates' },
  { key:'candidatesReview',table:'sales_discovery_candidates',filter:q=>q.eq('status','needs_review') },
  { key:'candidatesPromoted',table:'sales_discovery_candidates',filter:q=>q.eq('status','promoted') },
  { key:'candidatesExcluded',table:'sales_discovery_candidates',filter:q=>q.in('status',['rejected','excluded','suppressed','duplicate']) },
  { key:'contacts',table:'sales_contacts' },
  { key:'drafts',table:'sales_draft_revisions' },
  { key:'initialSendJobs',table:'sales_initial_send_jobs',ownerScoped:true },
  { key:'sendsPending',table:'sales_initial_send_jobs',ownerScoped:true,filter:q=>q.in('status',['queued','claimed','dispatching']) },
  { key:'sendsAccepted',table:'sales_initial_send_jobs',ownerScoped:true,filter:q=>q.eq('status','smtp_accepted') },
  { key:'sendsUncertain',table:'sales_initial_send_jobs',ownerScoped:true,filter:q=>q.eq('status','delivery_unknown') },
  { key:'sendsClosed',table:'sales_initial_send_jobs',ownerScoped:true,filter:q=>q.in('status',['cancelled','failed_before_send']) },
  { key:'mailboxes',table:'sales_mailbox_connections',sessionScoped:true },
  { key:'authenticatedMailboxes',table:'sales_mailbox_connections',sessionScoped:true,filter:q=>q.eq('status','authenticated') },
  { key:'enabledInitialPolicies',table:'sales_initial_send_policies',ownerScoped:true,filter:q=>q.eq('enabled',true) },
  { key:'channelBindings',table:'social_account_bindings',filter:q=>q.is('superseded_at',null).is('blocked_at',null) },
]

/** First prove the exact project and owner with the session/RLS client.
 * Only then use the privileged account to read counts from project-owned
 * server-only sales tables, never individual rows or another project.
 * A failed individual count is represented by null, never a false zero. */
export async function loadVimeloHub(project: ResolvedProject, workspace: ProjectCommandCenterModel['links']): Promise<VimeloHubView|null> {
  if (!isVimeloProject(project)) return null
  const sessionDb = await createClient()
  const { data: { user }, error: authError } = await sessionDb.auth.getUser()
  if (authError || !user) return null
  const { data: owned, error: ownerError } = await sessionDb.from('projects')
    .select('id,slug').eq('id', project.id).eq('owner_id', user.id).maybeSingle()
  if (ownerError || !owned || owned.id !== project.id || owned.slug !== 'vimelo') return null

  let counts: VimeloCounts = {}
  try {
    const db = createAdminClient() as unknown as CountDb
    const entries = await Promise.all(specs.map(async spec => {
      try {
        const countClient = spec.sessionScoped ? sessionDb as unknown as CountDb : db
        let q = countClient.from(spec.table).select('project_id', { head: true, count: 'exact' }).eq('project_id', project.id)
        if (spec.ownerScoped) q = q.eq('owner_id', user.id)
        if (spec.filter) q = spec.filter(q)
        const { count,error } = await q
        return [spec.key, !error && Number.isSafeInteger(count) && count! >= 0 ? count : null] as const
      } catch {
        return [spec.key,null] as const
      }
    }))
    counts = Object.fromEntries(entries) as VimeloCounts
  } catch {
    // Owner may still view their own material links. The DB status stays unknown.
  }
  return buildVimeloHubView({project,ownerVerified:true,counts,workspace,privateLinks:{film:process.env.VIMELO_PRIVATE_FILM_URL,sales:process.env.VIMELO_PRIVATE_SALES_PREVIEW_URL}})
}
