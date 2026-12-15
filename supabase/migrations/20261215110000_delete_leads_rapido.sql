-- «Eliminar todos» rápido (15-12-2026). Antes el navegador bajaba todos los ids y llamaba a
-- bulk_delete_leads de 100 en 100 (unas 215 llamadas para 20.000 leads). Ahora el servidor
-- borra una tanda grande por llamada y devuelve cuántos quedan; el navegador repite hasta 0.
-- Mismo alcance que la lista de Contactos: solo leads propios que no son «solo de campaña».
create or replace function public.delete_my_leads(p_list_id uuid default null, p_limit int default 2000)
returns table (deleted int, remaining bigint)
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  n int;
begin
  select array_agg(id) into ids from (
    select id from public.leads
    where user_id = auth.uid() and is_campaign_only = false
      and (p_list_id is null or list_id = p_list_id)
    order by id limit greatest(1, least(p_limit, 5000))
  ) s;
  if ids is null then
    return query select 0, 0::bigint;
    return;
  end if;
  delete from public.message_reminders r using public.inbox_messages m
    where r.message_id = m.id and m.lead_id = any(ids);
  delete from public.inbox_messages where lead_id = any(ids);
  delete from public.sent_emails where lead_id = any(ids);
  delete from public.campaign_leads where lead_id = any(ids);
  delete from public.leads where id = any(ids);
  get diagnostics n = row_count;
  return query select n, (select count(*) from public.leads
    where user_id = auth.uid() and is_campaign_only = false and (p_list_id is null or list_id = p_list_id));
end;
$$;
revoke all on function public.delete_my_leads(uuid, int) from public;
grant execute on function public.delete_my_leads(uuid, int) to authenticated;
-- El índice sent_emails_lead_idx de la migración anterior duplicaba idx_sent_emails_lead_id.
drop index if exists public.sent_emails_lead_idx;
create index if not exists idx_message_reminders_message_id on public.message_reminders (message_id);
