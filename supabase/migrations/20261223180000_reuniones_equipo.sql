-- Reuniones del equipo (23-12-2026): las que crea a mano el dueño o un compañero en su Google Calendar, y las
-- que otros les agendan. Las pone al día la función `booking` cada 5 minutos leyendo los calendarios del equipo.
-- Aparte de gcal_meetings a propósito: esas llevan seguimiento por correo y estas solo se enseñan.
create table if not exists public.booking_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- La reunión en Google; si se repite, cada fecha es una.
  event_key text not null,
  event_uid text not null,
  -- Quién la atiende (primero, quien la organiza).
  member_ids uuid[] not null default '{}',
  -- La persona de fuera. Sin ella es una reunión del equipo.
  guest_email text,
  guest_name text,
  guests text[] not null default '{}',
  summary text,
  start_at timestamptz not null,
  end_at timestamptz,
  partstat text not null default 'NEEDS-ACTION',
  event_status text not null default 'confirmed' check (event_status in ('confirmed', 'cancelled')),
  meeting_url text,
  outcome text check (outcome in ('show', 'no_show')),
  outcome_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, event_key)
);
create index if not exists booking_events_user_start_idx on public.booking_events (user_id, start_at);
alter table public.booking_events enable row level security;
revoke all on public.booking_events from anon, authenticated;
grant all on public.booking_events to service_role;
grant select on public.booking_events to authenticated;
drop policy if exists "booking_events_select_admin" on public.booking_events;
create policy "booking_events_select_admin" on public.booking_events for select to authenticated
  using (user_id = auth.uid() and public.has_role(auth.uid(), 'admin'));
notify pgrst, 'reload schema';
