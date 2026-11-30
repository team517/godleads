-- WhatsApp (30-11-2026): apartado /whatsapp como el de LinkedIn. Unipile (misma clave de la plataforma,
-- linkedin_platform) va por debajo: cada usuario conecta su WhatsApp escaneando un QR y crea campañas
-- con pasos (mensaje de WhatsApp y correo). Además, las campañas de LinkedIn pueden tener un paso de
-- WhatsApp ("si no responde por LinkedIn ni al correo, un WhatsApp").
--
-- Anti-bloqueos (WhatsApp cierra números que escriben a muchos desconocidos): pocas conversaciones
-- nuevas al día con rampa, de una en una con 4-12 min al azar entre envíos, en horario y días
-- laborables, y la secuencia se para en cuanto la persona contesta (por WhatsApp o por correo).

-- ── Cuentas ────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.whatsapp_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  unipile_account_id text not null,
  name text,
  phone text,
  own_provider_id text,
  picture_url text,
  status text not null default 'ok',
  daily_new_chats int not null default 20,
  daily_messages int not null default 60,
  send_start_hour int not null default 9,
  send_end_hour int not null default 19,
  timezone text not null default 'Europe/Madrid',
  send_days int[] not null default '{1,2,3,4,5}',
  paused_until timestamptz,
  pause_reason text,
  next_action_at timestamptz not null default now(),
  last_action_at timestamptz,
  inbox_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, unipile_account_id),
  constraint whatsapp_accounts_status_chk check (status in ('ok', 'error', 'credentials', 'deleted')),
  constraint whatsapp_accounts_limits_chk check (
    daily_new_chats between 1 and 60 and daily_messages between 1 and 200
    and send_start_hour between 0 and 23 and send_end_hour between 1 and 24 and send_end_hour > send_start_hour
  )
);
alter table public.whatsapp_accounts enable row level security;
drop policy if exists "wa_accounts_select_own" on public.whatsapp_accounts;
create policy "wa_accounts_select_own" on public.whatsapp_accounts for select to authenticated using (user_id = auth.uid());
drop policy if exists "wa_accounts_update_own" on public.whatsapp_accounts;
create policy "wa_accounts_update_own" on public.whatsapp_accounts for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.whatsapp_accounts from anon, authenticated;
grant select on public.whatsapp_accounts to authenticated;
grant update (daily_new_chats, daily_messages, send_start_hour, send_end_hour, timezone, send_days, updated_at)
  on public.whatsapp_accounts to authenticated;

-- Vale de un solo uso de "Conectar WhatsApp" (vuelve en state): la cuenta queda de quien lo pidió.
create table if not exists public.whatsapp_link_requests (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  reconnect_account_id uuid references public.whatsapp_accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
alter table public.whatsapp_link_requests enable row level security;
revoke all on public.whatsapp_link_requests from anon, authenticated;

-- ── Campañas ───────────────────────────────────────────────────────────────────────────────────
create table if not exists public.whatsapp_campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.whatsapp_accounts(id) on delete set null,
  email_account_id uuid references public.email_accounts(id) on delete set null,
  name text not null,
  status text not null default 'draft',
  launched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint whatsapp_campaigns_status_chk check (status in ('draft', 'active', 'paused', 'completed')),
  constraint whatsapp_campaigns_name_chk check (char_length(btrim(name)) between 1 and 120)
);
alter table public.whatsapp_campaigns enable row level security;
drop policy if exists "wa_campaigns_own" on public.whatsapp_campaigns;
create policy "wa_campaigns_own" on public.whatsapp_campaigns for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (account_id is null or exists (select 1 from public.whatsapp_accounts a where a.id = account_id and a.user_id = auth.uid()))
    and (email_account_id is null or exists (select 1 from public.email_accounts e where e.id = email_account_id and e.user_id = auth.uid()))
  );
revoke all on public.whatsapp_campaigns from anon, authenticated;
grant select, insert, update, delete on public.whatsapp_campaigns to authenticated;

create table if not exists public.whatsapp_steps (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.whatsapp_campaigns(id) on delete cascade,
  step_order int not null,
  kind text not null,
  delay_days int not null default 0,
  body text not null default '',
  subject text not null default '',
  created_at timestamptz not null default now(),
  constraint whatsapp_steps_kind_chk check (kind in ('whatsapp', 'email')),
  constraint whatsapp_steps_delay_chk check (delay_days between 0 and 60),
  constraint whatsapp_steps_body_chk check (char_length(body) <= 4000),
  constraint whatsapp_steps_subject_chk check (char_length(subject) <= 300)
);
create index if not exists whatsapp_steps_campaign_idx on public.whatsapp_steps (campaign_id, step_order);
alter table public.whatsapp_steps enable row level security;
drop policy if exists "wa_steps_own" on public.whatsapp_steps;
create policy "wa_steps_own" on public.whatsapp_steps for all to authenticated
  using (exists (select 1 from public.whatsapp_campaigns c where c.id = campaign_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.whatsapp_campaigns c where c.id = campaign_id and c.user_id = auth.uid()));
revoke all on public.whatsapp_steps from anon, authenticated;
grant select, insert, update, delete on public.whatsapp_steps to authenticated;

-- Contactos: el número va en formato internacional sólo dígitos (34600111222).
create table if not exists public.whatsapp_leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.whatsapp_campaigns(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  phone text not null,
  first_name text,
  last_name text,
  company_name text,
  title text,
  email text,
  status text not null default 'pending',
  current_step int not null default 0,
  next_action_at timestamptz not null default now(),
  chat_id text,
  provider_id text,
  started_at timestamptz,
  replied_at timestamptz,
  last_action_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (campaign_id, phone),
  constraint whatsapp_leads_phone_chk check (phone ~ '^[1-9][0-9]{7,14}$'),
  constraint whatsapp_leads_status_chk check (status in ('pending', 'active', 'replied', 'finished', 'no_whatsapp', 'failed', 'skipped'))
);
create index if not exists whatsapp_leads_due_idx on public.whatsapp_leads (campaign_id, next_action_at) where status in ('pending', 'active');
create index if not exists whatsapp_leads_phone_idx on public.whatsapp_leads (user_id, phone);
alter table public.whatsapp_leads enable row level security;
drop policy if exists "wa_leads_select_own" on public.whatsapp_leads;
create policy "wa_leads_select_own" on public.whatsapp_leads for select to authenticated using (user_id = auth.uid());
drop policy if exists "wa_leads_delete_own" on public.whatsapp_leads;
create policy "wa_leads_delete_own" on public.whatsapp_leads for delete to authenticated using (user_id = auth.uid());
drop policy if exists "wa_leads_update_own" on public.whatsapp_leads;
create policy "wa_leads_update_own" on public.whatsapp_leads for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.whatsapp_leads from anon, authenticated;
grant select, delete on public.whatsapp_leads to authenticated;
grant update (status) on public.whatsapp_leads to authenticated;

-- Todo lo enviado por un WhatsApp (de sus campañas y del paso WhatsApp de las de LinkedIn): sirve
-- para los topes del día de la cuenta y para la pantalla. `new_chat` = primera vez que se le escribe.
create table if not exists public.whatsapp_activity (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.whatsapp_accounts(id) on delete cascade,
  campaign_id uuid references public.whatsapp_campaigns(id) on delete cascade,
  lead_id uuid references public.whatsapp_leads(id) on delete cascade,
  source text not null default 'whatsapp',
  kind text not null,
  ok boolean not null default true,
  new_chat boolean not null default false,
  text text,
  error text,
  unipile_message_id text,
  created_at timestamptz not null default now(),
  constraint whatsapp_activity_kind_chk check (kind in ('message', 'email', 'reply', 'check')),
  constraint whatsapp_activity_source_chk check (source in ('whatsapp', 'linkedin'))
);
create index if not exists whatsapp_activity_account_day_idx on public.whatsapp_activity (account_id, created_at);
create index if not exists whatsapp_activity_lead_idx on public.whatsapp_activity (lead_id, created_at);
create unique index if not exists whatsapp_activity_msg_uidx on public.whatsapp_activity (unipile_message_id);
alter table public.whatsapp_activity enable row level security;
drop policy if exists "wa_activity_select_own" on public.whatsapp_activity;
create policy "wa_activity_select_own" on public.whatsapp_activity for select to authenticated using (user_id = auth.uid());
revoke all on public.whatsapp_activity from anon, authenticated;
grant select on public.whatsapp_activity to authenticated;

-- ── Unibox de WhatsApp ─────────────────────────────────────────────────────────────────────────
create table if not exists public.whatsapp_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.whatsapp_accounts(id) on delete cascade,
  chat_id text not null,
  is_group boolean not null default false,
  attendee_provider_id text,
  attendee_name text,
  attendee_phone text,
  lead_id uuid references public.whatsapp_leads(id) on delete set null,
  campaign_id uuid references public.whatsapp_campaigns(id) on delete set null,
  last_message_text text,
  last_message_at timestamptz,
  last_message_is_sender boolean,
  unread_count int not null default 0,
  messages_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, chat_id)
);
create index if not exists whatsapp_chats_user_last_idx on public.whatsapp_chats (user_id, last_message_at desc nulls last);
alter table public.whatsapp_chats enable row level security;
drop policy if exists "wa_chats_select_own" on public.whatsapp_chats;
create policy "wa_chats_select_own" on public.whatsapp_chats for select to authenticated using (user_id = auth.uid());
drop policy if exists "wa_chats_update_own" on public.whatsapp_chats;
create policy "wa_chats_update_own" on public.whatsapp_chats for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.whatsapp_chats from anon, authenticated;
grant select on public.whatsapp_chats to authenticated;
grant update (unread_count) on public.whatsapp_chats to authenticated;

create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  chat_ref uuid not null references public.whatsapp_chats(id) on delete cascade,
  message_id text not null,
  is_sender boolean not null default false,
  sender_provider_id text,
  sender_name text,
  text text,
  attachments jsonb not null default '[]',
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (chat_ref, message_id)
);
create index if not exists whatsapp_messages_chat_idx on public.whatsapp_messages (chat_ref, sent_at);
alter table public.whatsapp_messages enable row level security;
drop policy if exists "wa_messages_select_own" on public.whatsapp_messages;
create policy "wa_messages_select_own" on public.whatsapp_messages for select to authenticated using (user_id = auth.uid());
revoke all on public.whatsapp_messages from anon, authenticated;
grant select on public.whatsapp_messages to authenticated;

-- Guarda una conversación (o la completa) y, si se da, un mensaje. El no leído sólo sube con un
-- mensaje NUEVO que no es nuestro; la conversación se ata a su contacto de campaña (chat o número).
create or replace function public.whatsapp_store_message(
  p_user uuid, p_account uuid, p_chat_id text,
  p_attendee jsonb default '{}'::jsonb,
  p_message_id text default null, p_is_sender boolean default false, p_sender text default null, p_sender_name text default null,
  p_text text default null, p_attachments jsonb default '[]'::jsonb, p_sent_at timestamptz default null,
  p_last jsonb default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_chat uuid;
  v_new boolean := false;
  v_lead record;
begin
  insert into public.whatsapp_chats (user_id, account_id, chat_id, is_group, attendee_provider_id, attendee_name, attendee_phone)
  values (p_user, p_account, p_chat_id, coalesce((p_attendee->>'is_group')::boolean, false), nullif(p_attendee->>'provider_id', ''),
          nullif(p_attendee->>'name', ''), nullif(p_attendee->>'phone', ''))
  on conflict (account_id, chat_id) do update set
    is_group = coalesce((p_attendee->>'is_group')::boolean, whatsapp_chats.is_group),
    attendee_provider_id = coalesce(excluded.attendee_provider_id, whatsapp_chats.attendee_provider_id),
    attendee_name = coalesce(excluded.attendee_name, whatsapp_chats.attendee_name),
    attendee_phone = coalesce(excluded.attendee_phone, whatsapp_chats.attendee_phone),
    updated_at = now()
  returning id into v_chat;

  if p_last is not null and nullif(p_last->>'at', '') is not null then
    update public.whatsapp_chats set
      last_message_text = coalesce(p_last->>'text', last_message_text),
      last_message_at = (p_last->>'at')::timestamptz,
      last_message_is_sender = coalesce((p_last->>'is_sender')::boolean, last_message_is_sender),
      unread_count = greatest(unread_count, coalesce((p_last->>'unread')::int, 0))
    where id = v_chat and (last_message_at is null or last_message_at < (p_last->>'at')::timestamptz);
  end if;

  if p_message_id is not null then
    insert into public.whatsapp_messages (user_id, chat_ref, message_id, is_sender, sender_provider_id, sender_name, text, attachments, sent_at)
    values (p_user, v_chat, p_message_id, coalesce(p_is_sender, false), p_sender, p_sender_name, p_text, coalesce(p_attachments, '[]'::jsonb), coalesce(p_sent_at, now()))
    on conflict (chat_ref, message_id) do nothing;
    v_new := found;
    if v_new then
      update public.whatsapp_chats set
        last_message_text = case when last_message_at is null or coalesce(p_sent_at, now()) >= last_message_at then coalesce(p_text, '[adjunto]') else last_message_text end,
        last_message_is_sender = case when last_message_at is null or coalesce(p_sent_at, now()) >= last_message_at then coalesce(p_is_sender, false) else last_message_is_sender end,
        last_message_at = greatest(coalesce(last_message_at, '-infinity'::timestamptz), coalesce(p_sent_at, now())),
        unread_count = unread_count + case when coalesce(p_is_sender, false) then 0 else 1 end,
        updated_at = now()
      where id = v_chat;
    end if;
  end if;

  select l.id, l.campaign_id into v_lead
  from public.whatsapp_leads l
  join public.whatsapp_chats c on c.id = v_chat
  where l.user_id = p_user and c.lead_id is null and not c.is_group
    and (l.chat_id = p_chat_id or (c.attendee_phone is not null and l.phone = c.attendee_phone)
         or (c.attendee_provider_id is not null and l.provider_id = c.attendee_provider_id))
  order by l.created_at desc limit 1;
  if found then
    update public.whatsapp_chats set lead_id = v_lead.id, campaign_id = v_lead.campaign_id where id = v_chat and lead_id is null;
  end if;

  return v_chat;
end;
$$;
revoke all on function public.whatsapp_store_message(uuid, uuid, text, jsonb, text, boolean, text, text, text, jsonb, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.whatsapp_store_message(uuid, uuid, text, jsonb, text, boolean, text, text, text, jsonb, timestamptz, jsonb) to service_role;

-- Listas de leads del usuario que traen móvil (para importarlas a una campaña de WhatsApp).
create or replace function public.whatsapp_lead_lists(p_user uuid)
returns table (id uuid, name text, total bigint, with_phone bigint)
language sql stable security definer set search_path = public as $$
  select l.id, l.name, count(ld.id),
         count(ld.id) filter (where coalesce(ld.custom_fields->>'mobile_number', ld.custom_fields->>'valid_mobile_number', ld.custom_fields->>'phone',
                                             ld.custom_fields->>'mobile_phone', ld.custom_fields->>'telefono', ld.custom_fields->>'movil', ld.custom_fields->>'whatsapp', '') ~ '[0-9]{6,}')
  from public.lead_lists l
  left join public.leads ld on ld.list_id = l.id
  where l.user_id = p_user
  group by l.id, l.name
  having count(ld.id) filter (where coalesce(ld.custom_fields->>'mobile_number', ld.custom_fields->>'valid_mobile_number', ld.custom_fields->>'phone',
                                             ld.custom_fields->>'mobile_phone', ld.custom_fields->>'telefono', ld.custom_fields->>'movil', ld.custom_fields->>'whatsapp', '') ~ '[0-9]{6,}') > 0
  order by 4 desc;
$$;
revoke all on function public.whatsapp_lead_lists(uuid) from public, anon, authenticated;
grant execute on function public.whatsapp_lead_lists(uuid) to service_role;

create or replace function public.whatsapp_campaign_stats()
returns table (campaign_id uuid, total bigint, queued bigint, started bigint, replied bigint, finished bigint,
               no_whatsapp bigint, failed bigint, messages_sent bigint, emails_sent bigint)
language sql stable security invoker set search_path = public as $$
  select c.id,
         count(l.id),
         count(l.id) filter (where l.status in ('pending', 'active')),
         count(l.id) filter (where l.started_at is not null),
         count(l.id) filter (where l.status = 'replied'),
         count(l.id) filter (where l.status = 'finished'),
         count(l.id) filter (where l.status = 'no_whatsapp'),
         count(l.id) filter (where l.status in ('failed', 'skipped')),
         (select count(*) from public.whatsapp_activity a where a.campaign_id = c.id and a.kind = 'message' and a.ok),
         (select count(*) from public.whatsapp_activity a where a.campaign_id = c.id and a.kind = 'email' and a.ok)
  from public.whatsapp_campaigns c
  left join public.whatsapp_leads l on l.campaign_id = c.id
  where c.user_id = auth.uid()
  group by c.id;
$$;
revoke all on function public.whatsapp_campaign_stats() from public, anon;
grant execute on function public.whatsapp_campaign_stats() to authenticated;

-- ── LinkedIn: paso "WhatsApp" ──────────────────────────────────────────────────────────────────
alter table public.linkedin_steps drop constraint if exists linkedin_steps_kind_chk;
alter table public.linkedin_steps add constraint linkedin_steps_kind_chk check (kind in ('visit', 'invite', 'message', 'email', 'whatsapp'));
alter table public.linkedin_activity drop constraint if exists linkedin_activity_kind_chk;
alter table public.linkedin_activity add constraint linkedin_activity_kind_chk
  check (kind in ('visit', 'check', 'invite', 'message', 'accepted', 'reply', 'withdraw', 'email', 'whatsapp'));
alter table public.linkedin_campaigns add column if not exists whatsapp_account_id uuid references public.whatsapp_accounts(id) on delete set null;
alter table public.linkedin_leads add column if not exists phone text;
alter table public.linkedin_leads add column if not exists wa_chat_id text;
-- Invitación retirada sin aceptar: la secuencia puede seguir por correo/WhatsApp (los mensajes se saltan).
alter table public.linkedin_leads add column if not exists withdrawn_at timestamptz;

drop policy if exists "li_campaigns_own" on public.linkedin_campaigns;
create policy "li_campaigns_own" on public.linkedin_campaigns for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (account_id is null or exists (select 1 from public.linkedin_accounts a where a.id = account_id and a.user_id = auth.uid()))
    and (email_account_id is null or exists (select 1 from public.email_accounts e where e.id = email_account_id and e.user_id = auth.uid()))
    and (whatsapp_account_id is null or exists (select 1 from public.whatsapp_accounts w where w.id = whatsapp_account_id and w.user_id = auth.uid()))
  );

drop function if exists public.linkedin_campaign_stats();
create or replace function public.linkedin_campaign_stats()
returns table (campaign_id uuid, total bigint, queued bigint, invited bigint, accepted bigint, replied bigint,
               finished bigint, not_accepted bigint, failed bigint, invites_sent bigint, messages_sent bigint, emails_sent bigint, whatsapp_sent bigint)
language sql stable security invoker set search_path = public as $$
  select c.id,
         count(l.id),
         count(l.id) filter (where l.status in ('pending', 'active')),
         count(l.id) filter (where l.invited_at is not null),
         count(l.id) filter (where l.connected_at is not null),
         count(l.id) filter (where l.status = 'replied'),
         count(l.id) filter (where l.status = 'finished'),
         count(l.id) filter (where l.withdrawn_at is not null or l.status = 'not_accepted'),
         count(l.id) filter (where l.status in ('failed', 'skipped')),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'invite' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'message' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'email' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'whatsapp' and a.ok)
  from public.linkedin_campaigns c
  left join public.linkedin_leads l on l.campaign_id = c.id
  where c.user_id = auth.uid()
  group by c.id;
$$;
revoke all on function public.linkedin_campaign_stats() from public, anon;
grant execute on function public.linkedin_campaign_stats() to authenticated;

-- El motor de WhatsApp: cada 2 minutos (mismo comando y secreto que el de recordatorios).
select cron.unschedule('whatsapp-engine') where exists (select 1 from cron.job where jobname = 'whatsapp-engine');
select cron.schedule('whatsapp-engine', '*/2 * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/whatsapp-engine')
   from cron.job where jobname = 'send-reminders-every-5-min'));
