-- Funny IA · diseño «cuentas y funny ia» (18-12-2026): Personalizar Funny (tu negocio, tono,
-- fuentes, memoria), piloto automático con condiciones aceptadas, «Pensado durante N s», votos y
-- regenerar respuestas.

-- Tu negocio y tono.
alter table public.ai_settings add column if not exists company text not null default '';
alter table public.ai_settings add column if not exists website text not null default '';
alter table public.ai_settings add column if not exists roles text[] not null default '{}';
alter table public.ai_settings add column if not exists sectors text[] not null default '{}';
alter table public.ai_settings add column if not exists locations text[] not null default '{}';
alter table public.ai_settings add column if not exists tone_style text not null default 'cercano';
alter table public.ai_settings add column if not exists instructions text not null default '';
-- Cuándo aceptó el usuario las 3 condiciones de envío para que el piloto automático pueda lanzar.
alter table public.ai_settings add column if not exists autopilot_terms_at timestamptz;
do $$ begin
  alter table public.ai_settings add constraint ai_settings_tone_style_chk check (tone_style in ('cercano', 'profesional', 'directo', 'divertido'));
exception when duplicate_object then null; end $$;

-- Mensajes: tiempo y pasos del razonamiento, voto (1 / -1) y ocultos al regenerar.
alter table public.ai_messages add column if not exists meta jsonb;
alter table public.ai_messages add column if not exists feedback smallint check (feedback in (-1, 1));
alter table public.ai_messages add column if not exists hidden boolean not null default false;

-- Fuentes: webs y documentos que Funny ha leído para entender el negocio.
create table if not exists public.ai_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('web', 'file', 'note')),
  name text not null,
  detail text not null default '',
  content text not null default '' check (length(content) <= 60000),
  created_at timestamptz not null default now()
);
create index if not exists idx_ai_sources_user on public.ai_sources (user_id, created_at);
alter table public.ai_sources enable row level security;
drop policy if exists ai_sources_own_select on public.ai_sources;
create policy ai_sources_own_select on public.ai_sources for select to authenticated using (user_id = auth.uid());
drop policy if exists ai_sources_own_insert on public.ai_sources;
create policy ai_sources_own_insert on public.ai_sources for insert to authenticated with check (user_id = auth.uid());
drop policy if exists ai_sources_own_delete on public.ai_sources;
create policy ai_sources_own_delete on public.ai_sources for delete to authenticated using (user_id = auth.uid());

-- Memoria: lo que Funny aprende (o lo que le pides que recuerde). Se puede borrar.
create table if not exists public.ai_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null check (length(text) between 1 and 300),
  origin text not null default 'funny' check (origin in ('funny', 'user')),
  created_at timestamptz not null default now()
);
create index if not exists idx_ai_memories_user on public.ai_memories (user_id, created_at desc);
alter table public.ai_memories enable row level security;
drop policy if exists ai_memories_own_select on public.ai_memories;
create policy ai_memories_own_select on public.ai_memories for select to authenticated using (user_id = auth.uid());
drop policy if exists ai_memories_own_delete on public.ai_memories;
create policy ai_memories_own_delete on public.ai_memories for delete to authenticated using (user_id = auth.uid());
