-- Google Calendar con «Conectar con Google» (07-12-2026): en vez de pegar la dirección secreta iCal,
-- se inicia sesión con Google (permiso de solo lectura de eventos). El token de refresco se guarda
-- solo aquí (tabla sin políticas RLS: solo la función google-calendar la lee).
alter table public.gcal_connections alter column ics_url drop not null;
alter table public.gcal_connections add column if not exists auth_type text not null default 'ical';
alter table public.gcal_connections add column if not exists google_email text;
alter table public.gcal_connections add column if not exists refresh_token text;
alter table public.gcal_connections add column if not exists access_token text;
alter table public.gcal_connections add column if not exists token_expiry timestamptz;

notify pgrst, 'reload schema';
