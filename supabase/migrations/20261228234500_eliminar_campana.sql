-- Eliminar una campaña SIEMPRE, también en marcha y con miles de envíos (28-12-2026).
-- Antes la web borraba en directo: al quitar la campaña había que desenganchar uno a uno sus correos enviados
-- (hasta 64.000) y la base de datos corta a los 8 s, así que se quedaba a medias: sin leads ni cuentas, pero viva.
-- Ahora: delete_campaign() la para y la esconde al momento, y un trabajo de cada minuto la borra por partes.
-- Los correos enviados y las respuestas NO se borran (historial, Unibox, límites por buzón): sólo se sueltan.

alter table public.campaigns add column if not exists deleted_at timestamptz;

-- Una campaña eliminada no existe para nadie desde la web (tampoco sus pasos, cuentas y leads: sus reglas pasan por aquí).
drop policy if exists "campaigns_sin_eliminadas" on public.campaigns;
create policy "campaigns_sin_eliminadas" on public.campaigns as restrictive for all to authenticated
  using (deleted_at is null) with check (deleted_at is null);

create or replace function public.delete_campaign(p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_dueno uuid; v_borrada timestamptz;
begin
  if v_uid is null then raise exception 'Inicia sesión para eliminar la campaña'; end if;
  select user_id, deleted_at into v_dueno, v_borrada from campaigns where id = p_id for update;
  if not found then return false; end if;                       -- ya no existe: nada que hacer
  if v_dueno is distinct from v_uid then raise exception 'No tienes permiso para eliminar esta campaña'; end if;
  if v_borrada is not null then return true; end if;
  -- Primero lo que podría volver a ponerla en marcha o seguir trabajando para ella.
  delete from campaign_starts where campaign_id = p_id;
  delete from campaign_schedule_items where campaign_id = p_id;
  delete from campaign_folder_items where campaign_id = p_id;
  delete from personalization_jobs where campaign_id = p_id;
  delete from verification_jobs where campaign_id = p_id;
  update lead_processing_jobs set campaign_id = null where campaign_id = p_id;
  update campaigns set deleted_at = now(), status = case when status = 'active' then 'paused' else status end where id = p_id;
  delete from campaign_accounts where campaign_id = p_id;
  return true;
end $$;
revoke all on function public.delete_campaign(uuid) from public, anon;
grant execute on function public.delete_campaign(uuid) to authenticated;

-- Una tanda del borrado. 'mas' = queda trabajo; 'espera' = aún no toca o hay filas ocupadas; 'hecho' = borrada.
create or replace function public._purge_campaign_batch(p_id uuid, p_n integer default 1000)
returns text language plpgsql set search_path = public as $$
declare n int; v_borrada timestamptz;
begin
  select deleted_at into v_borrada from campaigns where id = p_id;
  if not found then return 'hecho'; end if;
  if v_borrada is null then raise exception 'La campaña % no está eliminada', p_id; end if;

  delete from campaign_leads where id in (select id from campaign_leads where campaign_id = p_id limit p_n for update skip locked);
  get diagnostics n = row_count; if n > 0 then return 'mas'; end if;
  update sent_emails set campaign_id = null, campaign_step_id = null
    where id in (select id from sent_emails where campaign_id = p_id limit p_n for update skip locked);
  get diagnostics n = row_count; if n > 0 then return 'mas'; end if;
  update sent_emails set campaign_step_id = null
    where id in (select s.id from sent_emails s where s.campaign_step_id in (select id from campaign_steps where campaign_id = p_id) limit p_n for update skip locked);
  get diagnostics n = row_count; if n > 0 then return 'mas'; end if;
  update inbox_messages set campaign_id = null where id in (select id from inbox_messages where campaign_id = p_id limit p_n for update skip locked);
  get diagnostics n = row_count; if n > 0 then return 'mas'; end if;

  if exists (select 1 from campaign_leads where campaign_id = p_id) or exists (select 1 from sent_emails where campaign_id = p_id)
     or exists (select 1 from inbox_messages where campaign_id = p_id) then return 'espera'; end if;
  -- El motor puede estar acabando la tanda que empezó antes de eliminarla (55 s): hasta que pase, la fila se queda para
  -- que ese envío se apunte en el historial y no se pierda.
  if v_borrada > now() - interval '3 minutes' then return 'espera'; end if;
  delete from campaigns where id = p_id;
  return 'hecho';
end $$;
revoke all on function public._purge_campaign_batch(uuid, integer) from public, anon, authenticated;

-- Cada minuto, con un COMMIT por tanda: no bloquea al motor y, si se corta, sigue por donde iba.
create or replace procedure public.purge_deleted_campaigns()
language plpgsql as $$
declare v_ini timestamptz := clock_timestamp(); v_ids uuid[]; v_id uuid; r text;
begin
  if not pg_try_advisory_lock(7320261228) then return; end if;   -- la vuelta anterior aún trabaja
  -- Orden al azar: si una se atasca, no tapa a las demás.
  select array_agg(id order by random()) into v_ids from public.campaigns where deleted_at is not null;
  foreach v_id in array coalesce(v_ids, '{}'::uuid[]) loop
    loop
      r := public._purge_campaign_batch(v_id);
      commit;
      exit when r <> 'mas';
      if clock_timestamp() - v_ini > interval '45 seconds' then perform pg_advisory_unlock(7320261228); return; end if;
      perform pg_sleep(0.05);
    end loop;
  end loop;
  perform pg_advisory_unlock(7320261228);
end $$;
revoke all on procedure public.purge_deleted_campaigns() from public, anon, authenticated;

select cron.schedule('purge-deleted-campaigns', '* * * * *', $$call public.purge_deleted_campaigns()$$);
