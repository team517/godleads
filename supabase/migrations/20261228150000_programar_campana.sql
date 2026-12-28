-- Programar campaña (28-12-2026): dejar puesto qué día y a qué hora arranca una campaña sola.
-- Tabla aparte (una fila por campaña programada): no se toca `campaigns` ni el motor de envío. A su hora, el
-- vigilante (pg_cron, cada minuto) hace lo mismo que el botón «Lanzar campaña»: la pone en «active».
-- Si a esa hora le falta algo (cuentas, leads o mensajes) no la lanza: lo deja escrito en `error` y la web lo dice.

create table if not exists public.campaign_starts (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  run_at      timestamptz not null,
  status      text not null default 'scheduled' check (status in ('scheduled', 'failed')),
  error       text,
  created_at  timestamptz not null default now()
);
create index if not exists campaign_starts_due_idx on public.campaign_starts (run_at) where status = 'scheduled';
create index if not exists campaign_starts_user_idx on public.campaign_starts (user_id);

-- RLS: cada usuario ve y programa sólo sus campañas; «failed» sólo lo escribe el vigilante.
alter table public.campaign_starts enable row level security;
drop policy if exists "campaign_starts_own" on public.campaign_starts;
create policy "campaign_starts_own" on public.campaign_starts
  for all to authenticated using (user_id = auth.uid()) with check (
    user_id = auth.uid() and status = 'scheduled'
    and exists (select 1 from public.campaigns c where c.id = campaign_id and c.user_id = auth.uid())
  );
revoke all on public.campaign_starts from anon;
grant select, insert, update, delete on public.campaign_starts to authenticated;

-- Lanzada a mano antes de la fecha: la programación se borra (si no, al pausarla después volvería a arrancar sola).
create or replace function public.campaign_starts_clear()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.campaign_starts where campaign_id = new.id;
  return null;
end $$;
revoke all on function public.campaign_starts_clear() from public, anon, authenticated;
drop trigger if exists trg_campaign_starts_clear on public.campaigns;
create trigger trg_campaign_starts_clear after update of status on public.campaigns
  for each row when (new.status in ('active', 'completed') and old.status is distinct from new.status)
  execute function public.campaign_starts_clear();

-- Vigilante: lanza las que ya tocan, con las mismas comprobaciones que el botón.
create or replace function public.run_campaign_starts()
returns int language plpgsql security definer set search_path = public as $$
declare r record; v_err text; n int := 0;
begin
  for r in
    select s.campaign_id, c.user_id, c.status as cstatus, c.admin_paused, c.account_tags
      from campaign_starts s join campaigns c on c.id = s.campaign_id
     where s.status = 'scheduled' and s.run_at <= now()
     order by s.run_at
     limit 100
       for update of s skip locked
  loop
    begin
      if r.cstatus in ('active', 'completed') then
        delete from campaign_starts where campaign_id = r.campaign_id;
        continue;
      end if;
      v_err := case
        when r.admin_paused then 'La campaña está pausada por el administrador.'
        when not exists (select 1 from campaign_accounts ca where ca.campaign_id = r.campaign_id)
         and not (coalesce(cardinality(r.account_tags), 0) > 0
                  and exists (select 1 from email_accounts a where a.user_id = r.user_id and a.tags && r.account_tags))
          then 'No tenía ninguna cuenta de email asignada.'
        when not exists (select 1 from campaign_leads cl where cl.campaign_id = r.campaign_id) then 'No tenía ningún lead.'
        when not exists (select 1 from campaign_steps st where st.campaign_id = r.campaign_id) then 'No tenía ningún mensaje en la secuencia.'
      end;
      if v_err is not null then
        update campaign_starts set status = 'failed', error = v_err where campaign_id = r.campaign_id;
        continue;
      end if;
      update campaigns set status = 'active' where id = r.campaign_id;   -- el trigger borra la fila de campaign_starts
      n := n + 1;
    exception when others then
      update campaign_starts set status = 'failed', error = left(sqlerrm, 300) where campaign_id = r.campaign_id;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.run_campaign_starts() from public, anon, authenticated;

select cron.unschedule('campaign-starts') where exists (select 1 from cron.job where jobname = 'campaign-starts');
select cron.schedule('campaign-starts', '* * * * *', $$select public.run_campaign_starts()$$);

notify pgrst, 'reload schema';
