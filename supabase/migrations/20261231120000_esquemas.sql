-- Esquemas de seguimiento (31-12-2026): el cliente contesta, eliges en qué punto está y sale su serie de mensajes.
-- Va aparte de follow_ups (los seguimientos sueltos siguen igual). Todo lo escribe la función `esquemas`: desde la
-- web estas tablas sólo se leen, así nadie puede programar un envío saltándose las comprobaciones.
create table if not exists public.esquemas (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 1 and 60),
  cuando      text not null default '',
  color       text not null default 'k5',
  hora        text not null default '10:00',
  pide_fecha  boolean not null default false,
  pasos       jsonb not null default '[]'::jsonb,
  caminos     jsonb not null default '[]'::jsonb,
  posicion    integer not null default 0,
  archivado_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists esquemas_owner_idx on public.esquemas (owner_id, posicion) where archivado_at is null;

create table if not exists public.esquemas_ajustes (
  owner_id   uuid primary key references auth.users(id) on delete cascade,
  mi_nombre  text not null default '',
  enlace     text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.esquema_personas (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users(id) on delete cascade,
  account_id   uuid references public.email_accounts(id) on delete set null,
  email        text not null check (email = lower(email)),
  nombre       text not null default '',
  empresa      text not null default '',
  datos        jsonb not null default '{}'::jsonb,
  -- Sin esquema = un mensaje suelto. El nombre y el color se guardan por si el esquema se borra después.
  esquema_id   uuid references public.esquemas(id) on delete set null,
  esquema_nombre text not null default '',
  esquema_color  text not null default 'k6',
  estado       text not null default 'activo' check (estado in ('activo', 'esperando', 'pausado', 'cliente', 'fuera')),
  motivo       text check (motivo in ('respuesta', 'reunion', 'llamada', 'fin', 'error', 'yo')),
  aviso        text,
  respuesta    text,
  respuesta_at timestamptz,
  respuesta_id uuid,
  -- Lo que Funny cree: sólo se enseña, nunca se aplica solo.
  leida        boolean not null default true,
  lecturas     integer not null default 0,
  lectura      jsonb,
  asunto       text not null default '',
  hilo_id      text,
  hilo_refs    text,
  historial    jsonb not null default '[]'::jsonb,
  -- Sólo cuenta como respuesta lo que entra después de este momento.
  visto_at     timestamptz not null default now(),
  desde        timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists esquema_personas_una on public.esquema_personas (owner_id, email);
create index if not exists esquema_personas_vivas on public.esquema_personas (estado) where estado in ('activo', 'esperando', 'pausado');

create table if not exists public.esquema_envios (
  id          uuid primary key default gen_random_uuid(),
  persona_id  uuid not null references public.esquema_personas(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  vuelta      integer not null default 0,
  orden       integer not null,
  tipo        text not null check (tipo in ('msg', 'pdf', 'meet', 'call')),
  nombre      text not null default '',
  dia         integer not null default 0,
  texto       text not null default '',
  adjuntos    jsonb not null default '[]'::jsonb,
  cuando      timestamptz not null,
  estado      text not null default 'pendiente' check (estado in ('pendiente', 'enviando', 'enviado', 'hecho', 'saltado', 'cancelado', 'error')),
  forzado     boolean not null default false,
  intentos    integer not null default 0,
  nota        text,
  message_id  text,
  enviado_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists esquema_envios_orden on public.esquema_envios (persona_id, vuelta, orden);
create index if not exists esquema_envios_toca on public.esquema_envios (cuando) where estado in ('pendiente', 'enviando');
create index if not exists esquema_envios_mid on public.esquema_envios (lower(message_id)) where message_id is not null;

do $$ declare t text; begin
  foreach t in array array['esquemas', 'esquemas_ajustes', 'esquema_personas', 'esquema_envios'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "esquemas: owner read" on public.%I', t);
    execute format('create policy "esquemas: owner read" on public.%I for select to authenticated using (owner_id = auth.uid())', t);
  end loop;
end $$;

-- Lo que ha pasado con cada cliente desde la última vez: ha escrito (aunque sea desde otra dirección, si contesta a
-- uno de nuestros mensajes), ha reservado una reunión o su correo no existe.
create or replace function public.esquemas_novedades(p_owner uuid default null)
returns table (persona_id uuid, que text, mensaje_id uuid, cuando timestamptz)
language sql stable security definer set search_path = public as $$
  with vivas as (
    select * from esquema_personas p
     where p.estado in ('activo', 'esperando', 'pausado') and (p_owner is null or p.owner_id = p_owner)
  ), nuevas as (
    -- A qué mensajes contesta cada correo reciente. El identificador se guarda unas veces con < > y otras sin ellos.
    select m.id, m.user_id, m.created_at, lower(x.rid) as rid
      from inbox_messages m
      cross join lateral regexp_split_to_table(coalesce(m.in_reply_to, '') || ' ' || coalesce(m.ref_chain, ''), '[\s<>,]+') as x(rid)
     where m.user_id in (select owner_id from vivas) and m.created_at > now() - interval '2 days' and not m.is_archived
       and coalesce(m.is_sent, false) = false and coalesce(m.is_warmup, false) = false and x.rid <> ''
       and not exists (select 1 from email_accounts a where a.user_id = m.user_id and lower(a.email) = lower(m.from_email))
  )
  select p.id, 'mensaje', m.id, m.created_at
    from vivas p join inbox_messages m on m.user_id = p.owner_id and lower(m.from_email) = p.email
   where m.created_at > p.visto_at and m.received_at > p.desde - interval '2 days'
     and coalesce(m.is_sent, false) = false and coalesce(m.is_warmup, false) = false
  union
  select p.id, 'mensaje', m.id, m.created_at
    from vivas p join esquema_envios e on e.persona_id = p.id and e.message_id is not null
    join nuevas m on m.user_id = p.owner_id and m.rid = lower(trim(both '<> ' from e.message_id)) and m.created_at > p.visto_at
  union
  select p.id, 'reunion', null::uuid, max(b.created_at)
    from vivas p join bookings b on b.user_id = p.owner_id and lower(b.email) = p.email and b.status = 'confirmed' and b.created_at > p.visto_at
   group by p.id
  union
  select p.id, 'rebote', null::uuid, i.last_seen
    from vivas p join invalid_recipients i on lower(i.address) = p.email
   where i.last_seen > p.visto_at and exists (select 1 from esquema_envios e where e.persona_id = p.id and e.enviado_at is not null and e.enviado_at < i.last_seen)
$$;
revoke all on function public.esquemas_novedades(uuid) from public, anon, authenticated;
grant execute on function public.esquemas_novedades(uuid) to service_role;

-- La conversación con alguien: lo último que nos escribió y lo último que le mandamos, en cualquiera de sus buzones.
create or replace function public.esquemas_hilo(p_owner uuid, p_email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'suyo', (select to_jsonb(x) from (select id, account_id, message_id, ref_chain, subject, from_name, received_at as cuando, left(body_text, 6000) as body_text, left(body_html, 20000) as body_html
               from inbox_messages where user_id = p_owner and lower(from_email) = lower(p_email)
                and coalesce(is_sent, false) = false and coalesce(is_warmup, false) = false and auto_signal is null
               order by received_at desc limit 1) x),
    'nuestro', (select to_jsonb(y) from (select account_id, smtp_message_id as message_id, subject, sent_at as cuando
               from sent_emails where user_id = p_owner and lower(to_email) = lower(p_email) and sent_at is not null
               order by sent_at desc limit 1) y),
    'crm', (select to_jsonb(z) from (select name, company from crm_contacts where user_id = p_owner and lower(email) = lower(p_email) limit 1) z),
    'lead', (select custom_fields from leads where user_id = p_owner and lower(email) = lower(p_email) and custom_fields is not null limit 1))
$$;
revoke all on function public.esquemas_hilo(uuid, text) from public, anon, authenticated;
grant execute on function public.esquemas_hilo(uuid, text) to service_role;

-- Los PDF: almacén privado, cada uno en su carpeta.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('esquemas-pdf', 'esquemas-pdf', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;
drop policy if exists "esquemas pdf: owner insert" on storage.objects;
create policy "esquemas pdf: owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'esquemas-pdf' and (storage.foldername(name))[1] = auth.uid()::text and lower(storage.extension(name)) = 'pdf');
drop policy if exists "esquemas pdf: owner select" on storage.objects;
create policy "esquemas pdf: owner select" on storage.objects for select to authenticated
  using (bucket_id = 'esquemas-pdf' and (storage.foldername(name))[1] = auth.uid()::text);

-- Cada minuto, y sólo si hay alguien dentro. La llamada se copia de otra tarea: aquí no se escribe ninguna clave.
select cron.unschedule('esquemas') where exists (select 1 from cron.job where jobname = 'esquemas');
select cron.schedule('esquemas', '* * * * *',
  (select regexp_replace(replace(command, '/functions/v1/send-reminders', '/functions/v1/esquemas'), '\s*;?\s*$', '')
          || ' where exists (select 1 from public.esquema_personas where estado in (''activo'', ''esperando'', ''pausado''))'
     from cron.job where jobname = 'send-reminders-every-5-min'));

notify pgrst, 'reload schema';
