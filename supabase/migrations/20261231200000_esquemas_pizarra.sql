-- Esquemas en forma de pizarra (31-12-2026): el dibujo (cajas y flechas) de cada esquema y en qué caja está cada cliente.
-- Sólo añade columnas: lo que ya había sigue igual.
alter table public.esquemas add column if not exists flujo jsonb;
alter table public.esquema_personas add column if not exists caja text;
-- Cuándo se da por hecho que no contesta, si ya no le quedan mensajes.
alter table public.esquema_personas add column if not exists acaba_at timestamptz;
alter table public.esquema_envios add column if not exists caja text;
-- Texto cambiado a mano sólo para esa persona: si el esquema cambia, se respeta.
alter table public.esquema_envios add column if not exists propio boolean not null default false;
create index if not exists esquema_personas_acaban on public.esquema_personas (acaba_at) where estado = 'activo' and acaba_at is not null;
notify pgrst, 'reload schema';
