-- Omnira / The Prompt only. No login, credential, upload, spend or scheduling authority.
SET LOCAL lock_timeout='1500ms';
SET LOCAL statement_timeout='5s';
SET LOCAL search_path=pg_catalog;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR NOT EXISTS (
   SELECT 1 FROM public.projects WHERE id='a8a1b1f6-c222-4893-9399-b1fb3bc2fa52' AND slug='ai-media-automation'
 ) OR to_regnamespace('theprompt_release_private') IS NOT NULL OR EXISTS(
   SELECT 1 FROM pg_roles WHERE rolname='theprompt_mira_import'
 ) THEN RAISE EXCEPTION 'Unexpected Mira target or existing principal/schema'; END IF;
END $guard$;
CREATE ROLE theprompt_mira_import NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
ALTER ROLE theprompt_mira_import IN DATABASE postgres SET statement_timeout='5000ms';
ALTER ROLE theprompt_mira_import IN DATABASE postgres SET lock_timeout='1500ms';
ALTER ROLE theprompt_mira_import IN DATABASE postgres SET idle_in_transaction_session_timeout='6000ms';
ALTER ROLE theprompt_mira_import IN DATABASE postgres SET timezone='UTC';
CREATE SCHEMA theprompt_release_private;
REVOKE ALL ON SCHEMA theprompt_release_private FROM PUBLIC,anon,authenticated,service_role,theprompt_mira_import;
GRANT USAGE ON SCHEMA theprompt_release_private TO theprompt_mira_import;
CREATE TABLE theprompt_release_private.mira_intents(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL CHECK (project_id='a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'),
 day_se date NOT NULL, hour_se smallint NOT NULL CHECK(hour_se IN (8,18)),
 script_id uuid NOT NULL UNIQUE, news_id uuid NOT NULL UNIQUE, marker uuid NOT NULL UNIQUE,
 script_sha text NOT NULL UNIQUE, snapshot_sha text NOT NULL, created_at timestamptz NOT NULL, private_authority jsonb NOT NULL,
 UNIQUE(project_id,day_se,hour_se),
 CHECK(script_sha ~ '^[0-9a-f]{64}$' AND snapshot_sha ~ '^[0-9a-f]{64}$')
);
CREATE TABLE theprompt_release_private.mira_pins(
 intent uuid PRIMARY KEY REFERENCES theprompt_release_private.mira_intents(id),
 asset_id uuid NOT NULL UNIQUE REFERENCES public.assets(id), object_id uuid NOT NULL UNIQUE, version_id text NOT NULL, video_sha text NOT NULL UNIQUE,
 receipt_sha text NOT NULL UNIQUE, byte_size bigint NOT NULL, pinned_at timestamptz NOT NULL, input_versions jsonb NOT NULL,
 article_id uuid NOT NULL UNIQUE REFERENCES public.website_content(id),
 article_snapshot_sha text NOT NULL CHECK(article_snapshot_sha ~ '^[0-9a-f]{64}$'),
 article_content_sha text NOT NULL CHECK(article_content_sha ~ '^[0-9a-f]{64}$'),
 CHECK (byte_size>0 AND version_id ~ '^[a-zA-Z0-9_-]{1,200}$' AND video_sha ~ '^[0-9a-f]{64}$' AND receipt_sha ~ '^[0-9a-f]{64}$')
);
ALTER TABLE theprompt_release_private.mira_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE theprompt_release_private.mira_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON theprompt_release_private.mira_intents,theprompt_release_private.mira_pins FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA theprompt_release_private FROM theprompt_mira_import;
DO $verify$
DECLARE r text;
BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='theprompt_mira_import' AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit))
 OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member='theprompt_mira_import'::regrole)
 OR NOT has_schema_privilege('theprompt_mira_import','theprompt_release_private','USAGE')
 OR (SELECT count(*) FROM pg_class WHERE relnamespace='theprompt_release_private'::regnamespace
  AND relname IN ('mira_intents','mira_pins') AND relrowsecurity)<>2
 THEN RAISE EXCEPTION 'Unexpected private access'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','theprompt_mira_import'] LOOP
  IF has_schema_privilege(r,'theprompt_release_private','CREATE')
   OR (r<>'theprompt_mira_import' AND has_schema_privilege(r,'theprompt_release_private','USAGE'))
   OR has_table_privilege(r,'theprompt_release_private.mira_intents','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_table_privilege(r,'theprompt_release_private.mira_pins','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  THEN RAISE EXCEPTION 'Unexpected privileges for %',r; END IF;
 END LOOP;
END $verify$;