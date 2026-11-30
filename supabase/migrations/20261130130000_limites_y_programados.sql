-- Límites revisados con la guía de Unipile V2 (20-11-2026) y mensajes programados en los chats
-- de WhatsApp y LinkedIn (30-11-2026).
--
-- LinkedIn: invitaciones 20/día (rampa 10 → 15 las dos primeras semanas) y 100/semana por defecto
--   (Unipile: gratuitas ~150/semana sin nota, de pago 80-100/día y ~200/semana; su limitador, 50/día).
-- WhatsApp: tras conectar o reconectar, 24 h sin escribir a nadie (Unipile); como mucho 40
--   conversaciones nuevas al día.
alter table public.linkedin_accounts alter column daily_invites set default 20;
alter table public.linkedin_accounts alter column weekly_invites set default 100;
update public.linkedin_accounts set daily_invites = 20 where daily_invites = 15;
update public.linkedin_accounts set weekly_invites = 100 where weekly_invites = 80;

alter table public.whatsapp_accounts add column if not exists connected_at timestamptz;
update public.whatsapp_accounts set connected_at = created_at where connected_at is null;
alter table public.whatsapp_accounts drop constraint if exists whatsapp_accounts_limits_chk;
alter table public.whatsapp_accounts add constraint whatsapp_accounts_limits_chk check (
  daily_new_chats between 1 and 40 and daily_messages between 1 and 200
  and send_start_hour between 0 and 23 and send_end_hour between 1 and 24 and send_end_hour > send_start_hour
);

-- Mensajes programados en un chat (Unibox › WhatsApp / LinkedIn). Los envía send-scheduled-chats.
create table if not exists public.chat_scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null,
  chat_ref uuid not null,
  text text not null,
  send_at timestamptz not null,
  status text not null default 'pending',
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint chat_scheduled_channel_chk check (channel in ('whatsapp', 'linkedin')),
  constraint chat_scheduled_status_chk check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  constraint chat_scheduled_text_chk check (char_length(btrim(text)) between 1 and 4000)
);
create index if not exists chat_scheduled_due_idx on public.chat_scheduled_messages (send_at) where status = 'pending';
create index if not exists chat_scheduled_chat_idx on public.chat_scheduled_messages (chat_ref, send_at);
alter table public.chat_scheduled_messages enable row level security;
drop policy if exists "chat_sched_select_own" on public.chat_scheduled_messages;
create policy "chat_sched_select_own" on public.chat_scheduled_messages for select to authenticated using (user_id = auth.uid());
drop policy if exists "chat_sched_insert_own" on public.chat_scheduled_messages;
create policy "chat_sched_insert_own" on public.chat_scheduled_messages for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and send_at > now() - interval '5 minutes');
drop policy if exists "chat_sched_update_own" on public.chat_scheduled_messages;
create policy "chat_sched_update_own" on public.chat_scheduled_messages for update to authenticated
  using (user_id = auth.uid() and status in ('pending', 'failed')) with check (user_id = auth.uid() and status in ('cancelled', 'pending'));
revoke all on public.chat_scheduled_messages from anon, authenticated;
grant select, insert on public.chat_scheduled_messages to authenticated;
grant update (status, send_at) on public.chat_scheduled_messages to authenticated;

select cron.unschedule('send-scheduled-chats') where exists (select 1 from cron.job where jobname = 'send-scheduled-chats');
select cron.schedule('send-scheduled-chats', '* * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/send-scheduled-chats')
   from cron.job where jobname = 'send-reminders-every-5-min'));
