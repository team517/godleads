-- WhatsApp (30-11-2026): ocultar conversaciones de la Unibox (no se borran de WhatsApp). Si la persona
-- vuelve a escribir, la conversación reaparece sola (como "Archivar" en WhatsApp).
alter table public.whatsapp_chats add column if not exists hidden_at timestamptz;
create index if not exists whatsapp_chats_visible_idx on public.whatsapp_chats (user_id, last_message_at desc nulls last) where hidden_at is null;
revoke update on public.whatsapp_chats from authenticated;
grant update (unread_count, hidden_at) on public.whatsapp_chats to authenticated;

create or replace function public.whatsapp_store_message(
  p_user uuid, p_account uuid, p_chat_id text,
  p_attendee jsonb default '{}'::jsonb,
  p_message_id text default null, p_is_sender boolean default false, p_sender text default null, p_sender_name text default null,
  p_text text default null, p_attachments jsonb default '[]'::jsonb, p_sent_at timestamptz default null,
  p_last jsonb default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_chat uuid;
  v_new boolean := false;
  v_lead record;
begin
  insert into public.whatsapp_chats (user_id, account_id, chat_id, is_group, attendee_provider_id, attendee_name, attendee_phone)
  values (p_user, p_account, p_chat_id, coalesce((p_attendee->>'is_group')::boolean, false), nullif(p_attendee->>'provider_id', ''),
          nullif(p_attendee->>'name', ''), nullif(p_attendee->>'phone', ''))
  on conflict (account_id, chat_id) do update set
    is_group = coalesce((p_attendee->>'is_group')::boolean, whatsapp_chats.is_group),
    attendee_provider_id = coalesce(excluded.attendee_provider_id, whatsapp_chats.attendee_provider_id),
    attendee_name = coalesce(excluded.attendee_name, whatsapp_chats.attendee_name),
    attendee_phone = coalesce(excluded.attendee_phone, whatsapp_chats.attendee_phone),
    updated_at = now()
  returning id into v_chat;

  if p_last is not null and nullif(p_last->>'at', '') is not null then
    update public.whatsapp_chats set
      last_message_text = coalesce(p_last->>'text', last_message_text),
      last_message_at = (p_last->>'at')::timestamptz,
      last_message_is_sender = coalesce((p_last->>'is_sender')::boolean, last_message_is_sender),
      unread_count = greatest(unread_count, coalesce((p_last->>'unread')::int, 0)),
      hidden_at = case when coalesce((p_last->>'is_sender')::boolean, false) = false and coalesce((p_last->>'unread')::int, 0) > 0 then null else hidden_at end
    where id = v_chat and (last_message_at is null or last_message_at < (p_last->>'at')::timestamptz);
  end if;

  if p_message_id is not null then
    insert into public.whatsapp_messages (user_id, chat_ref, message_id, is_sender, sender_provider_id, sender_name, text, attachments, sent_at)
    values (p_user, v_chat, p_message_id, coalesce(p_is_sender, false), p_sender, p_sender_name, p_text, coalesce(p_attachments, '[]'::jsonb), coalesce(p_sent_at, now()))
    on conflict (chat_ref, message_id) do nothing;
    v_new := found;
    if v_new then
      update public.whatsapp_chats set
        last_message_text = case when last_message_at is null or coalesce(p_sent_at, now()) >= last_message_at then coalesce(p_text, '[adjunto]') else last_message_text end,
        last_message_is_sender = case when last_message_at is null or coalesce(p_sent_at, now()) >= last_message_at then coalesce(p_is_sender, false) else last_message_is_sender end,
        last_message_at = greatest(coalesce(last_message_at, '-infinity'::timestamptz), coalesce(p_sent_at, now())),
        unread_count = unread_count + case when coalesce(p_is_sender, false) then 0 else 1 end,
        hidden_at = case when coalesce(p_is_sender, false) then hidden_at else null end,
        updated_at = now()
      where id = v_chat;
    end if;
  end if;

  select l.id, l.campaign_id into v_lead
  from public.whatsapp_leads l
  join public.whatsapp_chats c on c.id = v_chat
  where l.user_id = p_user and c.lead_id is null and not c.is_group
    and (l.chat_id = p_chat_id or (c.attendee_phone is not null and l.phone = c.attendee_phone)
         or (c.attendee_provider_id is not null and l.provider_id = c.attendee_provider_id))
  order by l.created_at desc limit 1;
  if found then
    update public.whatsapp_chats set lead_id = v_lead.id, campaign_id = v_lead.campaign_id where id = v_chat and lead_id is null;
  end if;

  return v_chat;
end;
$$;
revoke all on function public.whatsapp_store_message(uuid, uuid, text, jsonb, text, boolean, text, text, text, jsonb, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.whatsapp_store_message(uuid, uuid, text, jsonb, text, boolean, text, text, text, jsonb, timestamptz, jsonb) to service_role;
