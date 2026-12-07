-- Google Calendar con «Iniciar sesión con Google» por Unipile (07-12-2026): sin crear claves en Google
-- Cloud. Se guarda la cuenta de Unipile y el calendario principal (solo los lee la función google-calendar).
alter table public.gcal_connections add column if not exists unipile_account_id text;
alter table public.gcal_connections add column if not exists unipile_calendar_id text;
create unique index if not exists gcal_connections_unipile_account_uidx on public.gcal_connections (unipile_account_id) where unipile_account_id is not null;

notify pgrst, 'reload schema';
