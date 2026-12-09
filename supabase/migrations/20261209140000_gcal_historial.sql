-- Historial de correos por invitado (09-12-2026): se guarda también el texto de cada correo enviado.
alter table public.gcal_mail_log add column if not exists body text;
create index if not exists gcal_mail_log_to_idx on public.gcal_mail_log (user_id, to_email, created_at);
create index if not exists gcal_mail_log_meeting_idx on public.gcal_mail_log (meeting_id);
notify pgrst, 'reload schema';
