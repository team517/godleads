-- Créditos: blindaje (02-12-2026), tras revisar el código.
-- 1) Nadie puede cambiar su saldo de créditos desde el navegador. La política "Users can update own
--    profile" congela coins y otros campos, pero no lead_credits: este disparador rechaza cualquier
--    cambio de lead_credits hecho como usuario normal (authenticated/anon). Las funciones del servidor
--    (security definer: compras, cobros y devoluciones) corren como su dueño y sí pueden.
create or replace function public.protect_lead_credits()
returns trigger language plpgsql as $$
begin
  if new.lead_credits is distinct from old.lead_credits and current_user in ('authenticated', 'anon') then
    raise exception 'lead_credits solo lo cambia el servidor' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protect_lead_credits on public.profiles;
create trigger trg_protect_lead_credits before update on public.profiles
  for each row execute function public.protect_lead_credits();

-- 2) Quién paga los créditos: el propio usuario o, si es el acceso de un cliente, su agencia.
create or replace function public.lead_credit_payer(p_user uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select c.owner_user_id from profiles p join clients c on c.id = p.client_login_of where p.user_id = p_user), p_user);
$$;
revoke all on function public.lead_credit_payer(uuid) from public, anon, authenticated;
grant execute on function public.lead_credit_payer(uuid) to service_role;

-- ¿Esta cuenta no paga créditos? (equipo, cuentas especiales, admins, gestores, accesos con rutas)
create or replace function public.lead_credits_free(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p join auth.users u on u.id = p.user_id
     where p.user_id = p_user and (
       lower(u.email) = any (array['hello@onepulso.blog','support@onepulso.online','equipo@onepulso.online','oliver@llueert.com','oliver@pannggostudioo.com','alex@lluert.net','rk@coldabry.com','oliver@osakaadigital.com','eric@dekano-core.es','alex@vioonyx.com'])
       or exists (select 1 from user_roles r where r.user_id = p.user_id and r.role = 'admin')
       or coalesce(p.is_client_manager, false)
       or coalesce(array_length(p.allowed_routes, 1), 0) > 0));
$$;
revoke all on function public.lead_credits_free(uuid) from public, anon, authenticated;
grant execute on function public.lead_credits_free(uuid) to service_role;

-- Las compras se suman a quien paga (la agencia si compra el acceso de un cliente).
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
  if v_payer is not null then
    update profiles set lead_credits = coalesce(lead_credits, 0) + p_credits where user_id = v_payer;
  end if;
  return true;
end;
$$;

-- Reclamar compras hechas sin la cuenta enlazada: solo con el correo CONFIRMADO, y a quien paga.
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
  if v_total > 0 then update profiles set lead_credits = coalesce(lead_credits, 0) + v_total where user_id = v_payer; end if;
  return v_total;
end;
$$;
revoke all on function public.claim_my_credit_purchases() from public, anon;
grant execute on function public.claim_my_credit_purchases() to authenticated;

-- Estado para la interfaz: saldo de quien paga y "gratis" si no paga el usuario O quien paga.
create or replace function public.my_credit_status()
returns table(credits integer, free boolean, payer_is_agency boolean)
language sql stable security definer set search_path = public as $$
  with pagador as (select lead_credit_payer(auth.uid()) as uid)
  select
    coalesce((select pr.lead_credits from profiles pr where pr.user_id = (select uid from pagador)), 0)::integer,
    lead_credits_free(auth.uid()) or lead_credits_free((select uid from pagador)),
    (select uid from pagador) <> auth.uid()
  where auth.uid() is not null;
$$;
revoke all on function public.my_credit_status() from public, anon;
grant execute on function public.my_credit_status() to authenticated;

-- 3) Cerrar un pedido de una vez (sin dobles devoluciones): bloquea la fila, cuenta los leads
--    entregados de verdad (correos distintos de la carpeta), devuelve lo que sobra y lo cierra.
--    Si "no se puede", borra la carpeta con lo subido y devuelve todo.
create or replace function public.close_lead_job(p_id uuid, p_fail boolean, p_reason text, p_by text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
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
    update profiles set lead_credits = coalesce(lead_credits, 0) + v_refund where user_id = j.payer_user_id;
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
$$;
revoke all on function public.close_lead_job(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.close_lead_job(uuid, boolean, text, text) to service_role;

select json_build_object(
  'con_creditos_sin_compra', (select count(*) from profiles p where coalesce(p.lead_credits, 0) > 0
                               and not exists (select 1 from credit_purchases c where c.user_id = p.user_id)),
  'compras', (select count(*) from credit_purchases),
  'pedidos', (select count(*) from lead_processing_jobs));
