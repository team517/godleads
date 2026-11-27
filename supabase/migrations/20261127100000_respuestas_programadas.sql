-- Respuestas programadas del Unibox (27-11-2026).
--
-- Desde el cuadro de respuesta se puede "Programar" en vez de "Responder": se guarda EXACTAMENTE
-- la petición que se habría mandado a send-email (texto, firma, cita del hilo, adjuntos, copias,
-- In-Reply-To/References) y a la hora elegida el servidor la envía por ese mismo camino. Mientras
-- espera, el hilo la enseña como "Se enviará el lunes 1 dic a las 9:00" y se puede cancelar o
-- editar.
--
-- Estados: pending → sending (send-email la reclama una sola vez) → sent | failed. cancelled lo
-- pone el usuario. send-email comprueba que el buzón es del dueño de la fila, como siempre.

create table if not exists public.scheduled_replies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  inbox_message_id uuid references public.inbox_messages(id) on delete set null,
  account_id uuid not null references public.email_accounts(id) on delete cascade,
  to_email text not null,
  subject text,
  body_text text not null default '',
  attachment_names text[] not null default '{}',
  cc text[] not null default '{}',
  payload jsonb not null,
  send_at timestamptz not null,
  status text not null default 'pending',
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scheduled_replies_status_chk check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  -- Adjuntos incluidos: lo mismo que deja pasar send-email, con margen.
  constraint scheduled_replies_payload_size_chk check (octet_length(payload::text) <= 26214400)
);

create index if not exists scheduled_replies_due_idx on public.scheduled_replies (send_at) where status = 'pending';
create index if not exists scheduled_replies_thread_idx on public.scheduled_replies (user_id, account_id, to_email);

alter table public.scheduled_replies enable row level security;

drop policy if exists "scheduled_replies_select_own" on public.scheduled_replies;
create policy "scheduled_replies_select_own" on public.scheduled_replies
  for select to authenticated using (user_id = auth.uid());

-- Sólo se crean pendientes y desde un buzón propio.
drop policy if exists "scheduled_replies_insert_own" on public.scheduled_replies;
create policy "scheduled_replies_insert_own" on public.scheduled_replies
  for insert to authenticated
  with check (
    user_id = auth.uid() and status = 'pending'
    and exists (select 1 from public.email_accounts a where a.id = account_id and a.user_id = auth.uid())
  );

-- Se puede cambiar o cancelar mientras espera, y volver a poner en cola una que falló.
drop policy if exists "scheduled_replies_update_own" on public.scheduled_replies;
create policy "scheduled_replies_update_own" on public.scheduled_replies
  for update to authenticated
  using (user_id = auth.uid() and status in ('pending', 'failed'))
  with check (
    user_id = auth.uid() and status in ('pending', 'cancelled')
    and exists (select 1 from public.email_accounts a where a.id = account_id and a.user_id = auth.uid())
  );

drop policy if exists "scheduled_replies_delete_own" on public.scheduled_replies;
create policy "scheduled_replies_delete_own" on public.scheduled_replies
  for delete to authenticated using (user_id = auth.uid() and status in ('pending', 'failed', 'cancelled'));

grant select, insert, update, delete on public.scheduled_replies to authenticated;

-- Cada minuto, para que salga a su hora. Mismo comando (y secreto) que el de recordatorios,
-- cambiando sólo la función a la que llama.
select cron.unschedule('send-scheduled-replies') where exists (select 1 from cron.job where jobname = 'send-scheduled-replies');
select cron.schedule('send-scheduled-replies', '* * * * *',
  (select replace(command, '/functions/v1/send-reminders', '/functions/v1/send-scheduled-replies')
   from cron.job where jobname = 'send-reminders-every-5-min'));
