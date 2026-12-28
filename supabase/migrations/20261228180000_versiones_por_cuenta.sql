-- Versiones por cuenta (28-12-2026): «Carla solo envía la versión A, Carol solo la B».
-- Las variantes (B, C…) guardan sus remitentes dentro de su propio JSON; la A es el propio paso y
-- no tenía dónde. null = la envía cualquier cuenta (como hasta ahora). Sólo añade una columna.
alter table public.campaign_steps add column if not exists senders jsonb;
comment on column public.campaign_steps.senders is
  'Quién envía la versión A: {names, tags, emails}. null = cualquier cuenta. Las variantes llevan el suyo en variants[].senders';
