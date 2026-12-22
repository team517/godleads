-- Reservas propias (22-12-2026): Portal › Reuniones (solo admins) y la página pública /reunion.
--   booking_members    quién atiende: el dueño y sus trabajadores (no hace falta que tengan cuenta)
--   booking_calendars  los Google Calendar de cada persona: puede tener varios, de varias cuentas
--   booking_links      cada enlace: por turnos, uno a uno, según respuestas, todo el equipo o en grupo
--   bookings           lo reservado, con quién y en qué calendario
-- Todo se escribe desde la función `booking` con service_role. El navegador de un admin solo puede LEER lo
-- suyo; quien reserva y los trabajadores no entran nunca en estas tablas.

create table if not exists public.booking_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  photo text check (photo is null or length(photo) < 120000),
  is_owner boolean not null default false,
  removed boolean not null default false,
  position integer not null default 0,
  -- Horario propio; sin él, vale el de cada enlace.
  week jsonb,
  timezone text,
  -- Enlace para que conecte su calendario sin tener cuenta.
  invite_token uuid unique,
  invite_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists booking_members_owner_idx on public.booking_members (user_id) where is_owner;
create index if not exists booking_members_user_idx on public.booking_members (user_id, position);

create table if not exists public.booking_calendars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  member_id uuid not null references public.booking_members(id) on delete cascade,
  -- Cuenta de Unipile y calendario de Google dentro de ella.
  account_id text not null,
  account_email text,
  calendar_id text not null,
  name text not null default '',
  timezone text,
  writable boolean not null default true,
  -- Lo que haya aquí ocupa a esta persona.
  check_busy boolean not null default true,
  -- Aquí se crean sus reuniones (uno por persona).
  is_target boolean not null default false,
  last_error text,
  created_at timestamptz not null default now(),
  unique (account_id, calendar_id)
);
create unique index if not exists booking_calendars_target_idx on public.booking_calendars (member_id) where is_target;
create index if not exists booking_calendars_user_idx on public.booking_calendars (user_id, member_id);

create table if not exists public.booking_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  type text not null check (type in ('turnos', 'uno', 'resp', 'equipo', 'grupo')),
  is_main boolean not null default false,
  active boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Un solo enlace sale en /reunion, sin nada más.
create unique index if not exists booking_links_main_idx on public.booking_links (is_main) where is_main;
create index if not exists booking_links_user_idx on public.booking_links (user_id, created_at);

-- Lo ocupado en Google, guardado un momento para que abrir la página no llame a Google cada vez.
create table if not exists public.booking_busy_cache (
  member_id uuid primary key references public.booking_members(id) on delete cascade,
  busy jsonb not null default '[]'::jsonb,
  days integer not null default 0,
  at timestamptz not null default now()
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  link_id uuid references public.booking_links(id) on delete set null,
  member_id uuid references public.booking_members(id) on delete set null,
  -- A quién ocupa: a quien la atiende o, con «todo el equipo», a todos.
  member_ids uuid[] not null default '{}',
  link_type text not null default 'uno',
  title text not null default '',
  place text not null default 'meet',
  manage_token uuid not null unique default gen_random_uuid(),
  name text not null,
  email text not null check (email = lower(email)),
  company text,
  phone text,
  notes text,
  answers jsonb not null default '[]'::jsonb,
  timezone text not null,
  lang text not null default 'es' check (lang in ('es', 'en')),
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  -- review = espera a que el dueño decida (la hora queda apartada).
  status text not null default 'pending' check (status in ('pending', 'review', 'confirmed', 'cancelled', 'failed')),
  cancelled_by text check (cancelled_by in ('guest', 'host')),
  moves integer not null default 0,
  account_id text,
  calendar_id text,
  event_id text,
  event_uid text,
  meeting_url text,
  partstat text not null default 'NEEDS-ACTION',
  -- Pulsó «Sí, allí estaré» en el recordatorio.
  confirmed_at timestamptz,
  outcome text check (outcome in ('show', 'no_show')),
  outcome_at timestamptz,
  follow_state jsonb not null default '{}'::jsonb,
  sending_at timestamptz,
  follow_error text,
  follow_error_at timestamptz,
  ip_hash text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bookings_user_start_idx on public.bookings (user_id, start_at desc);
create index if not exists bookings_member_start_idx on public.bookings (member_id, start_at);
create index if not exists bookings_member_ids_idx on public.bookings using gin (member_ids);
create index if not exists bookings_link_start_idx on public.bookings (link_id, start_at);
create index if not exists bookings_email_idx on public.bookings (user_id, email);
create index if not exists bookings_ip_idx on public.bookings (ip_hash, created_at desc);

-- Hueco apartado mientras se crea el evento: dos personas no pueden coger la misma hora de la misma persona.
create table if not exists public.booking_holds (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.booking_members(id) on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null,
  expires_at timestamptz not null default now() + interval '3 minutes'
);
create index if not exists booking_holds_member_idx on public.booking_holds (member_id, start_at);

create or replace function public.booking_hold(p_member uuid, p_start timestamptz, p_end timestamptz, p_buffer_min integer default 0)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  -- Una petición detrás de otra por persona, hasta el final de la transacción.
  perform pg_advisory_xact_lock(hashtextextended('booking:' || p_member::text, 0));
  delete from public.booking_holds where member_id = p_member and expires_at < now();
  if exists (
    select 1 from public.booking_holds h
    where h.member_id = p_member
      and h.start_at < p_end + make_interval(mins => greatest(p_buffer_min, 0))
      and h.end_at > p_start - make_interval(mins => greatest(p_buffer_min, 0))
  ) then return null; end if;
  insert into public.booking_holds (member_id, start_at, end_at) values (p_member, p_start, p_end) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.booking_hold(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.booking_hold(uuid, timestamptz, timestamptz, integer) to service_role;

-- Seguimiento: la zona de quien reservó, y si la reunión es de una reserva (esa la pone al día la función
-- `booking`, que sabe en qué calendario de qué persona está; el repaso de Seguimiento no la da por cancelada).
alter table public.gcal_meetings add column if not exists attendee_timezone text;
alter table public.gcal_meetings add column if not exists booking_id uuid references public.bookings(id) on delete set null;

alter table public.booking_members enable row level security;
alter table public.booking_calendars enable row level security;
alter table public.booking_links enable row level security;
alter table public.booking_busy_cache enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_holds enable row level security;
revoke all on public.booking_members, public.booking_calendars, public.booking_links, public.booking_busy_cache, public.bookings, public.booking_holds from anon, authenticated;
grant all on public.booking_members, public.booking_calendars, public.booking_links, public.booking_busy_cache, public.bookings, public.booking_holds to service_role;
grant select on public.bookings to authenticated;
drop policy if exists "bookings_select_admin" on public.bookings;
create policy "bookings_select_admin" on public.bookings for select to authenticated
  using (user_id = auth.uid() and public.has_role(auth.uid(), 'admin'));

-- Repaso cada 5 minutos: pone al día lo que se mueve en Google y manda el seguimiento de cada enlace
-- (mismo patrón que el resto de crons: URL y secreto del job de recordatorios).
select cron.unschedule('booking-followup') where exists (select 1 from cron.job where jobname = 'booking-followup');
select cron.schedule('booking-followup', '*/5 * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/booking')
   from cron.job where jobname = 'send-reminders-every-5-min'));

notify pgrst, 'reload schema';
