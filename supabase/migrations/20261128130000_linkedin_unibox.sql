-- LinkedIn en la Unibox (28-11-2026): apartado "LinkedIn" con todas las conversaciones de las cuentas
-- conectadas. Los mensajes llegan por el aviso de Unipile (message.new) y se guardan aquí, para no
-- gastar las ~100 lecturas al día por cuenta que permite Unipile en LinkedIn: sólo se le piden cuando
-- una conversación no tiene nada guardado aún o al sincronizar a mano.

create table if not exists public.linkedin_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.linkedin_accounts(id) on delete cascade,
  chat_id text not null,
  attendee_provider_id text,
  attendee_name text,
  attendee_public_identifier text,
  attendee_picture_url text,
  attendee_headline text,
  lead_id uuid references public.linkedin_leads(id) on delete set null,
  campaign_id uuid references public.linkedin_campaigns(id) on delete set null,
  last_message_text text,
  last_message_at timestamptz,
  last_message_is_sender boolean,
  unread_count int not null default 0,
  messages_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, chat_id)
);
create index if not exists linkedin_chats_user_last_idx on public.linkedin_chats (user_id, last_message_at desc nulls last);
alter table public.linkedin_chats enable row level security;
drop policy if exists "li_chats_select_own" on public.linkedin_chats;
create policy "li_chats_select_own" on public.linkedin_chats for select to authenticated using (user_id = auth.uid());
drop policy if exists "li_chats_update_own" on public.linkedin_chats;
create policy "li_chats_update_own" on public.linkedin_chats for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.linkedin_chats from anon, authenticated;
grant select on public.linkedin_chats to authenticated;
grant update (unread_count) on public.linkedin_chats to authenticated;

create table if not exists public.linkedin_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  chat_ref uuid not null references public.linkedin_chats(id) on delete cascade,
  message_id text not null,
  is_sender boolean not null default false,
  sender_provider_id text,
  text text,
  attachments jsonb not null default '[]',
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (chat_ref, message_id)
);
create index if not exists linkedin_messages_chat_idx on public.linkedin_messages (chat_ref, sent_at);
alter table public.linkedin_messages enable row level security;
drop policy if exists "li_messages_select_own" on public.linkedin_messages;
create policy "li_messages_select_own" on public.linkedin_messages for select to authenticated using (user_id = auth.uid());
revoke all on public.linkedin_messages from anon, authenticated;
grant select on public.linkedin_messages to authenticated;

alter table public.linkedin_accounts add column if not exists inbox_synced_at timestamptz;

-- Guarda una conversación (o la completa) y, si se da, un mensaje. Atómico: el no leído sólo sube
-- con un mensaje NUEVO que no es nuestro, y la conversación se ata a su contacto de campaña.
create or replace function public.linkedin_store_message(
  p_user uuid, p_account uuid, p_chat_id text,
  p_attendee jsonb default '{}'::jsonb,
  p_message_id text default null, p_is_sender boolean default false, p_sender text default null,
  p_text text default null, p_attachments jsonb default '[]'::jsonb, p_sent_at timestamptz default null,
  p_last jsonb default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_chat uuid;
  v_new boolean := false;
  v_lead record;
begin
  insert into public.linkedin_chats (user_id, account_id, chat_id, attendee_provider_id, attendee_name, attendee_public_identifier, attendee_picture_url, attendee_headline)
  values (p_user, p_account, p_chat_id, nullif(p_attendee->>'provider_id', ''), nullif(p_attendee->>'name', ''),
          lower(nullif(p_attendee->>'public_identifier', '')), nullif(p_attendee->>'picture_url', ''), nullif(p_attendee->>'headline', ''))
  on conflict (account_id, chat_id) do update set
    attendee_provider_id = coalesce(excluded.attendee_provider_id, linkedin_chats.attendee_provider_id),
    attendee_name = coalesce(excluded.attendee_name, linkedin_chats.attendee_name),
    attendee_public_identifier = coalesce(excluded.attendee_public_identifier, linkedin_chats.attendee_public_identifier),
    attendee_picture_url = coalesce(excluded.attendee_picture_url, linkedin_chats.attendee_picture_url),
    attendee_headline = coalesce(excluded.attendee_headline, linkedin_chats.attendee_headline),
    updated_at = now()
  returning id into v_chat;

  -- Último mensaje que dice la lista de Unipile (al sincronizar), si es más nuevo.
  if p_last is not null and nullif(p_last->>'at', '') is not null then
    update public.linkedin_chats set
      last_message_text = coalesce(p_last->>'text', last_message_text),
      last_message_at = (p_last->>'at')::timestamptz,
      last_message_is_sender = coalesce((p_last->>'is_sender')::boolean, last_message_is_sender),
      unread_count = greatest(unread_count, coalesce((p_last->>'unread')::int, 0))
    where id = v_chat and (last_message_at is null or last_message_at < (p_last->>'at')::timestamptz);
  end if;

  if p_message_id is not null then
    insert into public.linkedin_messages (user_id, chat_ref, message_id, is_sender, sender_provider_id, text, attachments, sent_at)
    values (p_user, v_chat, p_message_id, coalesce(p_is_sender, false), p_sender, p_text, coalesce(p_attachments, '[]'::jsonb), coalesce(p_sent_at, now()))
    on conflict (chat_ref, message_id) do nothing;
    v_new := found;
    if v_new then
      update public.linkedin_chats set
        last_message_text = case when last_message_at is null or coalesce(p_sent_at, now()) >= last_message_at then coalesce(p_text, '[adjunto]') else last_message_text end,
        last_message_is_sender = case when last_message_at is null or coalesce(p_sent_at, now()) >= last_message_at then coalesce(p_is_sender, false) else last_message_is_sender end,
        last_message_at = greatest(coalesce(last_message_at, '-infinity'::timestamptz), coalesce(p_sent_at, now())),
        unread_count = unread_count + case when coalesce(p_is_sender, false) then 0 else 1 end,
        updated_at = now()
      where id = v_chat;
    end if;
  end if;

  -- Atarla a su contacto de campaña (por chat o por persona), si aún no lo está.
  select l.id, l.campaign_id into v_lead
  from public.linkedin_leads l
  join public.linkedin_chats c on c.id = v_chat
  where l.user_id = p_user and c.lead_id is null
    and (l.chat_id = p_chat_id or (c.attendee_provider_id is not null and l.provider_id = c.attendee_provider_id)
         or (c.attendee_public_identifier is not null and l.public_identifier = c.attendee_public_identifier))
  order by l.created_at desc limit 1;
  if found then
    update public.linkedin_chats set lead_id = v_lead.id, campaign_id = v_lead.campaign_id where id = v_chat and lead_id is null;
  end if;

  return v_chat;
end;
$$;
revoke all on function public.linkedin_store_message(uuid, uuid, text, jsonb, text, boolean, text, text, jsonb, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.linkedin_store_message(uuid, uuid, text, jsonb, text, boolean, text, text, jsonb, timestamptz, jsonb) to service_role;
