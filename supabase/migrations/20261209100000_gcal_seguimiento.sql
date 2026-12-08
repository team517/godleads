-- Seguimiento de reuniones (09-12-2026, petición del dueño): además de «acepta la invitación» y «gracias»,
--   · nudge: si sigue sin aceptar 2 días después, otro correo pidiéndoselo (solo si la reunión queda lejos);
--   · r1d:   recordatorio el día antes (a quien no ha aceptado, le pide de paso que acepte);
--   · r30:   «empezamos en 30 minutos», con el enlace de la videollamada si lo hay.
-- Nunca dos correos a la misma persona en menos de 12 h (salvo el de 30 min) y nada de noche.
alter table public.gcal_meetings add column if not exists nudge_sent_at timestamptz;
alter table public.gcal_meetings add column if not exists r1d_sent_at timestamptz;
alter table public.gcal_meetings add column if not exists r30_sent_at timestamptz;
alter table public.gcal_meetings add column if not exists meeting_url text;

alter table public.gcal_connections add column if not exists steps jsonb not null default '{"nudge": true, "r1d": true, "r30": true}'::jsonb;
alter table public.gcal_connections add column if not exists nudge_subject text;
alter table public.gcal_connections add column if not exists nudge_body text;
alter table public.gcal_connections add column if not exists r1d_subject text;
alter table public.gcal_connections add column if not exists r1d_body text;
alter table public.gcal_connections add column if not exists r30_subject text;
alter table public.gcal_connections add column if not exists r30_body text;

alter table public.gcal_mail_log drop constraint if exists gcal_mail_log_kind_check;
alter table public.gcal_mail_log add constraint gcal_mail_log_kind_check check (kind in ('ask', 'thanks', 'nudge', 'r1d', 'r30'));
alter table public.gcal_mail_log add column if not exists manual boolean not null default false;

-- El de «30 minutos antes» necesita un repaso más seguido: cada 5 minutos.
select cron.alter_job(jobid, schedule := '*/5 * * * *') from cron.job where jobname = 'google-calendar-confirm';

notify pgrst, 'reload schema';
