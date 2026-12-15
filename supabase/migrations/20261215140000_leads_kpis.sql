-- Tarjetas de Contactos (15-12-2026): totales, calidad media/alta, empresas únicas, emails válidos.
create or replace function public.leads_kpis(p_list_id uuid default null)
returns table (total bigint, quality bigint, companies bigint, valid bigint)
language sql stable security invoker set search_path = public as $$
  with l as (
    select email, status, verification_status, lower(split_part(email, '@', 2)) as dom
    from public.leads where user_id = auth.uid() and (p_list_id is null or list_id = p_list_id)
  )
  select count(*),
         -- Media/alta = no rebotó ni es inválido/arriesgado (la puntuación parte de 40 = «Medio»).
         count(*) filter (where coalesce(verification_status, '') not in ('invalid', 'risky') and coalesce(status, '') <> 'bounced'),
         count(distinct dom) filter (where dom not in ('gmail.com','googlemail.com','hotmail.com','hotmail.es','hotmail.fr','outlook.com','outlook.es','live.com','msn.com','yahoo.com','yahoo.es','icloud.com','me.com','aol.com','protonmail.com','proton.me','gmx.com','gmx.de','mail.com','yandex.com','telefonica.net','movistar.es','orange.es','terra.es')),
         count(*) filter (where verification_status = 'valid')
  from l;
$$;
grant execute on function public.leads_kpis(uuid) to authenticated;
