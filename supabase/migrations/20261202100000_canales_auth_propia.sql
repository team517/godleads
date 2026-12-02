-- Conexión propia de LinkedIn y WhatsApp (02-12-2026): el usuario conecta desde pantallas de Funnyleads
-- (QR de WhatsApp / formulario de LinkedIn) y por detrás se crea la cuenta en el Unipile del dueño con la
-- autenticación por API (POST /v2/auth/intent). Cada intento queda ligado a quien lo empezó por intent_id,
-- para que nadie pueda reclamar ni esperar el intento de otro.
alter table public.whatsapp_link_requests add column if not exists intent_id text;
alter table public.linkedin_link_requests add column if not exists intent_id text;
create index if not exists whatsapp_link_requests_intent on public.whatsapp_link_requests (intent_id) where intent_id is not null;
create index if not exists linkedin_link_requests_intent on public.linkedin_link_requests (intent_id) where intent_id is not null;
