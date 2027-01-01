-- Esquemas (01-01-2027): todas las conversaciones con una persona, para elegir en cuál sigue el esquema.
-- Sólo lo ligero (sin cuerpos): el texto del último mensaje se pide aparte. Usa los índices (user_id, lower(email)).
create or replace function public.esquemas_hilos(p_owner uuid, p_email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'suyos', coalesce((select jsonb_agg(to_jsonb(x)) from (select id, account_id, message_id, ref_chain, subject, from_name, received_at
               from inbox_messages where user_id = p_owner and lower(from_email) = lower(p_email)
                and coalesce(is_sent, false) = false and coalesce(is_warmup, false) = false and auto_signal is null and received_at is not null
               order by received_at desc limit 300) x), '[]'::jsonb),
    'nuestros', coalesce((select jsonb_agg(to_jsonb(y)) from (select account_id, smtp_message_id as message_id, subject, sent_at as cuando
               from sent_emails where user_id = p_owner and lower(to_email) = lower(p_email) and sent_at is not null
               order by sent_at desc limit 300) y), '[]'::jsonb))
$$;
revoke all on function public.esquemas_hilos(uuid, text) from public, anon, authenticated;
grant execute on function public.esquemas_hilos(uuid, text) to service_role;
notify pgrst, 'reload schema';
