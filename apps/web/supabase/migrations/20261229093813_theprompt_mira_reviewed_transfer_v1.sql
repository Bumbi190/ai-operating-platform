set local lock_timeout='2s';
set local statement_timeout='5s';
-- Only a project operator can reserve a reviewed request. The transport may
-- claim one transfer and attest byte read-back, never create or approve a job.
create table public.mira_reviewed_transfers (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null check (project_id='a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'),
 news_id uuid not null unique references public.media_news_items(id),
 article_id uuid not null unique references public.website_content(id),
 original_id uuid not null unique references public.media_scripts(id),
 slot text not null unique check (slot ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-(08|18)$'),
 video_sha text not null unique check (video_sha ~ '^[a-f0-9]{64}$'),
 script_sha text not null unique check (script_sha ~ '^[a-f0-9]{64}$'),
 draft_sha text not null check (draft_sha ~ '^[a-f0-9]{64}$'),
 byte_size integer not null check (byte_size between 1024 and 25000000),
 duration_ms integer not null check (duration_ms between 15000 and 45000),
 access_digest text unique check (access_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 phase text not null default 'reserved' check(phase in ('reserved','receiving','verified','exporting','delivered','released')),
 private_asset uuid unique references public.assets(id),
 delivery_asset uuid unique references public.assets(id),
 verified_at timestamptz,
 delivered_at timestamptz,
 article_url text,
 check(expires_at <= created_at + interval '12 hours'),
 check(phase in ('reserved','receiving') or (private_asset is not null and verified_at is not null)),
 check(phase not in ('delivered','released') or (delivery_asset is not null and delivered_at is not null and article_url is not null))
);
alter table public.mira_reviewed_transfers enable row level security;
revoke all on public.mira_reviewed_transfers from public,anon,authenticated,service_role,theprompt_mira_import;
grant select,update(phase,private_asset,delivery_asset,verified_at,delivered_at,article_url) on public.mira_reviewed_transfers to service_role;
do $guard$
begin
 if exists(select from public.projects where id='a8a1b1f6-c222-4893-9399-b1fb3bc2fa52' and slug='ai-media-automation')
 and not has_table_privilege('anon','public.mira_reviewed_transfers','select,update,insert,delete')
 and not has_table_privilege('authenticated','public.mira_reviewed_transfers','select,update,insert,delete')
 and not has_column_privilege('service_role','public.mira_reviewed_transfers','access_digest','update')
 then return; end if;
 raise exception 'Unexpected target or grants';
end $guard$;