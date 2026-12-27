-- Run only against an empty, disposable PG17 database named postgres
-- initialized with bootstrap superuser supabase_admin and a private socket.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF session_user<>'supabase_admin' OR inet_server_addr() IS NOT NULL OR current_setting('listen_addresses')<>''
 OR EXISTS(SELECT FROM pg_roles WHERE rolname='postgres') OR to_regclass('public.projects') IS NOT NULL
 THEN RAISE EXCEPTION 'Isolated PG17 fixture only'; END IF;
END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE postgres NOLOGIN CREATEROLE BYPASSRLS;
GRANT CREATE ON DATABASE postgres TO postgres;
GRANT CREATE ON SCHEMA public TO postgres;
SET SESSION AUTHORIZATION postgres;
SET TIME ZONE 'UTC';
CREATE TABLE public.projects(id uuid PRIMARY KEY,slug text,execution_paused boolean default false);
INSERT INTO public.projects(id,slug) VALUES ('a8a1b1f6-c222-4893-9399-b1fb3bc2fa52','ai-media-automation');
CREATE TABLE public.platform_config(id int PRIMARY KEY,automation_paused boolean);
INSERT INTO public.platform_config VALUES(1,false);
CREATE TABLE public.assets(id uuid PRIMARY KEY);
CREATE TABLE public.website_content(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid,news_item_id uuid,external_id text);
CREATE TABLE public.media_scripts(id uuid PRIMARY KEY,project_id uuid,news_item_id uuid,status text,voice_status text,
 video_status text,generated_at timestamptz,script text,quality_score jsonb,breaking boolean default false,hook text,
 voice_attempts int default 0,render_attempts int default 0,audio_url text,timing_url text,video_url text,published_at timestamptz,
 youtube_video_id text,facebook_post_id text,instagram_media_id text,instagram_creation_id text,render_id text,
 youtube_url text,facebook_url text,instagram_url text,instagram_creation_id_at timestamptz,
 retry_count int default 0,publish_failed_reason text,version int default 1,publish_channel_state jsonb default '{}');
CREATE TABLE public.media_news_items(id uuid PRIMARY KEY,project_id uuid,status text,title text,url text,fetched_at timestamptz,raw_output jsonb);
BEGIN;
\ir ../migrations/20261221174652_theprompt_mira_private_import_foundation.sql
\ir ../migrations/20261227224701_theprompt_mira_private_intake.sql
COMMIT;
SELECT 'PASS unmodified migration and permissions';
-- Only replace the clock in this disposable database after testing the exact production migration.
CREATE TABLE public.intake_test_clock(t timestamptz);
INSERT INTO public.intake_test_clock VALUES('2026-12-27 07:25:00 Europe/Stockholm');
CREATE FUNCTION public.intake_now() RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog AS 'SELECT t FROM public.intake_test_clock';
DO $$ DECLARE v text; f text;
BEGIN
 v:=pg_get_viewdef('theprompt_release_private.mira_work_candidate'::regclass);
 IF position('statement_timestamp()' in v)=0 THEN RAISE EXCEPTION 'clock substitution'; END IF;
 EXECUTE 'CREATE OR REPLACE VIEW theprompt_release_private.mira_work_candidate WITH (security_barrier=true) AS '||
  replace(v,'statement_timestamp()','public.intake_now()');
END $$;
RESET SESSION AUTHORIZATION;
DO $$ DECLARE f text;
BEGIN
 f:=pg_get_functiondef('theprompt_release_private.mira_work_receive(uuid,uuid,text,text,jsonb)'::regprocedure);
 IF position('clock_timestamp()' in f)=0 THEN RAISE EXCEPTION 'clock substitution'; END IF;
 EXECUTE replace(f,'clock_timestamp()','public.intake_now()');
END $$;
SET SESSION AUTHORIZATION postgres;
DO $test$
DECLARE
 pid uuid:='a8a1b1f6-c222-4893-9399-b1fb3bc2fa52';
 si uuid; ni uuid; cut timestamptz; t timestamptz;
 u text; c jsonb; q jsonb; h text; d jsonb; r jsonb; b jsonb; rs jsonb; j int:=0;
BEGIN
 FOREACH cut IN ARRAY ARRAY['2026-12-28 08:00 Europe/Stockholm'::timestamptz,
   '2026-12-28 18:00 Europe/Stockholm'::timestamptz,'2026-03-29 08:00 Europe/Stockholm'::timestamptz,
   '2026-10-25 18:00 Europe/Stockholm'::timestamptz] LOOP
  j:=j+1;
  si:=gen_random_uuid(); ni:=gen_random_uuid(); t:=cut-interval '35 minutes';
  UPDATE public.intake_test_clock SET t=cut-interval '35 minutes';
  u:='https://deepmind.google/blog/story-'||ni||'/';
  h:=encode(sha256(convert_to(ni::text,'UTF8')),'hex');
  INSERT INTO public.media_news_items VALUES(ni,pid,'scripted','Fixture article',u,cut-interval '37 minutes',
    jsonb_build_object('mira_source_observation',jsonb_build_object('canonical',u,'bodySha256',h,
     'contextSha256',repeat('1',64),'slot',to_char(cut,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
     'observedAt',to_char(cut-interval '38 minutes','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
     'publishedAt',to_char(cut-interval '2 hours','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))));
  q:='{"passed":true,"overall":8,"hook_strength":8,"hallucination_risk":7}';
  INSERT INTO public.media_scripts(id,project_id,news_item_id,status,voice_status,video_status,generated_at,script,quality_score)
    VALUES(si,pid,ni,'approved','none','none',cut-interval '36 minutes',si::text,q);
  c:=theprompt_release_private.mira_work_slot();
  IF c->>'script_id' IS DISTINCT FROM si::text OR (c->>'cut')::timestamptz IS DISTINCT FROM cut
   THEN RAISE EXCEPTION 'missing candidate at %',cut; END IF;
  INSERT INTO public.media_scripts(id,project_id,news_item_id,status,voice_status,video_status,generated_at,script,quality_score)
  VALUES(gen_random_uuid(),pid,ni,'approved','none','none',cut-interval '36 minutes','other',q);
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'ambiguous'; END IF;
  DELETE FROM public.media_scripts WHERE news_item_id=ni AND id<>si;
  UPDATE public.platform_config SET automation_paused=true;
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'global pause'; END IF;
  UPDATE public.platform_config SET automation_paused=false;
  UPDATE public.projects SET execution_paused=true;
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'project pause'; END IF;
  UPDATE public.projects SET execution_paused=false;
  UPDATE public.media_scripts SET quality_score=q||'{"overall":7.8}' WHERE id=si;
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'quality'; END IF;
  UPDATE public.media_scripts SET quality_score=q,script=repeat('x',299)||chr(128512) WHERE id=si;
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'UTF-16 length'; END IF;
  UPDATE public.media_scripts SET script=si::text,voice_attempts=1 WHERE id=si;
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'voice already started'; END IF;
  UPDATE public.media_scripts SET voice_attempts=0,retry_count=1 WHERE id=si;
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'channel retry'; END IF;
  UPDATE public.media_scripts SET retry_count=0 WHERE id=si;
  INSERT INTO public.website_content(project_id,news_item_id) VALUES(pid,ni);
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'prior story'; END IF;
  DELETE FROM public.website_content WHERE news_item_id=ni;
  UPDATE public.media_news_items SET raw_output=jsonb_set(raw_output,'{mira_source_observation,publishedAt}',
    to_jsonb(to_char(cut-interval '37 hours','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) WHERE id=ni;
  IF theprompt_release_private.mira_work_slot() IS NOT NULL THEN RAISE EXCEPTION 'stale'; END IF;
  UPDATE public.media_news_items SET raw_output=jsonb_build_object('mira_source_observation',c->'obs') WHERE id=ni;
  d:=jsonb_build_object('title','Private article','summary','Summary','body',repeat('Editorial fixture. ',40),
        'category','research','tags',jsonb_build_array('tag-one','tag-two','tag-three'),'source_url',u,'source_body_sha',h);
  IF theprompt_release_private.mira_work_receive(si,ni,c->>'binding','draft',d||'{"published":true}') IS NOT NULL
   OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','draft',d||'{"source_url":"https://example.invalid"}') IS NOT NULL
   OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','draft',d||'{"tags":["x","x","y"]}') IS NOT NULL
   OR theprompt_release_private.mira_work_receive(ni,si,c->>'binding','draft',d) IS NOT NULL
   OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','package','{}') IS NOT NULL
   THEN RAISE EXCEPTION 'invalid draft or early package'; END IF;
  UPDATE public.media_scripts SET script='modified' WHERE id=si;
  IF theprompt_release_private.mira_work_receive(si,ni,c->>'binding','draft',d) IS NOT NULL THEN RAISE EXCEPTION 'mutation'; END IF;
  UPDATE public.media_scripts SET script=si::text WHERE id=si;
  r:=theprompt_release_private.mira_work_receive(si,ni,c->>'binding','draft',d);
  IF r->>'state' IS DISTINCT FROM 'private_draft' OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','draft',d) IS DISTINCT FROM r
   OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','draft',d||'{"title":"different"}') IS NOT NULL
   THEN RAISE EXCEPTION 'draft conflict or receipt'; END IF;
  b:=jsonb_build_object('library_file_id','libfile_private_fixture_'||j,'archive_sha',h,
    'draft_sha',r->>'draft_sha','script_sha',c->>'script_sha','voice_id','qSeXEcewz7tA0Q0qk9fH','video_bytes',52428800,
    'files',(SELECT jsonb_object_agg(k,encode(sha256(convert_to(k||h,'UTF8')),'hex')) FROM
       unnest(ARRAY['open','middle','return','voice','timing','final','srt','qa']) k));
  IF theprompt_release_private.mira_work_receive(si,ni,c->>'binding','package',b||'{"video_bytes":52428801}') IS NOT NULL
   OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','package',b||'{"voice_id":"wrong"}') IS NOT NULL
   OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','package',b#-'{files,qa}') IS NOT NULL
   OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','package',b||'{"approved":true}') IS NOT NULL
   THEN RAISE EXCEPTION 'unsafe package'; END IF;
  rs:=theprompt_release_private.mira_work_receive(si,ni,c->>'binding','package',b);
  IF rs->>'state' IS DISTINCT FROM 'private_package_reference'
   OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','package',b) IS DISTINCT FROM rs
   OR theprompt_release_private.mira_work_slot()->>'package_receipt' IS DISTINCT FROM rs->>'receipt'
   THEN RAISE EXCEPTION 'package receipt'; END IF;
  UPDATE public.intake_test_clock SET t=cut;
  IF theprompt_release_private.mira_work_slot() IS NOT NULL OR theprompt_release_private.mira_work_receive(si,ni,c->>'binding','draft',d) IS NOT NULL
   THEN RAISE EXCEPTION 'late'; END IF;
  RAISE NOTICE 'PASS % and all holds',cut;
 END LOOP;
 IF (SELECT count(*) FROM theprompt_release_private.mira_work_drafts)<>4
  OR (SELECT count(*) FROM theprompt_release_private.mira_work_packages)<>4
  OR EXISTS(SELECT FROM public.website_content) OR EXISTS(SELECT FROM theprompt_release_private.mira_pins)
  OR EXISTS(SELECT FROM theprompt_release_private.mira_intents)
  THEN RAISE EXCEPTION 'incorrect side effects'; END IF;
END $test$;
SELECT 'PASS private receipts only, zero published';
