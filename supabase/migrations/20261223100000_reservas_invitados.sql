-- Reservas: el nombre tal cual lo escribe quien reserva (para saludar bien a «María José») y los correos que
-- añade para que también reciban la invitación. Solo suma columnas: lo que ya hay sigue igual.
alter table public.bookings add column if not exists first_name text;
alter table public.bookings add column if not exists guests text[] not null default '{}';
notify pgrst, 'reload schema';
