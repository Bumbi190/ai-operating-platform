-- The Prompt only. Private Work drafts and package references, never publication,
-- provider authorization, independent QA, storage pins or approval events.
-- The existing authenticated management connection invokes private functions.
-- No service key, bearer secret, login, cron change or exposed Data API function.
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='1500ms';
SET LOCAL statement_timeout='5s';
DO $guard$
BEGIN
 IF current_user<>'postgres' OR current_database()<>'postgres'
 OR NOT EXISTS (SELECT FROM public.projects WHERE id='a8a1b1f6-c222-4893-9399-b1fb3bc2fa52' AND slug='ai-media-automation')
 OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='theprompt_mira_import'
    AND NOT (rolsuper OR rolcanlogin OR rolinherit OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR EXISTS (SELECT FROM pg_auth_members WHERE member='theprompt_mira_import'::regrole OR
   (roleid='theprompt_mira_import'::regrole AND (member<>'postgres'::regrole OR set_option OR inherit_option)))
 OR NOT EXISTS (SELECT FROM pg_auth_members WHERE member='postgres'::regrole
   AND roleid='theprompt_mira_import'::regrole AND admin_option AND pg_get_userbyid(grantor)='supabase_admin')
 OR NOT has_schema_privilege('theprompt_mira_import','theprompt_release_private','USAGE')
 OR has_schema_privilege('theprompt_mira_import','theprompt_release_private','CREATE')
 THEN RAISE EXCEPTION 'Unexpected private intake target or principal'; END IF;
END $guard$;

CREATE TABLE theprompt_release_private.mira_work_drafts (
 receipt uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL CHECK(project_id='a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'),
 day_se date NOT NULL, hour_se smallint NOT NULL CHECK(hour_se IN (8,18)),
 script_id uuid UNIQUE NOT NULL, news_id uuid UNIQUE NOT NULL,
 binding text UNIQUE NOT NULL CHECK(binding ~ '^[0-9a-f]{64}$'),
 source_url text UNIQUE NOT NULL, source_body_sha text UNIQUE NOT NULL,
 script_sha text UNIQUE NOT NULL, draft jsonb NOT NULL,
 draft_sha text UNIQUE NOT NULL CHECK(draft_sha ~ '^[0-9a-f]{64}$'),
 received_at timestamptz NOT NULL,
 UNIQUE(project_id,day_se,hour_se)
);
CREATE TABLE theprompt_release_private.mira_work_packages (
 receipt uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 draft_receipt uuid UNIQUE NOT NULL REFERENCES theprompt_release_private.mira_work_drafts(receipt),
 library_file_id text UNIQUE NOT NULL, archive_sha text UNIQUE NOT NULL,
 video_sha text UNIQUE NOT NULL, voice_sha text UNIQUE NOT NULL,
 manifest jsonb NOT NULL, received_at timestamptz NOT NULL
);
ALTER TABLE theprompt_release_private.mira_work_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE theprompt_release_private.mira_work_packages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON theprompt_release_private.mira_work_drafts,theprompt_release_private.mira_work_packages
 FROM PUBLIC,anon,authenticated,service_role,theprompt_mira_import;
GRANT SELECT,INSERT ON theprompt_release_private.mira_work_drafts,theprompt_release_private.mira_work_packages
 TO theprompt_mira_import;
CREATE POLICY mira_draft_read ON theprompt_release_private.mira_work_drafts FOR SELECT TO theprompt_mira_import USING (true);
CREATE POLICY mira_draft_add ON theprompt_release_private.mira_work_drafts FOR INSERT TO theprompt_mira_import WITH CHECK (true);
CREATE POLICY mira_package_read ON theprompt_release_private.mira_work_packages FOR SELECT TO theprompt_mira_import USING (true);
CREATE POLICY mira_package_add ON theprompt_release_private.mira_work_packages FOR INSERT TO theprompt_mira_import WITH CHECK (true);

-- A fixed projection instead of granting the importer direct access to projects,
-- article content, storage, scripts, news, authentication or provider records.
CREATE VIEW theprompt_release_private.mira_work_candidate WITH (security_barrier=true) AS
WITH instant AS MATERIALIZED (SELECT statement_timestamp() AS t),
 local_time AS (SELECT t, t AT TIME ZONE 'Europe/Stockholm' AS wall FROM instant),
 window_se AS (
   SELECT t,wall::date AS day_se,extract(hour FROM wall)::int+1 AS hour_se,
    (date_trunc('hour',wall)+interval '1 hour') AT TIME ZONE 'Europe/Stockholm' AS cut
   FROM local_time WHERE extract(hour FROM wall) IN (7,17) AND extract(minute FROM wall)>=20
 ),
 pool AS (
   SELECT w.*,s.project_id,s.id AS script_id,n.id AS news_id,s.script,s.hook,s.generated_at,
    s.quality_score,n.url,n.title,n.raw_output->'mira_source_observation' AS obs,
    encode(sha256(convert_to(s.script,'UTF8')),'hex') AS script_sha,
    encode(sha256(convert_to(jsonb_build_array(to_jsonb(s)-'run_id'-'updated_at',to_jsonb(n))::text,'UTF8')),'hex') AS binding,
    count(*) OVER () AS choices
   FROM window_se w
   JOIN public.projects p ON p.id='a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'
    AND p.slug='ai-media-automation' AND p.execution_paused IS FALSE
   JOIN public.platform_config cfg ON cfg.id=1 AND cfg.automation_paused IS FALSE
   JOIN public.media_scripts s ON s.project_id=p.id
   JOIN public.media_news_items n ON n.id=s.news_item_id AND n.project_id=p.id
   WHERE s.generated_at BETWEEN w.cut-interval '40 minutes' AND w.t
    AND n.fetched_at BETWEEN w.cut-interval '40 minutes' AND s.generated_at
    AND n.status='scripted' AND s.status='approved' AND s.version=1 AND s.breaking IS FALSE
    AND s.voice_status='none' AND s.video_status='none' AND s.voice_attempts=0 AND s.render_attempts=0
    AND s.audio_url IS NULL AND s.timing_url IS NULL AND s.video_url IS NULL AND s.published_at IS NULL
    AND s.youtube_video_id IS NULL AND s.facebook_post_id IS NULL AND s.instagram_media_id IS NULL
    AND s.youtube_url IS NULL AND s.facebook_url IS NULL AND s.instagram_url IS NULL
    AND s.instagram_creation_id_at IS NULL AND s.retry_count=0 AND s.publish_failed_reason IS NULL
    AND s.instagram_creation_id IS NULL AND s.render_id IS NULL AND s.publish_channel_state='{}'::jsonb
    AND length(btrim(s.script))>0 AND length(s.script) BETWEEN 1 AND 300
    AND length(s.script)+length(regexp_replace(s.script,'[^\U00010000-\U0010ffff]','','g'))<=300
    AND s.quality_score @> '{"passed":true}'::jsonb
    AND s.quality_score->'overall' BETWEEN '8'::jsonb AND '10'::jsonb
    AND s.quality_score->'hook_strength' BETWEEN '8'::jsonb AND '10'::jsonb
    AND s.quality_score->'hallucination_risk' BETWEEN '7'::jsonb AND '10'::jsonb
    AND n.raw_output#>>'{mira_source_observation,slot}'=to_char(w.cut AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    AND length(n.url)<=2048
    AND n.url ~ '^https://(www\.)?(openai\.com|deepmind\.google|blog\.google|research\.google|anthropic\.com|ai\.meta\.com|about\.fb\.com|nvidia\.com|developer\.nvidia\.com|blogs\.microsoft\.com|news\.microsoft\.com|research\.microsoft\.com|aws\.amazon\.com|cloud\.google\.com|cerebras\.ai)/[^#[:space:]]+$'
    AND NOT EXISTS (SELECT FROM public.website_content a WHERE a.project_id=p.id AND
      (a.news_item_id=n.id OR a.external_id='omnira_'||n.id::text))
 )
SELECT project_id,day_se,hour_se,cut,script_id,news_id,script,script_sha,url,title,obs,binding
FROM pool WHERE choices=1 AND obs->>'canonical' IN (url,rtrim(url,'/')||'/')
 AND obs->>'bodySha256' ~ '^[0-9a-f]{64}$' AND obs->>'contextSha256' ~ '^[0-9a-f]{64}$'
 AND CASE WHEN obs->>'observedAt' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$'
  AND obs->>'publishedAt' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$'
  AND pg_input_is_valid(obs->>'observedAt','timestamp with time zone')
  AND pg_input_is_valid(obs->>'publishedAt','timestamp with time zone')
 THEN (obs->>'observedAt')::timestamptz BETWEEN cut-interval '40 minutes' AND generated_at
  AND (obs->>'publishedAt')::timestamptz BETWEEN cut-interval '36 hours' AND (obs->>'observedAt')::timestamptz
 ELSE false END;
REVOKE ALL ON theprompt_release_private.mira_work_candidate FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON theprompt_release_private.mira_work_candidate TO theprompt_mira_import;

-- Both entry points are owned by the confined, non-login principal. Only
-- the project's pre-authenticated Work management session may invoke them.
-- Never use a JWT, session setting or a user-submitted ID as an identity.
CREATE FUNCTION theprompt_release_private.mira_work_slot() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog SET timezone='UTC' AS $slot$
DECLARE r jsonb;
BEGIN
 IF session_user<>'postgres' OR current_user<>'theprompt_mira_import'
    OR current_setting('role') NOT IN ('none','postgres') THEN RETURN NULL; END IF;
 SELECT to_jsonb(c)||jsonb_build_object('draft_receipt',a.receipt,'draft_sha',a.draft_sha,
    'package_receipt',p.receipt,'archive_sha',p.archive_sha)
 INTO r FROM theprompt_release_private.mira_work_candidate c
 LEFT JOIN theprompt_release_private.mira_work_drafts a ON a.binding=c.binding
 LEFT JOIN theprompt_release_private.mira_work_packages p ON p.draft_receipt=a.receipt
 WHERE NOT EXISTS (SELECT FROM theprompt_release_private.mira_work_drafts other
   WHERE (other.day_se=c.day_se AND other.hour_se=c.hour_se OR other.news_id=c.news_id
      OR other.script_id=c.script_id OR other.source_body_sha=c.obs->>'bodySha256'
      OR other.source_url=c.obs->>'canonical' OR other.script_sha=c.script_sha)
    AND other.binding<>c.binding);
 RETURN r;
END $slot$;

CREATE FUNCTION theprompt_release_private.mira_work_receive(
 p_script uuid,p_news uuid,p_binding text,p_kind text,p_doc jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog SET timezone='UTC' SET lock_timeout='1s' AS $receive$
DECLARE
 c jsonb;
 a theprompt_release_private.mira_work_drafts;
 b theprompt_release_private.mira_work_packages;
 digest text;
BEGIN
 IF session_user<>'postgres' OR current_user<>'theprompt_mira_import'
    OR current_setting('role') NOT IN ('none','postgres')
    OR p_kind IS NULL OR p_kind NOT IN ('draft','package')
    OR p_script IS NULL OR p_news IS NULL OR p_binding IS NULL
    OR jsonb_typeof(p_doc) IS DISTINCT FROM 'object' OR octet_length(p_doc::text)>65536
    OR current_setting('transaction_isolation')<>'read committed'
    OR NOT pg_try_advisory_xact_lock(hashtext('theprompt:work:private'),1)
 THEN RETURN NULL; END IF;
 c:=theprompt_release_private.mira_work_slot();
 IF c IS NULL OR c->>'binding' IS DISTINCT FROM p_binding OR c->>'script_id' IS DISTINCT FROM p_script::text
    OR c->>'news_id' IS DISTINCT FROM p_news::text OR clock_timestamp()>=(c->>'cut')::timestamptz
 THEN RETURN NULL; END IF;

 IF p_kind='draft' THEN
  -- A private editorial draft, not an article publication or QA verdict.
  IF (SELECT count(*) FROM jsonb_object_keys(p_doc))<>7
   OR NOT (p_doc ?& ARRAY['title','summary','body','category','tags','source_url','source_body_sha'])
   OR EXISTS (SELECT FROM jsonb_each(p_doc-'tags') e WHERE jsonb_typeof(e.value)<>'string')
   OR length(btrim(p_doc->>'title')) NOT BETWEEN 1 AND 90
   OR length(btrim(p_doc->>'summary')) NOT BETWEEN 1 AND 200
   OR length(btrim(p_doc->>'body')) NOT BETWEEN 300 AND 32000
   OR p_doc->>'category' NOT IN ('news','models','tools','research','business','policy')
   OR p_doc->>'source_url' IS DISTINCT FROM c->>'url'
   OR p_doc->>'source_body_sha' IS DISTINCT FROM c#>>'{obs,bodySha256}'
   OR jsonb_typeof(p_doc->'tags') IS DISTINCT FROM 'array'
  THEN RETURN NULL; END IF;
  IF jsonb_array_length(p_doc->'tags') NOT BETWEEN 3 AND 6
   OR EXISTS(SELECT FROM jsonb_array_elements(p_doc->'tags') x WHERE jsonb_typeof(x)<>'string'
     OR (x#>>'{}') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(x#>>'{}')>50)
   OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(p_doc->'tags'))<>jsonb_array_length(p_doc->'tags')
  THEN RETURN NULL; END IF;
  digest:=encode(sha256(convert_to(p_doc::text,'UTF8')),'hex');
  INSERT INTO theprompt_release_private.mira_work_drafts
    (project_id,day_se,hour_se,script_id,news_id,binding,source_url,source_body_sha,script_sha,draft,draft_sha,received_at)
   VALUES ((c->>'project_id')::uuid,(c->>'day_se')::date,(c->>'hour_se')::smallint,p_script,p_news,p_binding,
     c#>>'{obs,canonical}',c#>>'{obs,bodySha256}',c->>'script_sha',p_doc,digest,clock_timestamp())
   ON CONFLICT DO NOTHING;
  SELECT * INTO a FROM theprompt_release_private.mira_work_drafts
    WHERE binding=p_binding AND draft=p_doc AND draft_sha=digest;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('state','private_draft','receipt',a.receipt,'draft_sha',a.draft_sha);
 END IF;

 -- Immutable Library archive reference. A successful receipt only records a
 -- handoff, never a storage pin, independent technical verification or release.
 SELECT * INTO a FROM theprompt_release_private.mira_work_drafts WHERE binding=p_binding;
 IF NOT FOUND OR (SELECT count(*) FROM jsonb_object_keys(p_doc))<>7
   OR NOT (p_doc ?& ARRAY['library_file_id','archive_sha','draft_sha','script_sha','voice_id','video_bytes','files'])
   OR jsonb_typeof(p_doc->'library_file_id') IS DISTINCT FROM 'string'
   OR length(p_doc->>'library_file_id')>200 OR p_doc->>'library_file_id' !~ '^libfile_[a-zA-Z0-9_-]+$'
   OR p_doc->>'archive_sha' !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_doc->'archive_sha') IS DISTINCT FROM 'string'
   OR jsonb_typeof(p_doc->'draft_sha') IS DISTINCT FROM 'string' OR jsonb_typeof(p_doc->'script_sha') IS DISTINCT FROM 'string'
   OR p_doc->>'draft_sha' IS DISTINCT FROM a.draft_sha OR p_doc->>'script_sha' IS DISTINCT FROM a.script_sha
   OR p_doc->>'voice_id' IS DISTINCT FROM 'qSeXEcewz7tA0Q0qk9fH'
   OR jsonb_typeof(p_doc->'video_bytes') IS DISTINCT FROM 'number'
   OR p_doc->>'video_bytes' !~ '^[1-9][0-9]{0,7}$'
   OR jsonb_typeof(p_doc->'files') IS DISTINCT FROM 'object'
 THEN RETURN NULL; END IF;
 IF (p_doc->>'video_bytes')::bigint>52428800
   OR (SELECT count(*) FROM jsonb_object_keys(p_doc->'files'))<>8
   OR NOT ((p_doc->'files') ?& ARRAY['open','middle','return','voice','timing','final','srt','qa'])
   OR EXISTS (SELECT FROM jsonb_each(p_doc->'files') x WHERE jsonb_typeof(x.value)<>'string' OR (x.value#>>'{}') !~ '^[0-9a-f]{64}$')
   OR (SELECT count(DISTINCT value) FROM jsonb_each(p_doc->'files'))<>8
 THEN RETURN NULL; END IF;
 INSERT INTO theprompt_release_private.mira_work_packages
   (draft_receipt,library_file_id,archive_sha,video_sha,voice_sha,manifest,received_at)
 VALUES (a.receipt,p_doc->>'library_file_id',p_doc->>'archive_sha',p_doc#>>'{files,final}',
         p_doc#>>'{files,voice}',p_doc,clock_timestamp()) ON CONFLICT DO NOTHING;
 SELECT * INTO b FROM theprompt_release_private.mira_work_packages WHERE draft_receipt=a.receipt AND manifest=p_doc;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('state','private_package_reference','receipt',b.receipt,'archive_sha',b.archive_sha);
END $receive$;

REVOKE ALL ON FUNCTION theprompt_release_private.mira_work_slot(),
 theprompt_release_private.mira_work_receive(uuid,uuid,text,text,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
-- Ownership transfer is transactional. Remove the temporary SET membership
-- granted by postgres, preserving the original admin-only parent grant.
GRANT theprompt_mira_import TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT CREATE ON SCHEMA theprompt_release_private TO theprompt_mira_import;
ALTER FUNCTION theprompt_release_private.mira_work_slot() OWNER TO theprompt_mira_import;
ALTER FUNCTION theprompt_release_private.mira_work_receive(uuid,uuid,text,text,jsonb) OWNER TO theprompt_mira_import;
SET LOCAL ROLE theprompt_mira_import;
GRANT EXECUTE ON FUNCTION theprompt_release_private.mira_work_slot(),
 theprompt_release_private.mira_work_receive(uuid,uuid,text,text,jsonb) TO postgres;
RESET ROLE;
REVOKE CREATE ON SCHEMA theprompt_release_private FROM theprompt_mira_import;
REVOKE theprompt_mira_import FROM postgres GRANTED BY postgres;

DO $check$
DECLARE r text;
BEGIN
 IF pg_has_role('postgres','theprompt_mira_import','SET')
 OR has_schema_privilege('theprompt_mira_import','theprompt_release_private','CREATE')
 OR has_table_privilege('theprompt_mira_import','theprompt_release_private.mira_pins','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('theprompt_mira_import','theprompt_release_private.mira_intents','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('theprompt_mira_import','theprompt_release_private.mira_work_drafts','UPDATE,DELETE,TRUNCATE')
 OR has_table_privilege('theprompt_mira_import','theprompt_release_private.mira_work_packages','UPDATE,DELETE,TRUNCATE')
 THEN RAISE EXCEPTION 'Unexpected private privileges'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_schema_privilege(r,'theprompt_release_private','USAGE')
   OR has_function_privilege(r,'theprompt_release_private.mira_work_slot()','EXECUTE')
   OR has_function_privilege(r,'theprompt_release_private.mira_work_receive(uuid,uuid,text,text,jsonb)','EXECUTE')
   OR has_table_privilege(r,'theprompt_release_private.mira_work_candidate','SELECT')
   OR has_table_privilege(r,'theprompt_release_private.mira_work_drafts','SELECT,INSERT,UPDATE,DELETE')
   OR has_table_privilege(r,'theprompt_release_private.mira_work_packages','SELECT,INSERT,UPDATE,DELETE')
  THEN RAISE EXCEPTION 'Unexpected API access'; END IF;
 END LOOP;
END $check$;
