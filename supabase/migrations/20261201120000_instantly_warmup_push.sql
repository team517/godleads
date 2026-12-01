-- Alta automática de buzones en Instantly para warm-up (01-12-2026, petición del dueño).
-- Cuando un buzón se conecta, se da de alta en la cuenta de Instantly del dueño y se le enciende el
-- warm-up. Estas dos columnas llevan la cuenta de qué buzón ya está dado de alta (para no repetirlo) y
-- del último fallo (para reintentarlo). La lógica está en _shared/instantly.ts y la función instantly-sync.

alter table public.email_accounts
  add column if not exists instantly_synced_at timestamptz,
  add column if not exists instantly_error text;

-- Índice para que el cron encuentre rápido los conectados que aún no están en Instantly.
create index if not exists email_accounts_instantly_pending
  on public.email_accounts (status)
  where instantly_synced_at is null;

-- Cron cada 10 min: da de alta en Instantly los buzones conectados que falten (altas en lote, reintentos
-- de los que fallaron por red). Clona el comando de send-reminders (que ya lleva el token de servicio)
-- cambiando sólo la ruta, igual que el resto de crons.
select cron.unschedule('instantly-sync') where exists (select 1 from cron.job where jobname = 'instantly-sync');
select cron.schedule('instantly-sync', '*/10 * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/instantly-sync')
   from cron.job where jobname = 'send-reminders-every-5-min'));
