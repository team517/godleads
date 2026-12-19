-- Arreglo (19-12-2026): desde que email_accounts_safe aplica el RLS de quien pregunta (security_invoker,
-- 18-12), Postgres comprueba también los permisos por columna de email_accounts. La vista usa columnas de
-- estado añadidas después de 20261006142000 (que dio SELECT columna a columna) y nadie las concedió, así
-- que «Cuentas Email» fallaba para todos con «permission denied for table email_accounts».
-- Se conceden solo columnas de estado (nada secreto). Las contraseñas siguen sin SELECT.
grant select (
  instantly_account_status, instantly_requested_at, instantly_synced_at, instantly_error,
  instantly_attempts, instantly_retry_at, sending_paused_at, imap_fail_count, imap_retry_at
) on public.email_accounts to authenticated;
