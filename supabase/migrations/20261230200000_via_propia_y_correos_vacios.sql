-- Vía de envío propia, repasada (30-12-2026). Ver _shared/engine-lanes.ts y _shared/blank-step.ts.
--  1. La rampa del carril sube por DÍAS EN QUE HA ENVIADO, no por días de calendario.
--  2. Un incidente de IONOS pone esos días a cero.
--  3. Un paso de la secuencia sin texto no se envía: ni cuenta en el reparto del día ni sale como pendiente.
--  4. Una campaña programada con un correo vacío no arranca: queda el motivo escrito.
-- Todo es añadir columnas o rehacer funciones con la misma firma; no se borra ni cambia ningún dato.

alter table public.engine_lanes add column if not exists ramp_days integer not null default 0 check (ramp_days >= 0);
alter table public.engine_lanes add column if not exists ramp_day date;

-- Apunta que el carril ha enviado en p_day (una vez al día): al empezar un día nuevo, el anterior ya cuenta.
create or replace function public.engine_lane_day(p_lane text, p_day date)
returns void language sql security definer set search_path to 'public' as $$
  update public.engine_lanes
     set ramp_days = ramp_days + case when ramp_day is null then 0 else 1 end, ramp_day = p_day, updated_at = now()
   where lane = p_lane and (ramp_day is null or ramp_day < p_day);
$$;
revoke all on function public.engine_lane_day(text, date) from public, anon, authenticated;
grant execute on function public.engine_lane_day(text, date) to service_role;

create or replace function public.engine_rate_incident(p_reason text)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare cnt integer;
begin
  update public.engine_lanes
     set last_incident_at = now(), ramp_days = 0, ramp_day = null, updated_at = now()
   where enabled and (last_incident_at is null or last_incident_at < now() - interval '10 minutes');
  get diagnostics cnt = row_count;
  insert into public.engine_flags (key, until, reason, updated_at)
  values ('rate_incident', now() + interval '10 minutes', left(coalesce(p_reason, ''), 300), now())
  on conflict (key) do update set until = excluded.until, reason = excluded.reason, updated_at = now();
  return cnt;
end;
$$;
revoke all on function public.engine_rate_incident(text) from public, anon, authenticated;
grant execute on function public.engine_rate_incident(text) to service_role;

-- ¿Texto sin nada que leer? Misma regla que isBlankText() de blank-step.ts.
create or replace function public.is_blank_email(p_body text)
returns boolean language sql immutable set search_path to 'public' as $$
  select case
    when coalesce(p_body, '') = '' then true
    when p_body ~* '<(img|video|table|hr|iframe)\y' then false
    else regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(p_body,
           '<style\y.*?</style>', '', 'gi'), '<script\y.*?</script>', '', 'gi'),
           '<[^>]*>', '', 'g'),
           '&(nbsp|zwnj|zwj|ensp|emsp|thinsp|#160|#8203|#xa0);', '', 'gi'),
           '[\s\u00a0\u200b-\u200d\u2060\ufeff]', '', 'g') = ''
  end;
$$;

-- ¿El paso entero está vacío? (ni texto, ni versiones con texto, ni adjuntos). Misma regla que isBlankStep().
create or replace function public.is_blank_step(p_body text, p_variants jsonb, p_attachments jsonb)
returns boolean language sql immutable set search_path to 'public' as $$
  select public.is_blank_email(p_body)
     and not (jsonb_typeof(p_attachments) = 'array' and jsonb_array_length(p_attachments) > 0)
     and not exists (
       select 1 from jsonb_array_elements(case when jsonb_typeof(p_variants) = 'array' then p_variants else '[]'::jsonb end) v
        where not public.is_blank_email(v->>'body'));
$$;

create or replace function public.campaign_due_followups(p_campaign uuid, p_exclude uuid[], p_limit integer default 500)
returns setof campaign_leads language sql stable security definer set search_path to 'public' as $$
  with st as (
    select s.delay_days, row_number() over (order by s.step_order) as pos,
           public.is_blank_step(s.body, to_jsonb(s)->'variants', to_jsonb(s)->'attachments') as vacio
    from public.campaign_steps s where s.campaign_id = p_campaign)
  select cl.*
  from public.campaign_leads cl
  left join st on st.pos = coalesce(cl.current_step, 0) + 1
  where cl.campaign_id = p_campaign and cl.status = 'in_progress'
    and st.vacio is not true
    and (coalesce(cl.current_step, 0) = 0 or cl.last_sent_at is null
         or cl.last_sent_at + make_interval(days => coalesce(st.delay_days, 0)) <= now())
    and (cl.next_attempt_at is null or cl.next_attempt_at <= now())
    and (cl.assigned_account_id is null or p_exclude is null or not (cl.assigned_account_id = any(p_exclude)))
  order by cl.last_sent_at asc nulls first
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
$$;

create or replace function public.campaign_mix_state(p_campaign uuid, p_today_start timestamp with time zone, p_day_end timestamp with time zone)
returns json language sql stable security definer set search_path to 'public' as $$
  with st as (
    select s.id, s.delay_days, row_number() over (order by s.step_order) as pos,
           public.is_blank_step(s.body, to_jsonb(s)->'variants', to_jsonb(s)->'attachments') as vacio
    from public.campaign_steps s where s.campaign_id = p_campaign),
  sent as (
    select e.account_id,
           count(*) filter (where st.pos = 1) as new_sent,
           count(*) filter (where st.pos is distinct from 1) as fu_sent
    from public.sent_emails e left join st on st.id = e.campaign_step_id
    where e.campaign_id = p_campaign and e.sent_at >= p_today_start
    group by e.account_id),
  due as (
    select cl.assigned_account_id as account_id, count(*) as fu_due
    from public.campaign_leads cl
    join st on st.pos = coalesce(cl.current_step, 0) + 1
    where cl.campaign_id = p_campaign and cl.status = 'in_progress' and coalesce(cl.current_step, 0) >= 1
      and not st.vacio
      and (cl.last_sent_at is null or cl.last_sent_at + make_interval(days => coalesce(st.delay_days, 0)) <= p_day_end)
    group by cl.assigned_account_id),
  ids as (select account_id from sent union select account_id from due)
  select json_build_object(
    'new_pending', (select count(*) from (select 1 from public.campaign_leads cl where cl.campaign_id = p_campaign and cl.status = 'pending' limit 200000) q),
    'new_sent', coalesce((select sum(new_sent) from sent), 0),
    'fu_sent', coalesce((select sum(fu_sent) from sent), 0),
    'fu_due', coalesce((select sum(fu_due) from due), 0),
    'accounts', coalesce((select json_agg(json_build_object(
        'id', i.account_id,
        'fu_due', coalesce(d.fu_due, 0),
        'fu_sent', coalesce(s.fu_sent, 0),
        'new_sent', coalesce(s.new_sent, 0)))
      from ids i left join sent s on s.account_id is not distinct from i.account_id
                 left join due d on d.account_id is not distinct from i.account_id), '[]'::json));
$$;

create or replace function public.run_campaign_starts()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare r record; v_err text; n int := 0;
begin
  for r in
    select s.campaign_id, c.user_id, c.status as cstatus, c.admin_paused, c.account_tags
      from campaign_starts s join campaigns c on c.id = s.campaign_id
     where s.status = 'scheduled' and s.run_at <= now()
     order by s.run_at
     limit 100
       for update of s skip locked
  loop
    begin
      if r.cstatus in ('active', 'completed') then
        delete from campaign_starts where campaign_id = r.campaign_id;
        continue;
      end if;
      v_err := case
        when r.admin_paused then 'La campaña está pausada por el administrador.'
        when not exists (select 1 from campaign_accounts ca where ca.campaign_id = r.campaign_id)
         and not (coalesce(cardinality(r.account_tags), 0) > 0
                  and exists (select 1 from email_accounts a where a.user_id = r.user_id and a.tags && r.account_tags))
          then 'No tenía ninguna cuenta de email asignada.'
        when not exists (select 1 from campaign_leads cl where cl.campaign_id = r.campaign_id) then 'No tenía ningún lead.'
        when not exists (select 1 from campaign_steps st where st.campaign_id = r.campaign_id) then 'No tenía ningún mensaje en la secuencia.'
        when exists (select 1 from campaign_steps st where st.campaign_id = r.campaign_id
                       and public.is_blank_step(st.body, to_jsonb(st)->'variants', to_jsonb(st)->'attachments'))
          then 'Tenía un correo de la secuencia sin texto.'
      end;
      if v_err is not null then
        update campaign_starts set status = 'failed', error = v_err where campaign_id = r.campaign_id;
        continue;
      end if;
      update campaigns set status = 'active' where id = r.campaign_id;   -- el trigger borra la fila de campaign_starts
      n := n + 1;
    exception when others then
      update campaign_starts set status = 'failed', error = left(sqlerrm, 300) where campaign_id = r.campaign_id;
    end;
  end loop;
  return n;
end $$;

-- Vista del equipo: el ritmo de hoy, con la misma cuenta que laneRateNow().
create or replace view public.engine_lanes_status as
select l.lane, l.enabled, cardinality(l.user_ids) as usuarios,
       least(greatest(l.rate_target, l.rate_start), l.rate_start + l.rate_step_per_day *
         (l.ramp_days + case when l.ramp_day < (now() at time zone 'Europe/Madrid')::date then 1 else 0 end)) as ritmo_hoy,
       l.rate_start, l.rate_target, l.rate_step_per_day, l.last_incident_at,
       (select count(*) from public.sent_emails s where s.user_id = any(l.user_ids) and s.status = 'sent'
          and s.sent_at >= date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') as enviados_hoy,
       (select max(t.created_at) from public.engine_tick_log t where t.lane = l.lane) as ultima_pasada,
       exists (select 1 from cron.job j where j.jobname = 'process-campaign-queue-lane-' || l.lane) as cron_activo
from public.engine_lanes l;
revoke all on public.engine_lanes_status from anon, authenticated;
