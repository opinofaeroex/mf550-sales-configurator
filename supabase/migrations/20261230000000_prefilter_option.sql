-- =====================================================================================================================
-- v1.0 — the Pre-Filtration System option (js/config/catalog.js PREFILTER).
--
-- A configuration with the option has "-P1" at the end of its key (MF550-STD-H95-C0-P1); a key without it means no
-- pre-filtration, so every row, quote request and customer link saved before keeps its key and its meaning.
-- Saved configurations and quote requests store the choice; the customer page and quotes from a link receive it.
-- Apply after 20261217000000_sales_configurator.sql (Supabase dashboard → SQL editor, or `supabase db push`).
-- =====================================================================================================================

alter table public.configurations add column if not exists prefilter boolean not null default false;
alter table public.quote_requests add column if not exists prefilter boolean not null default false;

create or replace function public.config_key_of(mounting text, hepa text, carbon boolean, prefilter boolean) returns text
language sql immutable set search_path = '' as $$
  select public.config_key_of(mounting, hepa, carbon) || case when prefilter then '-P1' else '' end
$$;

alter table public.configurations drop constraint if exists configurations_key_matches;
alter table public.configurations add constraint configurations_key_matches check (config_key = public.config_key_of(mounting, hepa, carbon, prefilter));
alter table public.quote_requests drop constraint if exists quote_key_matches;
alter table public.quote_requests add constraint quote_key_matches check (config_key = public.config_key_of(mounting, hepa, carbon, prefilter));

-- a configuration already shared with a customer keeps its whole selection, the pre-filtration choice included
create or replace function public.configurations_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.id := old.id; new.ref := old.ref; new.created_by := old.created_by; new.created_by_email := old.created_by_email;
  new.created_by_name := old.created_by_name; new.created_at := old.created_at; new.updated_at := now();
  if (new.mounting, new.hepa, new.carbon, new.prefilter) is distinct from (old.mounting, old.hepa, old.carbon, old.prefilter)
     and exists (select 1 from public.shares s where s.configuration_id = old.id) then
    raise exception 'this configuration has customer links: save it as a new configuration' using errcode = '42501';
  end if;
  return new;
end $$;

-- What a customer sees: as before, with the pre-filtration choice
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
                                        'prefilter', c.prefilter, 'title', c.title, 'ref', c.ref, 'savedAt', c.created_at),
    'link', jsonb_build_object('expiresAt', s.expires_at, 'preparedFor', s.customer_label, 'createdAt', s.created_at),
    'video', jsonb_build_object('file', s.video, 'mounting', c.mounting),
    'contact', jsonb_build_object('name', s.created_by_name, 'email', s.created_by_email));
end $$;

-- A customer asks for a quote from a valid link: the request carries the configuration's pre-filtration choice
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
  insert into public.quote_requests (config_key, mounting, hepa, carbon, prefilter, configuration_id, share_id, source, customer_name,
                                     company, email, phone, country, quantity, comments, created_by)
  values (c.config_key, c.mounting, c.hepa, c.carbon, c.prefilter, c.id, s.id, 'customer-link', btrim(p_customer_name), btrim(p_company),
          btrim(p_email), nullif(btrim(p_phone), ''), nullif(btrim(p_country), ''), coalesce(p_quantity, 1), nullif(btrim(p_comments), ''), null)
  returning ref into v_ref;
  update public.shares set quotes_requested = quotes_requested + 1 where id = s.id;
  return v_ref;
end $$;

grant execute on function public.config_key_of(text, text, boolean, boolean) to anon, authenticated;
