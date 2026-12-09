-- Embudo de ventas sobre Google Calendar (09-12-2026, petición del dueño).
-- Cada reunión: show / no-show (lo marca el dueño), el enlace para volver a agendar que venía en el evento
-- (Calendly, Cal.com, Google…) y el estado del flujo de no-show. Cada lead (correo): su etapa a mano.
alter table public.gcal_meetings add column if not exists booking_url text;
alter table public.gcal_meetings add column if not exists outcome text;
alter table public.gcal_meetings add column if not exists outcome_at timestamptz;
alter table public.gcal_meetings add column if not exists noshow_state jsonb not null default '{}'::jsonb;
alter table public.gcal_meetings drop constraint if exists gcal_meetings_outcome_chk;
alter table public.gcal_meetings add constraint gcal_meetings_outcome_chk check (outcome is null or outcome in ('show', 'no_show'));

alter table public.gcal_connections add column if not exists funnel_stages jsonb;
alter table public.gcal_connections add column if not exists noshow_flow jsonb;
alter table public.gcal_connections add column if not exists noshow_auto boolean not null default true;
alter table public.gcal_connections add column if not exists rebook_url text;

create table if not exists public.gcal_funnel_leads (
  user_id    uuid not null references auth.users(id) on delete cascade,
  email      text not null,
  stage      text,
  note       text,
  updated_at timestamptz not null default now(),
  primary key (user_id, email)
);
alter table public.gcal_funnel_leads enable row level security;
revoke all on public.gcal_funnel_leads from anon, authenticated;

alter table public.gcal_mail_log drop constraint if exists gcal_mail_log_kind_check;
alter table public.gcal_mail_log add constraint gcal_mail_log_kind_check check (kind in ('ask', 'thanks', 'nudge', 'r1d', 'r30', 'flow', 'noshow'));

notify pgrst, 'reload schema';
