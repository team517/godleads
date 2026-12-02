-- Pedidos de leads (02-12-2026): "Procesar" crea un pedido y cobra los créditos; el equipo lo ve en
-- Mensajes › Pedidos de leads, lo saca (Boomleads) y sube el resultado. Quién paga (el cliente o su
-- agencia) se guarda para devolver bien los créditos que sobren.
alter table public.lead_processing_jobs add column if not exists payer_user_id uuid references auth.users(id) on delete set null;
alter table public.lead_processing_jobs add column if not exists handled_by text;
alter table public.lead_processing_jobs add column if not exists updated_at timestamptz not null default now();
create index if not exists lead_processing_jobs_status_idx on public.lead_processing_jobs (status, created_at desc);
select count(*) as jobs from public.lead_processing_jobs;
