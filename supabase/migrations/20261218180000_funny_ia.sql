-- Funny IA (18-12-2026): la sección de IA del portal. Chats guardados, acciones que la IA propone
-- (crear campañas, subir leads, cambiar opciones…) y que se aplican al confirmar o solas con
-- «Acceso total», ajustes/conocimiento del negocio y los archivos de leads que se le suben.
-- Todo es de cada usuario (RLS). Los mensajes y las acciones los escribe la función funny-ai.

create table if not exists public.ai_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Nuevo chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_ai_chats_user on public.ai_chats (user_id, updated_at desc);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.ai_chats(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content text not null default '',
  -- Para el modelo: llamadas a herramientas del asistente y el id de la respuesta de la herramienta.
  tool_calls jsonb,
  tool_call_id text,
  -- Para la pantalla: tarjetas (métricas, acciones) y adjuntos (archivo de leads).
  cards jsonb,
  attachment jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_ai_messages_chat on public.ai_messages (chat_id, created_at);

create table if not exists public.ai_actions (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.ai_chats(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'applied', 'rejected', 'failed')),
  auto boolean not null default false,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists idx_ai_actions_chat on public.ai_actions (chat_id, created_at);

create table if not exists public.ai_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- confirm = la IA propone y tú aplicas; full = aplica sola (lanzar campañas siempre se confirma).
  autonomy text not null default 'confirm' check (autonomy in ('confirm', 'full')),
  business text not null default '',
  audience text not null default '',
  offer text not null default '',
  tone text not null default '',
  signature text not null default '',
  booking_url text not null default '',
  knowledge text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  columns text[] not null default '{}',
  row_count int not null default 0,
  rows jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint ai_files_rows_max check (jsonb_array_length(rows) <= 20000)
);
create index if not exists idx_ai_files_user on public.ai_files (user_id, created_at desc);

alter table public.ai_chats enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_actions enable row level security;
alter table public.ai_settings enable row level security;
alter table public.ai_files enable row level security;

-- Chats: ver, renombrar y borrar los tuyos (los crea la función).
drop policy if exists ai_chats_own_select on public.ai_chats;
create policy ai_chats_own_select on public.ai_chats for select to authenticated using (user_id = auth.uid());
drop policy if exists ai_chats_own_update on public.ai_chats;
create policy ai_chats_own_update on public.ai_chats for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists ai_chats_own_delete on public.ai_chats;
create policy ai_chats_own_delete on public.ai_chats for delete to authenticated using (user_id = auth.uid());

-- Mensajes y acciones: sólo leer los tuyos (los escribe la función, que comprueba el dueño).
drop policy if exists ai_messages_own_select on public.ai_messages;
create policy ai_messages_own_select on public.ai_messages for select to authenticated using (user_id = auth.uid());
drop policy if exists ai_actions_own_select on public.ai_actions;
create policy ai_actions_own_select on public.ai_actions for select to authenticated using (user_id = auth.uid());

-- Ajustes: los tuyos, leer y guardar.
drop policy if exists ai_settings_own_all on public.ai_settings;
create policy ai_settings_own_all on public.ai_settings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Archivos de leads: subir, ver y borrar los tuyos.
drop policy if exists ai_files_own_select on public.ai_files;
create policy ai_files_own_select on public.ai_files for select to authenticated using (user_id = auth.uid());
drop policy if exists ai_files_own_insert on public.ai_files;
create policy ai_files_own_insert on public.ai_files for insert to authenticated with check (user_id = auth.uid());
drop policy if exists ai_files_own_delete on public.ai_files;
create policy ai_files_own_delete on public.ai_files for delete to authenticated using (user_id = auth.uid());
