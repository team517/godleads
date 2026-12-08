-- Flujo de seguimiento para los que no aceptan (09-12-2026): como una campaña con follow-ups.
-- gcal_connections.pending_flow: pasos [{id, name, anchor: booking|previous|before, wait, unit: min|hours|days,
-- subject, body, enabled}] (null = el flujo de siempre). gcal_meetings.flow_state: {id_paso: {at, skipped?}}.
alter table public.gcal_connections add column if not exists pending_flow jsonb;
alter table public.gcal_meetings add column if not exists flow_state jsonb not null default '{}'::jsonb;

alter table public.gcal_mail_log drop constraint if exists gcal_mail_log_kind_check;
alter table public.gcal_mail_log add constraint gcal_mail_log_kind_check check (kind in ('ask', 'thanks', 'nudge', 'r1d', 'r30', 'flow'));
alter table public.gcal_mail_log add column if not exists step_id text;
alter table public.gcal_mail_log add column if not exists step_name text;

notify pgrst, 'reload schema';
