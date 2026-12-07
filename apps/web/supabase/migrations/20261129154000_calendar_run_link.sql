-- Bind an existing run to a planned Atlas calendar block. This RPC does not
-- admit or execute runs and does not grant direct writes to manager_tasks.
create function public.calendar_link_existing_run(p_input jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
 who uuid := auth.uid();
 id_pattern constant text := '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$';
 field_name text;
 target_event uuid;
 target_project uuid;
 target_task uuid;
 target_run uuid;
 request_key uuid;
 expected_version integer;
 entry public.user_calendar_events;
 task public.manager_tasks;
 selected_run public.runs;
 mutation jsonb;
begin
 if who is null then
  return jsonb_build_object('ok',false,'code','UNAUTHORIZED');
 end if;
 if jsonb_typeof(p_input) is distinct from 'object' then
  return jsonb_build_object('ok',false,'code','INVALID_INPUT');
 end if;
 if not (p_input ?& array['operation','eventId','expectedVersion','projectId','taskId','runId','idempotencyKey'])
  or exists (select 1 from jsonb_object_keys(p_input) k where k not in
   ('operation','eventId','expectedVersion','projectId','taskId','runId','idempotencyKey'))
  or p_input->>'operation' is distinct from 'link_run'
  or jsonb_typeof(p_input->'expectedVersion') is distinct from 'number'
  or coalesce(p_input->>'expectedVersion','') !~ '^[1-9][0-9]{0,9}$' then
  return jsonb_build_object('ok',false,'code','INVALID_INPUT');
 end if;
 foreach field_name in array array['eventId','projectId','taskId','runId','idempotencyKey'] loop
  if jsonb_typeof(p_input->field_name) is distinct from 'string'
   or coalesce(p_input->>field_name,'') !~* id_pattern then
   return jsonb_build_object('ok',false,'code','INVALID_INPUT');
  end if;
 end loop;
 if (p_input->>'expectedVersion')::bigint > 2147483647 then
  return jsonb_build_object('ok',false,'code','INVALID_INPUT');
 end if;
 target_event := (p_input->>'eventId')::uuid;
 target_project := (p_input->>'projectId')::uuid;
 target_task := (p_input->>'taskId')::uuid;
 target_run := (p_input->>'runId')::uuid;
 request_key := (p_input->>'idempotencyKey')::uuid;
 expected_version := (p_input->>'expectedVersion')::integer;

 -- Same lock order as calendar_event_apply, which takes this key before the event row.
 perform pg_advisory_xact_lock(hashtextextended(who::text || request_key::text,0));
 select e.* into entry from public.user_calendar_events e
 where e.id=target_event and e.owner_user_id=who for update;
 if not found then
  return jsonb_build_object('ok',false,'code','NOT_FOUND');
 end if;
 if entry.status <> 'scheduled' or entry.draft->>'kind' is distinct from 'work_block'
  or entry.draft->>'responsibility' is distinct from 'atlas_planned'
  or entry.draft->>'workStatus' = 'done'
  or entry.draft ? 'workflowInstanceId'
  or coalesce(entry.draft->'repeat','null'::jsonb) <> 'null'::jsonb then
  return jsonb_build_object('ok',false,'code','INVALID_INPUT');
 end if;
 if (entry.draft->>'projectId' is not null and (entry.draft->>'projectId')::uuid <> target_project)
  or (entry.draft->>'taskId' is not null and (entry.draft->>'taskId')::uuid <> target_task)
  or expected_version > entry.version then
  return jsonb_build_object('ok',false,'code','CONFLICT');
 end if;

 perform 1 from public.projects p where p.id=target_project and p.owner_id=who for share;
 if not found then
  return jsonb_build_object('ok',false,'code','NOT_FOUND');
 end if;
 select t.* into task from public.manager_tasks t
 where t.id=target_task and t.project_id=target_project for update;
 if not found then
  return jsonb_build_object('ok',false,'code','NOT_FOUND');
 end if;
 select r.* into selected_run from public.runs r
 where r.id=target_run and r.project_id=target_project for share;
 if not found then
  return jsonb_build_object('ok',false,'code','NOT_FOUND');
 end if;
 if task.status = 'cancelled' or (task.run_id is not null and task.run_id <> target_run)
  or (task.workflow_id is not null and task.workflow_id is distinct from selected_run.workflow_id) then
  return jsonb_build_object('ok',false,'code','CONFLICT');
 end if;

 -- Reconcile a retried response against the persisted tuple. Unrelated later
 -- calendar edits survive and the version is not incremented on a replay.
 if task.run_id=target_run and entry.draft->>'taskId'=target_task::text then
  return jsonb_build_object('ok',true,'event',public.calendar_event_json(entry),
   'taskId',target_task,'runId',target_run,'replayed',true);
 end if;
 if entry.version <> expected_version then
  return jsonb_build_object('ok',false,'code','CONFLICT');
 end if;

 mutation := public.calendar_event_apply(jsonb_build_object(
  'operation','update','eventId',target_event,'expectedVersion',expected_version,'idempotencyKey',request_key,
  'draft',entry.draft || jsonb_build_object('projectId',target_project,'taskId',target_task)
 ));
 if mutation->'ok' is distinct from 'true'::jsonb then
  return mutation;
 end if;
 -- The calendar mutation journal is user-owned. Use the persisted row, not a
 -- replay receipt alone, as proof that this association was actually committed.
 select e.* into entry from public.user_calendar_events e
 where e.id=target_event and e.owner_user_id=who;
 if not found or entry.version::bigint <> expected_version::bigint + 1
  or entry.draft->>'projectId' is distinct from target_project::text
  or entry.draft->>'taskId' is distinct from target_task::text then
  raise exception 'Calendar link not persisted' using errcode='40001';
 end if;
 if task.run_id is null then
  update public.manager_tasks t set run_id=selected_run.id,updated_at=now()
  where t.id=task.id and t.project_id=task.project_id;
  if not found then
   -- Roll back the calendar update and its receipt as well.
   raise exception 'Calendar task link lost' using errcode='40001';
  end if;
 end if;
 return mutation || jsonb_build_object('event',public.calendar_event_json(entry),'taskId',target_task,'runId',target_run,'replayed',false);
exception
 when serialization_failure then return jsonb_build_object('ok',false,'code','CONFLICT');
end
$fn$;
revoke all on function public.calendar_link_existing_run(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.calendar_link_existing_run(jsonb) to authenticated;
