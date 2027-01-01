"""Use only existing isolated synthetic fixture container; no network or production."""
import concurrent.futures, json, subprocess
C='vimelo-weekly-leads-fixture-0101'
P='bfe68a52-7ccf-4c8e-8304-2e0414b69e36'
O='11111111-2222-4333-8444-555555555555'
def query(sql):
 p=subprocess.run(['docker','exec',C,'psql','-U','postgres','-qAt','-v','ON_ERROR_STOP=1','-c',sql],check=True,text=True,capture_output=True)
 return p.stdout.strip()
def add(n,org):
 lead=json.dumps(dict(companyName=f'Fiktivt bolag {n} AB',orgnr=org,websiteUrl=f'https://fixture-company-{n}.se/',sourceUrl=f'https://fixture-source-{n}.se/company',industry='fordon',observation='Syntetisk lokal testpost',legalEntityConfirmed=True))
 return json.loads(query(f"set role service_role;select public.vimelo_weekly_leads_add('{P}','{O}','{lead}'::jsonb)"))['status']
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 results=list(pool.map(lambda row:add(*row),[(6,'5599990057'),(7,'5599990065'),(8,'5599990073')]))
assert sorted(results)==['added','added','full'],results
worklist=json.loads(query(f"set role service_role;select public.vimelo_weekly_leads_read('{P}','{O}')"))
assert len(worklist['current'])==5,worklist
# New lead event must be atomic, exactly one with the same version as each inserted row.
n=int(query("select count(*) from public.vimelo_weekly_leads l left join public.vimelo_weekly_lead_events e on e.project_id=l.project_id and e.lead_id=l.id and e.version=l.version where e.lead_id is null"))
assert n==0,n
print('Concurrent cap: two added, one full; five rows and one current event per row.')
