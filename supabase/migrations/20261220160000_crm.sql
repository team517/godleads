-- CRM (20-12-2026): los interesados de las campañas y los clientes del usuario en un embudo
-- (Interesado → Reunión → Propuesta → Negociación → Cliente, o Perdido), con su actividad
-- (llamadas, notas, reuniones…) y el ticket medio para calcular cuánto hay en juego.
-- Todo interesado que entra en Unibox pasa solo al CRM (disparador en inbox_messages).

create table if not exists public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  email text not null check (email = lower(email) and position('@' in email) > 1),
  name text,
  company text,
  title text,
  phone text,
  linkedin text,
  website text,
  city text,
  stage text not null default 'interesado'
    check (stage in ('interesado', 'reunion', 'propuesta', 'negociacion', 'cliente', 'perdido')),
  source text not null default 'manual'
    check (source in ('campana', 'linkedin', 'importado', 'manual', 'unibox')),
  source_label text,
  campaign_id uuid,
  lead_id uuid,
  value numeric(12, 2) check (value is null or value >= 0),
  next_step text,
  next_step_at timestamptz,
  won_at timestamptz,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, email)
);
create index if not exists crm_contacts_user_stage_idx on public.crm_contacts (user_id, stage);

create table if not exists public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  contact_id uuid not null references public.crm_contacts(id) on delete cascade,
  kind text not null
    check (kind in ('nota', 'llamada', 'no_contesta', 'email', 'reunion', 'etapa', 'follow_up', 'respuesta', 'importado', 'tarea')),
  text text,
  at timestamptz not null default now(),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists crm_activities_contact_idx on public.crm_activities (contact_id, at desc);
create index if not exists crm_activities_user_idx on public.crm_activities (user_id, at desc);

create table if not exists public.crm_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  ticket_medio numeric(12, 2) not null default 0 check (ticket_medio >= 0),
  auto_interesados boolean not null default true,
  updated_at timestamptz not null default now()
);

-- updated_at y won_at al día
create or replace function public.crm_contacts_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  -- Ganado = cuando pasa a Cliente. Los clientes importados ya lo eran: no cuentan como ganados este mes.
  if new.stage = 'cliente' and new.won_at is null
     and ((tg_op = 'INSERT' and new.source <> 'importado') or (tg_op = 'UPDATE' and old.stage is distinct from 'cliente')) then
    new.won_at := now();
  end if;
  if new.stage <> 'cliente' then new.won_at := null; end if;
  return new;
end $$;
drop trigger if exists crm_contacts_touch on public.crm_contacts;
create trigger crm_contacts_touch before insert or update on public.crm_contacts
  for each row execute function public.crm_contacts_touch();

-- RLS: cada usuario ve y toca solo lo suyo
alter table public.crm_contacts enable row level security;
alter table public.crm_activities enable row level security;
alter table public.crm_settings enable row level security;

drop policy if exists "crm_contacts_select_own" on public.crm_contacts;
create policy "crm_contacts_select_own" on public.crm_contacts
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "crm_contacts_insert_own" on public.crm_contacts;
create policy "crm_contacts_insert_own" on public.crm_contacts
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "crm_contacts_update_own" on public.crm_contacts;
create policy "crm_contacts_update_own" on public.crm_contacts
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "crm_contacts_delete_own" on public.crm_contacts;
create policy "crm_contacts_delete_own" on public.crm_contacts
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists "crm_activities_select_own" on public.crm_activities;
create policy "crm_activities_select_own" on public.crm_activities
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "crm_activities_insert_own" on public.crm_activities;
create policy "crm_activities_insert_own" on public.crm_activities
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (select 1 from public.crm_contacts c where c.id = contact_id and c.user_id = auth.uid())
  );
drop policy if exists "crm_activities_update_own" on public.crm_activities;
create policy "crm_activities_update_own" on public.crm_activities
  for update to authenticated using (user_id = auth.uid()) with check (
    user_id = auth.uid()
    and exists (select 1 from public.crm_contacts c where c.id = contact_id and c.user_id = auth.uid())
  );
drop policy if exists "crm_activities_delete_own" on public.crm_activities;
create policy "crm_activities_delete_own" on public.crm_activities
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists "crm_settings_select_own" on public.crm_settings;
create policy "crm_settings_select_own" on public.crm_settings
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "crm_settings_insert_own" on public.crm_settings;
create policy "crm_settings_insert_own" on public.crm_settings
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "crm_settings_update_own" on public.crm_settings;
create policy "crm_settings_update_own" on public.crm_settings
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.crm_contacts from anon;
revoke all on public.crm_activities from anon;
revoke all on public.crm_settings from anon;
grant select, insert, update, delete on public.crm_contacts to authenticated;
grant select, insert, update, delete on public.crm_activities to authenticated;
grant select, insert, update on public.crm_settings to authenticated;

-- Interesado en Unibox → CRM. Lo marque la IA (push-interested) o el usuario. Nunca rompe la
-- entrada de correo: cualquier fallo se ignora y el mensaje se guarda igual.
create or replace function public.crm_add_interested() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_auto boolean;
  v_label text;
  v_id uuid;
begin
  if coalesce(new.is_sent, false) or coalesce(new.is_warmup, false) then return new; end if;
  if tg_op = 'UPDATE' and coalesce(old.labels, '{}') @> array['Interesado'] then return new; end if;
  v_email := lower(trim(coalesce(new.from_email, '')));
  if position('@' in v_email) < 2 then return new; end if;
  begin
    select s.auto_interesados into v_auto from public.crm_settings s where s.user_id = new.user_id;
    if v_auto is false then return new; end if;
    if new.campaign_id is not null then
      select c.name into v_label from public.campaigns c where c.id = new.campaign_id;
    end if;
    insert into public.crm_contacts (user_id, email, name, stage, source, source_label, campaign_id, lead_id, last_activity_at)
    values (new.user_id, v_email, nullif(trim(new.from_name), ''), 'interesado', 'campana', v_label,
            new.campaign_id, new.lead_id, coalesce(new.received_at, now()))
    on conflict (user_id, email) do update set
      stage = case when public.crm_contacts.stage = 'perdido' then 'interesado' else public.crm_contacts.stage end,
      name = coalesce(public.crm_contacts.name, excluded.name),
      campaign_id = coalesce(public.crm_contacts.campaign_id, excluded.campaign_id),
      lead_id = coalesce(public.crm_contacts.lead_id, excluded.lead_id),
      source_label = coalesce(public.crm_contacts.source_label, excluded.source_label),
      last_activity_at = greatest(public.crm_contacts.last_activity_at, excluded.last_activity_at)
    returning id into v_id;
    insert into public.crm_activities (user_id, contact_id, kind, text, at, meta)
    values (new.user_id, v_id, 'respuesta',
            left(coalesce(nullif(trim(new.body_text), ''), new.subject, ''), 600),
            coalesce(new.received_at, now()),
            jsonb_build_object('message_id', new.id, 'subject', new.subject));
  exception when others then
    raise warning 'crm_add_interested: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.crm_add_interested() from public, anon, authenticated;

drop trigger if exists crm_add_interested on public.inbox_messages;
create trigger crm_add_interested after insert or update of labels on public.inbox_messages
  for each row when (new.labels @> array['Interesado'])
  execute function public.crm_add_interested();

-- Los interesados que ya hay en Unibox entran ahora, con su última respuesta.
with latest as (
  select distinct on (m.user_id, lower(trim(m.from_email)))
    m.id, m.user_id, lower(trim(m.from_email)) as email, nullif(trim(m.from_name), '') as name,
    m.campaign_id, m.lead_id, m.received_at, m.subject, m.body_text
  from public.inbox_messages m
  where m.labels @> array['Interesado']
    and not coalesce(m.is_sent, false) and not coalesce(m.is_warmup, false)
    and position('@' in lower(trim(coalesce(m.from_email, '')))) > 1
    and exists (select 1 from auth.users u where u.id = m.user_id)
  order by m.user_id, lower(trim(m.from_email)), m.received_at desc nulls last
), ins as (
  insert into public.crm_contacts (user_id, email, name, stage, source, source_label, campaign_id, lead_id, last_activity_at, created_at)
  select l.user_id, l.email, l.name, 'interesado', 'campana', c.name, l.campaign_id, l.lead_id,
         coalesce(l.received_at, now()), coalesce(l.received_at, now())
  from latest l left join public.campaigns c on c.id = l.campaign_id
  on conflict (user_id, email) do nothing
  returning id, user_id, email
)
insert into public.crm_activities (user_id, contact_id, kind, text, at, meta)
select i.user_id, i.id, 'respuesta', left(coalesce(nullif(trim(l.body_text), ''), l.subject, ''), 600),
       coalesce(l.received_at, now()), jsonb_build_object('message_id', l.id, 'subject', l.subject)
from ins i join latest l on l.user_id = i.user_id and l.email = i.email;

notify pgrst, 'reload schema';
