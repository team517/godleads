-- El calentamiento pasa a activarse A MANO (01-12-2026): el usuario (o el cliente) pulsa el fueguito y
-- activa; nada entra en Instantly por su cuenta. instantly_requested_at marca "este buzón se pidió activar":
-- la función lo intenta al momento y el cron reintenta los que fallaron. Sustituye a la etiqueta de prueba.
alter table public.email_accounts
  add column if not exists instantly_requested_at timestamptz;

-- La vista segura, con la nueva columna al final (se recrea con TODO el conjunto anterior + la de antes).
create or replace view public.email_accounts_safe as
 select id, user_id, email, first_name, last_name,
    imap_username, imap_host, imap_port,
    smtp_username, smtp_host, smtp_port,
    status, tags, daily_limit, sent_today,
    send_start_hour, send_end_hour, last_send_at,
    warmup_enabled, warmup_day, warmup_limit, warmup_increment, warmup_started_at,
    warmup_score, warmup_status_instantly, warmup_synced_at,
    last_health_check, created_at, updated_at, signature_html,
    last_uid_inbox, last_uid_sent, last_error, last_sync, notes,
    '••••••••'::text as imap_password,
    '••••••••'::text as smtp_password,
    backoff_until, backoff_level,
    instantly_synced_at, instantly_requested_at
   from public.email_accounts;

-- El índice de pendientes ahora es sobre los pedidos sin completar.
drop index if exists email_accounts_instantly_pending;
create index if not exists email_accounts_instantly_requested
  on public.email_accounts (instantly_requested_at)
  where instantly_requested_at is not null and instantly_synced_at is null;
