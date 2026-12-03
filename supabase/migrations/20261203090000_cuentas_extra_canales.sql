-- Cuentas extra de WhatsApp y LinkedIn (03-12-2026, petición del dueño). Growth incluye 1 número de
-- WhatsApp y 1 cuenta de LinkedIn; Scale (el plan más alto, y el plan a medida), 2 y 2. Cada cuenta
-- más se paga aparte (se muestra 15 $/mes; se cobra 15 € en las suscripciones en euros) como una línea de la suscripción.
-- Aquí se guarda cuántas extra tiene pagadas; el webhook de Stripe lo reconcilia con la suscripción.
alter table public.user_entitlements add column if not exists extra_whatsapp_seats integer not null default 0;
alter table public.user_entitlements add column if not exists extra_linkedin_seats integer not null default 0;

select count(*) as derechos from public.user_entitlements;
