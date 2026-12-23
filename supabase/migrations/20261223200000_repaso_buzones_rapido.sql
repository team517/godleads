-- Repaso nocturno de buzones (23-12-2026): inbox_rescan_judge agotaba los 8 s cada noche en las cuentas
-- con muchos envíos y 10 buzones de Gmail repetían el mismo tramo desde noviembre.
-- Dentro de la función Postgres planifica sin conocer los valores: con «lower(smtp_message_id) = any(refs)»
-- elegía el índice por user_id y recorría TODOS los envíos de la cuenta (219.000) por cada cabecera.
-- Mirando las referencias de una en una usa idx_se_smtp_mid_lower. Además, «falta» se calcula antes, así
-- que sólo se juzga lo que no está ya guardado. El resultado es el mismo.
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
        else null
      end as why
    from falta f
  )
  select j.uid, j.why from juzgado j where j.why is not null;
$fn$;
revoke all on function public.inbox_rescan_judge(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.inbox_rescan_judge(uuid, uuid, jsonb) to service_role;
