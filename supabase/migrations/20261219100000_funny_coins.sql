-- Funny Coins (19-12-2026): una sola moneda. Las «monedas» (profiles.coins) y los «créditos»
-- (profiles.lead_credits) se unen en profiles.coins. Los créditos que había se pasan 1:1 (queda apuntado
-- en funny_coins_merge para poder revisarlo) y todas las funciones de créditos cobran, devuelven y suman
-- ya sobre coins: los enlaces de pago viejos de créditos siguen funcionando y suman Funny Coins.
-- Además: leads guardados del buscador (1 coin cada uno) en carpetas, para campañas de LinkedIn.

-- 1) Pasar los créditos a coins (una vez: después lead_credits ya no sube nunca).
create table if not exists public.funny_coins_merge (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  coins_before  integer not null,
  credits_moved integer not null,
  merged_at     timestamptz not null default now()
);
alter table public.funny_coins_merge enable row level security;
revoke all on public.funny_coins_merge from anon, authenticated;

insert into public.funny_coins_merge (user_id, coins_before, credits_moved)
  select user_id, coalesce(coins, 0), lead_credits from public.profiles where coalesce(lead_credits, 0) > 0
  on conflict (user_id) do update set credits_moved = funny_coins_merge.credits_moved + excluded.credits_moved;
update public.profiles set coins = coalesce(coins, 0) + lead_credits, lead_credits = 0 where coalesce(lead_credits, 0) > 0;

-- 2) Cobrar y devolver «créditos» = cobrar y devolver coins (lead-processing no cambia).
create or replace function public.spend_lead_credits(p_user uuid, p_amount integer)
returns integer language sql volatile security definer set search_path = public as $$
  update profiles set coins = coins - p_amount
   where user_id = p_user and p_amount > 0 and coalesce(coins, 0) >= p_amount
  returning coins;
$$;
create or replace function public.refund_lead_credits(p_user uuid, p_amount integer)
returns integer language sql volatile security definer set search_path = public as $$
  update profiles set coins = coalesce(coins, 0) + p_amount
   where user_id = p_user and p_amount > 0
  returning coins;
$$;

-- 3) Compras: las de créditos (enlaces viejos) y las de coins se suman a coins de QUIEN PAGA
--    (la agencia si compra el acceso de un cliente), una sola vez por sesión.
create or replace function public.credit_lead_credit_purchase(p_session text, p_user uuid, p_email text, p_credits integer, p_amount integer, p_currency text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid; v_payer uuid;
begin
  if p_credits is null or p_credits <= 0 then return false; end if;
  v_payer := case when p_user is null then null else lead_credit_payer(p_user) end;
  insert into credit_purchases (stripe_session_id, user_id, email, credits, amount_cents, currency, credited_at)
  values (p_session, v_payer, lower(nullif(trim(p_email), '')), p_credits, p_amount, p_currency, case when v_payer is null then null else now() end)
  on conflict (stripe_session_id) do nothing
  returning id into v_id;
  if v_id is null then return false; end if;
  if v_payer is not null then update profiles set coins = coalesce(coins, 0) + p_credits where user_id = v_payer; end if;
  return true;
end;
$$;
create or replace function public.credit_coin_purchase(p_session text, p_user uuid, p_email text, p_coins integer, p_amount integer, p_currency text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid; v_payer uuid;
begin
  if p_coins is null or p_coins <= 0 then return false; end if;
  v_payer := case when p_user is null then null else lead_credit_payer(p_user) end;
  insert into coin_purchases (stripe_session_id, user_id, email, coins, amount_cents, currency, credited_at)
  values (p_session, v_payer, lower(nullif(trim(p_email), '')), p_coins, p_amount, p_currency, case when v_payer is null then null else now() end)
  on conflict (stripe_session_id) do nothing
  returning id into v_id;
  if v_id is null then return false; end if;
  if v_payer is not null then update profiles set coins = coalesce(coins, 0) + p_coins where user_id = v_payer; end if;
  return true;
end;
$$;

-- Reclamar compras pagadas sin la cuenta enlazada: solo con el correo CONFIRMADO, y a quien paga.
create or replace function public.claim_my_credit_purchases()
returns integer language plpgsql volatile security definer set search_path = public as $$
declare v_email text; v_total integer; v_payer uuid;
begin
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  v_payer := lead_credit_payer(auth.uid());
  with c as (
    update credit_purchases set user_id = v_payer, credited_at = now()
     where user_id is null and credited_at is null and lower(email) = v_email
    returning credits
  ) select coalesce(sum(credits), 0) into v_total from c;
  if v_total > 0 then update profiles set coins = coalesce(coins, 0) + v_total where user_id = v_payer; end if;
  return v_total;
end;
$$;
create or replace function public.claim_my_coin_purchases()
returns integer language plpgsql volatile security definer set search_path = public as $$
declare v_email text; v_total integer; v_payer uuid;
begin
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  v_payer := lead_credit_payer(auth.uid());
  with c as (
    update coin_purchases set user_id = v_payer, credited_at = now()
     where user_id is null and credited_at is null and lower(email) = v_email
    returning coins
  ) select coalesce(sum(coins), 0) into v_total from c;
  if v_total > 0 then update profiles set coins = coalesce(coins, 0) + v_total where user_id = v_payer; end if;
  return v_total;
end;
$$;
revoke all on function public.claim_my_coin_purchases() from public, anon;
grant execute on function public.claim_my_coin_purchases() to authenticated;
revoke all on function public.claim_my_credit_purchases() from public, anon;
grant execute on function public.claim_my_credit_purchases() to authenticated;

-- 4) Estado de «créditos» = estado de coins (mismo saldo y mismo criterio de quién no paga).
create or replace function public.my_credit_status()
returns table(credits integer, free boolean, payer_is_agency boolean)
language sql stable security definer set search_path = public as $$
  select s.coins, s.free, s.payer_is_agency from public.my_coin_status() s;
$$;
revoke all on function public.my_credit_status() from public, anon;
grant execute on function public.my_credit_status() to authenticated;

-- 5) Cerrar un pedido de Apollo y los reembolsos de Stripe: devuelven/quitan coins.
CREATE OR REPLACE FUNCTION public.close_lead_job(p_id uuid, p_fail boolean, p_reason text, p_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j lead_processing_jobs%rowtype; v_delivered integer := 0; v_refund integer := 0;
begin
  select * into j from lead_processing_jobs where id = p_id for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if j.status in ('completed', 'failed') then return jsonb_build_object('error', 'closed'); end if;
  if not p_fail and j.result_list_id is null then return jsonb_build_object('error', 'no_results'); end if;
  if p_fail then
    if j.result_list_id is not null then
      delete from leads where list_id = j.result_list_id and user_id = j.user_id;
      delete from lead_lists where id = j.result_list_id and user_id = j.user_id;
    end if;
  else
    select count(distinct lower(email)) into v_delivered from leads where list_id = j.result_list_id;
  end if;
  v_refund := greatest(0, j.credits_charged - j.credits_refunded - least(v_delivered, j.requested));
  if v_refund > 0 and j.payer_user_id is not null then
    update profiles set coins = coalesce(coins, 0) + v_refund where user_id = j.payer_user_id;
  end if;
  update lead_processing_jobs set
    status = case when p_fail then 'failed' else 'completed' end,
    enriched = case when p_fail then 0 else v_delivered end,
    result_list_id = case when p_fail then null else result_list_id end,
    credits_refunded = credits_refunded + v_refund,
    error = case when p_fail then coalesce(nullif(trim(p_reason), ''), 'No se ha podido procesar esta búsqueda.') else null end,
    finished_at = now(), handled_by = p_by, updated_at = now()
  where id = p_id;
  return jsonb_build_object('refunded', v_refund, 'delivered', v_delivered);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.revert_purchase_refund(p_session text, p_refunded integer, p_total integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c credit_purchases%rowtype; m coin_purchases%rowtype;
  v_frac numeric; v_target integer; v_delta integer; v_out jsonb := '{}'::jsonb;
begin
  if p_total is null or p_total <= 0 or p_refunded is null or p_refunded <= 0 then return v_out; end if;
  v_frac := least(1, p_refunded::numeric / p_total);

  select * into c from credit_purchases where stripe_session_id = p_session for update;
  if found then
    v_target := case when v_frac >= 1 then c.credits else floor(c.credits * v_frac)::integer end;
    v_delta := greatest(0, v_target - c.refunded_credits);
    if v_delta > 0 then
      if c.user_id is not null and c.credited_at is not null then
        update profiles set coins = greatest(0, coalesce(coins, 0) - v_delta) where user_id = c.user_id;
      end if;
      -- Si aún no se había sumado (pagó sin cuenta enlazada), se marca para que nadie la reclame después.
      update credit_purchases set refunded_credits = v_target, refunded_at = now(),
        credited_at = coalesce(credited_at, case when user_id is null then now() end)
       where id = c.id;
    end if;
    v_out := v_out || jsonb_build_object('credits_removed', v_delta);
  end if;

  select * into m from coin_purchases where stripe_session_id = p_session for update;
  if found then
    v_target := case when v_frac >= 1 then m.coins else floor(m.coins * v_frac)::integer end;
    v_delta := greatest(0, v_target - m.refunded_coins);
    if v_delta > 0 then
      if m.user_id is not null and m.credited_at is not null then
        update profiles set coins = greatest(0, coalesce(coins, 0) - v_delta) where user_id = m.user_id;
      end if;
      update coin_purchases set refunded_coins = v_target, refunded_at = now(),
        credited_at = coalesce(credited_at, case when user_id is null then now() end)
       where id = m.id;
    end if;
    v_out := v_out || jsonb_build_object('coins_removed', v_delta);
  end if;
  return v_out;
end;
$function$
;

-- 6) Leads guardados del buscador (1 coin cada uno; un perfil que ya tienes no se vuelve a cobrar).
--    Carpetas propias (no van a «Listas», que son de correos): se usan en campañas de LinkedIn.
create table if not exists public.finder_lists (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
create table if not exists public.finder_saved_leads (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  list_id           uuid not null references public.finder_lists(id) on delete cascade,
  public_identifier text not null,
  linkedin_url      text not null,
  full_name         text,
  first_name        text,
  last_name         text,
  title             text,
  company_name      text,
  company_domain    text,
  location          text,
  coins_charged     integer not null default 0,
  created_at        timestamptz not null default now(),
  unique (list_id, public_identifier)
);
-- Un mismo perfil puede estar en varias carpetas; solo se cobra la primera vez que lo guardas.
alter table public.finder_saved_leads drop constraint if exists finder_saved_leads_user_id_public_identifier_key;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'finder_saved_leads_list_id_public_identifier_key') then
    alter table public.finder_saved_leads add constraint finder_saved_leads_list_id_public_identifier_key unique (list_id, public_identifier);
  end if;
end $$;
create index if not exists finder_saved_leads_user_pid_idx on public.finder_saved_leads (user_id, public_identifier);
create index if not exists finder_saved_leads_list_idx on public.finder_saved_leads (list_id, created_at desc);
alter table public.finder_lists enable row level security;
alter table public.finder_saved_leads enable row level security;
drop policy if exists "finder lists own" on public.finder_lists;
create policy "finder lists own" on public.finder_lists for select to authenticated using (user_id = auth.uid());
drop policy if exists "finder lists own delete" on public.finder_lists;
create policy "finder lists own delete" on public.finder_lists for delete to authenticated using (user_id = auth.uid());
drop policy if exists "finder saved own" on public.finder_saved_leads;
create policy "finder saved own" on public.finder_saved_leads for select to authenticated using (user_id = auth.uid());
drop policy if exists "finder saved own delete" on public.finder_saved_leads;
create policy "finder saved own delete" on public.finder_saved_leads for delete to authenticated using (user_id = auth.uid());
revoke all on public.finder_lists, public.finder_saved_leads from anon, authenticated;
grant select, delete on public.finder_lists, public.finder_saved_leads to authenticated;

select (select count(*) from public.funny_coins_merge) as cuentas_pasadas,
       (select coalesce(sum(credits_moved), 0) from public.funny_coins_merge) as creditos_pasados,
       (select count(*) from public.profiles where coalesce(lead_credits, 0) > 0) as quedan_creditos;
