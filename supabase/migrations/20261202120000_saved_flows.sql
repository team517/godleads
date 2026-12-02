-- Flujos guardados (02-12-2026): el usuario guarda la secuencia de una campaña (pasos, textos y esperas)
-- y le sale en "Tus flujos guardados" al crear la siguiente campaña de ese canal.
create table if not exists public.saved_flows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('linkedin', 'whatsapp')),
  name text not null check (char_length(name) between 1 and 80),
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 30),
  created_at timestamptz not null default now()
);
create index if not exists saved_flows_user_channel on public.saved_flows (user_id, channel, created_at desc);
alter table public.saved_flows enable row level security;
drop policy if exists "saved_flows_select_own" on public.saved_flows;
create policy "saved_flows_select_own" on public.saved_flows for select to authenticated using (user_id = auth.uid());
drop policy if exists "saved_flows_insert_own" on public.saved_flows;
create policy "saved_flows_insert_own" on public.saved_flows for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "saved_flows_update_own" on public.saved_flows;
create policy "saved_flows_update_own" on public.saved_flows for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "saved_flows_delete_own" on public.saved_flows;
create policy "saved_flows_delete_own" on public.saved_flows for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.saved_flows to authenticated;
select count(*) as filas from public.saved_flows;
