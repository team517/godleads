-- Unibox: entra el 100% de lo que llega a los buzones (24-12-2026).
-- 1) La limpieza semanal sólo borra calentamiento SEGURO: el que lleva su código detrás de la última
--    barra del asunto (la misma regla que isCertainWarmupSubject) o viene de un buzón propio. Lo
--    marcado por una pista floja se queda: entre ello había respuestas de personas.
create or replace function public.purge_old_warmup(p_days integer default 7)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_deleted integer;
begin
  delete from public.inbox_messages m
  where m.received_at < now() - (p_days || ' days')::interval
    and coalesce(m.is_warmup, false)
    and m.lead_id is null and m.campaign_id is null
    and m.auto_signal is null
    and (m.subject ~ '\|([^|]*\s)?(?=[A-Z0-9]*[0-9])(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,8}(\s[^|]*)?$'
         or exists (select 1 from public.email_accounts ea where ea.user_id = m.user_id and lower(ea.email) = lower(m.from_email)))
    and not coalesce(m.labels @> array['Importante']::text[], false)
    and not exists (select 1 from public.sent_emails s where s.account_id = m.account_id and s.to_email = lower(m.from_email));
  get diagnostics v_deleted = row_count;
  return v_deleted;
end; $function$;

-- 2) El repaso diario trae TODO lo que falte de los dos últimos días ("resto"), no sólo lo relacionado
--    con un lead. Quien lo pide (fetch-inbox) descarta "resto" en los repasos largos.
create or replace function public.inbox_rescan_judge(p_user uuid, p_account uuid, p_items jsonb)
returns table(uid bigint, why text)
language sql stable security definer set search_path to 'public' as $fn$
  with it as (
    select (x->>'uid')::bigint as uid,
           nullif(lower(x->>'mid'), '') as mid,
           lower(coalesce(x->>'from', '')) as frm,
           coalesce((x->>'auto')::boolean, false) as auto,
           coalesce((x->>'daemon')::boolean, false) as daemon,
           (select array_agg(lower(r)) from jsonb_array_elements_text(coalesce(x->'refs', '[]'::jsonb)) r) as refs
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
  ),
  falta as materialized (
    select it.* from it
    where not exists (select 1 from public.inbox_messages m where m.user_id = p_user and m.dedupe_hash = 'mid:' || it.mid)
      and not exists (select 1 from public.inbox_ingest_log l where l.account_id = p_account and it.mid is not null and lower(l.message_id) = it.mid)
  ),
  juzgado as (
    select f.uid,
      case
        when f.daemon then 'rebote'
        when exists (select 1 from public.sent_emails s where s.user_id = p_user and lower(s.to_email) = f.frm) then 'lead'
        when f.refs is not null and exists (select 1 from unnest(f.refs) r where exists (select 1 from public.sent_emails s where s.smtp_message_id is not null and lower(s.smtp_message_id) = r and s.user_id = p_user)) then 'hilo'
        when split_part(f.frm, '@', 2) !~ '^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|protonmail|proton|gmx|mail|zoho|yandex|hey|fastmail|tutanota|qq|163|126|web|t-online|orange|wanadoo|free|libero|virgilio|telefonica|movistar|terra|ono)\.'
             and exists (select 1 from public.sent_emails s where s.user_id = p_user and lower(split_part(s.to_email, '@', 2)) = split_part(f.frm, '@', 2)) then 'dominio'
        when f.auto then 'auto'
        when f.mid is not null then 'resto'
        else null
      end as why
    from falta f
  )
  select j.uid, j.why from juzgado j where j.why is not null;
$fn$;
revoke all on function public.inbox_rescan_judge(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.inbox_rescan_judge(uuid, uuid, jsonb) to service_role;
