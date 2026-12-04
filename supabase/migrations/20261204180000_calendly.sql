-- Calendly desde el Unibox (04-12-2026).
-- calendly_connections guarda el token personal de Calendly de cada usuario. RLS activado y SIN
-- políticas: ni el propio usuario puede leerlo desde el navegador; solo la función `calendly`
-- (service_role). Lo que la interfaz necesita saber sale de my_calendly(), sin el token.

create table if not exists public.calendly_connections (
  user_id            uuid primary key references auth.users(id) on delete cascade,
  token              text not null,
  calendly_user_uri  text not null,
  calendly_email     text,
  calendly_name      text,
  timezone           text,
  scheduling_url     text,
  event_type_uri     text,
  event_type_name    text,
  auto_book          boolean not null default false,
  auto_since         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
alter table public.calendly_connections enable row level security;
revoke all on public.calendly_connections from anon, authenticated;

-- Una fila por mensaje del Unibox (también los que el modo automático descarta, para no volver a mirarlos).
create table if not exists public.calendly_bookings (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  inbox_message_id  uuid not null,
  to_email          text not null,
  status            text not null check (status in ('pending', 'booked', 'failed', 'skipped')),
  source            text not null default 'manual' check (source in ('manual', 'auto')),
  start_time        timestamptz,
  guests            text[] not null default '{}',
  event_uri         text,
  invitee_uri       text,
  reschedule_url    text,
  cancel_url        text,
  error             text,
  created_at        timestamptz not null default now()
);
create unique index if not exists calendly_bookings_msg_uidx on public.calendly_bookings (inbox_message_id);
create index if not exists calendly_bookings_user_to_idx on public.calendly_bookings (user_id, to_email, created_at desc);
alter table public.calendly_bookings enable row level security;
drop policy if exists "calendly_bookings_own_read" on public.calendly_bookings;
create policy "calendly_bookings_own_read" on public.calendly_bookings for select to authenticated using (user_id = auth.uid());

-- Lo que ve la interfaz (nunca el token).
create or replace function public.my_calendly()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object(
      'connected', true, 'email', c.calendly_email, 'name', c.calendly_name, 'timezone', c.timezone,
      'event_type_uri', c.event_type_uri, 'event_type_name', c.event_type_name, 'auto_book', c.auto_book)
    from public.calendly_connections c where c.user_id = auth.uid()
  ), jsonb_build_object('connected', false));
$$;
revoke all on function public.my_calendly() from public, anon;
grant execute on function public.my_calendly() to authenticated;

-- Modo automático: cada 5 minutos (mismo patrón que el resto de crons: URL y secreto del job de recordatorios).
select cron.unschedule('calendly-auto') where exists (select 1 from cron.job where jobname = 'calendly-auto');
select cron.schedule('calendly-auto', '*/5 * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/calendly')
   from cron.job where jobname = 'send-reminders-every-5-min'));

notify pgrst, 'reload schema';
