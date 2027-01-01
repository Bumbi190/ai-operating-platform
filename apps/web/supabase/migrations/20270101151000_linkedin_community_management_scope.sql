-- LinkedIn Community Management scope, matching the server-side consent and introspection gate.
-- Existing grants are not modified; this only validates newly staged grants.
create or replace function public.social_connection_stage(p_principal jsonb,p_input jsonb) returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare r public.social_connection_intents;grant_data jsonb=p_input->'grant';item jsonb;seen text[]='{}';required text[];
begin
 select * into r from public.social_connection_intents where id=(p_input->>'intentId')::uuid and operator_id=(p_principal->>'userId')::uuid;
 if r.id is null then raise exception 'SOCIAL_CONNECTION_NOT_FOUND' using errcode='P0002'; end if;
 perform 1 from public.projects where id=r.project_id for update;
 perform public.social_connection_fence(p_principal,r.project_id,r.provider,r.plan_revision_id,r.expected_binding_id);
 select * into r from public.social_connection_intents where id=r.id for update;
 if r.provider='x' then raise exception 'SOCIAL_CONNECTION_COST_POLICY_REQUIRED'; end if;
 if r.expires_at<=now() or r.consumed_at is null or r.committed_binding_id is not null then raise exception 'SOCIAL_CONNECTION_EXPIRED'; end if;
 required=case when r.provider='linkedin' then array['rw_organization_admin','w_organization_social'] else array['user_accounts:read','boards:read','pins:read','pins:write'] end;
 if jsonb_typeof(grant_data) is distinct from 'object' or jsonb_typeof(grant_data->'scopes') is distinct from 'array' or not(grant_data->'scopes' ?& required)
  or jsonb_typeof(grant_data->'candidates') is distinct from 'array' or jsonb_array_length(grant_data->'candidates') not between 1 and 100
  or jsonb_typeof(grant_data->'accessToken') is distinct from 'string' or octet_length(grant_data->>'accessToken') not between 1 and 16384
  or (grant_data->>'expiresAt')::timestamptz<=now()
 then raise exception 'SOCIAL_CONNECTION_INVALID_BODY'; end if;
 for item in select value from jsonb_array_elements(grant_data->'candidates') loop
  if jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'key','') !~ '^[A-Za-z0-9_-]{1,64}$' or item->>'key'=any(seen)
   or coalesce(item->>'accountId','') !~ '^[A-Za-z0-9_-]{1,64}$' or char_length(coalesce(item->>'accountLabel','')) not between 1 and 200 or item->>'accountLabel' ~ '[[:cntrl:]]'
   or r.provider='linkedin' and (item->>'key' is distinct from item->>'accountId' or item->>'destinationId' is not null)
   or r.provider='pinterest' and (item->>'key' is distinct from item->>'destinationId' or char_length(coalesce(item->>'destinationLabel','')) not between 1 and 200)
  then raise exception 'SOCIAL_CONNECTION_INVALID_BODY'; end if;
  seen=array_append(seen,item->>'key');
 end loop;
 if r.access_token is not null then
  if r.access_token is distinct from grant_data->>'accessToken' or r.candidates is distinct from grant_data->'candidates' then raise exception 'SOCIAL_CONNECTION_CONFLICT'; end if;
 else
  update public.social_connection_intents set access_token=grant_data->>'accessToken',refresh_token=grant_data->>'refreshToken',
   granted_scopes=array(select jsonb_array_elements_text(grant_data->'scopes')),credential_expires_at=(grant_data->>'expiresAt')::timestamptz,
   refresh_expires_at=(grant_data->>'refreshExpiresAt')::timestamptz,candidates=grant_data->'candidates' where id=r.id;
 end if;
 return public.social_connection_read(p_principal,jsonb_build_object('projectId',r.project_id,'intentId',r.id));
end $fn$;
