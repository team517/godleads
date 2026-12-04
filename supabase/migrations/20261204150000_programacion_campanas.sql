-- Programación de campañas (04-12-2026). SOLO para las cuentas hello@onepulso.blog y support@onepulso.online.
--
-- Dentro de cada campaña, la pestaña «Programación» deja dejar preparado:
--   · LOTES DE LEADS: un CSV que entra en la campaña solo, en una fecha y hora o cuando la campaña llegue a un %
--     de progreso (leads ya contactados / total). Así se renuevan los leads sin estar pendiente.
--   · FOLLOW-UPS Y COPY: añadir uno o varios follow-ups al final de la secuencia o cambiar el asunto/cuerpo/espera
--     de un mensaje que ya existe,
--     también en una fecha o al llegar a un %.
-- El vigilante (pg_cron cada 5 min) aplica lo que toca. El motor de envío NO cambia: los leads entran igual que
-- con «Importar CSV» (import_campaign_leads) y los pasos se guardan en campaign_steps como desde el editor.

-- ── Quién puede usarlo ─────────────────────────────────────────────────────────────────────────────────────
create or replace function public.schedule_allowed()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid() and lower(u.email) in ('hello@onepulso.blog', 'support@onepulso.online')
  );
$$;
revoke all on function public.schedule_allowed() from public, anon;
grant execute on function public.schedule_allowed() to authenticated;

-- ── Lo programado ─────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.campaign_schedule_items (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id     uuid not null default auth.uid(),
  kind        text not null check (kind in ('leads', 'copy')),
  trigger     text not null default 'date' check (trigger in ('date', 'progress')),
  run_at      timestamptz,
  at_pct      smallint check (at_pct between 1 and 100),
  label       text,
  -- copy: {action:'add', steps:[{subject, body, delay_days}]} | {action:'edit', step_id, subject?, body?, delay_days?}
  payload     jsonb not null default '{}'::jsonb,
  lead_count  integer not null default 0,
  -- 'draft' mientras se suben los leads del CSV (el vigilante no lo toca hasta que está entero)
  status      text not null default 'scheduled' check (status in ('draft', 'scheduled', 'done', 'failed', 'cancelled')),
  result      jsonb,
  error       text,
  created_at  timestamptz not null default now(),
  applied_at  timestamptz,
  constraint campaign_schedule_trigger_ok check (
    (trigger = 'date' and run_at is not null) or (trigger = 'progress' and at_pct is not null)
  )
);
create index if not exists idx_campaign_schedule_due on public.campaign_schedule_items (status, run_at) where status = 'scheduled';
create index if not exists idx_campaign_schedule_campaign on public.campaign_schedule_items (campaign_id, created_at);

alter table public.campaign_schedule_items enable row level security;
drop policy if exists "schedule own items" on public.campaign_schedule_items;
create policy "schedule own items" on public.campaign_schedule_items for all
  using (user_id = auth.uid() and public.schedule_allowed()
         and exists (select 1 from public.campaigns c where c.id = campaign_id and c.user_id = auth.uid()))
  with check (user_id = auth.uid() and public.schedule_allowed()
         and exists (select 1 from public.campaigns c where c.id = campaign_id and c.user_id = auth.uid())
         and status in ('draft', 'scheduled', 'cancelled'));

-- Los leads de cada lote (se guardan aparte: un CSV puede traer decenas de miles).
create table if not exists public.campaign_schedule_leads (
  item_id             uuid not null references public.campaign_schedule_items(id) on delete cascade,
  email               text not null,
  custom_fields       jsonb not null default '{}'::jsonb,
  verification_status text,
  primary key (item_id, email)
);
alter table public.campaign_schedule_leads enable row level security;
drop policy if exists "schedule own leads read" on public.campaign_schedule_leads;
create policy "schedule own leads read" on public.campaign_schedule_leads for select
  using (exists (select 1 from public.campaign_schedule_items i where i.id = item_id and i.user_id = auth.uid()) and public.schedule_allowed());

-- Subir los leads de un lote (tandas de hasta 2.000, como import_campaign_leads). Solo mientras está en 'draft'.
create or replace function public.schedule_add_leads(p_item uuid, p_rows jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare v_n int := 0; v_total int := 0;
begin
  if not public.schedule_allowed() or not exists (
    select 1 from campaign_schedule_items i join campaigns c on c.id = i.campaign_id
    where i.id = p_item and i.user_id = auth.uid() and c.user_id = auth.uid() and i.kind = 'leads' and i.status = 'draft'
  ) then
    raise exception 'lote no encontrado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'tanda inválida (máximo 2000 filas)' using errcode = '22023';
  end if;
  insert into campaign_schedule_leads (item_id, email, custom_fields, verification_status)
  select distinct on (em) p_item, em,
         coalesce(case when jsonb_typeof(e->'custom_fields') = 'object' then e->'custom_fields' end, '{}'::jsonb),
         case when e->>'verification_status' in ('valid', 'risky', 'invalid') then e->>'verification_status' end
    from (select lower(btrim(e->>'email')) em, e, ord from jsonb_array_elements(p_rows) with ordinality as t(e, ord)) s
   where em like '%_@_%'
   order by em, ord desc
  on conflict (item_id, email) do update
    set custom_fields = campaign_schedule_leads.custom_fields || excluded.custom_fields,
        verification_status = coalesce(excluded.verification_status, campaign_schedule_leads.verification_status);
  get diagnostics v_n = row_count;
  select count(*) into v_total from campaign_schedule_leads where item_id = p_item;
  update campaign_schedule_items set lead_count = v_total where id = p_item;
  return json_build_object('added', v_n, 'updated', 0, 'total', v_total);
end $$;
revoke all on function public.schedule_add_leads(uuid, jsonb) from public, anon;
grant execute on function public.schedule_add_leads(uuid, jsonb) to authenticated;

-- ── Aplicar un elemento (interno: vigilante y «Aplicar ahora») ─────────────────────────────────────────────
create or replace function public._apply_campaign_schedule_item(p_item uuid)
returns json language plpgsql security definer set search_path = public as $$
declare
  it record; v_uid uuid; v_added int := 0; v_updated int := 0; v_res json; v_order int; v_first int; v_n int; v_el jsonb;
begin
  select * into it from campaign_schedule_items where id = p_item for update skip locked;
  if not found or it.status <> 'scheduled' then return json_build_object('skipped', true); end if;
  select user_id into v_uid from campaigns where id = it.campaign_id;

  begin
    if it.kind = 'leads' then
      -- Igual que import_campaign_leads, con el dueño de la campaña en vez de auth.uid().
      create temp table if not exists _sch_hit (email text primary key, lead_id uuid) on commit drop;
      truncate _sch_hit;
      insert into _sch_hit (email, lead_id)
      select distinct on (l.email) l.email, l.id
        from campaign_schedule_leads s
        join leads l on l.user_id = v_uid and l.email = s.email
        join campaign_leads cl on cl.lead_id = l.id and cl.campaign_id = it.campaign_id
       where s.item_id = p_item
       order by l.email, l.created_at;

      update leads l
         set custom_fields = coalesce(l.custom_fields, '{}'::jsonb) || s.custom_fields,
             verification_status = coalesce(s.verification_status, l.verification_status)
        from _sch_hit h join campaign_schedule_leads s on s.item_id = p_item and s.email = h.email
       where l.id = h.lead_id
         and (coalesce(l.custom_fields, '{}'::jsonb) || s.custom_fields is distinct from l.custom_fields
              or (s.verification_status is not null and s.verification_status is distinct from l.verification_status));
      get diagnostics v_updated = row_count;

      with ins as (
        insert into leads (user_id, email, custom_fields, is_campaign_only, verification_status)
        select v_uid, s.email, s.custom_fields, true, s.verification_status
          from campaign_schedule_leads s
         where s.item_id = p_item and not exists (select 1 from _sch_hit h where h.email = s.email)
        returning id
      )
      insert into campaign_leads (campaign_id, lead_id)
      select it.campaign_id, id from ins
      on conflict (campaign_id, lead_id) do nothing;
      get diagnostics v_added = row_count;
      v_res := json_build_object('added', v_added, 'updated', v_updated);

    else -- copy
      if it.payload->>'action' = 'add' then
        -- Uno o varios follow-ups, al final de la secuencia y en el orden en que se escribieron.
        select coalesce(max(step_order), 0) into v_order from campaign_steps where campaign_id = it.campaign_id;
        v_first := v_order + 1; v_n := 0;
        for v_el in select value from jsonb_array_elements(
              case when jsonb_typeof(it.payload->'steps') = 'array' then it.payload->'steps' else jsonb_build_array(it.payload) end)
        loop
          if coalesce(btrim(v_el->>'body'), '') = '' then continue; end if;
          v_order := v_order + 1; v_n := v_n + 1;
          insert into campaign_steps (campaign_id, step_order, subject, body, delay_days)
          values (it.campaign_id, v_order, coalesce(v_el->>'subject', ''), v_el->>'body',
                  greatest(0, coalesce((v_el->>'delay_days')::int, 3)));
        end loop;
        if v_n = 0 then raise exception 'No hay ningún follow-up con mensaje'; end if;
        v_res := json_build_object('added_steps', v_n, 'from_order', v_first);
      elsif it.payload->>'action' = 'edit' then
        update campaign_steps set
          subject    = case when it.payload ? 'subject' then coalesce(it.payload->>'subject', '') else subject end,
          body       = case when it.payload ? 'body' then coalesce(it.payload->>'body', '') else body end,
          delay_days = case when it.payload ? 'delay_days' then greatest(0, (it.payload->>'delay_days')::int) else delay_days end
        where id = (it.payload->>'step_id')::uuid and campaign_id = it.campaign_id;
        get diagnostics v_n = row_count;
        if v_n = 0 then raise exception 'El paso que se iba a cambiar ya no existe en la campaña'; end if;
        v_res := json_build_object('step_id', it.payload->>'step_id');
      else
        raise exception 'Cambio de copy sin acción';
      end if;
    end if;

    update campaign_schedule_items set status = 'done', applied_at = now(), result = v_res, error = null where id = p_item;
    return v_res;
  exception when others then
    update campaign_schedule_items set status = 'failed', applied_at = now(), error = left(sqlerrm, 300) where id = p_item;
    return json_build_object('error', sqlerrm);
  end;
end $$;
revoke all on function public._apply_campaign_schedule_item(uuid) from public, anon, authenticated;

-- «Aplicar ahora» desde la pantalla.
create or replace function public.apply_my_schedule_item(p_item uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.schedule_allowed() or not exists (
    select 1 from campaign_schedule_items i join campaigns c on c.id = i.campaign_id
    where i.id = p_item and i.user_id = auth.uid() and c.user_id = auth.uid() and i.status = 'scheduled'
  ) then
    raise exception 'no encontrado' using errcode = '42501';
  end if;
  return public._apply_campaign_schedule_item(p_item);
end $$;
revoke all on function public.apply_my_schedule_item(uuid) from public, anon;
grant execute on function public.apply_my_schedule_item(uuid) to authenticated;

-- Progreso de una campaña (0-100): leads ya contactados (no 'pending') / total.
create or replace function public.campaign_progress_pct(p_campaign uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select case when count(*) = 0 then 100
              else round(100.0 * count(*) filter (where status <> 'pending') / count(*), 1) end
    from campaign_leads where campaign_id = p_campaign;
$$;
revoke all on function public.campaign_progress_pct(uuid) from public, anon, authenticated;

-- ── Vigilante ──────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.run_campaign_schedule()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; seen uuid[] := '{}';
begin
  for r in
    select i.id, i.campaign_id, i.trigger, i.at_pct
      from campaign_schedule_items i
     where i.status = 'scheduled'
       and (i.trigger = 'progress' or i.run_at <= now())
     order by coalesce(i.run_at, i.created_at), i.created_at
     limit 40
  loop
    -- Por %: solo uno por campaña y pasada (al entrar leads nuevos el % baja y el siguiente espera su turno).
    if r.trigger = 'progress' then
      if r.campaign_id = any(seen) then continue; end if;
      if public.campaign_progress_pct(r.campaign_id) < r.at_pct then continue; end if;
      seen := seen || r.campaign_id;
    end if;
    perform public._apply_campaign_schedule_item(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.run_campaign_schedule() from public, anon, authenticated;

-- ── Datos para la previsión (una llamada) ─────────────────────────────────────────────────────────────────
create or replace function public.campaign_forecast_inputs(p_campaign uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_out json;
begin
  if not public.schedule_allowed() or not exists (select 1 from campaigns c where c.id = p_campaign and c.user_id = v_uid) then
    raise exception 'campaña no encontrada' using errcode = '42501';
  end if;
  with cm as (
    select * from campaigns where id = p_campaign
  ),
  tz as (
    select case when cm.timezone is not null and exists (select 1 from pg_timezone_names z where z.name = cm.timezone)
                then cm.timezone else 'Europe/Madrid' end as tz from cm
  ),
  members as (
    select ca.account_id as aid from campaign_accounts ca where ca.campaign_id = p_campaign
    union
    select a.id from email_accounts a, cm
     where a.user_id = cm.user_id and coalesce(cardinality(cm.account_tags), 0) > 0 and a.tags && cm.account_tags
  ),
  active_members as (   -- en cuántas campañas activas está cada buzón (su capacidad se reparte)
    select ca.account_id as aid, c.id as cid from campaigns c join campaign_accounts ca on ca.campaign_id = c.id
     where c.user_id = v_uid and c.status = 'active'
    union
    select a.id, c.id from campaigns c join email_accounts a on a.user_id = c.user_id and a.tags && c.account_tags
     where c.user_id = v_uid and c.status = 'active' and coalesce(cardinality(c.account_tags), 0) > 0
  ),
  shares as (
    select m.aid, greatest(1, (select count(distinct am.cid) from active_members am where am.aid = m.aid and am.cid <> p_campaign) + 1) as share
      from members m
  )
  select json_build_object(
    'campaign', (select json_build_object('status', cm.status, 'daily_limit', cm.daily_limit, 'send_days', cm.send_days,
                   'timezone', (select tz from tz), 'mix_mode', cm.mix_mode, 'new_lead_pct', cm.new_lead_pct) from cm),
    'counts', (select json_build_object(
                 'total', count(*),
                 'pending', count(*) filter (where cl.status = 'pending'),
                 'in_progress', count(*) filter (where cl.status = 'in_progress'))
               from campaign_leads cl where cl.campaign_id = p_campaign),
    'steps', (select coalesce(json_agg(coalesce(s.delay_days, 0) order by s.step_order), '[]'::json)
                from campaign_steps s where s.campaign_id = p_campaign),
    'followups', (select coalesce(json_agg(f), '[]'::json) from (
                   select cl.current_step as step, ((cl.last_sent_at at time zone (select tz from tz))::date)::text as last_sent, count(*) as n
                     from campaign_leads cl
                    where cl.campaign_id = p_campaign and cl.status = 'in_progress' and cl.last_sent_at is not null
                    group by 1, 2) f),
    'accounts', (select coalesce(json_agg(json_build_object(
                    'id', a.id, 'status', a.status, 'daily_limit', a.daily_limit,
                    'warmup_enabled', a.warmup_enabled, 'warmup_started_at', a.warmup_started_at,
                    'warmup_increment', a.warmup_increment, 'warmup_limit', a.warmup_limit, 'warmup_day', a.warmup_day,
                    'share', sh.share)), '[]'::json)
                  from shares sh join email_accounts a on a.id = sh.aid)
  ) into v_out;
  return v_out;
end $$;
revoke all on function public.campaign_forecast_inputs(uuid) from public, anon;
grant execute on function public.campaign_forecast_inputs(uuid) to authenticated;

-- ── Cada 5 minutos ─────────────────────────────────────────────────────────────────────────────────────────
select cron.unschedule('campaign-schedule') where exists (select 1 from cron.job where jobname = 'campaign-schedule');
select cron.schedule('campaign-schedule', '*/5 * * * *', $$select public.run_campaign_schedule()$$);

notify pgrst, 'reload schema';
