-- Database tests: run by supabase/tests/run.sh on a throw-away local Postgres (16) with 00_supabase_emulation.sql.
-- Every block either passes or raises; run.sh stops at the first failure.
\set ON_ERROR_STOP on
create schema if not exists t;
create table t.results (n serial, name text, ok boolean);
create function t.ok(name text, cond boolean) returns void language plpgsql as $$
begin insert into t.results(name, ok) values (name, cond); if not cond then raise exception 'FAILED: %', name; end if; end $$;
grant usage on schema t to anon, authenticated, service_role; grant all on all tables in schema t to anon, authenticated, service_role;
grant all on all sequences in schema t to anon, authenticated, service_role; grant execute on all functions in schema t to anon, authenticated, service_role;
-- users
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'alice@aeroex.com'), ('00000000-0000-0000-0000-00000000000b', 'bruno@aeroex.com'),
  ('00000000-0000-0000-0000-00000000000c', 'mallory@gmail.com'), ('00000000-0000-0000-0000-00000000000d', 'eve@aeroex.com.evil.io'),
  ('00000000-0000-0000-0000-00000000000e', 'link@aeroex.com');
create function t.as_user(uid text, email text, provider text default 'google') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'email', email, 'role', 'authenticated',
    'app_metadata', json_build_object('provider', provider), 'user_metadata', json_build_object('full_name', initcap(split_part(email, '@', 1))))::text, false) $$;
create function t.as_anon() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"anon"}', false) $$;
grant execute on all functions in schema t to anon, authenticated;

-- 1 employees save configurations; the key must match the selection
select t.as_user('00000000-0000-0000-0000-00000000000a', 'alice@aeroex.com'); set role authenticated;
select t.ok('employee check: Google @aeroex.com', public.is_employee());
insert into public.configurations (config_key, mounting, hepa, carbon, title, assets)
  values ('MF550-OFFPED-H99-C1', 'offset-pedestal', 'h99', true, 'Line 3 lathe', '{"base":"base-offset-pedestal","kits":["M05SIK-0008-XA"]}');
select t.ok('saved configuration gets a CFG reference', (select ref like 'CFG-____-0000_' from public.configurations limit 1));
-- v1.0 pre-filtration: "-P1" keys with the option; keys without it unchanged (no option)
select t.ok('a configuration saved before v1.0 has no pre-filtration', (select not prefilter from public.configurations where config_key = 'MF550-OFFPED-H99-C1'));
insert into public.configurations (config_key, mounting, hepa, carbon, prefilter, title) values ('MF550-STD-H95-C0-P1', 'standard', 'h95', false, true, 'Pre-filter');
select t.ok('a configuration with the Pre-Filtration System is saved with its -P1 key', (select prefilter from public.configurations where config_key = 'MF550-STD-H95-C0-P1'));
do $$ begin
  insert into public.configurations (config_key, mounting, hepa, carbon, prefilter) values ('MF550-STD-H95-C0', 'standard', 'h95', false, true);
  perform t.ok('the pre-filtration choice must match the key', false);
exception when check_violation then perform t.ok('the pre-filtration choice must match the key', true); end $$;
delete from public.configurations where config_key = 'MF550-STD-H95-C0-P1';
do $$ begin
  insert into public.configurations (config_key, mounting, hepa, carbon) values ('MF550-STD-H95-C0', 'pedestal', 'h95', false);
  perform t.ok('a key that does not match the selection is refused', false);
exception when check_violation then perform t.ok('a key that does not match the selection is refused', true); end $$;
do $$ begin
  insert into public.configurations (config_key, mounting, hepa, carbon) values ('MF550-ROOF-H95-C0', 'roof', 'h95', false);
  perform t.ok('an unknown mounting is refused', false);
exception when check_violation then perform t.ok('an unknown mounting is refused', true); end $$;
do $$ begin
  insert into public.configurations (config_key, mounting, hepa, carbon, created_by) values ('MF550-STD-H95-C0', 'standard', 'h95', false, '00000000-0000-0000-0000-00000000000b');
  perform t.ok('saving in another employee''s name is refused', false);
exception when insufficient_privilege then perform t.ok('saving in another employee''s name is refused', true); end $$;
reset role;

-- 2 non-employees: Gmail, look-alike domains, @aeroex.com without Google — no access at all
select t.as_user('00000000-0000-0000-0000-00000000000c', 'mallory@gmail.com'); set role authenticated;
select t.ok('gmail user is not an employee', not public.is_employee());
select t.ok('gmail user sees no saved configuration', (select count(*) = 0 from public.configurations));
do $$ begin
  insert into public.configurations (config_key, mounting, hepa, carbon) values ('MF550-STD-H95-C0', 'standard', 'h95', false);
  perform t.ok('gmail user cannot save', false);
exception when insufficient_privilege then perform t.ok('gmail user cannot save', true); end $$;
reset role;
select t.as_user('00000000-0000-0000-0000-00000000000d', 'eve@aeroex.com.evil.io'); set role authenticated;
select t.ok('look-alike domain is not an employee', not public.is_employee() and (select count(*) = 0 from public.configurations));
reset role;
select t.as_user('00000000-0000-0000-0000-00000000000e', 'link@aeroex.com', 'email'); set role authenticated;
select t.ok('@aeroex.com without Google sign-in is not an employee', not public.is_employee());
reset role;

-- 3 the team reads each other's work; only the author edits or deletes it; owner fields cannot be rewritten
select t.as_user('00000000-0000-0000-0000-00000000000b', 'bruno@aeroex.com'); set role authenticated;
select t.ok('another employee can read the saved configuration', (select count(*) = 1 from public.configurations));
update public.configurations set title = 'hijack';
select t.ok('another employee cannot edit it', (select title from public.configurations) = 'Line 3 lathe');
delete from public.configurations;
select t.ok('another employee cannot delete it', (select count(*) = 1 from public.configurations));
reset role;
select t.as_user('00000000-0000-0000-0000-00000000000a', 'alice@aeroex.com'); set role authenticated;
update public.configurations set title = 'Line 3 lathe (rev 2)', created_by = '00000000-0000-0000-0000-00000000000b';
select t.ok('the author edits; owner fields stay', (select title = 'Line 3 lathe (rev 2)' and created_by = '00000000-0000-0000-0000-00000000000a' from public.configurations));

-- 4 quote requests: validated, referenced; only the status can change later
insert into public.quote_requests (config_key, mounting, hepa, carbon, customer_name, company, email, phone, quantity, comments)
  values ('MF550-OFFPED-H99-C1', 'offset-pedestal', 'h99', true, 'Dana Lee', 'Precision Parts Ltd', 'dana@precision.example', '+1 705 555 0100', 2, 'Two lathes');
select t.ok('quote request gets a Q reference', (select ref like 'Q-____-0000_' from public.quote_requests limit 1));
do $$ begin
  insert into public.quote_requests (config_key, mounting, hepa, carbon, customer_name, company, email) values ('MF550-STD-H95-C0', 'standard', 'h95', false, 'X', 'Co', 'not-an-email');
  perform t.ok('invalid quote fields are refused', false);
exception when check_violation then perform t.ok('invalid quote fields are refused', true); end $$;
update public.quote_requests set status = 'in_review';
select t.ok('status of a quote request can change', (select status = 'in_review' from public.quote_requests limit 1));
do $$ begin
  update public.quote_requests set email = 'other@x.example';
  perform t.ok('quote content cannot be rewritten', false);
exception when insufficient_privilege then perform t.ok('quote content cannot be rewritten', true); end $$;

-- 5 customer links: token returned once, only its hash stored; exactly 7 days; the video of the configuration's mounting
create temp table tok as select * from public.create_share((select id from public.configurations limit 1), 'Precision Parts Ltd');
grant select on tok to anon, authenticated, service_role;
select t.ok('link created, expires exactly 7 days after its creation', (select s.expires_at = s.created_at + interval '7 days' and tok.expires_at = s.expires_at
  from public.shares s, tok where s.id = tok.share_id));
select t.ok('the link carries the installation video of the saved mounting (decided by the server)',
  (select tok.video = 'install-offset-pedestal.mp4' and s.video = tok.video from public.shares s, tok where s.id = tok.share_id));
create temp table tok3 as select * from public.create_share((select id from public.configurations limit 1), 'Video test');
do $$ begin update public.configurations set mounting = 'standard', config_key = public.config_key_of('standard', hepa, carbon);
  perform t.ok('a configuration with customer links keeps its selection', false);
exception when insufficient_privilege then perform t.ok('a configuration with customer links keeps its selection', true); end $$;
update public.configurations set title = 'Line 3 lathe (rev 3)';
select t.ok('its title and notes can still be updated', (select title = 'Line 3 lathe (rev 3)' from public.configurations limit 1));
grant select on tok3 to anon, service_role;
select t.ok('the token itself is not stored', not exists (select 1 from public.shares s, tok where s.token_hash = tok.token)
  and exists (select 1 from public.shares s, tok where s.token_hash = encode(extensions.digest(tok.token, 'sha256'), 'hex')));
reset role;
do $$ begin update public.shares set expires_at = created_at + interval '8 days'; perform t.ok('a link cannot last other than 7 days (even for the database owner)', false);
exception when check_violation then perform t.ok('a link cannot last other than 7 days (even for the database owner)', true); end $$;
select t.as_user('00000000-0000-0000-0000-00000000000a', 'alice@aeroex.com'); set role authenticated;
do $$ begin insert into public.shares (configuration_id, token_hash, video) values ((select id from public.configurations limit 1), repeat('a', 64), 'install-standard.mp4');
  perform t.ok('links cannot be inserted directly', false);
exception when insufficient_privilege then perform t.ok('links cannot be inserted directly', true); end $$;
reset role;
select t.as_user('00000000-0000-0000-0000-00000000000c', 'mallory@gmail.com'); set role authenticated;
do $$ begin perform public.create_share((select id from public.configurations limit 1)); perform t.ok('non-employees cannot create links', false);
exception when insufficient_privilege then perform t.ok('non-employees cannot create links', true); end $$;
reset role;

-- 6 a customer (anon) with the link: read-only, public fields only; no table access
select t.as_anon(); set role anon;
select t.ok('customer opens a valid link', (select (public.get_shared_configuration(token) ->> 'ok')::boolean from tok));
select t.ok('customer sees the configuration and nothing internal', (select
  (j -> 'configuration' ->> 'key') = 'MF550-OFFPED-H99-C1' and (j -> 'contact' ->> 'email') = 'alice@aeroex.com'
  and not (j -> 'configuration') ? 'notes' and not (j -> 'configuration') ? 'assets' and not (j -> 'configuration') ? 'created_by'
  and not j ? 'share_id' from (select public.get_shared_configuration(token) j from tok) x));
select t.ok('the customer page gets the pre-filtration choice (none for this configuration)', (select (j -> 'configuration' ->> 'prefilter') = 'false' from (select public.get_shared_configuration(token) j from tok) x));
select t.ok('the customer page gets the video file of its mounting', (select (j -> 'video' ->> 'file') = 'install-offset-pedestal.mp4' from (select public.get_shared_configuration(token) j from tok) x));
select t.ok('a wrong token is rejected', (public.get_shared_configuration('x' || repeat('y', 40)) ->> 'reason') = 'invalid');
do $$ declare k text; begin select token into k from tok; perform public.share_video(k); perform t.ok('customers cannot call the video-signing function directly', false);
exception when insufficient_privilege then perform t.ok('customers cannot call the video-signing function directly', true); end $$;
do $$ begin perform count(*) from storage.objects where bucket_id = 'install-videos';
  perform t.ok('customers see no file of the private video bucket', (select count(*) = 0 from storage.objects where bucket_id = 'install-videos'));
exception when insufficient_privilege then perform t.ok('customers see no file of the private video bucket', true); end $$;
do $$ begin perform count(*) from public.configurations; perform t.ok('customers cannot read the tables', false);
exception when insufficient_privilege then perform t.ok('customers cannot read the tables', true); end $$;
do $$ begin perform count(*) from public.shares; perform t.ok('customers cannot list links', false);
exception when insufficient_privilege then perform t.ok('customers cannot list links', true); end $$;
select t.ok('customer asks for a quote through the link', (select public.request_quote_from_share(token, 'Sam Ortiz', 'Precision Parts Ltd', 'sam@precision.example', null, 'Canada', 1, 'Please call') like 'Q-%' from tok));
do $$ declare k text; begin select token into k from tok;
  for i in 1..4 loop perform public.request_quote_from_share(k, 'Sam Ortiz', 'Precision Parts Ltd', 'sam@precision.example'); end loop;
  perform public.request_quote_from_share(k, 'Sam Ortiz', 'Precision Parts Ltd', 'sam@precision.example');
  perform t.ok('quote requests per link are limited (5)', false);
exception when program_limit_exceeded then perform t.ok('quote requests per link are limited (5)', true); end $$;
reset role;
select t.ok('link views are counted', (select view_count >= 2 from public.shares where customer_label = 'Precision Parts Ltd'));

-- 7 revocation and expiry are enforced on the server
select t.as_user('00000000-0000-0000-0000-00000000000b', 'bruno@aeroex.com'); set role authenticated;
select public.revoke_share((select id from public.shares where customer_label = 'Precision Parts Ltd'));
reset role; select t.as_anon(); set role anon;
select t.ok('a revoked link is rejected', (select public.get_shared_configuration(token) ->> 'reason' = 'revoked' from tok));
do $$ declare k text; begin select token into k from tok; perform public.request_quote_from_share(k, 'Sam Ortiz', 'Precision Parts Ltd', 'sam@precision.example');
  perform t.ok('a revoked link cannot request quotes', false);
exception when insufficient_privilege then perform t.ok('a revoked link cannot request quotes', true); end $$;
reset role;
select t.as_user('00000000-0000-0000-0000-00000000000a', 'alice@aeroex.com'); set role authenticated;
create temp table tok2 as select * from public.create_share((select id from public.configurations limit 1), 'Expiry test');
grant select on tok2 to anon, service_role;
reset role;
update public.shares set created_at = now() - interval '7 days 1 second', expires_at = now() - interval '1 second' where customer_label = 'Expiry test';
select t.as_anon(); set role anon;
select t.ok('a link is rejected one second after its 7 days', (select public.get_shared_configuration(token) ->> 'reason' = 'expired' from tok2));
reset role;
-- 8 the video-signing function (Edge Function, service role): only for links valid now
set role service_role;
select t.ok('video for a valid link: its file', (select (public.share_video(token) ->> 'path') = 'install-offset-pedestal.mp4' from tok3));
select t.ok('no video for a revoked link', (select (public.share_video(token) ->> 'reason') = 'revoked' from tok));
select t.ok('no video for an expired link', (select (public.share_video(token) ->> 'reason') = 'expired' from tok2));
reset role;
-- 9 the private bucket: employees can read its files (signed URLs for the SEND VIDEO preview), others cannot
insert into storage.objects (bucket_id, name) values ('install-videos', 'install-standard.mp4');
select t.ok('the video bucket is private', (select not public from storage.buckets where id = 'install-videos'));
select t.as_user('00000000-0000-0000-0000-00000000000a', 'alice@aeroex.com'); set role authenticated;
select t.ok('employees can read the installation videos', (select count(*) = 1 from storage.objects where bucket_id = 'install-videos'));
reset role;
select t.as_user('00000000-0000-0000-0000-00000000000c', 'mallory@gmail.com'); set role authenticated;
select t.ok('non-employees cannot read the installation videos', (select count(*) = 0 from storage.objects where bucket_id = 'install-videos'));
reset role;
select count(*) filter (where ok) as passed, count(*) as total from t.results;
