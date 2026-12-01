-- Tabla interna para diagnósticos puntuales (01-12-2026): las funciones de diagnóstico escriben aquí su
-- resultado (solo estados y motivos, sin correos ni datos personales) para poder leerlo después.
-- Sin políticas: solo la service role la ve.
create table if not exists public._diag (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  kind text,
  payload jsonb
);
alter table public._diag enable row level security;
