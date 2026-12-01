-- Activación de warm-up más lista (01-12-2026): para que al activar muchos buzones entren bien y no se
-- machaque a IONOS (que corta logins en ráfaga desde IPs nuevas de Instantly). Dos columnas:
--   instantly_attempts  = cuántas veces se ha intentado dar de alta ese buzón.
--   instantly_retry_at   = a partir de cuándo se puede volver a intentar (espera creciente tras cada fallo).
-- El cron solo coge los que ya toca reintentar; tras varios fallos deja de insistir. Lógica en _shared/instantly.ts.
alter table public.email_accounts
  add column if not exists instantly_attempts integer not null default 0,
  add column if not exists instantly_retry_at timestamptz;

-- El índice de pendientes ahora tiene en cuenta cuándo toca reintentar.
drop index if exists email_accounts_instantly_requested;
create index if not exists email_accounts_instantly_queue
  on public.email_accounts (instantly_retry_at)
  where instantly_requested_at is not null and instantly_synced_at is null;
