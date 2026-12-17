-- Buscador (17-12-2026): las frases de «Búsqueda con IA» se registran aparte (kind = 'ai') para
-- limitarlas por su cuenta sin gastar las búsquedas del cliente.
alter table public.lead_finder_searches add column if not exists kind text not null default 'search';
create index if not exists idx_lead_finder_searches_user_kind_time on public.lead_finder_searches (user_id, kind, created_at desc);
