-- Fuga cerrada (18-12-2026): la vista email_accounts_safe era del dueño de la base (salta el RLS) y la
-- clave pública (anon) podía leerla: cualquiera con la clave de la web veía las direcciones, servidores,
-- notas y firmas de los buzones de TODOS los clientes (sin contraseñas). Ahora la vista aplica el RLS de
-- quien pregunta (cada uno ve solo los suyos, como en la tabla) y anon no puede tocarla.
alter view public.email_accounts_safe set (security_invoker = true);
revoke all on public.email_accounts_safe from anon;
