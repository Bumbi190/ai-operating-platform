\set ON_ERROR_STOP on
\ir synthetic-fixture.sql
\ir ../vimelo-weekly-leads/schema-proposal.sql
\ir weekly-integration-proposal.sql
update public.vimelo_scope_redeem_budget set minute_bucket=clock_timestamp()-interval '2 minutes';
do $$begin
 if has_function_privilege('authenticated','public.vimelo_scope_weekly_progress(text,uuid,int,text,text,text,text)','execute')
 or has_function_privilege('authenticated','public.vimelo_scope_active_seat(uuid)','execute') or has_function_privilege('anon','public.vimelo_scope_weekly_read(text)','execute') then raise exception 'guest rpc public';end if;
end$$;
set role service_role;
do $$declare p uuid:='bfe68a52-7ccf-4c8e-8304-2e0414b69e36';o uuid:='11111111-1111-4111-8111-111111111111';m uuid;l uuid; r jsonb;
begin
 r:=public.vimelo_scope_issue(o,'collaborator@example.test','Test Guest',repeat('f',64));m:=(r->>'memberId')::uuid;
 if public.vimelo_scope_active_seat(o)->'member'->>'id'<>m::text or public.vimelo_scope_active_seat('22222222-2222-4222-8222-222222222222')->>'ok'<>'false' then raise exception 'owner-only active seat';end if;
 if public.vimelo_scope_redeem(repeat('f',64),repeat('6',64))->>'ok'<>'true' then raise exception 'redeem';end if;
 r:=public.vimelo_weekly_leads_add(p,o,jsonb_build_object('companyName','Fiktivt bolag 1 AB','orgnr','5599990008','websiteUrl','https://fixture-company-1.se/','sourceUrl','https://fixture-source-1.se/company','industry','fordon','observation','Syntetisk lokal testpost','legalEntityConfirmed',true));
 l:=(r->>'id')::uuid;
 if public.vimelo_scope_weekly_read(repeat('6',64))->'view'->'current'->0->>'id'<>l::text then raise exception 'shared row';end if;
 if public.vimelo_scope_weekly_progress(repeat('6',64),l,1,'research','Fiktivt steg','Planera','collaborator')->>'status'<>'saved' then raise exception 'guest write';end if;
 if public.vimelo_scope_weekly_progress(repeat('6',64),l,1,'research','Fiktivt steg','Planera','owner')->>'status'<>'conflict' then raise exception 'stale version';end if;
 if public.vimelo_scope_weekly_progress(repeat('6',64),l,2,'research','Fiktivt steg','Planera','random')->>'status'<>'invalid' then raise exception 'random assignee';end if;
 if public.vimelo_scope_weekly_review(repeat('6',64),'44444444-4444-4444-8444-444444444444',true,1)->>'status'<>'not_found' then raise exception 'foreign id';end if;
 if public.vimelo_scope_weekly_read(repeat('7',64))->>'ok'<>'false' then raise exception 'invalid token';end if;
 r:=public.vimelo_weekly_leads_read(p,o);if r->'current'->0->>'assignee'<>'collaborator' then raise exception 'owner view assignment';end if;
 r:=public.vimelo_weekly_lead_events_read(p,o,l,null);if r->'events'->0->>'actorRole'<>'scoped_member' then raise exception 'actor';end if;
 if public.vimelo_weekly_leads_progress(p,o,l,2,'followup','Owner step','Planera','collaborator')->>'status'<>'saved' then raise exception 'owner assign';end if;
 if public.vimelo_scope_weekly_review(repeat('6',64),l,true,3)->>'status'<>'saved' then raise exception 'guest review';end if;
 r:=public.vimelo_scope_weekly_events(repeat('6',64),l,null);if jsonb_array_length(r->'history'->'events')<>4 then raise exception 'shared history';end if;
 if (select count(*) from public.vimelo_weekly_lead_events where lead_id=l and actor_member_id=m)<>2 then raise exception 'audit actor id';end if;
 perform public.vimelo_scope_revoke(o,m);
 if public.vimelo_scope_active_seat(o)->'member'<>'null'::jsonb then raise exception 'revoked seat';end if;
 if public.vimelo_scope_weekly_read(repeat('6',64))->>'ok'<>'false' or public.vimelo_scope_weekly_review(repeat('6',64),l,false,4)->>'ok'<>'false' then raise exception 'revoked read/write';end if;
 if public.vimelo_weekly_leads_read(p,o)->'current'->0->>'assignee'<>'unassigned' then raise exception 'revoked assignment not removed in current projection';end if;
 r:=public.vimelo_weekly_lead_events_read(p,o,l,null);if r->'events'->0->>'actorRole'<>'scoped_member' then raise exception 'revoked audit lost';end if;
end$$;
reset role;
select 'combined guest/account/weekly worklist assertions passed' as result;
