-- Ficha del contacto en la Unibox (16-12-2026): quién nos escribe, con su empresa, lo que sabemos
-- del lead y lo que ha pasado con él (envíos, respuestas, rebotes), buscado por correo para que
-- funcione aunque el lead ya no exista o el mensaje no venga enlazado.
create index if not exists idx_leads_user_email_lower on public.leads (user_id, lower(email));

drop function if exists public.unibox_contacts(text[]);
create or replace function public.unibox_contacts(p_emails text[])
returns table (
  email text, lead_id uuid, custom_fields jsonb, verification_status text, lead_status text, list_name text,
  sent bigint, replied bigint, bounced bigint, failed bigint, campaigns bigint, received bigint, unsubscribed boolean,
  first_sent_at timestamptz, last_sent_at timestamptz, last_replied_at timestamptz, last_bounced_at timestamptz,
  campaign_names text[]
)
language sql stable security invoker set search_path = public as $$
  with em as (
    select distinct lower(btrim(e)) as email from unnest(p_emails[1:200]) as e where e is not null and position('@' in e) > 0
  ), ld as (
    select distinct on (lower(l.email)) lower(l.email) as email, l.id, l.custom_fields, l.verification_status, l.status, ll.name as list_name
    from public.leads l
    join em on em.email = lower(l.email)
    left join public.lead_lists ll on ll.id = l.list_id
    where l.user_id = auth.uid()
    order by lower(l.email), l.created_at desc
  ), se as (
    select lower(s.to_email) as email,
           count(*) filter (where s.status in ('sent', 'bounced')) as sent,
           count(*) filter (where s.replied_at is not null) as replied,
           count(*) filter (where s.bounced_at is not null or s.status = 'bounced') as bounced,
           count(*) filter (where s.status = 'failed') as failed,
           count(distinct s.campaign_id) filter (where s.status in ('sent', 'bounced') and s.campaign_id is not null) as campaigns,
           min(s.sent_at) filter (where s.status in ('sent', 'bounced')) as first_sent_at,
           max(s.sent_at) filter (where s.status in ('sent', 'bounced')) as last_sent_at,
           max(s.replied_at) as last_replied_at,
           max(coalesce(s.bounced_at, case when s.status = 'bounced' then s.sent_at end)) as last_bounced_at
    from public.sent_emails s join em on em.email = lower(s.to_email)
    where s.user_id = auth.uid()
    group by lower(s.to_email)
  ), inb as (
    select lower(m.from_email) as email, count(*) as received
    from public.inbox_messages m join em on em.email = lower(m.from_email)
    where m.user_id = auth.uid()
    group by lower(m.from_email)
  ), camps as (
    select x.email, array_agg(distinct x.name) as names
    from (
      select lower(s.to_email) as email, c.name
      from public.sent_emails s join em on em.email = lower(s.to_email)
      join public.campaigns c on c.id = s.campaign_id
      where s.user_id = auth.uid() and s.status in ('sent', 'bounced')
      union
      select ld.email, c.name
      from ld join public.campaign_leads cl on cl.lead_id = ld.id
      join public.campaigns c on c.id = cl.campaign_id and c.user_id = auth.uid()
    ) x group by x.email
  )
  select em.email, ld.id, ld.custom_fields, ld.verification_status, ld.status, ld.list_name,
         coalesce(se.sent, 0), coalesce(se.replied, 0), coalesce(se.bounced, 0), coalesce(se.failed, 0), coalesce(se.campaigns, 0),
         coalesce(inb.received, 0),
         coalesce((select true from public.campaign_leads cl where cl.lead_id = ld.id and cl.unsubscribed_at is not null limit 1), false),
         se.first_sent_at, se.last_sent_at, se.last_replied_at, se.last_bounced_at, coalesce(camps.names, '{}')
  from em
  left join ld on ld.email = em.email
  left join se on se.email = em.email
  left join inb on inb.email = em.email
  left join camps on camps.email = em.email;
$$;
grant execute on function public.unibox_contacts(text[]) to authenticated;
