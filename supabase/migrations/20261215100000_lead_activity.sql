-- Historial por contacto para la puntuación en Contactos (15-12-2026).
-- Devuelve, por lead del usuario, lo que ha pasado en sus campañas de correo.
create or replace function public.lead_activity(p_ids uuid[])
returns table (lead_id uuid, sent bigint, opened bigint, replied bigint, bounced bigint, failed bigint, campaigns bigint,
               unsubscribed boolean, last_sent_at timestamptz, last_opened_at timestamptz, last_replied_at timestamptz, last_bounced_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select l.id,
         count(e.id) filter (where e.status in ('sent', 'bounced')),
         count(e.id) filter (where e.opened_at is not null),
         count(e.id) filter (where e.replied_at is not null),
         count(e.id) filter (where e.bounced_at is not null or e.status = 'bounced'),
         count(e.id) filter (where e.status = 'failed'),
         count(distinct e.campaign_id) filter (where e.status in ('sent', 'bounced')),
         exists (select 1 from public.campaign_leads cl where cl.lead_id = l.id and cl.unsubscribed_at is not null),
         max(e.sent_at) filter (where e.status in ('sent', 'bounced')),
         max(e.opened_at),
         max(e.replied_at),
         max(coalesce(e.bounced_at, case when e.status = 'bounced' then e.sent_at end))
  from public.leads l
  left join public.sent_emails e on e.lead_id = l.id and e.user_id = l.user_id
  where l.user_id = auth.uid() and l.id = any (p_ids)
  group by l.id;
$$;
grant execute on function public.lead_activity(uuid[]) to authenticated;
create index if not exists sent_emails_lead_idx on public.sent_emails (lead_id);
