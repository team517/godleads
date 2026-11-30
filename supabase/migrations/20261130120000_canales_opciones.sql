-- Opciones de campaña de LinkedIn y WhatsApp (30-11-2026): cuándo empieza (start_at) y cuántos
-- contactos NUEVOS al día como mucho (daily_new_leads, además del tope de la cuenta). started_at en
-- linkedin_leads marca cuándo se empezó con cada contacto (para ese tope).
alter table public.linkedin_campaigns add column if not exists start_at timestamptz;
alter table public.linkedin_campaigns add column if not exists daily_new_leads int;
alter table public.linkedin_campaigns drop constraint if exists linkedin_campaigns_daily_new_chk;
alter table public.linkedin_campaigns add constraint linkedin_campaigns_daily_new_chk check (daily_new_leads is null or daily_new_leads between 1 and 200);
alter table public.whatsapp_campaigns add column if not exists start_at timestamptz;
alter table public.whatsapp_campaigns add column if not exists daily_new_leads int;
alter table public.whatsapp_campaigns drop constraint if exists whatsapp_campaigns_daily_new_chk;
alter table public.whatsapp_campaigns add constraint whatsapp_campaigns_daily_new_chk check (daily_new_leads is null or daily_new_leads between 1 and 200);
alter table public.linkedin_leads add column if not exists started_at timestamptz;
create index if not exists linkedin_leads_started_idx on public.linkedin_leads (campaign_id, started_at);
create index if not exists whatsapp_leads_started_idx on public.whatsapp_leads (campaign_id, started_at);
