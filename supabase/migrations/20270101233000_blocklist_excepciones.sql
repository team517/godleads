-- Excepciones a la lista de no contactar (01-01-2027): «gmail.com bloqueado, pero a ESTE sí».
-- Sólo saltan un bloqueo de DOMINIO entero. Un correo bloqueado uno a uno (se dio de baja, o lo bloqueaste tú)
-- sigue bloqueado siempre. Tabla aparte: quien lee `blocklist` trata cualquier fila que no sea de dominio como
-- un correo bloqueado, así que una fila «permitir» ahí bloquearía justo a quien queremos dejar pasar.
create table if not exists public.blocklist_excepciones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  created_at timestamptz not null default now(),
  unique (user_id, email)
);
alter table public.blocklist_excepciones enable row level security;
drop policy if exists "excepciones: owner select" on public.blocklist_excepciones;
create policy "excepciones: owner select" on public.blocklist_excepciones for select to authenticated using (user_id = auth.uid());
drop policy if exists "excepciones: owner delete" on public.blocklist_excepciones;
create policy "excepciones: owner delete" on public.blocklist_excepciones for delete to authenticated using (user_id = auth.uid());
grant select, delete on public.blocklist_excepciones to authenticated;
grant all on public.blocklist_excepciones to service_role;
notify pgrst, 'reload schema';
