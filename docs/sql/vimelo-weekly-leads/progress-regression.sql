\set ON_ERROR_STOP on
create function pg_temp.assert(v boolean,msg text) returns void language plpgsql as $$begin if v is not true then raise exception 'FAIL: %',msg;end if;end$$;
select pg_temp.assert(not has_table_privilege('service_role','public.vimelo_weekly_lead_events','UPDATE'),'append only event update forbidden');
select pg_temp.assert(not has_table_privilege('service_role','public.vimelo_weekly_lead_events','DELETE'),'append only event delete forbidden');
select pg_temp.assert(not has_table_privilege('authenticated','public.vimelo_weekly_lead_events','SELECT'),'event data not directly public');
set role service_role;
do $$ declare p uuid:='bfe68a52-7ccf-4c8e-8304-2e0414b69e36';o uuid:='11111111-2222-4333-8444-555555555555';other uuid:='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';r jsonb;id uuid;v int;n int;begin
 r:=public.vimelo_weekly_leads_read(p,o);
 id:=(r->'current'->0->>'id')::uuid;v:=(r->'current'->0->>'version')::int;
 r:=public.vimelo_weekly_lead_events_read(p,o,id,null);n:=jsonb_array_length(r->'events');
 perform pg_temp.assert(n=3,'addition, review, reopen all logged');
 perform pg_temp.assert(r->'events'->0->>'kind'='reopen','reopen history');
 perform pg_temp.assert(r->'events'->0->>'actorRole'='owner','actor derived from canonical owner');
 perform pg_temp.assert(public.vimelo_weekly_leads_progress(p,o,id,v,'research','Fiktiv granskning','Planera fiktiv demo','owner')->>'status'='saved','progress appended');
 perform pg_temp.assert(public.vimelo_weekly_leads_progress(p,o,id,v,'demo_prepared','Fiktiv demo','Uppfoljning','unassigned')->>'status'='conflict','stale progress blocked');
 begin perform public.vimelo_weekly_leads_progress(p,o,id,v+1,'research','Fiktiv granskning','Planera','rodde');raise exception 'unverified assignee accepted';exception when invalid_parameter_value then null;end;
 begin perform public.vimelo_weekly_leads_progress(p,o,id,v+1,'research','fake@example.com','Planera','owner');raise exception 'contact data accepted';exception when invalid_parameter_value then null;end;
 begin perform public.vimelo_weekly_lead_events_read(p,other,id,null);raise exception 'untrusted actor read';exception when insufficient_privilege then null;end;
 r:=public.vimelo_weekly_leads_read(p,o);
 perform pg_temp.assert(r->'current'->0->>'status'='research' and r->'current'->0->>'assignee'='owner' and r->'current'->0->>'nextAction'='Planera fiktiv demo','current progress and assignee');
 r:=public.vimelo_weekly_lead_events_read(p,o,id,null);perform pg_temp.assert(jsonb_array_length(r->'events')=n+1,'single event appended');
 perform pg_temp.assert(r->'events'->0->>'note'='Fiktiv granskning','business note exact');
 -- More than one page: no earlier event omitted.
 for j in 1..22 loop
   perform pg_temp.assert(public.vimelo_weekly_leads_progress(p,o,id,v+j,'followup','Fiktivt steg '||j,'','unassigned')->>'status'='saved','page fixture event');
 end loop;
 r:=public.vimelo_weekly_lead_events_read(p,o,id,null);perform pg_temp.assert(jsonb_array_length(r->'events')=20 and r->>'nextBefore' is not null,'history bounded with cursor');
 r:=public.vimelo_weekly_lead_events_read(p,o,id,(r->>'nextBefore')::int);perform pg_temp.assert(jsonb_array_length(r->'events')=6 and r->'nextBefore'='null','all older events accessible exactly once');
end$$;
reset role;
select 'VIMELO progress history regression passed' as result;
