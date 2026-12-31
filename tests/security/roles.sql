-- Test only. Recreates the parts of a hosted Supabase project that Evenly's SQL relies on:
-- the API roles, the auth schema owner, default grants, and pgcrypto living in "extensions".
create role postgres login createrole createdb bypassrls;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator login noinherit;
grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login noinherit createrole;
create database app owner boss;
\c app
create schema extensions;
create extension pgcrypto schema extensions;
grant usage on schema extensions to postgres, anon, authenticated, service_role;
-- hosted Supabase lets the SQL Editor manage triggers on auth.users
grant supabase_auth_admin to postgres;
create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = 'auth';
alter role postgres set search_path = "$user", public, extensions;
grant usage on schema auth to anon, authenticated, service_role, postgres;
grant all on schema public to postgres;
grant usage on schema public to anon, authenticated, service_role;
grant create on database app to postgres;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role supabase_auth_admin in schema auth grant all on tables to postgres;
alter default privileges for role supabase_auth_admin in schema auth grant all on routines to postgres;
