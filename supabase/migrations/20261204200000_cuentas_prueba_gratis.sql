-- Cuentas de prueba gratis desde el panel admin (04-12-2026).
-- granted_free marca un plan regalado por el equipo: sin cliente de Stripe, nunca se cobra, y cuando
-- pasa current_period_end vuelve a «free» (lo hace check-subscription al entrar).
alter table public.user_entitlements add column if not exists granted_free boolean not null default false;
notify pgrst, 'reload schema';
