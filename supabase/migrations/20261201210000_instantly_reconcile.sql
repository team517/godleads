-- Estado REAL del warm-up desde Instantly (01-12-2026). Cada 10 min el cron lee TODAS las cuentas de
-- Instantly y las cruza con email_accounts por correo:
--   · si un buzón ya está en Instantly → se marca dentro (fueguito), aunque se diera de alta a mano/CSV;
--   · se guarda su estado de warm-up y de conexión tal cual lo dice Instantly ("Calentando" = real);
--   · si un buzón marcado ya no está en Instantly (lectura completa) → se desmarca.
alter table public.email_accounts
  add column if not exists instantly_account_status integer;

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
    instantly_synced_at, instantly_requested_at,
    instantly_account_status
   from public.email_accounts;

create or replace function public.instantly_reconcile(p_items jsonb, p_full boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n_upd int := 0; n_clear int := 0;
begin
  create temp table if not exists _inst_src (email text primary key, ws int, score numeric, st int) on commit drop;
  truncate _inst_src;
  insert into _inst_src (email, ws, score, st)
    select distinct on (lower(x->>'email')) lower(x->>'email'), nullif(x->>'ws','')::int, nullif(x->>'score','')::numeric, nullif(x->>'st','')::int
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
    where coalesce(x->>'email','') <> ''
    order by lower(x->>'email');

  update public.email_accounts e set
    instantly_synced_at = coalesce(e.instantly_synced_at, now()),
    warmup_status_instantly = s.ws,
    warmup_score = case when s.score is null then e.warmup_score else round(s.score)::int end,
    instantly_account_status = s.st,
    warmup_synced_at = now(),
    instantly_error = case when s.ws = 1 then null else e.instantly_error end,
    instantly_retry_at = case when s.ws = 1 then null else e.instantly_retry_at end
  from _inst_src s
  where lower(e.email) = s.email
    and (e.instantly_synced_at is null
      or e.warmup_status_instantly is distinct from s.ws
      or e.instantly_account_status is distinct from s.st
      or (s.score is not null and e.warmup_score is distinct from round(s.score)::int));
  get diagnostics n_upd = row_count;

  if p_full then
    update public.email_accounts e set instantly_synced_at = null, warmup_status_instantly = null, instantly_account_status = null
    where e.instantly_synced_at is not null
      and not exists (select 1 from _inst_src s where s.email = lower(e.email));
    get diagnostics n_clear = row_count;
  end if;
  return jsonb_build_object('updated', n_upd, 'cleared', n_clear);
end $$;
revoke all on function public.instantly_reconcile(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.instantly_reconcile(jsonb, boolean) to service_role;
