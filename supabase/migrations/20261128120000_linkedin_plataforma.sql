-- LinkedIn como pestaña de Funnyleads (28-11-2026, segunda parte).
--
-- Antes cada usuario pegaba su propia clave de Unipile. Ahora Unipile va por debajo: la plataforma
-- tiene UNA clave (la pone el administrador una vez) y cada usuario sólo pulsa "Conectar LinkedIn",
-- inicia sesión en LinkedIn en la página segura y vuelve con su cuenta conectada.
--
-- linkedin_platform: la clave y el secreto del endpoint de avisos (una sola fila).
-- linkedin_link_requests: un vale de un solo uso por cada "Conectar": Unipile lo devuelve (state) al
--   volver y en el aviso account.add, y así la cuenta queda ligada a quien la pidió y a nadie más.
-- Ninguna de las dos se puede leer desde el navegador (sin políticas ni permisos).

drop table if exists public.linkedin_settings;

create table if not exists public.linkedin_platform (
  id boolean primary key default true,
  api_key text not null,
  webhook_id text,
  webhook_secret text,
  validated_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint linkedin_platform_single_row check (id)
);
alter table public.linkedin_platform enable row level security;
revoke all on public.linkedin_platform from anon, authenticated;

create table if not exists public.linkedin_link_requests (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  reconnect_account_id uuid references public.linkedin_accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists linkedin_link_requests_user_idx on public.linkedin_link_requests (user_id, created_at desc);
alter table public.linkedin_link_requests enable row level security;
revoke all on public.linkedin_link_requests from anon, authenticated;
