-- Restablecer la contraseña (18-12-2026). Igual que la verificación del alta: el correo lo manda team@
-- con un botón a www.funnyleads.com/restablecer?t=… (no el de Supabase, que Gmail marca como peligroso).
-- Sólo se guarda la huella SHA-256 del token; un enlace vale una vez y caduca en 1 hora.
create table if not exists public.password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_password_resets_user on public.password_resets (user_id, created_at desc);
alter table public.password_resets enable row level security;
-- Sin políticas: sólo el service role (función signup-flow) la toca.
