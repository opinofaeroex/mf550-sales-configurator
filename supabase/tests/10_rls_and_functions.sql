-- Database tests: run by supabase/tests/run.sh on a throw-away local Postgres (16) with 00_supabase_emulation.sql.
-- Every block either passes or raises; run.sh stops at the first failure.
\set ON_ERROR_STOP on
create schema if not exists t;
create table t.results (n serial, name text, ok boolean);
create function t.ok(name text, cond boolean) returns void language plpgsql as $$
begin insert into t.results(name, ok) values (name, cond); if not cond then raise exception 'FAILED: %', name; end if; end $$;
grant usage on schema t to anon, authenticated; grant all on all tables in schema t to anon, authenticated;
grant all on all sequences in schema t to anon, authenticated; grant execute on all functions in schema t to anon, authenticated;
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

-- 5 customer links: token returned once, only its hash stored; 1-7 days
create temp table tok as select * from public.create_share((select id from public.configurations limit 1), 'Precision Parts Ltd');
grant select on tok to anon, authenticated;
select t.ok('link created, expires in 7 days', (select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 minute' from tok));
select t.ok('the token itself is not stored', not exists (select 1 from public.shares s, tok where s.token_hash = tok.token)
  and exists (select 1 from public.shares s, tok where s.token_hash = encode(extensions.digest(tok.token, 'sha256'), 'hex')));
do $$ begin perform public.create_share((select id from public.configurations limit 1), null, 8); perform t.ok('links longer than 7 days are refused', false);
exception when invalid_parameter_value then perform t.ok('links longer than 7 days are refused', true); end $$;
do $$ begin insert into public.shares (configuration_id, token_hash) values ((select id from public.configurations limit 1), repeat('a', 64));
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
select t.ok('a wrong token is rejected', (public.get_shared_configuration('x' || repeat('y', 40)) ->> 'reason') = 'invalid');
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
select t.ok('link views are counted', (select view_count >= 2 from public.shares limit 1));

-- 7 revocation and expiry are enforced on the server
select t.as_user('00000000-0000-0000-0000-00000000000b', 'bruno@aeroex.com'); set role authenticated;
select public.revoke_share((select id from public.shares limit 1));
reset role; select t.as_anon(); set role anon;
select t.ok('a revoked link is rejected', (select public.get_shared_configuration(token) ->> 'reason' = 'revoked' from tok));
do $$ declare k text; begin select token into k from tok; perform public.request_quote_from_share(k, 'Sam Ortiz', 'Precision Parts Ltd', 'sam@precision.example');
  perform t.ok('a revoked link cannot request quotes', false);
exception when insufficient_privilege then perform t.ok('a revoked link cannot request quotes', true); end $$;
reset role;
select t.as_user('00000000-0000-0000-0000-00000000000a', 'alice@aeroex.com'); set role authenticated;
create temp table tok2 as select * from public.create_share((select id from public.configurations limit 1), 'Expiry test', 1);
grant select on tok2 to anon;
reset role;
update public.shares set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where customer_label = 'Expiry test';
select t.as_anon(); set role anon;
select t.ok('an expired link is rejected', (select public.get_shared_configuration(token) ->> 'reason' = 'expired' from tok2));
reset role;
select count(*) filter (where ok) as passed, count(*) as total from t.results;
