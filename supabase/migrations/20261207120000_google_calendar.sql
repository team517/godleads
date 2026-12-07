-- Google Calendar → confirmación de reuniones (07-12-2026).
-- gcal_connections guarda la «Dirección secreta en formato iCal» de cada usuario: RLS activado y SIN
-- políticas (solo la función google-calendar, con la clave de servicio, la lee). gcal_meetings son los
-- invitados de fuera de las reuniones que organiza el usuario, con qué correos se les han enviado.

create table if not exists public.gcal_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  ics_url text not null,
  calendar_name text,
  calendar_email text,
  timezone text,
  mailbox_id uuid references public.email_accounts(id) on delete set null,
  auto_send boolean not null default true,
  ask_subject text,
  ask_body text,
  thanks_subject text,
  thanks_body text,
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.gcal_connections enable row level security;
revoke all on public.gcal_connections from anon, authenticated;

create table if not exists public.gcal_meetings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_uid text not null,
  summary text,
  start_at timestamptz not null,
  end_at timestamptz,
  organizer_email text not null,
  attendee_email text not null,
  attendee_name text,
  partstat text not null default 'NEEDS-ACTION',
  event_status text not null default 'confirmed',
  created_on_calendar timestamptz,
  skip boolean not null default false,
  ask_sent_at timestamptz,
  thanks_sent_at timestamptz,
  sending_at timestamptz,
  sent_from text,
  last_error text,
  error_at timestamptz,
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, event_uid, attendee_email)
);
create index if not exists gcal_meetings_user_start_idx on public.gcal_meetings (user_id, start_at);
alter table public.gcal_meetings enable row level security;
revoke all on public.gcal_meetings from anon;
drop policy if exists "gcal_meetings_select_own" on public.gcal_meetings;
create policy "gcal_meetings_select_own" on public.gcal_meetings for select to authenticated using (user_id = auth.uid());
grant select on public.gcal_meetings to authenticated;

create table if not exists public.gcal_mail_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  meeting_id uuid references public.gcal_meetings(id) on delete set null,
  kind text not null check (kind in ('ask', 'thanks')),
  to_email text not null,
  from_email text,
  subject text,
  ok boolean not null,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists gcal_mail_log_user_idx on public.gcal_mail_log (user_id, created_at desc);
alter table public.gcal_mail_log enable row level security;
revoke all on public.gcal_mail_log from anon;
drop policy if exists "gcal_mail_log_select_own" on public.gcal_mail_log;
create policy "gcal_mail_log_select_own" on public.gcal_mail_log for select to authenticated using (user_id = auth.uid());
grant select on public.gcal_mail_log to authenticated;

-- Repaso cada 10 minutos (mismo patrón que el resto de crons: URL y secreto del job de recordatorios).
select cron.unschedule('google-calendar-confirm') where exists (select 1 from cron.job where jobname = 'google-calendar-confirm');
select cron.schedule('google-calendar-confirm', '*/10 * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/google-calendar')
   from cron.job where jobname = 'send-reminders-every-5-min'));

notify pgrst, 'reload schema';
