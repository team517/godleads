-- Funny IA trabaja con leads (28-12-2026): descargarlos y que entren solos en una campaña, meter una lista en una
-- campaña y mover leads de una campaña a otra. Todo se puede deshacer mientras no se les haya escrito.
-- Sólo añade: no cambia ni borra nada de lo que hay.

-- Un pedido de leads puede saber a qué campaña van y desde qué chat se pidió. `cerrado_at` = ya se llevaron y se avisó.
alter table public.lead_processing_jobs
  add column if not exists campaign_id uuid references public.campaigns(id) on delete set null,
  add column if not exists campaign_added integer not null default 0,
  add column if not exists chat_id uuid references public.ai_chats(id) on delete set null,
  add column if not exists cerrado_at timestamptz;
create index if not exists idx_lpj_por_cerrar on public.lead_processing_jobs (created_at)
  where cerrado_at is null and (campaign_id is not null or chat_id is not null);

-- Qué filas se movieron, para deshacerlo. from_campaign null = entraron desde una lista. Sólo lo tocan las funciones.
create table if not exists public.lead_moves (
  id bigint generated always as identity primary key,
  move_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  from_campaign uuid references public.campaigns(id) on delete cascade,
  to_campaign uuid not null references public.campaigns(id) on delete cascade,
  desde_lista boolean not null default false,
  cl_ids uuid[] not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists idx_lead_moves_move on public.lead_moves (move_id) where undone_at is null;
alter table public.lead_moves enable row level security;
revoke all on public.lead_moves from anon, authenticated;

-- Lista → campaña, por tandas. Se enlaza el mismo lead (como «Añadir a campaña»), sin repetir emails que ya estén y
-- sin los que no se deben escribir (inválidos, rebotados, dados de baja). p_max = 0: sólo cuenta cuántos entrarían.
create or replace function public.list_to_campaign_srv(p_user uuid, p_list uuid, p_campaign uuid, p_max integer, p_move uuid default null)
returns jsonb language plpgsql volatile security definer set search_path to 'public' as $$
declare v_ids uuid[]; v_n integer := 0;
begin
  if p_user is null
     or not exists (select 1 from campaigns c where c.id = p_campaign and c.user_id = p_user)
     or not exists (select 1 from lead_lists l where l.id = p_list and l.user_id = p_user) then
    raise exception 'lista o campaña no encontrada' using errcode = '42501';
  end if;
  if coalesce(p_max, 0) = 0 then
    select count(distinct lower(l.email)) into v_n from leads l
     where l.user_id = p_user and l.list_id = p_list
       and coalesce(l.verification_status, '') <> 'invalid' and coalesce(l.status, 'new') not in ('bounced', 'unsubscribed')
       and not exists (select 1 from leads l2 join campaign_leads c2 on c2.lead_id = l2.id and c2.campaign_id = p_campaign
                        where l2.user_id = p_user and lower(l2.email) = lower(l.email));
    return jsonb_build_object('disponibles', v_n);
  end if;
  with cand as (
    select distinct on (lower(l.email)) l.id
      from leads l
     where l.user_id = p_user and l.list_id = p_list
       and coalesce(l.verification_status, '') <> 'invalid' and coalesce(l.status, 'new') not in ('bounced', 'unsubscribed')
       and not exists (select 1 from leads l2 join campaign_leads c2 on c2.lead_id = l2.id and c2.campaign_id = p_campaign
                        where l2.user_id = p_user and lower(l2.email) = lower(l.email))
     order by lower(l.email), l.created_at
     limit least(p_max, 5000)
  ), ins as (
    insert into campaign_leads (campaign_id, lead_id) select p_campaign, id from cand
    on conflict (campaign_id, lead_id) do nothing returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from ins;
  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n > 0 and p_move is not null then
    insert into lead_moves (move_id, user_id, to_campaign, desde_lista, cl_ids) values (p_move, p_user, p_campaign, true, v_ids);
  end if;
  return jsonb_build_object('added', v_n);
end;
$$;
revoke all on function public.list_to_campaign_srv(uuid, uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.list_to_campaign_srv(uuid, uuid, uuid, integer, uuid) to service_role;

create or replace function public.list_to_campaign(p_list uuid, p_campaign uuid, p_max integer, p_move uuid default null)
returns jsonb language sql volatile security definer set search_path to 'public' as $$
  select public.list_to_campaign_srv(auth.uid(), p_list, p_campaign, p_max, p_move);
$$;
revoke all on function public.list_to_campaign(uuid, uuid, integer, uuid) from public, anon;
grant execute on function public.list_to_campaign(uuid, uuid, integer, uuid) to authenticated;

-- Campaña → campaña, por tandas. Sólo leads a los que aún NO se ha escrito y que el motor no tiene cogidos: quien ya
-- está en marcha, ha respondido o se ha dado de baja se queda donde está. Los que ya están en la otra tampoco se mueven.
-- p_campo/p_valor: sólo los que lo contengan en esa columna («email» también vale). p_max = 0: sólo cuenta.
create or replace function public.move_campaign_leads(p_from uuid, p_to uuid, p_max integer, p_campo text default null, p_valor text default null, p_move uuid default null)
returns jsonb language plpgsql volatile security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); v_ids uuid[]; v_n integer := 0;
  v_pat text := '%' || replace(replace(replace(coalesce(p_valor, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_filtra boolean := coalesce(p_campo, '') <> '' and coalesce(p_valor, '') <> '';
begin
  if v_uid is null or not exists (select 1 from campaigns c where c.id = p_from and c.user_id = v_uid)
     or (p_to is not null and (p_to = p_from or not exists (select 1 from campaigns c where c.id = p_to and c.user_id = v_uid))) then
    raise exception 'campaña no encontrada' using errcode = '42501';
  end if;
  if coalesce(p_max, 0) = 0 then
    select count(*) into v_n
      from campaign_leads cl join leads l on l.id = cl.lead_id
     where cl.campaign_id = p_from and cl.status = 'pending' and coalesce(cl.current_step, 0) = 0
       and cl.last_sent_at is null and cl.assigned_account_id is null
       and (not v_filtra or (case when p_campo = 'email' then l.email else l.custom_fields ->> p_campo end) ilike v_pat)
       and (p_to is null or not exists (select 1 from leads l2 join campaign_leads c2 on c2.lead_id = l2.id and c2.campaign_id = p_to
                                         where l2.user_id = v_uid and lower(l2.email) = lower(l.email)));
    return jsonb_build_object('disponibles', v_n);
  end if;
  if p_to is null then raise exception 'falta la campaña de destino' using errcode = '22023'; end if;
  with cand as (
    select cl.id
      from campaign_leads cl join leads l on l.id = cl.lead_id
     where cl.campaign_id = p_from and cl.status = 'pending' and coalesce(cl.current_step, 0) = 0
       and cl.last_sent_at is null and cl.assigned_account_id is null
       and (not v_filtra or (case when p_campo = 'email' then l.email else l.custom_fields ->> p_campo end) ilike v_pat)
       and not exists (select 1 from leads l2 join campaign_leads c2 on c2.lead_id = l2.id and c2.campaign_id = p_to
                        where l2.user_id = v_uid and lower(l2.email) = lower(l.email))
     order by cl.id
     limit least(p_max, 5000)
     for update of cl skip locked
  ), mov as (
    update campaign_leads cl set campaign_id = p_to, next_attempt_at = null from cand where cl.id = cand.id returning cl.id
  )
  select coalesce(array_agg(id), '{}') into v_ids from mov;
  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n > 0 and p_move is not null then
    insert into lead_moves (move_id, user_id, from_campaign, to_campaign, cl_ids) values (p_move, v_uid, p_from, p_to, v_ids);
  end if;
  return jsonb_build_object('added', v_n);
end;
$$;
revoke all on function public.move_campaign_leads(uuid, uuid, integer, text, text, uuid) from public, anon;
grant execute on function public.move_campaign_leads(uuid, uuid, integer, text, text, uuid) to authenticated;

-- Deshacer, una tanda por llamada: vuelven a su campaña (o salen, si venían de una lista; el lead sigue en su lista)
-- los que siguen sin haber recibido nada.
create or replace function public.undo_lead_move(p_move uuid)
returns jsonb language plpgsql volatile security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); m lead_moves%rowtype; v_n integer := 0;
begin
  select * into m from lead_moves where move_id = p_move and user_id = v_uid and undone_at is null order by id limit 1 for update;
  if not found then return jsonb_build_object('hechas', 0, 'total', 0, 'quedan', false); end if;
  if m.desde_lista then
    delete from campaign_leads cl where cl.id = any(m.cl_ids) and cl.campaign_id = m.to_campaign and cl.status = 'pending'
      and coalesce(cl.current_step, 0) = 0 and cl.last_sent_at is null and cl.assigned_account_id is null;
  else
    update campaign_leads cl set campaign_id = m.from_campaign where cl.id = any(m.cl_ids) and cl.campaign_id = m.to_campaign and cl.status = 'pending'
      and coalesce(cl.current_step, 0) = 0 and cl.last_sent_at is null and cl.assigned_account_id is null
      and not exists (select 1 from campaign_leads x where x.campaign_id = m.from_campaign and x.lead_id = cl.lead_id);
  end if;
  get diagnostics v_n = row_count;
  update lead_moves set undone_at = now() where id = m.id;
  return jsonb_build_object('hechas', v_n, 'total', array_length(m.cl_ids, 1),
    'quedan', exists (select 1 from lead_moves where move_id = p_move and user_id = v_uid and undone_at is null));
end;
$$;
revoke all on function public.undo_lead_move(uuid) from public, anon;
grant execute on function public.undo_lead_move(uuid) to authenticated;

-- Cómo están los leads de una campaña, en una consulta.
create or replace function public.campaign_leads_estado(p_campaign uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'total', count(*),
    'sin_escribirles', count(*) filter (where cl.status = 'pending' and cl.last_sent_at is null),
    'en_marcha', count(*) filter (where cl.status = 'in_progress' or (cl.status = 'pending' and cl.last_sent_at is not null)),
    'secuencia_terminada', count(*) filter (where cl.status = 'completed'),
    'respondieron', count(*) filter (where cl.status = 'replied'),
    'rebotados_o_fallidos', count(*) filter (where cl.status in ('bounced', 'failed')),
    'de_baja', count(*) filter (where cl.status = 'unsubscribed'))
  from campaign_leads cl join campaigns c on c.id = cl.campaign_id
  where cl.campaign_id = p_campaign and c.user_id = auth.uid();
$$;
revoke all on function public.campaign_leads_estado(uuid) from public, anon;
grant execute on function public.campaign_leads_estado(uuid) to authenticated;

notify pgrst, 'reload schema';
