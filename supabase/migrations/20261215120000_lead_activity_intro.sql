-- Historial por contacto + primera línea del último correo enviado (columna «Introducción del email»).
drop function if exists public.lead_activity(uuid[]);
create or replace function public.lead_activity(p_ids uuid[])
returns table (lead_id uuid, sent bigint, opened bigint, replied bigint, bounced bigint, failed bigint, campaigns bigint,
               unsubscribed boolean, last_sent_at timestamptz, last_opened_at timestamptz, last_replied_at timestamptz, last_bounced_at timestamptz,
               last_subject text, last_snippet text)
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
  )
  select a.lead_id, a.sent, a.opened, a.replied, a.bounced, a.failed, a.campaigns, a.unsubscribed,
         a.last_sent_at, a.last_opened_at, a.last_replied_at, a.last_bounced_at, s.subject, s.snippet
  from agg a left join last s on s.lead_id = a.lead_id;
$$;
grant execute on function public.lead_activity(uuid[]) to authenticated;
