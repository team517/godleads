-- Bomleads (07-12-2026, petición del dueño): cada pedido de leads («Procesar») se manda solo a la API de
-- Bomleads; un repaso cada 2 minutos mira cómo va y, al acabar, mete los leads en la carpeta del cliente y
-- cierra el pedido (devolviendo los créditos que sobren). Lo raro (falla, «needs_review», no se puede
-- leer el resultado) se queda en Mensajes › Pedidos de leads para el equipo.
--
-- lead_provider: la clave de la API (la pega el dueño en Pedidos de leads). Sin políticas RLS: solo la
--   lee la función lead-processing (service_role). Nunca vuelve al navegador.
-- lead_job_provider: el estado en Bomleads de cada pedido. Aparte de lead_processing_jobs porque el
--   cliente lee esa tabla entera y no tiene por qué ver nada del proveedor.
create table if not exists public.lead_provider (
  id          boolean primary key default true check (id),
  api_key     text,
  enabled     boolean not null default true,
  updated_by  text,
  updated_at  timestamptz not null default now()
);
alter table public.lead_provider enable row level security;

create table if not exists public.lead_job_provider (
  job_id         uuid primary key references public.lead_processing_jobs(id) on delete cascade,
  provider       text not null default 'bomleads',
  external_id    text,
  status         text not null default 'pending',   -- pending | queued | running | completed | importing | imported | failed | needs_review | rejected | import_error
  sheet_url      text,
  error          text,
  tries          integer not null default 0,
  import_offset  integer not null default 0,
  sent_at        timestamptz,
  checked_at     timestamptz,
  next_try_at    timestamptz,
  updated_at     timestamptz not null default now()
);
create index if not exists lead_job_provider_status_idx on public.lead_job_provider (status, checked_at);
alter table public.lead_job_provider enable row level security;

-- Repaso cada 2 minutos (mismo patrón que el resto de crons: URL y secreto del job de recordatorios).
select cron.unschedule('bomleads-sync') where exists (select 1 from cron.job where jobname = 'bomleads-sync');
select cron.schedule('bomleads-sync', '*/2 * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/lead-processing')
   from cron.job where jobname = 'send-reminders-every-5-min'));

notify pgrst, 'reload schema';
