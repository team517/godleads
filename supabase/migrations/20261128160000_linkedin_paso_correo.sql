-- LinkedIn (28-11-2026): paso "Correo" en las secuencias y correo de cada contacto.
-- Si después de los mensajes de LinkedIn no ha respondido (o no aceptó la invitación), se le envía un
-- correo desde un buzón de Funnyleads del usuario. Sale por la cola de respuestas programadas
-- (scheduled_replies → send-email): misma firma, registro en Enviados y su hilo del Unibox.

alter table public.linkedin_steps add column if not exists subject text not null default '';
alter table public.linkedin_steps drop constraint if exists linkedin_steps_kind_chk;
alter table public.linkedin_steps add constraint linkedin_steps_kind_chk check (kind in ('visit', 'invite', 'message', 'email'));
alter table public.linkedin_steps drop constraint if exists linkedin_steps_subject_chk;
alter table public.linkedin_steps add constraint linkedin_steps_subject_chk check (char_length(subject) <= 300);

alter table public.linkedin_activity drop constraint if exists linkedin_activity_kind_chk;
alter table public.linkedin_activity add constraint linkedin_activity_kind_chk
  check (kind in ('visit', 'check', 'invite', 'message', 'accepted', 'reply', 'withdraw', 'email'));

alter table public.linkedin_campaigns add column if not exists email_account_id uuid references public.email_accounts(id) on delete set null;
alter table public.linkedin_leads add column if not exists email text;

-- La campaña sólo puede usar un buzón del propio usuario.
drop policy if exists "li_campaigns_own" on public.linkedin_campaigns;
create policy "li_campaigns_own" on public.linkedin_campaigns for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (account_id is null or exists (select 1 from public.linkedin_accounts a where a.id = account_id and a.user_id = auth.uid()))
    and (email_account_id is null or exists (select 1 from public.email_accounts e where e.id = email_account_id and e.user_id = auth.uid()))
  );

-- Estadísticas: también los correos enviados.
drop function if exists public.linkedin_campaign_stats();
create or replace function public.linkedin_campaign_stats()
returns table (campaign_id uuid, total bigint, queued bigint, invited bigint, accepted bigint, replied bigint,
               finished bigint, not_accepted bigint, failed bigint, invites_sent bigint, messages_sent bigint, emails_sent bigint)
language sql stable security invoker set search_path = public as $$
  select c.id,
         count(l.id),
         count(l.id) filter (where l.status in ('pending', 'active')),
         count(l.id) filter (where l.invited_at is not null),
         count(l.id) filter (where l.connected_at is not null),
         count(l.id) filter (where l.status = 'replied'),
         count(l.id) filter (where l.status = 'finished'),
         count(l.id) filter (where l.status = 'not_accepted'),
         count(l.id) filter (where l.status in ('failed', 'skipped')),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'invite' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'message' and a.ok),
         (select count(*) from public.linkedin_activity a where a.campaign_id = c.id and a.kind = 'email' and a.ok)
  from public.linkedin_campaigns c
  left join public.linkedin_leads l on l.campaign_id = c.id
  where c.user_id = auth.uid()
  group by c.id;
$$;
revoke all on function public.linkedin_campaign_stats() from public, anon;
grant execute on function public.linkedin_campaign_stats() to authenticated;
