-- Carriles del motor de envío (11-12-2026). Ver supabase/functions/_shared/engine-lanes.ts.
--
-- · engine_lanes: pasadas paralelas e independientes del motor, cada una con sus cuentas, su
--   ritmo con rampa y su cron. El carril principal («main») no tiene fila: atiende al resto.
-- · engine_config: ajustes del motor (clave → json). 'global_rate' = techo por minuto sumando
--   todos los carriles.
-- · engine_rate_minutes + engine_rate_claim(): reserva atómica de huecos por minuto para que la
--   suma de carriles nunca pase del techo.
-- · engine_lane_set()/engine_lane_remove(): alta y baja de un carril, con su cron (copia la
--   llamada del cron principal añadiendo "lane").
-- Nada de esto cambia el comportamiento del motor mientras no haya carriles: el principal sigue
-- igual (ritmo 45, mismos topes) y el techo global por defecto (55) está por encima del máximo
-- que ha enviado nunca en un minuto (52).

create table if not exists public.engine_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.engine_config enable row level security;
revoke all on public.engine_config from anon, authenticated;

insert into public.engine_config (key, value)
values ('global_rate', jsonb_build_object('per_min', 55, 'note', 'techo por minuto sumando carriles; máximo visto sin errores 52/min'))
on conflict (key) do nothing;

create table if not exists public.engine_lanes (
  lane text primary key check (lane ~ '^[a-z0-9][a-z0-9_-]{0,31}$' and lane <> 'main'),
  user_ids uuid[] not null default '{}',
  enabled boolean not null default true,
  rate_start integer not null default 10 check (rate_start between 1 and 200),
  rate_target integer not null default 40 check (rate_target between 1 and 200),
  rate_step_per_day integer not null default 5 check (rate_step_per_day between 0 and 100),
  ramp_since timestamptz not null default now(),
  last_incident_at timestamptz,
  concurrency integer check (concurrency between 1 and 8),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.engine_lanes enable row level security;
revoke all on public.engine_lanes from anon, authenticated;

create table if not exists public.engine_rate_minutes (
  minute timestamptz not null,
  lane text not null,
  n integer not null default 0,
  primary key (minute, lane)
);
alter table public.engine_rate_minutes enable row level security;
revoke all on public.engine_rate_minutes from anon, authenticated;

alter table public.engine_tick_log add column if not exists lane text not null default 'main';
alter table public.engine_tick_log add column if not exists rate_per_min integer;
alter table public.engine_tick_log add column if not exists global_per_min integer;
create index if not exists engine_tick_log_lane_created_idx on public.engine_tick_log (lane, created_at desc);

-- Reserva p_n huecos del minuto actual para el carril. Devuelve el total del minuto (todos los
-- carriles) tras reservar, o -1 si con ellos se pasaría del techo (y entonces NO reserva nada).
-- Atómica: un candado de transacción evita que dos carriles reserven a la vez el mismo hueco.
create or replace function public.engine_rate_claim(p_lane text, p_n integer, p_ceiling integer)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_minute timestamptz := date_trunc('minute', now());
  v_total integer;
  v_n integer := greatest(1, least(coalesce(p_n, 1), 100));
begin
  perform pg_advisory_xact_lock(hashtext('engine_rate_claim'));
  select coalesce(sum(n), 0) into v_total from public.engine_rate_minutes where minute = v_minute;
  if p_ceiling is not null and p_ceiling > 0 and v_total + v_n > p_ceiling then
    return -1;
  end if;
  insert into public.engine_rate_minutes (minute, lane, n) values (v_minute, coalesce(p_lane, 'main'), v_n)
  on conflict (minute, lane) do update set n = public.engine_rate_minutes.n + excluded.n;
  if random() < 0.01 then
    delete from public.engine_rate_minutes where minute < now() - interval '3 hours';
  end if;
  return v_total + v_n;
end;
$$;
revoke all on function public.engine_rate_claim(text, integer, integer) from public, anon, authenticated;

-- Incidente del proveedor (421/503/tormenta 535): la rampa de TODOS los carriles vuelve al inicio.
-- Se anota como mucho una vez cada 10 min. Devuelve cuántos carriles se han reiniciado.
create or replace function public.engine_rate_incident(p_reason text)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare cnt integer;
begin
  update public.engine_lanes
     set last_incident_at = now(), updated_at = now()
   where enabled and (last_incident_at is null or last_incident_at < now() - interval '10 minutes');
  get diagnostics cnt = row_count;
  insert into public.engine_flags (key, until, reason, updated_at)
  values ('rate_incident', now() + interval '10 minutes', left(coalesce(p_reason, ''), 300), now())
  on conflict (key) do update set until = excluded.until, reason = excluded.reason, updated_at = now();
  return cnt;
end;
$$;
revoke all on function public.engine_rate_incident(text) from public, anon, authenticated;

-- Alta/edición de un carril y de su cron (cada minuto, igual que el principal). El cuerpo de la
-- llamada se copia del cron principal añadiendo "lane": así el secreto nunca se escribe aquí.
create or replace function public.engine_lane_set(
  p_lane text,
  p_user_ids uuid[],
  p_rate_start integer default 10,
  p_rate_target integer default 40,
  p_rate_step_per_day integer default 5,
  p_concurrency integer default null,
  p_note text default null
)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_cmd text;
  v_job text := 'process-campaign-queue-lane-' || p_lane;
  v_other text;
begin
  if p_lane !~ '^[a-z0-9][a-z0-9_-]{0,31}$' or p_lane = 'main' then
    raise exception 'nombre de carril inválido: %', p_lane;
  end if;
  -- Un usuario sólo puede estar en un carril.
  select l.lane into v_other from public.engine_lanes l
   where l.lane <> p_lane and l.user_ids && coalesce(p_user_ids, '{}') limit 1;
  if v_other is not null then
    raise exception 'algún usuario ya está en el carril %', v_other;
  end if;
  insert into public.engine_lanes (lane, user_ids, rate_start, rate_target, rate_step_per_day, concurrency, note)
  values (p_lane, coalesce(p_user_ids, '{}'), coalesce(p_rate_start, 10), coalesce(p_rate_target, 40), coalesce(p_rate_step_per_day, 5), p_concurrency, p_note)
  on conflict (lane) do update set
    user_ids = excluded.user_ids, rate_start = excluded.rate_start, rate_target = excluded.rate_target,
    rate_step_per_day = excluded.rate_step_per_day, concurrency = excluded.concurrency,
    note = coalesce(excluded.note, public.engine_lanes.note), enabled = true, updated_at = now();

  select command into v_cmd from cron.job where jobname = 'process-campaign-queue-every-2-min';
  if v_cmd is null then
    raise exception 'no encuentro el cron principal del motor';
  end if;
  v_cmd := regexp_replace(v_cmd, 'body:=''\{', 'body:=''{"lane":"' || p_lane || '",');
  if v_cmd !~ ('"lane":"' || p_lane || '"') then
    raise exception 'no pude preparar la llamada del cron del carril';
  end if;
  perform cron.schedule(v_job, '* * * * *', v_cmd);
  return v_job;
end;
$$;
revoke all on function public.engine_lane_set(text, uuid[], integer, integer, integer, integer, text) from public, anon, authenticated;

create or replace function public.engine_lane_remove(p_lane text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_job text := 'process-campaign-queue-lane-' || p_lane;
begin
  if exists (select 1 from cron.job where jobname = v_job) then
    perform cron.unschedule(v_job);
  end if;
  delete from public.engine_lanes where lane = p_lane;
  return found;
end;
$$;
revoke all on function public.engine_lane_remove(text) from public, anon, authenticated;

-- Vista rápida para el equipo (sólo servicio): carriles, su ritmo de hoy y lo enviado.
create or replace view public.engine_lanes_status as
select l.lane, l.enabled, cardinality(l.user_ids) as usuarios,
       least(l.rate_target, l.rate_start + l.rate_step_per_day *
         greatest(0, floor(extract(epoch from (now() - greatest(l.ramp_since, coalesce(l.last_incident_at, l.ramp_since)))) / 86400))::int) as ritmo_hoy,
       l.rate_start, l.rate_target, l.rate_step_per_day, l.last_incident_at,
       (select count(*) from public.sent_emails s where s.user_id = any(l.user_ids) and s.status = 'sent'
          and s.sent_at >= date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') as enviados_hoy,
       (select max(t.created_at) from public.engine_tick_log t where t.lane = l.lane) as ultima_pasada,
       exists (select 1 from cron.job j where j.jobname = 'process-campaign-queue-lane-' || l.lane) as cron_activo
from public.engine_lanes l;
revoke all on public.engine_lanes_status from anon, authenticated;
