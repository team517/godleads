-- LinkedIn (13-12-2026): paso "Seguir" y flujo de Seguidores.
-- Cada cuenta puede seguir a gente a diario (POST /users/me/follow/{id} de Unipile) con su propio tope,
-- dentro de su horario y con las mismas pausas al azar que el resto de acciones.

alter table public.linkedin_accounts add column if not exists daily_follows int not null default 30;
alter table public.linkedin_accounts drop constraint if exists linkedin_accounts_limits_chk;
alter table public.linkedin_accounts add constraint linkedin_accounts_limits_chk check (
  daily_invites between 1 and 50 and daily_messages between 1 and 100 and daily_visits between 0 and 100
  and daily_follows between 0 and 100
  and send_start_hour between 0 and 23 and send_end_hour between 1 and 24 and send_end_hour > send_start_hour
);

alter table public.linkedin_steps drop constraint if exists linkedin_steps_kind_chk;
alter table public.linkedin_steps add constraint linkedin_steps_kind_chk check (kind in ('visit', 'invite', 'message', 'email', 'whatsapp', 'follow'));
alter table public.linkedin_activity drop constraint if exists linkedin_activity_kind_chk;
alter table public.linkedin_activity add constraint linkedin_activity_kind_chk
  check (kind in ('visit', 'check', 'invite', 'message', 'accepted', 'reply', 'withdraw', 'email', 'whatsapp', 'follow'));

-- Estadísticas: también los seguidos.
drop function if exists public.linkedin_campaign_stats();
create or replace function public.linkedin_campaign_stats()
returns table (campaign_id uuid, total bigint, queued bigint, invited bigint, accepted bigint, replied bigint,
               finished bigint, not_accepted bigint, failed bigint, invites_sent bigint, messages_sent bigint, emails_sent bigint, whatsapp_sent bigint, follows_sent bigint)
language sql stable security invoker set search_path = public as $$
  select c.id,
         count(l.id),
         count(l.id) filter (where l.status in ('pending', 'active')),
         count(l.id) filter (where l.invited_at is not null),
         count(l.id) filter (where l.connected_at is not null),
         count(l.id) filter (where l.status = 'replied'),
         count(l.id) filter (where l.status = 'finished'),
         count(l.id) filter (where l.withdrawn_at is not null or l.status = 'not_accepted'),
         count(l.id) filter (where l.status in ('failed', 'skipped')),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'invite' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'message' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'email' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'whatsapp' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'follow' and a.ok)
  from public.linkedin_campaigns c
  left join public.linkedin_leads l on l.campaign_id = c.id
  where c.user_id = auth.uid()
  group by c.id;
$$;
revoke all on function public.linkedin_campaign_stats() from public, anon;
grant execute on function public.linkedin_campaign_stats() to authenticated;
