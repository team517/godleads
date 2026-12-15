-- 15-12-2026. «Eliminar todos» del código antiguo borraba TODOS los leads de la cuenta (también los
-- que solo vivían en campañas) y con ellos el historial de envíos: la cuenta hello@ perdió los
-- 58.806 envíos de sus 4 campañas CHIPSFINDER. A partir de ahora:
--  * Contactos lista todos los leads (sueltos y de campaña) y borrar quita el lead y su fila en
--    las campañas, pero CONSERVA los envíos y los mensajes recibidos (lead_id = null), así las
--    métricas de campaña y la Unibox no cambian.
--  * Un resumen previo dice cuántos están en campañas para avisar antes de borrar.

create or replace function public.bulk_delete_leads(lead_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare owned uuid[];
begin
  select array_agg(id) into owned from public.leads where id = any(lead_ids) and user_id = auth.uid();
  if owned is null then return; end if;
  update public.inbox_messages set lead_id = null where lead_id = any(owned);
  update public.sent_emails set lead_id = null where lead_id = any(owned);
  delete from public.campaign_leads where lead_id = any(owned);
  delete from public.leads where id = any(owned);
end $$;

create or replace function public.delete_my_leads(p_list_id uuid default null, p_limit int default 2000)
returns table (deleted int, remaining bigint)
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; n int;
begin
  select array_agg(id) into ids from (
    select id from public.leads
    where user_id = auth.uid() and (p_list_id is null or list_id = p_list_id)
    order by id limit greatest(1, least(p_limit, 5000))
  ) s;
  if ids is null then return query select 0, 0::bigint; return; end if;
  update public.inbox_messages set lead_id = null where lead_id = any(ids);
  update public.sent_emails set lead_id = null where lead_id = any(ids);
  delete from public.campaign_leads where lead_id = any(ids);
  delete from public.leads where id = any(ids);
  get diagnostics n = row_count;
  return query select n, (select count(*) from public.leads where user_id = auth.uid() and (p_list_id is null or list_id = p_list_id));
end $$;

-- Cuántos leads hay (y cuántos en campañas) en el alcance de «Eliminar todos».
create or replace function public.my_leads_summary(p_list_id uuid default null)
returns table (total bigint, in_campaigns bigint, in_active bigint)
language sql stable security invoker set search_path = public as $$
  select count(*),
         count(*) filter (where exists (select 1 from public.campaign_leads cl where cl.lead_id = l.id)),
         count(*) filter (where exists (select 1 from public.campaign_leads cl join public.campaigns c on c.id = cl.campaign_id
                                        where cl.lead_id = l.id and c.status = 'active'))
  from public.leads l where l.user_id = auth.uid() and (p_list_id is null or l.list_id = p_list_id);
$$;
grant execute on function public.my_leads_summary(uuid) to authenticated;

-- Historial por lead: añade las campañas en las que está.
drop function if exists public.lead_activity(uuid[]);
create or replace function public.lead_activity(p_ids uuid[])
returns table (lead_id uuid, sent bigint, opened bigint, replied bigint, bounced bigint, failed bigint, campaigns bigint,
               unsubscribed boolean, last_sent_at timestamptz, last_opened_at timestamptz, last_replied_at timestamptz, last_bounced_at timestamptz,
               last_subject text, last_snippet text, campaign_names text[])
language sql stable security invoker set search_path = public as $$
  with agg as (
    select l.id as lead_id,
           count(e.id) filter (where e.status in ('sent', 'bounced')) as sent,
           count(e.id) filter (where e.opened_at is not null) as opened,
           count(e.id) filter (where e.replied_at is not null) as replied,
           count(e.id) filter (where e.bounced_at is not null or e.status = 'bounced') as bounced,
           count(e.id) filter (where e.status = 'failed') as failed,
           count(distinct e.campaign_id) filter (where e.status in ('sent', 'bounced')) as campaigns,
           exists (select 1 from public.campaign_leads cl where cl.lead_id = l.id and cl.unsubscribed_at is not null) as unsubscribed,
           max(e.sent_at) filter (where e.status in ('sent', 'bounced')) as last_sent_at,
           max(e.opened_at) as last_opened_at,
           max(e.replied_at) as last_replied_at,
           max(coalesce(e.bounced_at, case when e.status = 'bounced' then e.sent_at end)) as last_bounced_at
    from public.leads l
    left join public.sent_emails e on e.lead_id = l.id and e.user_id = l.user_id
    where l.user_id = auth.uid() and l.id = any (p_ids)
    group by l.id
  ), last as (
    select distinct on (e.lead_id) e.lead_id, e.subject,
           left(btrim(regexp_replace(regexp_replace(coalesce(e.body, ''), '<[^>]+>', ' ', 'g'), '\s+', ' ', 'g')), 200) as snippet
    from public.sent_emails e
    where e.user_id = auth.uid() and e.lead_id = any (p_ids) and e.status in ('sent', 'bounced')
    order by e.lead_id, e.sent_at desc nulls last
  ), camps as (
    select cl.lead_id, array_agg(c.name order by c.created_at desc) as names
    from public.campaign_leads cl join public.campaigns c on c.id = cl.campaign_id
    where cl.lead_id = any (p_ids) and c.user_id = auth.uid()
    group by cl.lead_id
  )
  select a.lead_id, a.sent, a.opened, a.replied, a.bounced, a.failed, a.campaigns, a.unsubscribed,
         a.last_sent_at, a.last_opened_at, a.last_replied_at, a.last_bounced_at, s.subject, s.snippet, coalesce(k.names, '{}')
  from agg a left join last s on s.lead_id = a.lead_id left join camps k on k.lead_id = a.lead_id;
$$;
grant execute on function public.lead_activity(uuid[]) to authenticated;
