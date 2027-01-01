\set ON_ERROR_STOP on
create function pg_temp.assert(v boolean,msg text) returns void language plpgsql as $$begin if v is not true then raise exception 'FAIL: %',msg;end if;end$$;
-- Future fixture data uses synthetic identities and domains only.
create function pg_temp.lead(n int,org text) returns jsonb language sql as $$
 select jsonb_build_object('companyName','Fiktivt bolag '||n||' AB','orgnr',org,'websiteUrl','https://fixture-company-'||n||'.se/',
 'sourceUrl','https://fixture-source-'||n||'.se/company','industry','fordon','observation','Syntetisk lokal testpost','legalEntityConfirmed',true)
$$;
select pg_temp.assert(public.vimelo_weekly_monday('2026-12-27 22:59:59+00')='2026-12-21','Stockholm Sunday before rollover');
select pg_temp.assert(public.vimelo_weekly_monday('2026-12-27 23:00:00+00')='2026-12-28','Stockholm Monday at rollover');
select pg_temp.assert(public.vimelo_weekly_monday('2027-07-04 22:00:00+00')='2027-07-05','Stockholm summertime rollover');
select pg_temp.assert(not has_table_privilege('authenticated','public.vimelo_weekly_leads','SELECT'),'authenticated table private');
select pg_temp.assert(not has_function_privilege('authenticated','public.vimelo_weekly_leads_add(uuid,uuid,jsonb)','EXECUTE'),'authenticated add forbidden');
select pg_temp.assert(not has_function_privilege('anon','public.vimelo_weekly_leads_read(uuid,uuid)','EXECUTE'),'anonymous read forbidden');
set role service_role;
do $$ declare p uuid:='bfe68a52-7ccf-4c8e-8304-2e0414b69e36';o uuid:='11111111-2222-4333-8444-555555555555';other uuid:='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';r jsonb;id uuid;begin
 begin perform public.vimelo_weekly_leads_read(p,other);raise exception 'unexpected nonowner read';exception when insufficient_privilege then null;end;
 begin perform public.vimelo_weekly_leads_add(other,o,pg_temp.lead(1,'5599990008'));raise exception 'unexpected cross project';exception when insufficient_privilege then null;end;
 begin perform public.vimelo_weekly_leads_add(p,o,pg_temp.lead(1,'5599990009'));raise exception 'bad org accepted';exception when invalid_parameter_value then null;end;
 begin perform public.vimelo_weekly_leads_add(p,o,pg_temp.lead(1,'5599990008')||jsonb_build_object('email','fake@example.com'));raise exception 'personal field accepted';exception when invalid_parameter_value then null;end;
 perform pg_temp.assert(jsonb_array_length(public.vimelo_weekly_leads_read(p,o)->'current')=0,'initial empty not fictitious');
 r:=public.vimelo_weekly_leads_add(p,o,pg_temp.lead(1,'5599990008'));perform pg_temp.assert(r->>'status'='added','first add');
 perform pg_temp.assert(public.vimelo_weekly_leads_add(p,o,pg_temp.lead(5,'5599990008'))->>'status'='duplicate','orgnr duplicate');
 perform pg_temp.assert(public.vimelo_weekly_leads_add(p,o,pg_temp.lead(1,'5599990016'))->>'status'='duplicate','name/domain duplicate');
 perform pg_temp.assert(public.vimelo_weekly_leads_add(p,o,pg_temp.lead(2,'5599990016'))->>'status'='added','second add');
 perform pg_temp.assert(public.vimelo_weekly_leads_add(p,o,pg_temp.lead(3,'5599990024'))->>'status'='added','third add');
 perform pg_temp.assert(public.vimelo_weekly_leads_add(p,o,pg_temp.lead(4,'5599990032'))->>'status'='added','fourth add');
 perform pg_temp.assert(public.vimelo_weekly_leads_add(p,o,pg_temp.lead(5,'5599990040'))->>'status'='added','fifth add');
 r:=public.vimelo_weekly_leads_read(p,o);
 perform pg_temp.assert(jsonb_array_length(r->'current')=5,'five rows');
 id:=(r->'current'->0->>'id')::uuid;
 perform pg_temp.assert(public.vimelo_weekly_leads_review(p,o,id,true,1)->>'status'='saved','checkoff');
 perform pg_temp.assert(public.vimelo_weekly_leads_review(p,o,id,true,1)->>'status'='unchanged','idempotent checkoff');
 perform pg_temp.assert(public.vimelo_weekly_leads_review(p,o,id,false,1)->>'status'='conflict','stale reopening fails');
 perform pg_temp.assert(public.vimelo_weekly_leads_add(p,o,pg_temp.lead(6,'5599990057'))->>'status'='full','checkoff does not free slot');
 perform pg_temp.assert(public.vimelo_weekly_leads_review(p,o,id,false,2)->>'status'='saved','explicit reopen');
end$$;
reset role;
-- Simulate older cohorts under the PostgreSQL fixture superuser, not through the app.
update public.vimelo_weekly_leads set week_start=week_start-7 where slot in(4,5);
update public.vimelo_weekly_leads set reviewed_at=transaction_timestamp() where slot=5;
set role service_role;
do $$ declare p uuid:='bfe68a52-7ccf-4c8e-8304-2e0414b69e36';o uuid:='11111111-2222-4333-8444-555555555555';r jsonb;begin
 r:=public.vimelo_weekly_leads_read(p,o);
 perform pg_temp.assert(jsonb_array_length(r->'current')=3,'current excludes earlier cohort');
 perform pg_temp.assert(jsonb_array_length(r->'carryover')=1 and (r->>'carryoverCount')='1','unreviewed older company carries');
 perform pg_temp.assert(jsonb_array_length(r->'history')=1,'reviewed older company remains in history');
 perform pg_temp.assert(public.vimelo_weekly_leads_add(p,o,pg_temp.lead(6,'5599990040'))->>'status'='duplicate','cross week old org still deduped');
end$$;
reset role;
select 'VIMELO SQL regression passed' as result;
