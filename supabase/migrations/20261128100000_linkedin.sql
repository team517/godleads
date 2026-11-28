-- LinkedIn (28-11-2026): campañas de LinkedIn sobre Unipile.
--
-- La clave de Unipile la pone el propio usuario en el apartado /linkedin: la función linkedin-api
-- la comprueba contra Unipile y la guarda aquí. Nadie la puede leer desde el navegador (la tabla no
-- tiene políticas): sólo las funciones del servidor, con la clave de servicio.
--
-- Una campaña es una secuencia de pasos (visitar perfil, invitación con nota, mensajes) que el
-- motor linkedin-engine ejecuta despacio, en horario laboral y con topes diarios por cuenta. Si el
-- contacto contesta, su secuencia se para.

create table if not exists public.linkedin_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dsn text not null,
  api_key text not null,
  webhook_secret text not null default encode(gen_random_bytes(24), 'hex'),
  webhook_ids text[] not null default '{}',
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.linkedin_settings enable row level security;
revoke all on public.linkedin_settings from anon, authenticated;

create table if not exists public.linkedin_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  unipile_account_id text not null,
  name text,
  username text,
  own_provider_id text,
  picture_url text,
  status text not null default 'ok',
  daily_invites int not null default 15,
  daily_messages int not null default 40,
  daily_visits int not null default 40,
  send_start_hour int not null default 9,
  send_end_hour int not null default 18,
  timezone text not null default 'Europe/Madrid',
  send_days int[] not null default '{1,2,3,4,5}',
  paused_until timestamptz,
  pause_reason text,
  next_action_at timestamptz not null default now(),
  last_action_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, unipile_account_id),
  constraint linkedin_accounts_limits_chk check (
    daily_invites between 1 and 80 and daily_messages between 1 and 100 and daily_visits between 0 and 100
    and send_start_hour between 0 and 23 and send_end_hour between 1 and 24 and send_end_hour > send_start_hour
  )
);
alter table public.linkedin_accounts enable row level security;
drop policy if exists "li_accounts_select_own" on public.linkedin_accounts;
create policy "li_accounts_select_own" on public.linkedin_accounts for select to authenticated using (user_id = auth.uid());
drop policy if exists "li_accounts_update_own" on public.linkedin_accounts;
create policy "li_accounts_update_own" on public.linkedin_accounts for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.linkedin_accounts from anon, authenticated;
grant select, update (daily_invites, daily_messages, daily_visits, send_start_hour, send_end_hour, timezone, send_days, updated_at)
  on public.linkedin_accounts to authenticated;

create table if not exists public.linkedin_campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.linkedin_accounts(id) on delete set null,
  name text not null,
  status text not null default 'draft',
  withdraw_after_days int not null default 21,
  launched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint linkedin_campaigns_status_chk check (status in ('draft', 'active', 'paused', 'completed')),
  constraint linkedin_campaigns_name_chk check (char_length(btrim(name)) between 1 and 120),
  constraint linkedin_campaigns_withdraw_chk check (withdraw_after_days between 7 and 60)
);
alter table public.linkedin_campaigns enable row level security;
drop policy if exists "li_campaigns_own" on public.linkedin_campaigns;
create policy "li_campaigns_own" on public.linkedin_campaigns for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and (account_id is null or exists (select 1 from public.linkedin_accounts a where a.id = account_id and a.user_id = auth.uid())));
revoke all on public.linkedin_campaigns from anon, authenticated;
grant select, insert, update, delete on public.linkedin_campaigns to authenticated;

create table if not exists public.linkedin_steps (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.linkedin_campaigns(id) on delete cascade,
  step_order int not null,
  kind text not null,
  delay_days int not null default 0,
  body text not null default '',
  created_at timestamptz not null default now(),
  constraint linkedin_steps_kind_chk check (kind in ('visit', 'invite', 'message')),
  constraint linkedin_steps_delay_chk check (delay_days between 0 and 60),
  constraint linkedin_steps_body_chk check (char_length(body) <= 8000)
);
create index if not exists linkedin_steps_campaign_idx on public.linkedin_steps (campaign_id, step_order);
alter table public.linkedin_steps enable row level security;
drop policy if exists "li_steps_own" on public.linkedin_steps;
create policy "li_steps_own" on public.linkedin_steps for all to authenticated
  using (exists (select 1 from public.linkedin_campaigns c where c.id = campaign_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.linkedin_campaigns c where c.id = campaign_id and c.user_id = auth.uid()));
revoke all on public.linkedin_steps from anon, authenticated;
grant select, insert, update, delete on public.linkedin_steps to authenticated;

create table if not exists public.linkedin_leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.linkedin_campaigns(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  public_identifier text not null,
  linkedin_url text not null,
  first_name text,
  last_name text,
  company_name text,
  title text,
  provider_id text,
  picture_url text,
  status text not null default 'pending',
  current_step int not null default 0,
  next_action_at timestamptz not null default now(),
  invited_at timestamptz,
  connected_at timestamptz,
  replied_at timestamptz,
  last_action_at timestamptz,
  chat_id text,
  invitation_id text,
  last_error text,
  created_at timestamptz not null default now(),
  unique (campaign_id, public_identifier),
  constraint linkedin_leads_status_chk check (status in ('pending', 'active', 'invited', 'connected', 'replied', 'finished', 'not_accepted', 'failed', 'skipped'))
);
create index if not exists linkedin_leads_due_idx on public.linkedin_leads (campaign_id, next_action_at) where status in ('pending', 'active', 'invited', 'connected');
create index if not exists linkedin_leads_provider_idx on public.linkedin_leads (user_id, provider_id);
alter table public.linkedin_leads enable row level security;
drop policy if exists "li_leads_select_own" on public.linkedin_leads;
create policy "li_leads_select_own" on public.linkedin_leads for select to authenticated using (user_id = auth.uid());
drop policy if exists "li_leads_delete_own" on public.linkedin_leads;
create policy "li_leads_delete_own" on public.linkedin_leads for delete to authenticated using (user_id = auth.uid());
-- Saltar un contacto a mano desde la pantalla.
drop policy if exists "li_leads_update_own" on public.linkedin_leads;
create policy "li_leads_update_own" on public.linkedin_leads for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.linkedin_leads from anon, authenticated;
grant select, delete on public.linkedin_leads to authenticated;
grant update (status) on public.linkedin_leads to authenticated;

-- Lo que se ha hecho y lo que ha contestado cada contacto: para los topes del día y para el hilo.
create table if not exists public.linkedin_activity (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.linkedin_accounts(id) on delete cascade,
  campaign_id uuid references public.linkedin_campaigns(id) on delete cascade,
  lead_id uuid references public.linkedin_leads(id) on delete cascade,
  kind text not null,
  ok boolean not null default true,
  text text,
  error text,
  unipile_message_id text,
  created_at timestamptz not null default now(),
  constraint linkedin_activity_kind_chk check (kind in ('visit', 'check', 'invite', 'message', 'accepted', 'reply', 'withdraw'))
);
create index if not exists linkedin_activity_account_day_idx on public.linkedin_activity (account_id, created_at);
create index if not exists linkedin_activity_lead_idx on public.linkedin_activity (lead_id, created_at);
create unique index if not exists linkedin_activity_msg_uidx on public.linkedin_activity (unipile_message_id);
alter table public.linkedin_activity enable row level security;
drop policy if exists "li_activity_select_own" on public.linkedin_activity;
create policy "li_activity_select_own" on public.linkedin_activity for select to authenticated using (user_id = auth.uid());
revoke all on public.linkedin_activity from anon, authenticated;
grant select on public.linkedin_activity to authenticated;

-- Listas de leads del usuario que traen enlace de perfil de LinkedIn (para importarlas a una campaña).
create or replace function public.linkedin_lead_lists(p_user uuid)
returns table (id uuid, name text, total bigint, with_url bigint)
language sql stable security definer set search_path = public as $$
  select l.id, l.name, count(ld.id),
         count(ld.id) filter (where coalesce(ld.custom_fields->>'linkedin_url', '') ~* 'linkedin\.com/in/')
  from public.lead_lists l
  left join public.leads ld on ld.list_id = l.id
  where l.user_id = p_user
  group by l.id, l.name
  having count(ld.id) filter (where coalesce(ld.custom_fields->>'linkedin_url', '') ~* 'linkedin\.com/in/') > 0
  order by 4 desc;
$$;
revoke all on function public.linkedin_lead_lists(uuid) from public, anon, authenticated;
grant execute on function public.linkedin_lead_lists(uuid) to service_role;

-- Números de cada campaña para la pantalla (con los permisos del propio usuario).
create or replace function public.linkedin_campaign_stats()
returns table (campaign_id uuid, total bigint, queued bigint, invited bigint, accepted bigint, replied bigint,
               finished bigint, not_accepted bigint, failed bigint, invites_sent bigint, messages_sent bigint)
language sql stable security invoker set search_path = public as $$
  select c.id,
         count(l.id),
         count(l.id) filter (where l.status in ('pending', 'active')),
         count(l.id) filter (where l.invited_at is not null),
         count(l.id) filter (where l.connected_at is not null),
         count(l.id) filter (where l.status = 'replied'),
         count(l.id) filter (where l.status = 'finished'),
         count(l.id) filter (where l.status = 'not_accepted'),
         count(l.id) filter (where l.status in ('failed', 'skipped')),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'invite' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'message' and a.ok)
  from public.linkedin_campaigns c
  left join public.linkedin_leads l on l.campaign_id = c.id
  where c.user_id = auth.uid()
  group by c.id;
$$;
revoke all on function public.linkedin_campaign_stats() from public, anon;
grant execute on function public.linkedin_campaign_stats() to authenticated;

-- El motor: cada 2 minutos. Mismo comando (y secreto) que el de recordatorios, cambiando la función.
select cron.unschedule('linkedin-engine') where exists (select 1 from cron.job where jobname = 'linkedin-engine');
select cron.schedule('linkedin-engine', '*/2 * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/linkedin-engine')
   from cron.job where jobname = 'send-reminders-every-5-min'));
