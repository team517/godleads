-- Reservas propias (22-12-2026): Portal › Reuniones (solo admins) y la página pública /reunion.
-- Todo se escribe desde la función `booking` con service_role. El navegador de un admin solo puede LEER lo
-- suyo; quien reserva no entra nunca en estas tablas.

create table if not exists public.booking_pages (
  user_id uuid primary key references auth.users(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  is_main boolean not null default false,
  active boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Una sola página sale en /reunion.
create unique index if not exists booking_pages_main_idx on public.booking_pages (is_main) where is_main;

-- Lo ocupado en Google, guardado un momento para que abrir la página no llame a Google cada vez.
create table if not exists public.booking_busy_cache (
  user_id uuid primary key references auth.users(id) on delete cascade,
  busy jsonb not null default '[]'::jsonb,
  days integer not null default 0,
  at timestamptz not null default now()
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  manage_token uuid not null unique default gen_random_uuid(),
  name text not null,
  email text not null check (email = lower(email)),
  company text,
  phone text,
  notes text,
  timezone text not null,
  lang text not null default 'es' check (lang in ('es', 'en')),
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled', 'failed')),
  cancelled_by text check (cancelled_by in ('guest', 'host')),
  moves integer not null default 0,
  calendar_id text,
  event_id text,
  event_uid text,
  meeting_url text,
  ip_hash text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bookings_user_start_idx on public.bookings (user_id, start_at desc);
create index if not exists bookings_email_idx on public.bookings (user_id, email);
create index if not exists bookings_ip_idx on public.bookings (ip_hash, created_at desc);

-- Hueco apartado mientras se crea el evento: dos personas no pueden reservar la misma hora a la vez.
create table if not exists public.booking_holds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null,
  expires_at timestamptz not null default now() + interval '3 minutes'
);
create index if not exists booking_holds_user_idx on public.booking_holds (user_id, start_at);

create or replace function public.booking_hold(p_user uuid, p_start timestamptz, p_end timestamptz, p_buffer_min integer default 0)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  -- Una petición detrás de otra por anfitrión, hasta el final de la transacción.
  perform pg_advisory_xact_lock(hashtextextended('booking:' || p_user::text, 0));
  delete from public.booking_holds where user_id = p_user and expires_at < now();
  if exists (
    select 1 from public.booking_holds h
    where h.user_id = p_user
      and h.start_at < p_end + make_interval(mins => greatest(p_buffer_min, 0))
      and h.end_at > p_start - make_interval(mins => greatest(p_buffer_min, 0))
  ) then return null; end if;
  insert into public.booking_holds (user_id, start_at, end_at) values (p_user, p_start, p_end) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.booking_hold(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.booking_hold(uuid, timestamptz, timestamptz, integer) to service_role;

-- La zona de quien reservó: los recordatorios le dicen SU hora.
alter table public.gcal_meetings add column if not exists attendee_timezone text;

alter table public.booking_pages enable row level security;
alter table public.booking_busy_cache enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_holds enable row level security;
revoke all on public.booking_pages, public.booking_busy_cache, public.bookings, public.booking_holds from anon, authenticated;
grant select on public.booking_pages, public.bookings to authenticated;
grant all on public.booking_pages, public.booking_busy_cache, public.bookings, public.booking_holds to service_role;

drop policy if exists "booking_pages_select_admin" on public.booking_pages;
create policy "booking_pages_select_admin" on public.booking_pages for select to authenticated
  using (user_id = auth.uid() and public.has_role(auth.uid(), 'admin'));
drop policy if exists "bookings_select_admin" on public.bookings;
create policy "bookings_select_admin" on public.bookings for select to authenticated
  using (user_id = auth.uid() and public.has_role(auth.uid(), 'admin'));

notify pgrst, 'reload schema';
