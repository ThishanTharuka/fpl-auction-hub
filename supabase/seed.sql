-- Local-only seed: runs after migrations on `supabase start` / `supabase db reset`.
-- It is never applied to a remote project (`supabase db push` skips seeds).
--
-- Hosted Supabase projects grant the API roles full privileges on objects in
-- `public` by default and rely on RLS policies for access control. Newer local
-- Postgres images ship stricter defaults, so without these grants every
-- PostgREST call from the app fails with "permission denied for table ...".
-- This mirrors the hosted project's grants exactly (taken from its backup).

grant usage on schema public to anon, authenticated, service_role;

grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;

alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on functions to anon, authenticated, service_role;
