-- Funny Verified (29-12-2026): subes una lista, se comprueba correo a correo con el proveedor y te la descargas.
-- · La lista y su resultado viven en un almacén PRIVADO: <usuario>/<verificación>/…
-- · La fila la escribe SIEMPRE el servidor (función funny-verified): cobra coins, así que desde la web sólo se lee.
create table if not exists public.email_verifications (
  id               uuid primary key,
  user_id          uuid not null references auth.users(id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 200),
  source           text not null default 'file' check (source in ('file', 'list')),
  list_id          uuid references public.lead_lists(id) on delete set null,
  email_column     text not null default 'email',
  total_rows       integer not null default 0,
  unique_emails    integer not null default 0,
  status           text not null default 'sending' check (status in ('sending', 'running', 'done', 'stopped', 'error')),
  percent          integer not null default 0,
  seconds_left     integer,
  ok               integer not null default 0,
  catch_all        integer not null default 0,
  unknown          integer not null default 0,
  invalid          integer not null default 0,
  disposable       integer not null default 0,
  notify           boolean not null default true,
  coins_charged    integer not null default 0,
  coins_refunded   integer not null default 0,
  error            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  finished_at      timestamptz,
  -- Sólo para el servidor: no se enseñan en la web.
  provider_file_id text,
  provider_status  text,
  provider_error   text,
  payer_id         uuid,
  stop_asked_at    timestamptz
);
create index if not exists email_verifications_user_idx on public.email_verifications (user_id, created_at desc);
create index if not exists email_verifications_open_idx on public.email_verifications (updated_at) where status in ('sending', 'running');

alter table public.email_verifications enable row level security;
drop policy if exists "verificaciones: owner read" on public.email_verifications;
create policy "verificaciones: owner read" on public.email_verifications for select to authenticated using (user_id = auth.uid());
revoke all on public.email_verifications from anon, authenticated;
grant select (id, user_id, name, source, list_id, email_column, total_rows, unique_emails, status, percent, seconds_left, ok, catch_all,
  unknown, invalid, disposable, notify, coins_charged, coins_refunded, error, created_at, updated_at, finished_at)
  on public.email_verifications to authenticated;
grant all on public.email_verifications to service_role;

insert into storage.buckets (id, name, public, file_size_limit)
values ('funny-verified', 'funny-verified', false, 52428800)
on conflict (id) do nothing;
-- Cada persona sólo sube y ve lo de su carpeta. El borrado lo hace la función (con su fila).
drop policy if exists "funny verified: owner insert" on storage.objects;
create policy "funny verified: owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'funny-verified' and (storage.foldername(name))[1] = auth.uid()::text
              and storage.filename(name) in ('original.csv.gz', 'correos.csv'));
drop policy if exists "funny verified: owner select" on storage.objects;
create policy "funny verified: owner select" on storage.objects for select to authenticated
  using (bucket_id = 'funny-verified' and (storage.foldername(name))[1] = auth.uid()::text);

-- Si se verificó una de tus listas, el resultado se apunta en sus contactos (el motor no escribe a los 'invalid').
-- p_rows: [{ "e": "correo", "s": "valid|risky|invalid" }]
create or replace function public.apply_email_verification(p_user uuid, p_list uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update leads l set verification_status = r.s
    from (select lower(x->>'e') as e, x->>'s' as s from jsonb_array_elements(p_rows) x) r
   where l.user_id = p_user and l.list_id = p_list and lower(l.email) = r.e
     and r.s in ('valid', 'risky', 'invalid') and l.verification_status is distinct from r.s;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.apply_email_verification(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_email_verification(uuid, uuid, jsonb) to service_role;

-- Cada minuto, y SÓLO si hay alguna lista en marcha: así termina y avisa aunque cierres la página.
-- La llamada (dirección y secreto) se copia de otra tarea que ya existe; aquí no se escribe ninguna clave.
select cron.schedule('funny-verified', '* * * * *',
  (select regexp_replace(replace(command, '/functions/v1/send-reminders', '/functions/v1/funny-verified'), '\s*;?\s*$', '')
          || ' where exists (select 1 from public.email_verifications where status in (''sending'', ''running''))'
     from cron.job where jobname = 'send-reminders-every-5-min'));

notify pgrst, 'reload schema';
