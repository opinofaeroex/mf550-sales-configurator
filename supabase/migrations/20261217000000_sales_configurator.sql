-- =====================================================================================================================
-- AEROEX Mist-Fit 550 Sales Configurator — database (Supabase / Postgres 15+)
--
-- Who may do what is decided HERE, never in the browser:
--   * an employee = a signed-in user whose email is exactly @aeroex.com, signed in with Google (Workspace) — checked on
--     every row by Row Level Security through public.is_employee();
--   * customers have no account: they read ONE shared configuration through public.get_shared_configuration(token),
--     which checks the token's hash, its 7-day expiry and revocation on the server, and returns only public fields.
-- Tokens are never stored: only their SHA-256 hash. Nothing here needs the service_role key.
-- =====================================================================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------------------------------------------------
-- Catalog mirror: the 6 mountings and 2 HEPA grades of js/config/catalog.js (ids and key codes are stable).
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.mounting_code(m text) returns text
language sql immutable set search_path = '' as $$
  select case m when 'standard' then 'STD' when 'pedestal' then 'PED' when 'offset-pedestal' then 'OFFPED'
    when 'side-mount' then 'SIDE' when 'floor-stand' then 'FLOOR' when 'machine-stand' then 'MACH' end
$$;

create or replace function public.config_key_of(mounting text, hepa text, carbon boolean) returns text
language sql immutable set search_path = '' as $$
  select 'MF550-' || public.mounting_code(mounting) || '-' || upper(hepa) || '-' || case when carbon then 'C1' else 'C0' end
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Who is an employee: verified @aeroex.com email from Google. The JWT is issued and signed by Supabase Auth.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.is_employee() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(
    auth.role() = 'authenticated'
    and split_part(lower(auth.jwt() ->> 'email'), '@', 2) = 'aeroex.com'
    and (auth.jwt() -> 'app_metadata' ->> 'provider') = 'google', false)
$$;

create or replace function public.employee_name() returns text
language sql stable set search_path = '' as $$
  select coalesce(nullif(auth.jwt() -> 'user_metadata' ->> 'full_name', ''), auth.jwt() ->> 'email')
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Saved configurations
-- ---------------------------------------------------------------------------------------------------------------------
create sequence if not exists public.configuration_ref_seq;

create table if not exists public.configurations (
  id             uuid primary key default gen_random_uuid(),
  ref            text not null unique default ('CFG-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.configuration_ref_seq')::text, 5, '0')),
  config_key     text not null,
  mounting       text not null check (public.mounting_code(mounting) is not null),
  hepa           text not null check (hepa in ('h95', 'h99')),
  carbon         boolean not null,
  title          text check (char_length(title) <= 120),
  notes          text check (char_length(notes) <= 2000),
  assets         jsonb not null default '{}'::jsonb check (jsonb_typeof(assets) = 'object' and pg_column_size(assets) < 8192),
  app_version    text check (char_length(app_version) <= 20),
  created_by     uuid not null default auth.uid() references auth.users (id) on delete restrict,
  created_by_email text not null default (auth.jwt() ->> 'email'),
  created_by_name  text not null default public.employee_name(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint configurations_key_matches check (config_key = public.config_key_of(mounting, hepa, carbon))
);
create index if not exists configurations_created_at on public.configurations (created_at desc);

-- ---------------------------------------------------------------------------------------------------------------------
-- Quote requests (from an employee in the configurator, or from a customer through a valid shared link)
-- ---------------------------------------------------------------------------------------------------------------------
create sequence if not exists public.quote_ref_seq;

create table if not exists public.quote_requests (
  id               uuid primary key default gen_random_uuid(),
  ref              text not null unique default ('Q-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.quote_ref_seq')::text, 5, '0')),
  config_key       text not null,
  mounting         text not null check (public.mounting_code(mounting) is not null),
  hepa             text not null check (hepa in ('h95', 'h99')),
  carbon           boolean not null,
  configuration_id uuid references public.configurations (id) on delete set null,
  share_id         uuid,
  source           text not null default 'employee' check (source in ('employee', 'customer-link')),
  customer_name    text not null check (char_length(btrim(customer_name)) between 2 and 120),
  company          text not null check (char_length(btrim(company)) between 2 and 160),
  email            text not null check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone            text check (char_length(phone) <= 40 and (phone is null or phone ~ '^[0-9+()\-.\s]{6,40}$')),
  country          text check (char_length(country) <= 80),
  quantity         integer not null default 1 check (quantity between 1 and 999),
  comments         text check (char_length(comments) <= 4000),
  status           text not null default 'submitted' check (status in ('submitted', 'in_review', 'quoted', 'closed')),
  created_by       uuid references auth.users (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  constraint quote_key_matches check (config_key = public.config_key_of(mounting, hepa, carbon)),
  constraint quote_source_owner check ((source = 'employee') = (created_by is not null))
);
create index if not exists quote_requests_created_at on public.quote_requests (created_at desc);

-- ---------------------------------------------------------------------------------------------------------------------
-- Customer links: a hash of a random token, valid for exactly 7 days, revocable; each carries the installation video
-- of its configuration's mounting (decided here from the saved configuration, never by the browser)
-- ---------------------------------------------------------------------------------------------------------------------
create table if not exists public.shares (
  id               uuid primary key default gen_random_uuid(),
  configuration_id uuid not null references public.configurations (id) on delete cascade,
  token_hash       text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  customer_label   text check (char_length(customer_label) <= 120),
  created_by       uuid not null default auth.uid() references auth.users (id) on delete restrict,
  created_by_email text not null default (auth.jwt() ->> 'email'),
  created_by_name  text not null default public.employee_name(),
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null default now() + interval '7 days',
  video            text not null check (video ~ '^install-[a-z-]+\.mp4$'),
  revoked_at       timestamptz,
  revoked_by       uuid references auth.users (id),
  view_count       integer not null default 0,
  last_viewed_at   timestamptz,
  quotes_requested integer not null default 0,
  constraint shares_exactly_7_days check (expires_at = created_at + interval '7 days')
);
create index if not exists shares_configuration on public.shares (configuration_id);
alter table public.quote_requests drop constraint if exists quote_requests_share_fk;
alter table public.quote_requests add constraint quote_requests_share_fk foreign key (share_id) references public.shares (id) on delete set null;

-- ---------------------------------------------------------------------------------------------------------------------
-- Row Level Security: employees only; customers never touch the tables directly
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.configurations enable row level security;
alter table public.quote_requests enable row level security;
alter table public.shares enable row level security;

revoke all on public.configurations, public.quote_requests, public.shares from anon, authenticated;
grant select, insert, update, delete on public.configurations to authenticated;
grant select, insert, update on public.quote_requests to authenticated;
grant select on public.shares to authenticated;                  -- created / revoked only through the functions below
grant usage, select on sequence public.configuration_ref_seq, public.quote_ref_seq to authenticated;

drop policy if exists configurations_read on public.configurations;
create policy configurations_read on public.configurations for select to authenticated using (public.is_employee());
drop policy if exists configurations_insert on public.configurations;
create policy configurations_insert on public.configurations for insert to authenticated
  with check (public.is_employee() and created_by = auth.uid() and created_by_email = auth.jwt() ->> 'email');
drop policy if exists configurations_update on public.configurations;
create policy configurations_update on public.configurations for update to authenticated
  using (public.is_employee() and created_by = auth.uid()) with check (public.is_employee() and created_by = auth.uid());
drop policy if exists configurations_delete on public.configurations;
create policy configurations_delete on public.configurations for delete to authenticated using (public.is_employee() and created_by = auth.uid());

drop policy if exists quotes_read on public.quote_requests;
create policy quotes_read on public.quote_requests for select to authenticated using (public.is_employee());
drop policy if exists quotes_insert on public.quote_requests;
create policy quotes_insert on public.quote_requests for insert to authenticated
  with check (public.is_employee() and source = 'employee' and created_by = auth.uid() and share_id is null);
drop policy if exists quotes_update on public.quote_requests;
create policy quotes_update on public.quote_requests for update to authenticated using (public.is_employee()) with check (public.is_employee());

drop policy if exists shares_read on public.shares;
create policy shares_read on public.shares for select to authenticated using (public.is_employee());

-- the row owner, key and timestamps cannot be rewritten by an update
create or replace function public.configurations_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.id := old.id; new.ref := old.ref; new.created_by := old.created_by; new.created_by_email := old.created_by_email;
  new.created_by_name := old.created_by_name; new.created_at := old.created_at; new.updated_at := now();
  -- a configuration already shared with a customer keeps its selection (its links and their videos stay correct)
  if (new.mounting, new.hepa, new.carbon) is distinct from (old.mounting, old.hepa, old.carbon)
     and exists (select 1 from public.shares s where s.configuration_id = old.id) then
    raise exception 'this configuration has customer links: save it as a new configuration' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists configurations_guard on public.configurations;
create trigger configurations_guard before update on public.configurations for each row execute function public.configurations_guard();

create or replace function public.quotes_guard() returns trigger
language plpgsql set search_path = '' as $$
begin           -- employees may move a request through its statuses; its content stays as submitted
  if (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then
    raise exception 'only the status of a quote request can change' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists quotes_guard on public.quote_requests;
create trigger quotes_guard before update on public.quote_requests for each row execute function public.quotes_guard();

-- ---------------------------------------------------------------------------------------------------------------------
-- Functions (SECURITY DEFINER: each checks its caller itself)
-- ---------------------------------------------------------------------------------------------------------------------

-- Create a customer link for a saved configuration: valid for exactly 7 days, with the installation video of its
-- mounting. Returns the token ONCE; only its hash is kept.
drop function if exists public.create_share(uuid, text, integer);
create or replace function public.create_share(p_configuration_id uuid, p_customer_label text default null)
returns table (share_id uuid, token text, expires_at timestamptz, video text)
language plpgsql security definer set search_path = '' as $$
declare v_token text; v_id uuid; v_exp timestamptz; v_video text;
begin
  if not public.is_employee() then raise exception 'not an AEROEX employee' using errcode = '42501'; end if;
  select 'install-' || c.mounting || '.mp4' into v_video from public.configurations c where c.id = p_configuration_id;
  if v_video is null then raise exception 'configuration not found' using errcode = 'P0002'; end if;
  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.shares (configuration_id, token_hash, customer_label, created_by, created_by_email, created_by_name, created_at, expires_at, video)
  values (p_configuration_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), nullif(btrim(p_customer_label), ''),
          auth.uid(), auth.jwt() ->> 'email', public.employee_name(), now(), now() + interval '7 days', v_video)
  returning id, shares.expires_at into v_id, v_exp;
  return query select v_id, v_token, v_exp, v_video;
end $$;

-- Revoke a link (any employee: links are a team resource).
create or replace function public.revoke_share(p_share_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v timestamptz;
begin
  if not public.is_employee() then raise exception 'not an AEROEX employee' using errcode = '42501'; end if;
  update public.shares set revoked_at = coalesce(revoked_at, now()), revoked_by = coalesce(revoked_by, auth.uid())
   where id = p_share_id returning revoked_at into v;
  if v is null then raise exception 'link not found' using errcode = 'P0002'; end if;
  return v;
end $$;

-- What a customer sees: one configuration, read-only, only if the link is valid NOW (checked here, on the server).
create or replace function public.get_shared_configuration(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.shares; c public.configurations;
begin
  if p_token is null or char_length(p_token) not between 20 and 100 then
    return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into s from public.shares where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if s.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', 'revoked'); end if;
  if s.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired', 'expiredAt', s.expires_at); end if;
  select * into c from public.configurations where id = s.configuration_id;
  update public.shares set view_count = view_count + 1, last_viewed_at = now() where id = s.id;
  return jsonb_build_object('ok', true,
    'configuration', jsonb_build_object('key', c.config_key, 'mounting', c.mounting, 'hepa', c.hepa, 'carbon', c.carbon,
                                        'title', c.title, 'ref', c.ref, 'savedAt', c.created_at),
    'link', jsonb_build_object('expiresAt', s.expires_at, 'preparedFor', s.customer_label, 'createdAt', s.created_at),
    'video', jsonb_build_object('file', s.video, 'mounting', c.mounting),
    'contact', jsonb_build_object('name', s.created_by_name, 'email', s.created_by_email));
end $$;

-- A customer asks for a quote from a valid link (rate-limited per link). Returns the quote reference.
create or replace function public.request_quote_from_share(p_token text, p_customer_name text, p_company text, p_email text,
  p_phone text default null, p_country text default null, p_quantity integer default 1, p_comments text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare s public.shares; c public.configurations; v_ref text;
begin
  select * into s from public.shares where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if not found or s.revoked_at is not null or s.expires_at <= now() then
    raise exception 'this link is not valid' using errcode = '42501'; end if;
  if s.quotes_requested >= 5 then raise exception 'too many quote requests from this link' using errcode = '54000'; end if;
  select * into c from public.configurations where id = s.configuration_id;
  insert into public.quote_requests (config_key, mounting, hepa, carbon, configuration_id, share_id, source, customer_name,
                                     company, email, phone, country, quantity, comments, created_by)
  values (c.config_key, c.mounting, c.hepa, c.carbon, c.id, s.id, 'customer-link', btrim(p_customer_name), btrim(p_company),
          btrim(p_email), nullif(btrim(p_phone), ''), nullif(btrim(p_country), ''), coalesce(p_quantity, 1), nullif(btrim(p_comments), ''), null)
  returning ref into v_ref;
  update public.shares set quotes_requested = quotes_requested + 1 where id = s.id;
  return v_ref;
end $$;

-- For the share-video Edge Function only (service role): the video file of a link that is valid NOW. The function then
-- signs a short-lived URL to that file in the private bucket. Not callable from a browser.
create or replace function public.share_video(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.shares; c public.configurations;
begin
  if p_token is null or char_length(p_token) not between 20 and 100 then
    return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into s from public.shares where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if s.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', 'revoked'); end if;
  if s.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  select * into c from public.configurations where id = s.configuration_id;
  return jsonb_build_object('ok', true, 'path', s.video, 'mounting', c.mounting, 'expiresAt', s.expires_at);
end $$;

revoke all on function public.create_share(uuid, text), public.revoke_share(uuid), public.share_video(text),
  public.get_shared_configuration(text), public.request_quote_from_share(text, text, text, text, text, text, integer, text) from public;
revoke all on function public.share_video(text) from anon, authenticated;
grant execute on function public.share_video(text) to service_role;
grant execute on function public.create_share(uuid, text), public.revoke_share(uuid) to authenticated;
grant execute on function public.get_shared_configuration(text), public.request_quote_from_share(text, text, text, text, text, text, integer, text) to anon, authenticated;
grant execute on function public.is_employee(), public.config_key_of(text, text, boolean), public.mounting_code(text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Installation videos: a PRIVATE storage bucket. Employees read them (signed URLs, the SEND VIDEO preview);
-- customers only through the share-video Edge Function, for a valid link. Files are uploaded in the dashboard.
-- ---------------------------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('install-videos', 'install-videos', false, 52428800, array['video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists install_videos_employees_read on storage.objects;
create policy install_videos_employees_read on storage.objects for select to authenticated
  using (bucket_id = 'install-videos' and public.is_employee());

-- ---------------------------------------------------------------------------------------------------------------------
-- Optional, recommended: refuse sign-ups that are not Google @aeroex.com at the Auth level as well
-- (Supabase dashboard → Authentication → Hooks → "Before User Created" → this function). RLS above is enforced either way.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  if split_part(lower(event -> 'user' ->> 'email'), '@', 2) = 'aeroex.com' then return '{}'::jsonb; end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Only @aeroex.com accounts can sign in.'));
end $$;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from authenticated, anon, public;
