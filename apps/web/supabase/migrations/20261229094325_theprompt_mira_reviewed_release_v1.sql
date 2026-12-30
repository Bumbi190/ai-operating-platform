set local lock_timeout='2s';
set local statement_timeout='5s';
-- Invoker rights in a non-exposed schema. The upload worker cannot call this.
create function theprompt_release_private.mira_release_review(p_marker uuid)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $fn$
declare
 i theprompt_release_private.mira_intents; t public.mira_reviewed_transfers; w public.website_content;
 orig public.media_scripts; n public.media_news_items; j jsonb; d jsonb; q jsonb; pub public.assets; obj storage.objects;
 evidence jsonb; receipt text; details text; canonical text;
begin
 select * into strict i from theprompt_release_private.mira_intents where marker=p_marker for update;
 if i.project_id<>'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52' or i.day_se<>(now() at time zone 'Europe/Stockholm')::date then
   raise exception 'not a current reviewed slot'; end if;
 select * into strict t from public.mira_reviewed_transfers where id=p_marker and project_id=i.project_id and news_id=i.news_id for update;
 if t.phase='released' and exists(select from theprompt_release_private.mira_pins where intent=i.id) then return i.script_id; end if;
 if t.phase<>'delivered' or t.expires_at<=clock_timestamp() or t.delivered_at<now()-interval '30 minutes'
    or t.slot<>to_char(i.day_se,'YYYY-MM-DD')||'-'||lpad(i.hour_se::text,2,'0') then raise exception 'verified delivery required';end if;
 if not exists(select from public.stop_state(i.project_id) where project_found and project_paused=false and global_paused=false)
    then raise exception 'stopped';end if;
 j:=i.private_authority;q:=j#>'{review,review}';
 if (i.snapshot_sha=encode(sha256(convert_to(j::text,'utf8')),'hex') and j->>'slot'=t.slot and j->>'article_id'=t.article_id::text
    and j->>'original_id'=t.original_id::text and j->>'draft_sha'=t.draft_sha and j->>'video_sha'=t.video_sha
    and j#>>'{review,video_sha256}'=t.video_sha and j#>>'{review,script_sha256}'=t.script_sha and t.script_sha=i.script_sha
    and j#>>'{review,project_id}'=t.project_id::text and j#>>'{review,news_item_id}'=t.news_id::text
    and j#>>'{review,video_bytes}'=t.byte_size::text and j->>'duration_ms'=t.duration_ms::text
    and j->>'approved_action' in ('owner_directed_morning_release_20261229','owner_directed_reviewed_release')
    and j->'channels'='["instagram","facebook","youtube"]'::jsonb
    and encode(sha256(convert_to(j->>'script','utf8')),'hex')=t.script_sha and length(j->>'script') between 150 and 300
    and q->'passed'='true'::jsonb and (q->>'overall')::numeric between 8 and 10
    and (q->>'hallucination_risk')::int between 7 and 10 and (q->>'hook_strength')::int between 8 and 10
    and (q->>'hook_strength')::int+(q->>'retention_score')::int+(q->>'visual_relevance')::int+
     (q->>'shareability')::int+(q->>'discussion_potential')::int >=40
    and j#>'{review,editorial_blockers}'='[]'::jsonb) is not true then raise exception 'review mismatch';end if;
 select * into strict orig from public.media_scripts where id=t.original_id and project_id=i.project_id and news_item_id=i.news_id
  and status='pending_review' and version=1 and audio_url is null and video_url is null and published_at is null and voice_attempts=0
  and facebook_post_id is null and instagram_media_id is null and youtube_video_id is null and instagram_creation_id is null
  and encode(sha256(convert_to(script,'utf8')),'hex')=j->>'original_sha' for update;
 select * into strict n from public.media_news_items where id=i.news_id and project_id=i.project_id
  and url=j#>>'{review,source_url}' and raw_output#>>'{mira_source_observation,bodySha256}'=j->>'source_body_sha'
  and status='scripted' and fetched_at>=now()-interval '36 hours' for share;
 select * into strict w from public.website_content where id=t.article_id and project_id=i.project_id and news_item_id=i.news_id
  and external_id='omnira_'||i.news_id::text and destination_key='the-prompt' and status='published' and published_at<=now()
  and reviewed_at is not null and publish_operation in ('created','updated') and publish_error is null
  and destination_url=t.article_url and destination_url ~ '^https://(www\.)?theprompt\.nu/articles/[a-z0-9]+(-[a-z0-9]+)*/?$'
  and meta->'operator_approved'='true'::jsonb and qa#>>'{independent_fact_review,passed}'='true'
  and encode(sha256(convert_to(meta->>'draft_utf8','utf8')),'hex')=t.draft_sha and meta->>'video_sha'=t.video_sha
  and generated_by='mira-work-reviewed-v1' for share;
 d:=(w.meta->>'draft_utf8')::jsonb;
 if (w.payload->>'title'=d->>'title' and w.title=d->>'title' and w.payload->>'body'=d->>'body' and w.payload->>'summary'=d->>'summary'
   and w.payload#>>'{source,url}'=n.url and w.payload->>'external_id'=w.external_id) is not true then raise exception 'article changed';end if;
 if exists(select from public.media_scripts where project_id=i.project_id and id<>orig.id
    and (news_item_id=i.news_id or script=j->>'script' or raw_output->>'video_sha'=t.video_sha or raw_output->>'slot'=t.slot))
  or exists(select from theprompt_release_private.mira_work_packages where video_sha=t.video_sha)
  then raise exception 'duplicate material or slot'; end if;
 if (select count(distinct b.platform) from public.social_account_bindings b join public.social_credential_health h on h.binding_id=b.binding_id
  where b.project_id=i.project_id and b.platform in ('facebook','instagram','youtube') and b.superseded_at is null and b.blocked_at is null
  and h.status='ok' and h.identity_verified and h.verified_account_id=b.external_account_id and h.checked_at>=now()-interval '24 hours'
  and (h.expires_at is null or h.expires_at>now()))<>3 then raise exception 'channel mismatch';end if;
 select a.* into strict pub from public.assets a join public.asset_provenance p on p.asset_id=a.id
   where a.id=t.delivery_asset and a.project_id=i.project_id and a.kind='video' and a.mime_type='video/mp4'
   and a.storage_bucket='media-assets' and a.storage_path=i.project_id::text||'/mira/'||t.slot||'/master/'||t.video_sha||'.mp4'
   and a.status='active' and a.visibility='public' and a.byte_size=t.byte_size and a.checksum_sha256=t.video_sha
   and a.duration_ms=t.duration_ms and a.width=1080 and a.height=1920
   and p.source='imported' and p.provider_metadata->>'transferId'=p_marker::text and p.provider_metadata->>'privateAsset'=t.private_asset::text
   and p.provider_metadata->>'scriptSha'=t.script_sha and p.provider_metadata->>'articleId'=w.id::text for share of a;
 select * into strict obj from storage.objects where bucket_id=pub.storage_bucket and name=pub.storage_path
   and version is not null and (metadata->>'size')::bigint=t.byte_size;
 if not exists(select from public.assets where id=t.private_asset and project_id=t.project_id and visibility='internal'
     and checksum_sha256=t.video_sha and byte_size=t.byte_size and status='active') then raise exception 'private asset mismatch';end if;
 evidence:=jsonb_build_object('transfer',t.id,'private_asset',t.private_asset,'video_sha',t.video_sha,'script_sha',t.script_sha,
   'review_sha',j->>'review_sha','source_body_sha',j->>'source_body_sha','article_sha',t.draft_sha,'original_id',orig.id,'version',2,
   'article_id',w.id,'article_version',w.version,'delivery_asset',pub.id,'version_id',obj.version,'slot',t.slot,'voice_sha',j#>>'{review,voice_sha256}',
   'voice_order',j->>'voice_order','verified_at',t.verified_at,'delivered_at',t.delivered_at);
 receipt:=encode(sha256(convert_to(evidence::text,'utf8')),'hex');
 insert into theprompt_release_private.mira_pins(intent,asset_id,object_id,version_id,video_sha,receipt_sha,byte_size,pinned_at,input_versions,article_id,article_snapshot_sha,article_content_sha)
 values (i.id,pub.id,obj.id,obj.version,t.video_sha,receipt,t.byte_size,now(),evidence,w.id,encode(sha256(convert_to(w.payload::text,'utf8')),'hex'),t.draft_sha);
 canonical:='https://www.theprompt.nu/articles/'||split_part(rtrim(t.article_url,'/'),'/articles/',2);
 details:=case when (j->>'script') like '%Would you want an AI label next to your name?' then 'Would you want an AI label next to your name?'||chr(10) else '' end||'Mira is an AI-generated presenter with a synthetic voice. Illustrative example.'||chr(10)||'Full story: '||canonical;
 insert into public.media_scripts(id,project_id,news_item_id,version,generated_at,reviewed_at,script,hook,cta,hashtags,
   composition,format,status,video_status,voice_status,voice_attempts,video_url,duration_ms,quality_score,raw_output,breaking)
 values(i.script_id,i.project_id,i.news_id,2,i.created_at,clock_timestamp(),j->>'script',j->>'hook',details,j->'tags',
   'MiraReviewedV1','reel','approved','ready','ready',1,
   'https://iboepohjwrhtgshrqaol.supabase.co/storage/v1/object/public/'||pub.storage_bucket||'/'||pub.storage_path,t.duration_ms,
   q,evidence||jsonb_build_object('receipt_sha',receipt,'article_url',canonical,'approval',j->>'approved_action','voice_embedded',true),false);
 update public.mira_reviewed_transfers set phase='released',access_digest=null where id=t.id;
 return i.script_id;
end $fn$;
revoke all on function theprompt_release_private.mira_release_review(uuid) from public,anon,authenticated,service_role,theprompt_mira_import;