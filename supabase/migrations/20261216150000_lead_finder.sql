-- Buscador de contactos (16-12-2026) sobre la búsqueda de leads de Instantly (SuperSearch).
-- Solo buscar y ver: sin correos, sin exportar. Lo ve quien tenga el interruptor (lo pone un
-- admin) y los admins. El servidor limita cuántas búsquedas hace cada cuenta y guarda en caché
-- los resultados para no repetir llamadas a Instantly.

alter table public.profiles add column if not exists lead_finder_enabled boolean not null default false;

-- El interruptor solo lo cambia el servidor (función admin-users), nunca el propio usuario.
create or replace function public.protect_lead_finder_enabled() returns trigger
language plpgsql as $$
begin
  if new.lead_finder_enabled is distinct from old.lead_finder_enabled and current_user in ('authenticated', 'anon') then
    raise exception 'lead_finder_enabled solo lo cambia un administrador' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protect_lead_finder_enabled on public.profiles;
create trigger trg_protect_lead_finder_enabled before update on public.profiles
  for each row execute function public.protect_lead_finder_enabled();

-- Registro de búsquedas: para el límite por hora/día y para ver quién usa el buscador.
create table if not exists public.lead_finder_searches (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  filters_hash text not null,
  filters jsonb not null default '{}'::jsonb,
  results int not null default 0,
  total int not null default 0,
  cached boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_lead_finder_searches_user_time on public.lead_finder_searches (user_id, created_at desc);
alter table public.lead_finder_searches enable row level security;
-- Sin políticas: solo el servidor (service role) lee y escribe.

-- Caché de respuestas de Instantly por filtros (24 h).
create table if not exists public.lead_finder_cache (
  filters_hash text primary key,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.lead_finder_cache enable row level security;
