-- LinkedIn sobre la API V2 de Unipile (28-11-2026).
-- En la V2 no hay DSN (la base es siempre https://api.unipile.com/v2) y Unipile admite como mucho
-- 50 invitaciones al día por cuenta. webhook_secret pasa a ser el secreto del endpoint que firma los
-- avisos (HMAC), devuelto por Unipile al crearlo.

alter table public.linkedin_settings alter column dsn set default 'api.unipile.com';

alter table public.linkedin_accounts drop constraint if exists linkedin_accounts_limits_chk;
alter table public.linkedin_accounts add constraint linkedin_accounts_limits_chk check (
  daily_invites between 1 and 50 and daily_messages between 1 and 100 and daily_visits between 0 and 100
  and send_start_hour between 0 and 23 and send_end_hour between 1 and 24 and send_end_hour > send_start_hour
);
