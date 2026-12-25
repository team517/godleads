-- Personalización · botón «Corrección» (26-12-2026): los leads con error se rehacen y los que ya
-- están escritos se revisan uno a uno contra los datos del lead. Se elige lista entera o leads sueltos.
-- Además, `aviso`: si la IA se queda sin saldo o va saturada, la lista espera sin gastar intentos.
set lock_timeout = '8s';
alter table public.personalization_csv_jobs
  add column if not exists aviso text,                                  -- ia_sin_saldo | clave_sin_saldo | clave_mala | ia_saturada
  add column if not exists rev_todos boolean not null default false,    -- se revisa la lista entera
  add column if not exists rev_desde timestamptz,                       -- cuándo empezó la corrección
  add column if not exists rev_total integer,
  add column if not exists rev_hechos integer,
  add column if not exists rev_corregidos integer,
  add column if not exists rev_rehechos integer,
  add column if not exists rev_fallos integer;
alter table public.personalization_csv_rows
  add column if not exists revisar boolean not null default false,      -- elegido a mano para revisar
  add column if not exists revision text,                               -- rehacer | rehecho | ok | corregido | fallo
  add column if not exists revisado_at timestamptz,
  add column if not exists revision_nota text,                          -- qué se arregló
  add column if not exists antes text;                                  -- el texto anterior a la corrección

create index if not exists personalization_csv_rows_error_idx on public.personalization_csv_rows (job_id, idx) where done and error is not null;
create index if not exists personalization_csv_rows_revisar_idx on public.personalization_csv_rows (job_id, idx) where revisar;
create index if not exists personalization_csv_rows_revisado_idx on public.personalization_csv_rows (job_id, revisado_at) where revisado_at is not null;
create index if not exists personalization_csv_rows_sin_revisar_idx on public.personalization_csv_rows (job_id, idx) where done and error is null and revisado_at is null;

-- Pone en marcha la corrección de UNA lista (entera o sólo los leads `p_idx`). Todo o nada.
create or replace function public.personalizacion_corregir(p_job uuid, p_idx integer[] default null)
returns json language plpgsql security definer set search_path = public as $$
declare j record; v_rehacer int := 0; v_revisar int := 0; v_hechos int := 0; v_curso boolean; v_pend int;
begin
  select id, status, storage, rev_total, rev_hechos, rev_todos, rev_desde into j
    from personalization_csv_jobs where id = p_job and user_id = auth.uid() for update;
  if not found then raise exception 'No encuentro esa lista'; end if;
  if j.storage <> 'rows' then raise exception 'Esta lista es muy antigua: vuelve a subirla para corregirla'; end if;
  if j.status = 'uploading' then raise exception 'La lista todavía se está subiendo'; end if;
  v_curso := j.rev_total is not null and coalesce(j.rev_hechos, 0) < j.rev_total;

  -- Los que salieron con error se rehacen desde cero.
  update personalization_csv_rows
     set done = false, attempts = 0, error = null, message = null, revision = 'rehacer', revisado_at = null, revisar = false, revision_nota = null
   where job_id = p_job and done and error is not null and (p_idx is null or idx = any(p_idx));
  get diagnostics v_rehacer = row_count;

  if p_idx is null then
    -- Los que no se pudieron revisar la otra vez entran de nuevo; los ya revisados no se repiten.
    update personalization_csv_rows set revisado_at = null, revision = null
     where job_id = p_job and revisado_at is not null and revision = 'fallo';
    select count(*) into v_revisar from personalization_csv_rows
     where job_id = p_job and done and error is null and revisado_at is null;
  else
    -- Elegidos a mano: se revisan aunque ya se hubieran revisado antes.
    update personalization_csv_rows set revisar = true, revisado_at = null, revision = null
     where job_id = p_job and idx = any(p_idx) and done and error is null and not revisar;
    get diagnostics v_revisar = row_count;
  end if;
  if v_rehacer + v_revisar = 0 then return json_build_object('rehacer', 0, 'revisar', 0); end if;

  -- Lo que queda por corregir en total (por si ya había una corrección en marcha).
  if p_idx is null or (v_curso and j.rev_todos) then
    -- Lista entera: también cuentan los que aún se están escribiendo, que se revisan al acabar.
    select count(*) into v_pend from personalization_csv_rows where job_id = p_job and (not done or (error is null and revisado_at is null));
  else
    select count(*) into v_pend from personalization_csv_rows where job_id = p_job and (revisar or (not done and revision = 'rehacer'));
  end if;
  if v_curso then v_hechos := coalesce(j.rev_hechos, 0); end if;

  update personalization_csv_jobs set
    status = case when status in ('completed', 'cancelled', 'error') then 'pending' else status end,
    done = greatest(0, coalesce(done, 0) - v_rehacer), failed = greatest(0, coalesce(failed, 0) - v_rehacer),
    rev_todos = (p_idx is null) or (v_curso and rev_todos),
    rev_desde = case when v_curso then rev_desde else now() end,
    rev_total = v_hechos + v_pend, rev_hechos = v_hechos,
    rev_corregidos = case when v_curso then rev_corregidos else 0 end,
    rev_rehechos = case when v_curso then rev_rehechos else 0 end,
    rev_fallos = case when v_curso then rev_fallos else 0 end,
    updated_at = now()
  where id = p_job;
  return json_build_object('rehacer', v_rehacer, 'revisar', v_revisar);
end $$;

-- Cuántos leads de cada lista tienen error y cuántos están ya revisados (para el diálogo).
create or replace function public.personalizacion_correccion_resumen(p_jobs uuid[])
returns table (job_id uuid, errores integer, revisados integer)
language sql stable security definer set search_path = public as $$
  select j.id,
    (select count(*)::int from personalization_csv_rows r where r.job_id = j.id and r.done and r.error is not null),
    (select count(*)::int from personalization_csv_rows r where r.job_id = j.id and r.revisado_at is not null and r.done and r.error is null and r.revision is distinct from 'fallo')
  from personalization_csv_jobs j where j.id = any(p_jobs) and j.user_id = auth.uid();
$$;
revoke all on function public.personalizacion_corregir(uuid, integer[]) from public, anon;
revoke all on function public.personalizacion_correccion_resumen(uuid[]) from public, anon;
grant execute on function public.personalizacion_corregir(uuid, integer[]) to authenticated;
grant execute on function public.personalizacion_correccion_resumen(uuid[]) to authenticated;
