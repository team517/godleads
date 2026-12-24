-- Carpetas de campañas (24-12-2026): agrupar campañas en la lista y ver sus cifras sumadas.
-- Tabla aparte para «qué campaña va en qué carpeta»: no se toca `campaigns` ni el motor de envío.
-- Una campaña está como mucho en una carpeta (campaign_id es la clave).

create table if not exists public.campaign_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  color text not null default '#1D33FD' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now()
);
create index if not exists campaign_folders_user_idx on public.campaign_folders (user_id);

create table if not exists public.campaign_folder_items (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  folder_id uuid not null references public.campaign_folders(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade
);
create index if not exists campaign_folder_items_folder_idx on public.campaign_folder_items (folder_id);
create index if not exists campaign_folder_items_user_idx on public.campaign_folder_items (user_id);

-- RLS: cada usuario ve y toca sólo lo suyo; la campaña y la carpeta tienen que ser suyas.
alter table public.campaign_folders enable row level security;
alter table public.campaign_folder_items enable row level security;

drop policy if exists "campaign_folders_own" on public.campaign_folders;
create policy "campaign_folders_own" on public.campaign_folders
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "campaign_folder_items_own" on public.campaign_folder_items;
create policy "campaign_folder_items_own" on public.campaign_folder_items
  for all to authenticated using (user_id = auth.uid()) with check (
    user_id = auth.uid()
    and exists (select 1 from public.campaigns c where c.id = campaign_id and c.user_id = auth.uid())
    and exists (select 1 from public.campaign_folders f where f.id = folder_id and f.user_id = auth.uid())
  );

revoke all on public.campaign_folders from anon;
revoke all on public.campaign_folder_items from anon;
grant select, insert, update, delete on public.campaign_folders to authenticated;
grant select, insert, update, delete on public.campaign_folder_items to authenticated;

notify pgrst, 'reload schema';
