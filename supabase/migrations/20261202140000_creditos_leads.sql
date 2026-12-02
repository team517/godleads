-- Créditos de Funnyleads (02-12-2026). OTRA moneda, distinta de las monedas (profiles.coins):
--   créditos (profiles.lead_credits) → sacar y procesar leads desde un enlace de Apollo (1 crédito = 1 lead)
--   monedas  (profiles.coins)        → verificar correos y personalizar con IA
-- Mismo diseño que la tienda de monedas: compras confirmadas por el webhook firmado de Stripe
-- (idempotentes por sesión) y cobro/devolución atómicos que solo puede llamar el servidor.
alter table public.profiles add column if not exists lead_credits integer not null default 0;

create table if not exists public.credit_purchases (
  id                uuid primary key default gen_random_uuid(),
  stripe_session_id text not null unique,
  user_id           uuid references auth.users(id) on delete set null,
  email             text,
  credits           integer not null check (credits > 0),
  amount_cents      integer,
  currency          text,
  credited_at       timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists credit_purchases_user_idx on public.credit_purchases (user_id, created_at desc);
create index if not exists credit_purchases_email_pending_idx on public.credit_purchases (lower(email)) where credited_at is null;
alter table public.credit_purchases enable row level security;
drop policy if exists "credit purchases owner read" on public.credit_purchases;
create policy "credit purchases owner read" on public.credit_purchases for select to authenticated using (auth.uid() = user_id);
revoke all on public.credit_purchases from anon, authenticated;
grant select on public.credit_purchases to authenticated;

create or replace function public.spend_lead_credits(p_user uuid, p_amount integer)
returns integer language sql volatile security definer set search_path = public as $$
  update profiles set lead_credits = lead_credits - p_amount
   where user_id = p_user and p_amount > 0 and coalesce(lead_credits, 0) >= p_amount
  returning lead_credits;
$$;
revoke all on function public.spend_lead_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.spend_lead_credits(uuid, integer) to service_role;

create or replace function public.refund_lead_credits(p_user uuid, p_amount integer)
returns integer language sql volatile security definer set search_path = public as $$
  update profiles set lead_credits = coalesce(lead_credits, 0) + p_amount
   where user_id = p_user and p_amount > 0
  returning lead_credits;
$$;
revoke all on function public.refund_lead_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.refund_lead_credits(uuid, integer) to service_role;

create or replace function public.credit_lead_credit_purchase(p_session text, p_user uuid, p_email text, p_credits integer, p_amount integer, p_currency text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_credits is null or p_credits <= 0 then return false; end if;
  insert into credit_purchases (stripe_session_id, user_id, email, credits, amount_cents, currency, credited_at)
  values (p_session, p_user, lower(nullif(trim(p_email), '')), p_credits, p_amount, p_currency, case when p_user is null then null else now() end)
  on conflict (stripe_session_id) do nothing
  returning id into v_id;
  if v_id is null then return false; end if;
  if p_user is not null then
    update profiles set lead_credits = coalesce(lead_credits, 0) + p_credits where user_id = p_user;
  end if;
  return true;
end;
$$;
revoke all on function public.credit_lead_credit_purchase(text, uuid, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.credit_lead_credit_purchase(text, uuid, text, integer, integer, text) to service_role;

create or replace function public.claim_my_credit_purchases()
returns integer language plpgsql volatile security definer set search_path = public as $$
declare v_email text; v_total integer;
begin
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null then return 0; end if;
  with c as (
    update credit_purchases set user_id = auth.uid(), credited_at = now()
     where user_id is null and credited_at is null and lower(email) = v_email
    returning credits
  ) select coalesce(sum(credits), 0) into v_total from c;
  if v_total > 0 then update profiles set lead_credits = coalesce(lead_credits, 0) + v_total where user_id = auth.uid(); end if;
  return v_total;
end;
$$;
revoke all on function public.claim_my_credit_purchases() from public, anon;
grant execute on function public.claim_my_credit_purchases() to authenticated;

-- Para la interfaz: saldo de créditos (el de su agencia si es el acceso de un cliente) y si no paga
-- (mismo criterio que las monedas: equipo, cuentas especiales, clientes gestionados).
create or replace function public.my_credit_status()
returns table(credits integer, free boolean, payer_is_agency boolean)
language sql stable security definer set search_path = public as $$
  with yo as (
    select p.user_id, p.allowed_routes, p.is_client_manager, p.client_login_of, lower(u.email) as email,
           exists (select 1 from user_roles r where r.user_id = p.user_id and r.role = 'admin') as es_admin
      from profiles p join auth.users u on u.id = p.user_id
     where p.user_id = auth.uid()
  ), pagador as (
    select coalesce((select c.owner_user_id from clients c where c.id = yo.client_login_of), yo.user_id) as uid,
           yo.client_login_of is not null as de_agencia
      from yo
  )
  select
    coalesce((select pr.lead_credits from profiles pr where pr.user_id = (select uid from pagador)), 0)::integer,
    (yo.email = any (array['hello@onepulso.blog','support@onepulso.online','equipo@onepulso.online','oliver@llueert.com','oliver@pannggostudioo.com','alex@lluert.net','rk@coldabry.com','oliver@osakaadigital.com','eric@dekano-core.es','alex@vioonyx.com'])
      or yo.es_admin or coalesce(yo.is_client_manager, false) or coalesce(array_length(yo.allowed_routes, 1), 0) > 0),
    (select de_agencia from pagador)
  from yo;
$$;
revoke all on function public.my_credit_status() from public, anon;
grant execute on function public.my_credit_status() to authenticated;

-- Procesamientos de leads (enlace de Apollo → lista de leads). Los crea y actualiza solo el servidor;
-- el usuario ve los suyos.
create table if not exists public.lead_processing_jobs (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  apollo_url       text not null check (apollo_url ~* '^https://app\.apollo\.io/'),
  file_name        text not null check (char_length(file_name) between 1 and 120),
  requested        integer not null check (requested between 1000 and 50000),
  status           text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'failed')),
  enriched         integer not null default 0,
  credits_charged  integer not null default 0,
  credits_refunded integer not null default 0,
  result_list_id   uuid references public.lead_lists(id) on delete set null,
  result_path      text,
  error            text,
  created_at       timestamptz not null default now(),
  finished_at      timestamptz
);
create index if not exists lead_processing_jobs_user_idx on public.lead_processing_jobs (user_id, created_at desc);
alter table public.lead_processing_jobs enable row level security;
drop policy if exists "lead jobs owner read" on public.lead_processing_jobs;
create policy "lead jobs owner read" on public.lead_processing_jobs for select to authenticated using (auth.uid() = user_id);
revoke all on public.lead_processing_jobs from anon, authenticated;
grant select on public.lead_processing_jobs to authenticated;

select (select count(*) from public.lead_processing_jobs) as jobs, (select count(*) from public.credit_purchases) as compras;
