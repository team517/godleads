-- Pestaña «Campañas» sin warm-up (petición del dueño, 27-12-2026): sólo sale lo que escribe un lead que
-- está EN una campaña, alguien de su dominio o de una variación de ese dominio, y lo que contesta a un
-- envío nuestro de campaña. Todo lo demás va a «Todos».
--
-- Qué se colaba (support@, 30 días): "responde" (citaba cualquier buzón nuestro: el warm-up también lo
-- hace), "marca" (parecido de nombre con alguno de los 330.000 leads recién cargados: pipekit.dev,
-- lexica.org.uk…) y empresas que son lead y además están en la red de warm-up (playmotiv.com…).
-- La usan la web, la app del móvil, los avisos y el agente de IA. No cambia inbox_campaign_match (la
-- envoltura con caché), sólo inbox_campaign_match_compute.
-- Medido: 90 días de correo de leads, ninguna respuesta real fuera; 1.000 correos en 0,45 s.

-- ¿Lleva la pareja de palabras sin sentido con la que firma la red de warm-up ("touch-wheat",
-- "globe-dozen")? Sólo en correos cortos y en inglés, y mirando lo que escribe esta persona (no lo
-- citado). p_strict: además, que ninguna de las dos parezca un adjetivo o una forma compuesta de verdad.
create or replace function public.warmup_pair(p_subject text, p_body text, p_strict boolean)
returns boolean language plpgsql immutable parallel safe set search_path to 'public' as $fn$
declare
  t text := left(coalesce(p_body, ''), 1500);
  k int;
  g text[];
begin
  -- Lo barato primero: casi ningún correo tiene dos palabras en minúscula unidas por un guion.
  if t !~ '[[:space:]][a-z]{3,9}-[a-z]{3,9}[[:space:].,;:!?]' then return false; end if;
  if coalesce(p_subject, '') ~* '(out[ -]*of[ -]*office|automatic|auto[ -]*(reply|response)|ooo|on leave|vacation|holiday)' then return false; end if;
  -- Sólo lo que escribe esta persona: hasta la primera cita.
  k := strpos(t, E'\n>'); if k > 0 then t := left(t, k); end if;
  k := regexp_instr(t, '(wrote|escribi[oó]|escriure|schrieb|scritto|crit) ?:|-----|_____|\n(From|De|Von|Da|Sent|Enviado): '); if k > 0 then t := left(t, k); end if;
  t := btrim(regexp_replace(regexp_replace(t, '<[^>]*>|[^[:space:]]*[@/][^[:space:]]*', ' ', 'g'), '[[:space:]]+', ' ', 'g'));
  if length(t) not between 1 and 700 then return false; end if;
  -- El warm-up va siempre en inglés.
  if t !~* '\m(i|my|the|you|your|our|we|this|that|with|have|are|is|let|for|of|to|and|it)\M' then return false; end if;
  if t ~* '\m(que|para|una|los|las|con|gracias|saludos|hola|gràcies|salutacions|amb|pero|della|grazie|und|nicht|bonjour|merci|vous)\M' then return false; end if;
  for g in select regexp_matches(' ' || t || ' ', '[[:space:]]([a-z]{3,9})-([a-z]{3,9})(?=[[:space:].,;:!?])', 'g') loop
    if (g[1] || '-' || g[2]) !~ '^(e-?mail|follow-?up|cold-?email|in-?house|third-?party|up-to|long-?term|short-?term|on-?site|real-?time|co-?founder|opt-?in|opt-?out|sign-?up|log-?in|check-?in|face-to|end-to|know-?how|start-?up|pop-?up|add-?on|plug-?in|built-?in|hands-?on|drop-?down|e-?commerce|re-?engagement|self-?service|well-?known|non-?profit|part-?time|full-?time|high-?level|low-?cost|low-?light|top-?secret|pre-?sales?|post-?sales?|sell-?out|off-?plan|cross-?sell|up-?sell|multi-?channel|omni-?channel|open-?source|white-?label|well-?being|decision-?makers?|high-?speed|high-?end|high-?quality|top-?notch|first-?class|world-?class|user-?friendly|cost-?effective|data-?driven|problem-?solving|auto-?reply|auto-?response|auto-?respuesta|auto-?responder|non-?urgent|tele-?trabajo|video-?llamada|pre-?venta|post-?venta|semi-?presencial|attorney-client|win-win|step-by|day-to|one-to|side-by|case-by|co-?working|brand-?new|follow-?ups)$' and not (p_strict and (g[1] ~ '(ed|ing|ly|ive|able|ible|ful|less|ness|ous|al|er|est|ic|ish|ward|wise|free|based|like|proof|wide|ready|made|led|tech|time|term|nos|vos|los|las|les|me|te|se|lo|la|le|hi|ho|ne)$' or g[2] ~ '(ed|ing|ly|ive|able|ible|ful|less|ness|ous|al|er|est|ic|ish|ward|wise|free|based|like|proof|wide|ready|made|led|tech|time|term|nos|vos|los|las|les|me|te|se|lo|la|le|hi|ho|ne)$')) then return true; end if;
  end loop;
  return false;
end;
$fn$;
revoke all on function public.warmup_pair(text, text, boolean) from public, anon, authenticated;
grant execute on function public.warmup_pair(text, text, boolean) to service_role;

CREATE OR REPLACE FUNCTION public.inbox_campaign_match_compute(p_user uuid, p_ids uuid[])
 RETURNS TABLE(id uuid, in_campaign boolean, campaign_hint uuid, why text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_free text[] := array[
      'gmail.com','googlemail.com','hotmail.com','hotmail.es','hotmail.fr','hotmail.it','hotmail.co.uk',
      'outlook.com','outlook.es','outlook.fr','live.com','live.es','msn.com','yahoo.com','yahoo.es',
      'yahoo.fr','yahoo.co.uk','ymail.com','icloud.com','me.com','mac.com','aol.com','protonmail.com',
      'proton.me','pm.me','gmx.com','gmx.es','gmx.de','gmx.net','web.de','t-online.de','yandex.com',
      'yandex.ru','mail.com','mail.ru','zoho.com','telefonica.net','movistar.es','terra.es','ya.com',
      'wanadoo.es','orange.es','orange.fr','vodafone.es','libero.it','qq.com','163.com','tutanota.com'
  ];
begin
  if p_user is null or p_ids is null or cardinality(p_ids) = 0 then
    return;
  end if;

  create temp table if not exists _icm_msg (
    mid uuid primary key, em text, dom text, lead_id uuid, campaign_id uuid, refs text[], tagged boolean, skey text, flagged boolean
  ) on commit drop;
  create temp table if not exists _icm_email (e text primary key, campaign_id uuid) on commit drop;
  create temp table if not exists _icm_domain (d text primary key, campaign_id uuid) on commit drop;
  create temp table if not exists _icm_ref (r text primary key, campaign_id uuid) on commit drop;
  create temp table if not exists _icm_own_dom (d text primary key) on commit drop;
  create temp table if not exists _icm_own_mail (e text primary key) on commit drop;
  create temp table if not exists _icm_brand (d text primary key, campaign_id uuid) on commit drop;
  truncate _icm_msg, _icm_email, _icm_domain, _icm_ref, _icm_own_dom, _icm_own_mail, _icm_brand;

  -- Los buzones del usuario (y sus dominios): para "responde" y para no contar el correo que se
  -- mandan entre ellos (el warm-up entre buzones propios también cita nuestro dominio).
  insert into _icm_own_mail (e)
  select distinct lower(btrim(a.email)) from email_accounts a where a.user_id = p_user and a.email like '%@%'
  on conflict do nothing;
  insert into _icm_own_dom (d)
  select distinct split_part(e, '@', 2) from _icm_own_mail where split_part(e, '@', 2) <> ''
  on conflict do nothing;

  insert into _icm_msg (mid, em, dom, lead_id, campaign_id, refs, tagged, skey, flagged)
  select m.id,
         lower(btrim(m.from_email)),
         lower(split_part(btrim(m.from_email), '@', 2)),
         m.lead_id,
         m.campaign_id,
         array(select lower(x[1]) from regexp_matches(coalesce(m.in_reply_to, '') || ' ' || coalesce(m.ref_chain, ''), '(<[^<>[:space:]]+>)', 'g') x),
         -- La marca del warm-up: "| <algo> <CÓDIGO>" al final del asunto, con un código de 6 a 8
         -- mayúsculas y cifras mezcladas (la etiqueta de filtro del warm-up, p. ej. 0396QKE).
         (coalesce(m.subject, '') ~ '\|[^|]*[[:space:]][A-Z0-9]{6,8}[[:space:]]*$'
          and substring(coalesce(m.subject, '') from '([A-Z0-9]{6,8})[[:space:]]*$') ~ '[0-9]'
          and substring(coalesce(m.subject, '') from '([A-Z0-9]{6,8})[[:space:]]*$') ~ '[A-Z]'),
         -- asunto (07-10-2026): "Re: <nuestro asunto>" enlazado por fetch-inbox a lead+campaña.
         case when coalesce(m.subject, '') ~* '^\s*(re|rv|aw|res)\s*:' then public.subject_key(m.subject) end,
         coalesce(m.is_warmup, false)
    from inbox_messages m
   where m.id = any (p_ids) and m.user_id = p_user;

  -- lead: quien escribe es un lead que está EN una campaña, o alguien a quien ya escribimos desde una.
  insert into _icm_email (e, campaign_id)
  select x.e, coalesce(
      (select cl.campaign_id from leads l join campaign_leads cl on cl.lead_id = l.id
        where l.user_id = p_user and l.email = x.e
        order by cl.last_sent_at desc nulls last limit 1),
      (select s.campaign_id from sent_emails s
        where s.user_id = p_user and lower(s.to_email) = x.e and s.campaign_id is not null
        order by s.created_at desc limit 1))
    from (select distinct em as e from _icm_msg where em like '%@%') x;
  delete from _icm_email t where t.campaign_id is null;

  -- dominio: el dominio de empresa de un lead que está EN una campaña (o al que ya escribimos).
  insert into _icm_domain (d, campaign_id)
  select x.d, coalesce(
      (select cl.campaign_id from leads l join campaign_leads cl on cl.lead_id = l.id
        where l.user_id = p_user and lower(split_part(l.email, '@', 2)) = x.d
        limit 1),
      (select s.campaign_id from sent_emails s
        where s.user_id = p_user and lower(split_part(s.to_email, '@', 2)) = x.d and s.campaign_id is not null
        limit 1))
    from (select distinct dom as d from _icm_msg where dom <> '' and not (dom = any (v_free))) x;
  delete from _icm_domain t where t.campaign_id is null;

  -- marca: una variación del dominio (lead en kurago.es, escribe alguien de kurago.software). Sólo de
  -- empresas a las que YA hemos escrito desde una campaña: con 330.000 leads cargados, el parecido de
  -- nombre salta por casualidad (pipekit.dev, lexica.org.uk… son de la red de warm-up, 27-12-2026).
  -- domain_brand descarta correo gratuito y nombres genéricos. Usa idx_se_user_brand.
  insert into _icm_brand (d, campaign_id)
  select x.d, (
      select s.campaign_id from sent_emails s
       where s.user_id = p_user and s.campaign_id is not null
         and public.domain_brand(lower(split_part(s.to_email, '@', 2))) = x.b
       limit 1)
    from (select distinct dom as d, public.domain_brand(dom) as b from _icm_msg
           where dom <> '' and not (dom = any (v_free))) x
   where x.b is not null
     and x.d !~ '^(news|newsletter|newsletters|mailing|marketing|email|em|e|mail|info|noticias|notification|notifications|noreply|no-reply|bounce|bounces|campaign|campaigns|mkt)\.'
     and not exists (select 1 from _icm_own_dom o where o.d = x.d);
  delete from _icm_brand t where t.campaign_id is null;

  -- hilo: Message-IDs citados que son envíos nuestros de campaña (idx_se_smtp_mid_lower).
  insert into _icm_ref (r, campaign_id)
  select x.r, (
      select s.campaign_id from sent_emails s
       where lower(s.smtp_message_id) = x.r and s.user_id = p_user and s.campaign_id is not null
       limit 1)
    from (select distinct unnest(refs) as r from _icm_msg) x;
  delete from _icm_ref t where t.campaign_id is null;

  return query
    select z.mid,
           coalesce(z.w in ('hilo','lead','dominio','marca','asunto'), false) as in_campaign,
           case when z.w in ('warmup','propio') then null
                else coalesce(z.rfc, z.campaign_id, z.emc, z.dmc, z.brc) end as campaign_hint,
           z.w as why
      from (
        select m.mid, m.campaign_id, rf.campaign_id as rfc, em.campaign_id as emc, dm.campaign_id as dmc, br.campaign_id as brc,
               case when m.tagged then 'warmup'
                    when om.e is not null then 'propio'
                    when rf.campaign_id is not null then 'hilo'
                    when sj.ok then 'asunto'
                    -- Warm-up desde una empresa que también es lead: lleva una pareja de palabras sin
                    -- sentido ("touch-wheat"). Con un lead al que se conoce por su correo exacto sólo
                    -- cuenta la pareja segura; con el resto, también la marca de la sincronización.
                    when em.e is not null then case when coalesce((select public.warmup_pair(x.subject, x.body_text, true) from inbox_messages x where x.id = m.mid and x.auto_signal is null), false)
                                                    then 'warmup' else 'lead' end
                    when (dm.d is not null or br.d is not null) and (m.flagged
                         or coalesce((select public.warmup_pair(x.subject, x.body_text, false) from inbox_messages x where x.id = m.mid and x.auto_signal is null), false)) then 'warmup'
                    when dm.d is not null then 'dominio'
                    when br.d is not null then 'marca'
                    -- Contesta a uno de nuestros buzones, pero ni su correo, ni su dominio, ni una variación
                    -- son de un lead de campaña: va a "Todos" (petición del dueño, 27-12-2026).
                    when ow.d is not null then 'ajeno'
                    else null end as w
      from _icm_msg m
      left join _icm_email em on em.e = m.em
      left join _icm_domain dm on dm.d = m.dom
      left join _icm_brand br on br.d = m.dom
      left join lateral (
        select r.campaign_id from _icm_ref r where r.r = any (m.refs) limit 1
      ) rf on true
      left join _icm_own_mail om on om.e = m.em
      -- ajeno: cita un Message-ID de uno de NUESTROS dominios (lo envió uno de nuestros
      -- buzones, desde esta plataforma o desde otra: campañas viejas de otra herramienta).
      left join lateral (
        select o.d from _icm_own_dom o
         where o.d = any (array(select rtrim(split_part(x, '@', 2), '>') from unnest(m.refs) x))
         limit 1
      ) ow on true
      -- asunto: contesta "Re: <asunto>" a un envío nuestro de esa campaña a ese lead (Mailinblack y
      -- similares, que escriben desde otra dirección y sin cabeceras de hilo).
      left join lateral (
        select true as ok from sent_emails s
         where m.lead_id is not null and m.campaign_id is not null and m.skey is not null and length(m.skey) >= 8
           and s.user_id = p_user and s.lead_id = m.lead_id and s.campaign_id = m.campaign_id
           and public.subject_key(s.subject) = m.skey
         limit 1
      ) sj on true
      ) z;
end;
$function$;
revoke all on function public.inbox_campaign_match_compute(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.inbox_campaign_match_compute(uuid, uuid[]) to service_role;

-- Que se recalcule lo que entró con la regla vieja (la caché se rellena sola al abrir el Unibox).
delete from public.inbox_match_cache where in_campaign and why in ('responde', 'marca', 'dominio', 'lead');

notify pgrst, 'reload schema';
