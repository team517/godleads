-- La vista email_accounts_safe (la que lee la lista de Cuentas de correo, sin contraseñas) no exponía
-- instantly_synced_at, que es lo que marca si un buzón está en calentamiento. Se recrea igual, con las
-- mismas columnas y el mismo enmascarado de contraseñas, añadiendo instantly_synced_at al final para que
-- el fueguito de la lista sepa si está activo. (01-12-2026)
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
    instantly_synced_at
   from public.email_accounts;
